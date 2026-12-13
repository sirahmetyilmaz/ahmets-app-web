import {
  EmailAuthProvider,
  User,
  createUserWithEmailAndPassword,
  deleteUser,
  reauthenticateWithCredential,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { deleteUserCloudData } from './accountDeletionCore';
import { AuthContext, type AuthContextValue } from './authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from './builtInSpecialDays';
import { auth, db, firebaseEnabled } from './firebase';
import {
  backupSnapshotToAppMeta,
  buildSyncDecisionEntries,
  clearCloudBaseHashes,
  clearManagedLocalSnapshot,
  createManagedLocalSnapshot,
  readCloudBaseHashes,
  saveKeyVersions,
  updateCloudBaseHashes,
  fetchCloudValuesForKeys,
  fetchLegacyAppDataSnapshot,
  getAccountDataLocations,
  fetchModularCloudSnapshot,
  hasSnapshotData,
  hashStorageValue,
  isAutomaticBackupDue,
  isShrinkingStorageValue,
  mergeConflictingStorageValues,
  migrateLegacySnapshotToCollections,
  snapshotsEqual,
  type StorageSnapshot,
  uploadSnapshotToCollections,
  writeManagedLocalSnapshot,
} from './cloudSync';
import { SYNC_STORAGE_KEYS } from './syncKeys';

const MANAGED_SYNC_KEYS = new Set<string>(SYNC_STORAGE_KEYS);
const AUTO_SYNC_DEBOUNCE_MS = 900;
const PERIODIC_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const MIN_AUTO_HYDRATION_INTERVAL_MS = 60 * 1000;
const ACTIVE_USER_ID_KEY = '@Auth:activeUserId';
const PENDING_SYNC_KEYS_KEY = '@Sync:pendingKeys';
const LAST_SYNC_AT_KEY = '@Sync:lastSuccessfulAt';
const HOME_USER_NAME_KEY = '@HomeScreen:userName';
const SPECIAL_EVENTS_KEY = '@TakvimScreen:specialEvents';

type ManagedSpecialEvent = {
  sourceId: string;
  title: string;
  date: string;
  endDate?: string;
  source: 'Özel Gün' | 'Hafta';
  updatedAt: number;
  usesBuiltInRule?: boolean;
};

const safeParseJson = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const mergeArrayValues = (cloudArray: unknown[], localArray: unknown[]) => {
  const mergedById = new Map<string, unknown>();
  const mergedWithoutId: unknown[] = [];
  const seenSerialized = new Set<string>();

  const append = (item: unknown) => {
    if (item && typeof item === 'object' && 'id' in (item as Record<string, unknown>)) {
      const idValue = (item as Record<string, unknown>).id;
      if (typeof idValue === 'string' || typeof idValue === 'number') {
        mergedById.set(String(idValue), item);
        return;
      }
    }

    const serialized = JSON.stringify(item);
    if (seenSerialized.has(serialized)) return;
    seenSerialized.add(serialized);
    mergedWithoutId.push(item);
  };

  cloudArray.forEach(append);
  localArray.forEach(append);

  return [...mergedById.values(), ...mergedWithoutId];
};

const mergeStorageValue = (cloudValue: string, localValue: string) => {
  const cloudParsed = safeParseJson(cloudValue);
  const localParsed = safeParseJson(localValue);

  if (Array.isArray(cloudParsed) && Array.isArray(localParsed)) {
    return JSON.stringify(mergeArrayValues(cloudParsed, localParsed));
  }

  if (
    cloudParsed &&
    localParsed &&
    typeof cloudParsed === 'object' &&
    typeof localParsed === 'object' &&
    !Array.isArray(cloudParsed) &&
    !Array.isArray(localParsed)
  ) {
    return JSON.stringify({ ...cloudParsed, ...localParsed });
  }

  return localValue;
};

const resolveCloudHydrationValue = (cloudValue?: string) => {
  if (typeof cloudValue !== 'string') return undefined;
  return cloudValue;
};

const readPendingSyncKeys = () => {
  const raw = localStorage.getItem(PENDING_SYNC_KEYS_KEY);
  if (!raw) return new Set<string>();

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set<string>();
  }
};

const writePendingSyncKeys = (keys: Set<string>) => {
  if (!keys.size) {
    localStorage.removeItem(PENDING_SYNC_KEYS_KEY);
    return;
  }
  localStorage.setItem(PENDING_SYNC_KEYS_KEY, JSON.stringify([...keys]));
};

const normalizeProfileName = (value: string) => value.trim().replace(/\s+/g, ' ').slice(0, 40);

const getAnnualSpecialDateForYear = (date: string, year: number) => {
  const [, month, day] = date.split('-');
  return `${year}-${month || '01'}-${day || '01'}`;
};

const getAnnualBuiltInSpecialSourceId = (id: string, date: string) => {
  const yearToken = `-${date.slice(0, 4)}`;
  const yearIndex = id.indexOf(yearToken);
  return yearIndex >= 0 ? id.slice(0, yearIndex) : id;
};

const buildDefaultManagedSpecialEvents = (): ManagedSpecialEvent[] => {
  const seedYear = new Date().getFullYear();
  return collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([seedYear])).map((event) => ({
    sourceId: getAnnualBuiltInSpecialSourceId(event.id, event.date),
    title: event.title,
    date: getAnnualSpecialDateForYear(event.date, 0),
    endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, 0) : undefined,
    source: event.source,
    updatedAt: Date.now(),
    usesBuiltInRule: true,
  }));
};

const writeUserNameToCloud = async (uid: string, userName: string) => {
  if (!db) return;
  await setDoc(
    doc(db, 'users', uid, 'home', 'userName'),
    {
      key: HOME_USER_NAME_KEY,
      value: userName,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};

const writeDefaultSpecialEventsToCloud = async (uid: string, specialEventsValue: string) => {
  if (!db) return;
  await setDoc(
    doc(db, 'users', uid, 'calendar', 'specialEvents'),
    {
      key: SPECIAL_EVENTS_KEY,
      value: specialEventsValue,
      seededFrom: 'default-special-events',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};

const writeUserProfileToCloud = async (uid: string, profile: { email?: string | null; displayName?: string | null; createdAt?: unknown }) => {
  if (!db) return;
  await setDoc(
    doc(db, 'users', uid),
    {
      ...profile,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};

const markPendingSyncKey = (key: string) => {
  const nextKeys = readPendingSyncKeys();
  nextKeys.add(key);
  writePendingSyncKeys(nextKeys);
};

const clearPendingSyncKeys = (keys?: Iterable<string>) => {
  if (!keys) {
    localStorage.removeItem(PENDING_SYNC_KEYS_KEY);
    return;
  }

  const nextKeys = readPendingSyncKeys();
  Array.from(keys).forEach((key) => nextKeys.delete(key));
  writePendingSyncKeys(nextKeys);
};

const replaceManagedLocalSnapshot = (snapshot: StorageSnapshot) => {
  clearManagedLocalSnapshot();
  writeManagedLocalSnapshot(snapshot);
};

const buildResolvedSnapshot = (
  cloudSnapshot: StorageSnapshot,
  localSnapshot: StorageSnapshot,
  pendingKeys: Set<string>,
  mode: 'local-pending' | 'merge-pending'
) => {
  const nextSnapshot: StorageSnapshot = {};

  for (const key of SYNC_STORAGE_KEYS) {
    const cloudValue = cloudSnapshot[key];
    const localValue = localSnapshot[key];

    if (pendingKeys.has(key)) {
      if (typeof localValue === 'string') {
        nextSnapshot[key] =
          mode === 'merge-pending' && typeof cloudValue === 'string'
            ? mergeStorageValue(cloudValue, localValue)
            : localValue;
      }
      continue;
    }

    const resolvedValue = resolveCloudHydrationValue(cloudValue);
    if (typeof resolvedValue === 'string') {
      nextSnapshot[key] = resolvedValue;
    }
  }

  return nextSnapshot;
};

const uploadLocalToCloud = async (
  uid: string,
  options?: {
    cloudSnapshot?: StorageSnapshot;
    reason?: string;
    allowEmpty?: boolean;
    force?: boolean;
  }
) => {
  const pendingKeys = readPendingSyncKeys();
  if (!options?.force && pendingKeys.size === 0) {
    return { uploaded: false, mergedValues: {} as StorageSnapshot };
  }

  const localSnapshot = createManagedLocalSnapshot();
  if (!hasSnapshotData(localSnapshot) && !options?.allowEmpty && !options?.force) {
    // Never let an empty device wipe the cloud copy.
    if (pendingKeys.size) clearPendingSyncKeys(pendingKeys);
    return { uploaded: false, mergedValues: {} as StorageSnapshot };
  }

  // Only keys changed on this device are written; untouched keys can never overwrite
  // newer data from another device.
  const keysToSync = SYNC_STORAGE_KEYS.filter((key) => options?.force || pendingKeys.has(key));
  const reason = options?.reason || 'pre-upload';
  const backupDue = isAutomaticBackupDue(reason);
  const cloudSnapshot =
    options?.cloudSnapshot ??
    (backupDue ? await fetchModularCloudSnapshot(uid) : await fetchCloudValuesForKeys(uid, keysToSync));
  const baseHashes = readCloudBaseHashes();
  const nextValues: StorageSnapshot = {};
  const previousValues: StorageSnapshot = {};
  const finalValues: Record<string, string | undefined> = {};
  const mergedValues: StorageSnapshot = {};
  const forceVersionKeys = new Set<string>();
  let hasChanges = false;

  for (const key of keysToSync) {
    const localValue = localSnapshot[key];
    const cloudValue = cloudSnapshot[key];
    const baseHash = baseHashes[key];
    let nextValue = localValue;

    if (baseHash !== undefined && baseHash !== hashStorageValue(cloudValue) && typeof cloudValue === 'string') {
      nextValue = typeof localValue === 'string' ? mergeConflictingStorageValues(cloudValue, localValue) : cloudValue;
      if (typeof nextValue === 'string' && nextValue !== localValue) mergedValues[key] = nextValue;
      forceVersionKeys.add(key);
    }

    finalValues[key] = nextValue;
    if (nextValue === cloudValue) continue;
    if (typeof cloudValue === 'string' && (typeof nextValue !== 'string' || isShrinkingStorageValue(cloudValue, nextValue))) {
      forceVersionKeys.add(key);
    }
    hasChanges = true;
    if (typeof nextValue === 'string') nextValues[key] = nextValue;
    if (typeof cloudValue === 'string') previousValues[key] = cloudValue;
  }

  if (hasChanges) {
    if (backupDue && hasSnapshotData(cloudSnapshot)) {
      try {
        await backupSnapshotToAppMeta(uid, cloudSnapshot, reason);
      } catch (error) {
        console.warn('Cloud snapshot backup skipped after a write error.', error);
      }
    }
    await uploadSnapshotToCollections(uid, nextValues, previousValues, { forceVersionKeys });
  }

  // A key edited again while the upload was running stays pending. The cloud now holds
  // finalValues, so that becomes the base, except when a merge result was edited over
  // locally: then the old base stays so the next upload merges the cloud items in again.
  const settledKeys = keysToSync.filter((key) => (localStorage.getItem(key) ?? undefined) === localSnapshot[key]);
  const rebasedKeys = keysToSync.filter((key) => settledKeys.includes(key) || !(key in mergedValues));
  updateCloudBaseHashes(Object.fromEntries(rebasedKeys.map((key) => [key, finalValues[key]])));
  clearPendingSyncKeys([...settledKeys, ...[...pendingKeys].filter((key) => !MANAGED_SYNC_KEYS.has(key))]);
  const settledMergedValues = Object.fromEntries(
    Object.entries(mergedValues).filter(([key]) => settledKeys.includes(key as (typeof SYNC_STORAGE_KEYS)[number]))
  ) as StorageSnapshot;

  return { uploaded: hasChanges, mergedValues: settledMergedValues };
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => {
    const value = Number(localStorage.getItem(LAST_SYNC_AT_KEY) || 0);
    return Number.isFinite(value) && value > 0 ? value : null;
  });
  const [pendingSyncCount, setPendingSyncCount] = useState(() => readPendingSyncKeys().size);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [dataChange, setDataChange] = useState<{ version: number; keys: string[] }>({ version: 0, keys: [] });
  const userRef = useRef<User | null>(null);
  const autoSyncTimeoutRef = useRef<number | null>(null);
  const suppressAutoSyncRef = useRef(false);
  const hydrationRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const lastHydratedAtRef = useRef(0);
  // Uploads and hydrations run one at a time; an overlapping hydration could otherwise read the
  // cloud before an upload commits and then roll the device back to that older value.
  const syncLockRef = useRef<Promise<unknown>>(Promise.resolve());
  // While the account is being deleted no sync may start, or it would re-upload the data.
  const deletingRef = useRef(false);

  const withSyncLock = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = syncLockRef.current.then(task, task);
    syncLockRef.current = run.catch(() => undefined);
    return run;
  };

  const signalDataChange = (keys: string[]) => {
    if (!keys.length) return;
    setDataChange((previous) => ({ version: previous.version + 1, keys }));
  };

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshSyncStatus = (error?: unknown) => {
    const pendingCount = readPendingSyncKeys().size;
    setPendingSyncCount(pendingCount);
    if (error) {
      setSyncError(error instanceof Error ? error.message : 'Senkronizasyon tamamlanamadı.');
      return;
    }
    if (pendingCount > 0) {
      setSyncError('Bazı değişiklikler henüz buluta kaydedilemedi.');
      return;
    }
    const timestamp = Date.now();
    localStorage.setItem(LAST_SYNC_AT_KEY, String(timestamp));
    setLastSyncAt(timestamp);
    setSyncError(null);
  };

  const clearAutoSyncTimeout = () => {
    if (autoSyncTimeoutRef.current !== null) {
      window.clearTimeout(autoSyncTimeoutRef.current);
      autoSyncTimeoutRef.current = null;
    }
  };

  type UploadOptions = {
    cloudSnapshot?: StorageSnapshot;
    reason?: string;
    allowEmpty?: boolean;
    force?: boolean;
  };

  // Caller must hold the sync lock.
  const performUpload = async (activeUserId: string, options?: UploadOptions) => {
    setSyncing(true);
    let succeeded = false;
    try {
      const result = await uploadLocalToCloud(activeUserId, options);
      succeeded = true;
      const mergedKeys = Object.keys(result.mergedValues);
      if (mergedKeys.length) {
        const previousSuppress = suppressAutoSyncRef.current;
        suppressAutoSyncRef.current = true;
        try {
          writeManagedLocalSnapshot(result.mergedValues);
        } finally {
          suppressAutoSyncRef.current = previousSuppress;
        }
        signalDataChange(mergedKeys);
      }
      refreshSyncStatus();
      return result.uploaded;
    } catch (error) {
      console.error('Managed sync failed.', error);
      refreshSyncStatus(error);
      return false;
    } finally {
      setSyncing(false);
      // Changes made while this upload was running are picked up by a follow-up sync.
      // Not after a failure, so a persistent error cannot loop and burn Firestore quota.
      if (succeeded && readPendingSyncKeys().size > 0 && navigator.onLine) {
        scheduleManagedSync('follow-up');
      }
    }
  };

  const runManagedSync = (targetUserId?: string, options?: UploadOptions) => {
    const activeUserId = targetUserId ?? userRef.current?.uid;
    if (!activeUserId || deletingRef.current) return Promise.resolve(false);
    return withSyncLock(() => performUpload(activeUserId, options));
  };

  const scheduleManagedSync = (reason: string) => {
    if (!userRef.current || suppressAutoSyncRef.current || deletingRef.current) return;
    clearAutoSyncTimeout();
    autoSyncTimeoutRef.current = window.setTimeout(() => {
      autoSyncTimeoutRef.current = null;
      void runManagedSync(undefined, { reason });
    }, AUTO_SYNC_DEBOUNCE_MS);
  };

  const performHydration = async (uid: string) => {
    const previousUserId = localStorage.getItem(ACTIVE_USER_ID_KEY);
    const userChanged = Boolean(previousUserId) && previousUserId !== uid;

    let cloudSnapshot = await fetchModularCloudSnapshot(uid);
    if (!hasSnapshotData(cloudSnapshot)) {
      const legacySnapshot = await fetchLegacyAppDataSnapshot(uid);
      if (hasSnapshotData(legacySnapshot)) {
        await migrateLegacySnapshotToCollections(uid, legacySnapshot);
        cloudSnapshot = await fetchModularCloudSnapshot(uid);
      }
    }

    if (userChanged) {
      suppressAutoSyncRef.current = true;
      try {
        clearManagedLocalSnapshot();
        clearPendingSyncKeys();
        clearCloudBaseHashes();
      } finally {
        suppressAutoSyncRef.current = false;
      }
    }

    if (hasSnapshotData(cloudSnapshot)) {
      const initialLocalSnapshot = createManagedLocalSnapshot();
      const initialPendingKeys = readPendingSyncKeys();
      const initialNextSnapshot = buildResolvedSnapshot(cloudSnapshot, initialLocalSnapshot, initialPendingKeys, 'local-pending');
      if (hasSnapshotData(initialLocalSnapshot) && !snapshotsEqual(initialLocalSnapshot, initialNextSnapshot)) {
        try {
          await backupSnapshotToAppMeta(uid, initialLocalSnapshot, 'pre-cloud-hydration-local');
        } catch (error) {
          console.error('Local recovery backup could not be created before cloud hydration.', error);
          throw error;
        }
        // The full backup above is throttled; a list that is about to lose items (or disappear)
        // locally is always kept as a key version, e.g. if an older app build deleted them.
        const shrinkingLocalValues = Object.fromEntries(
          SYNC_STORAGE_KEYS.filter((key) => {
            const localValue = initialLocalSnapshot[key];
            const nextValue = initialNextSnapshot[key];
            if (initialPendingKeys.has(key) || typeof localValue !== 'string' || localValue === nextValue) return false;
            return typeof nextValue !== 'string' || isShrinkingStorageValue(localValue, nextValue);
          }).map((key) => [key, initialLocalSnapshot[key]])
        ) as StorageSnapshot;
        try {
          await saveKeyVersions(uid, shrinkingLocalValues, 'pre-hydration-shrink');
        } catch (error) {
          console.warn('Pre-hydration key versions skipped.', error);
        }
      }

      // Re-read right before replacing so edits made during the network calls are kept.
      const localSnapshot = createManagedLocalSnapshot();
      const pendingKeys = readPendingSyncKeys();
      const nextSnapshot = buildResolvedSnapshot(cloudSnapshot, localSnapshot, pendingKeys, 'local-pending');
      suppressAutoSyncRef.current = true;
      try {
        replaceManagedLocalSnapshot(nextSnapshot);
      } finally {
        suppressAutoSyncRef.current = false;
      }
      // Pending keys keep their previous base hash so a concurrent cloud change is merged on upload.
      updateCloudBaseHashes(
        Object.fromEntries(
          SYNC_STORAGE_KEYS.filter((key) => !pendingKeys.has(key)).map((key) => [key, cloudSnapshot[key]])
        )
      );
      signalDataChange(SYNC_STORAGE_KEYS.filter((key) => nextSnapshot[key] !== localSnapshot[key]));

      if (pendingKeys.size > 0) {
        // Only the pending keys are uploaded; their cloud values are re-read (the snapshot
        // above may be seconds old).
        await performUpload(uid, { reason: userChanged ? 'initial-seed-after-user-change' : 'pending-local-sync' });
      }
    } else if (hasSnapshotData(createManagedLocalSnapshot())) {
      await performUpload(uid, {
        cloudSnapshot,
        reason: userChanged ? 'initial-seed-after-user-change' : 'initial-seed',
        force: true,
      });
    }

    localStorage.setItem(ACTIVE_USER_ID_KEY, uid);
    refreshSyncStatus();
  };

  // Concurrent triggers (interval, tab focus, manual button) share one hydration run per account.
  const hydrateLocalFromCloudIfNeeded = (uid: string, options?: { automatic?: boolean }) => {
    if (deletingRef.current) return Promise.resolve();
    if (hydrationRef.current?.uid === uid) return hydrationRef.current.promise;
    if (options?.automatic && Date.now() - lastHydratedAtRef.current < MIN_AUTO_HYDRATION_INTERVAL_MS) {
      return Promise.resolve();
    }
    lastHydratedAtRef.current = Date.now();
    const promise = withSyncLock(() => performHydration(uid)).finally(() => {
      if (hydrationRef.current?.promise === promise) hydrationRef.current = null;
      if (readPendingSyncKeys().size > 0 && navigator.onLine) scheduleManagedSync('post-hydration');
    });
    hydrationRef.current = { uid, promise };
    return promise;
  };

  useEffect(() => {
    const originalSetItem = Storage.prototype.setItem;
    const originalRemoveItem = Storage.prototype.removeItem;

    Storage.prototype.setItem = function patchedSetItem(key: string, value: string) {
      const previousValue = this === localStorage && MANAGED_SYNC_KEYS.has(key) ? this.getItem(key) : null;
      originalSetItem.call(this, key, value);
      if (this === localStorage && MANAGED_SYNC_KEYS.has(key) && previousValue !== value && !suppressAutoSyncRef.current) {
        markPendingSyncKey(key);
        setPendingSyncCount(readPendingSyncKeys().size);
        scheduleManagedSync('storage-set');
      }
    };

    Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
      const hadPreviousValue = this === localStorage && MANAGED_SYNC_KEYS.has(key) && this.getItem(key) !== null;
      originalRemoveItem.call(this, key);
      if (this === localStorage && MANAGED_SYNC_KEYS.has(key) && hadPreviousValue && !suppressAutoSyncRef.current) {
        markPendingSyncKey(key);
        setPendingSyncCount(readPendingSyncKeys().size);
        scheduleManagedSync('storage-remove');
      }
    };

    return () => {
      Storage.prototype.setItem = originalSetItem;
      Storage.prototype.removeItem = originalRemoveItem;
      clearAutoSyncTimeout();
    };
  }, []);

  useEffect(() => {
    if (!firebaseEnabled || !auth) {
      setLoading(false);
      return;
    }

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      // Same account as last time with its data already in this browser: show the app at once and
      // refresh from the cloud in the background (the open page remounts via dataChange when newer
      // data arrives). First sign-in or another account still waits for the cloud copy.
      const returning = Boolean(nextUser)
        && localStorage.getItem(ACTIVE_USER_ID_KEY) === nextUser?.uid
        && hasSnapshotData(createManagedLocalSnapshot());
      setLoading(!returning);
      setUser(nextUser);

      try {
        if (nextUser) {
          await hydrateLocalFromCloudIfNeeded(nextUser.uid);
        }
      } catch (error) {
        console.error('Auth bootstrap failed.', error);
        refreshSyncStatus(error);
        suppressAutoSyncRef.current = false;
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void hydrateLocalFromCloudIfNeeded(user.uid, { automatic: true }).catch((error) => {
        console.error('Periodic sync hydration failed.', error);
      });
    }, PERIODIC_SYNC_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearAutoSyncTimeout();
        void runManagedSync(user.uid, { reason: 'visibility-hidden' });
        return;
      }

      if (document.visibilityState === 'visible') {
        void hydrateLocalFromCloudIfNeeded(user.uid, { automatic: true }).catch((error) => {
          console.error('Visibility sync hydration failed.', error);
        });
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user]);

  const [verifyTick, setVerifyTick] = useState(0);
  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      syncing,
      dataChange,
      lastSyncAt,
      pendingSyncCount,
      syncError,
      isOnline,
      getSyncCenterSnapshot: async () => {
        if (!user) throw new Error('Senkron durumunu görmek için oturum gerekli.');
        const [cloudSnapshot] = await Promise.all([fetchModularCloudSnapshot(user.uid)]);
        const deviceSnapshot = createManagedLocalSnapshot();
        const pendingKeys = readPendingSyncKeys();
        return {
          checkedAt: Date.now(),
          entries: buildSyncDecisionEntries(deviceSnapshot, cloudSnapshot, pendingKeys),
        };
      },
      login: async (email, password) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      },
      register: async (email, password, userName) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        const normalizedName = normalizeProfileName(userName || '');
        const defaultSpecialEventsValue = JSON.stringify(buildDefaultManagedSpecialEvents());
        const credential = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
        // Verification mail: needed for the Worker features (translation, AI, film search…).
        sendEmailVerification(credential.user).catch(() => undefined);
        // The account exists now: local defaults first, then cloud writes that may fail without
        // failing the sign-up (a retry would otherwise say "e-mail already in use").
        localStorage.setItem(SPECIAL_EVENTS_KEY, defaultSpecialEventsValue);
        markPendingSyncKey(SPECIAL_EVENTS_KEY);
        if (normalizedName) {
          localStorage.setItem(HOME_USER_NAME_KEY, normalizedName);
          markPendingSyncKey(HOME_USER_NAME_KEY);
          window.dispatchEvent(new CustomEvent('recto:user-name-changed', { detail: normalizedName }));
        }
        try {
          await writeUserProfileToCloud(credential.user.uid, {
            email: credential.user.email,
            displayName: normalizedName || null,
            createdAt: serverTimestamp(),
          });
          await writeDefaultSpecialEventsToCloud(credential.user.uid, defaultSpecialEventsValue);
          if (normalizedName) {
            await updateProfile(credential.user, { displayName: normalizedName });
            await writeUserNameToCloud(credential.user.uid, normalizedName);
          }
        } catch (error) {
          console.warn('Post sign-up setup incomplete; pending keys sync later.', error);
        }
      },
      resetPassword: async (email) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      },
      emailVerified: Boolean(user?.emailVerified),
      sendVerificationEmail: async () => {
        if (!auth?.currentUser) throw new Error('Oturum gerekli.');
        await sendEmailVerification(auth.currentUser);
      },
      refreshEmailVerification: async () => {
        if (!auth?.currentUser) return false;
        await auth.currentUser.reload();
        // A fresh token carries the new email_verified claim to the Worker.
        await auth.currentUser.getIdToken(true);
        setVerifyTick((value) => value + 1);
        return Boolean(auth.currentUser.emailVerified);
      },
      logout: async () => {
        if (!auth) return;
        if (auth.currentUser) {
          clearAutoSyncTimeout();
          await runManagedSync(auth.currentUser.uid, { reason: 'logout-flush' });
          if (readPendingSyncKeys().size > 0) {
            throw new Error('Bekleyen değişiklikler buluta kaydedilemedi. İnternet bağlantını kontrol edip tekrar dene.');
          }
        }
        await signOut(auth);
      },
      deleteAccount: async (password, onProgress) => {
        const currentUser = auth?.currentUser;
        if (!auth || !db || !currentUser?.email) throw new Error('Hesap silmek için oturum gerekli.');
        if (!navigator.onLine) throw new Error('Hesap silmek için internet bağlantısı gerekli.');
        // Wrong password stops here, before anything is touched.
        await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(currentUser.email, password));
        const firestore = db;
        deletingRef.current = true;
        clearAutoSyncTimeout();
        try {
          // Waits for a sync already in flight, then deletes.
          await withSyncLock(() => deleteUserCloudData(firestore, currentUser.uid, getAccountDataLocations(), onProgress));
          await deleteUser(currentUser);
        } catch (error) {
          deletingRef.current = false;
          // The cloud copy may be partly gone: this device still has everything, so mark it all
          // pending and upload it back.
          SYNC_STORAGE_KEYS.forEach((key) => {
            if (localStorage.getItem(key) !== null) markPendingSyncKey(key);
          });
          setPendingSyncCount(readPendingSyncKeys().size);
          void runManagedSync(currentUser.uid, { reason: 'account-delete-rollback' });
          throw error;
        }
        // Account is gone: wipe this browser's copy too.
        suppressAutoSyncRef.current = true;
        try {
          localStorage.clear();
        } finally {
          suppressAutoSyncRef.current = false;
          deletingRef.current = false;
        }
        setPendingSyncCount(0);
        setLastSyncAt(null);
      },
      syncNow: async () => {
        if (!user) return;
        clearAutoSyncTimeout();
        await hydrateLocalFromCloudIfNeeded(user.uid);
      },
      updateProfileName: async (userName) => {
        if (!auth?.currentUser) throw new Error('Oturum gerekli.');
        const normalizedName = normalizeProfileName(userName);
        if (!normalizedName) throw new Error('Ad alanı boş olamaz.');
        await updateProfile(auth.currentUser, { displayName: normalizedName });
        localStorage.setItem(HOME_USER_NAME_KEY, normalizedName);
        markPendingSyncKey(HOME_USER_NAME_KEY);
        await writeUserProfileToCloud(auth.currentUser.uid, {
          email: auth.currentUser.email,
          displayName: normalizedName,
        });
        await writeUserNameToCloud(auth.currentUser.uid, normalizedName);
        setUser(auth.currentUser);
        window.dispatchEvent(new CustomEvent('recto:user-name-changed', { detail: normalizedName }));
      },
    }),
    // verifyTick: the Firebase user object is updated in place by reload().
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataChange, isOnline, lastSyncAt, loading, pendingSyncCount, syncError, syncing, user, verifyTick]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

