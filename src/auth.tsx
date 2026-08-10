import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { AuthContext, type AuthContextValue } from './authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from './builtInSpecialDays';
import { auth, db, firebaseEnabled } from './firebase';
import {
  backupSnapshotToAppMeta,
  buildSyncDecisionEntries,
  clearManagedLocalSnapshot,
  createManagedLocalSnapshot,
  fetchLegacyAppDataSnapshot,
  fetchModularCloudSnapshot,
  hasSnapshotData,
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
  const localSnapshot = createManagedLocalSnapshot();
  const cloudSnapshot = options?.cloudSnapshot ?? (await fetchModularCloudSnapshot(uid));
  const pendingKeys = readPendingSyncKeys();
  const hasLocal = hasSnapshotData(localSnapshot);
  const hasCloud = hasSnapshotData(cloudSnapshot);

  if (!options?.force && pendingKeys.size === 0) {
    return { uploaded: false, skipped: 'no-pending-keys' as const };
  }

  if (!hasLocal && hasCloud && !options?.allowEmpty && !options?.force) {
    if (pendingKeys.size) clearPendingSyncKeys(pendingKeys);
    return { uploaded: false, skipped: 'empty-local-with-cloud' as const };
  }

  if (!hasLocal && !hasCloud && !options?.allowEmpty && !options?.force) {
    if (pendingKeys.size) clearPendingSyncKeys(pendingKeys);
    return { uploaded: false, skipped: 'empty-local-and-cloud' as const };
  }

  if (hasCloud && snapshotsEqual(localSnapshot, cloudSnapshot)) {
    if (pendingKeys.size) clearPendingSyncKeys(pendingKeys);
    return { uploaded: false, skipped: 'unchanged' as const };
  }

  if (hasCloud && !snapshotsEqual(localSnapshot, cloudSnapshot)) {
    try {
      await backupSnapshotToAppMeta(uid, cloudSnapshot, options?.reason || 'pre-upload');
    } catch (error) {
      console.warn('Cloud snapshot backup skipped after a write error.', error);
    }
  }

  await uploadSnapshotToCollections(uid, localSnapshot, cloudSnapshot);
  if (pendingKeys.size) clearPendingSyncKeys(pendingKeys);

  return { uploaded: true, skipped: null };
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
  const userRef = useRef<User | null>(null);
  const syncingRef = useRef(false);
  const autoSyncTimeoutRef = useRef<number | null>(null);
  const suppressAutoSyncRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    syncingRef.current = syncing;
  }, [syncing]);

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

  const runManagedSync = async (
    targetUserId?: string,
    options?: {
      cloudSnapshot?: StorageSnapshot;
      reason?: string;
      allowEmpty?: boolean;
      force?: boolean;
    }
  ) => {
    const activeUserId = targetUserId ?? userRef.current?.uid;
    if (!activeUserId || syncingRef.current) return false;

    setSyncing(true);
    try {
      const result = await uploadLocalToCloud(activeUserId, options);
      refreshSyncStatus();
      return result.uploaded;
    } catch (error) {
      console.error('Managed sync failed.', error);
      refreshSyncStatus(error);
      return false;
    } finally {
      setSyncing(false);
    }
  };

  const scheduleManagedSync = (reason: string) => {
    if (!userRef.current || suppressAutoSyncRef.current) return;
    clearAutoSyncTimeout();
    autoSyncTimeoutRef.current = window.setTimeout(() => {
      autoSyncTimeoutRef.current = null;
      void runManagedSync(undefined, { reason });
    }, AUTO_SYNC_DEBOUNCE_MS);
  };

  const hydrateLocalFromCloudIfNeeded = async (uid: string) => {
    const previousUserId = localStorage.getItem(ACTIVE_USER_ID_KEY);
    const userChanged = Boolean(previousUserId) && previousUserId !== uid;
    let localSnapshot = createManagedLocalSnapshot();
    let pendingKeys = readPendingSyncKeys();

    let cloudSnapshot = await fetchModularCloudSnapshot(uid);
    if (!hasSnapshotData(cloudSnapshot)) {
      const legacySnapshot = await fetchLegacyAppDataSnapshot(uid);
      if (hasSnapshotData(legacySnapshot)) {
        await migrateLegacySnapshotToCollections(uid, legacySnapshot);
        cloudSnapshot = await fetchModularCloudSnapshot(uid);
      }
    }

    suppressAutoSyncRef.current = true;
    try {
      if (userChanged) {
        clearManagedLocalSnapshot();
        clearPendingSyncKeys();
        localSnapshot = {};
        pendingKeys = new Set<string>();
      }

      if (hasSnapshotData(cloudSnapshot)) {
        const nextSnapshot = buildResolvedSnapshot(
          cloudSnapshot,
          localSnapshot,
          pendingKeys,
          'local-pending'
        );
        if (hasSnapshotData(localSnapshot) && !snapshotsEqual(localSnapshot, nextSnapshot)) {
          try {
            await backupSnapshotToAppMeta(uid, localSnapshot, 'pre-cloud-hydration-local');
          } catch (error) {
            console.error('Local recovery backup could not be created before cloud hydration.', error);
            throw error;
          }
        }
        replaceManagedLocalSnapshot(nextSnapshot);

        if (pendingKeys.size > 0) {
          const refreshedCloudSnapshot = pendingKeys.size === 0 ? cloudSnapshot : await fetchModularCloudSnapshot(uid);
          await runManagedSync(uid, {
            cloudSnapshot: refreshedCloudSnapshot,
            reason: userChanged ? 'initial-seed-after-user-change' : 'pending-local-sync',
          });
        }
      } else if (hasSnapshotData(localSnapshot)) {
        await runManagedSync(uid, {
          cloudSnapshot,
          reason: userChanged ? 'initial-seed-after-user-change' : 'initial-seed',
          force: true,
        });
      }

      localStorage.setItem(ACTIVE_USER_ID_KEY, uid);
      refreshSyncStatus();
    } finally {
      suppressAutoSyncRef.current = false;
    }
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
      setLoading(true);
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
      void hydrateLocalFromCloudIfNeeded(user.uid).catch((error) => {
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
        void hydrateLocalFromCloudIfNeeded(user.uid).catch((error) => {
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

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      syncing,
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
        await writeUserProfileToCloud(credential.user.uid, {
          email: credential.user.email,
          displayName: normalizedName || null,
          createdAt: serverTimestamp(),
        });
        await writeDefaultSpecialEventsToCloud(credential.user.uid, defaultSpecialEventsValue);
        localStorage.setItem(SPECIAL_EVENTS_KEY, defaultSpecialEventsValue);
        markPendingSyncKey(SPECIAL_EVENTS_KEY);
        if (normalizedName) {
          await updateProfile(credential.user, { displayName: normalizedName });
          localStorage.setItem(HOME_USER_NAME_KEY, normalizedName);
          markPendingSyncKey(HOME_USER_NAME_KEY);
          await writeUserNameToCloud(credential.user.uid, normalizedName);
          window.dispatchEvent(new CustomEvent('recto:user-name-changed', { detail: normalizedName }));
        }
      },
      resetPassword: async (email) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        await sendPasswordResetEmail(auth, email.trim().toLowerCase());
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
    [isOnline, lastSyncAt, loading, pendingSyncCount, syncError, syncing, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

