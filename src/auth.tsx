import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { auth, firebaseEnabled } from './firebase';
import {
  backupSnapshotToAppMeta,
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

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  syncing: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const MANAGED_SYNC_KEYS = new Set<string>(SYNC_STORAGE_KEYS);
const AUTO_SYNC_DEBOUNCE_MS = 900;
const PERIODIC_SYNC_INTERVAL_MS = 20000;
const ACTIVE_USER_ID_KEY = '@Auth:activeUserId';
const PENDING_SYNC_KEYS_KEY = '@Sync:pendingKeys';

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

const getParsedArrayLength = (value?: string) => {
  if (typeof value !== 'string') return null;
  const parsed = safeParseJson(value);
  return Array.isArray(parsed) ? parsed.length : null;
};

const resolveCloudHydrationValue = (key: string, cloudValue?: string, localValue?: string) => {
  if (typeof cloudValue !== 'string') return undefined;
  if (typeof localValue !== 'string' || cloudValue === localValue) return cloudValue;

  const cloudLength = getParsedArrayLength(cloudValue);
  const localLength = getParsedArrayLength(localValue);
  if (cloudLength === null || localLength === null) return cloudValue;

  return localLength > cloudLength ? mergeStorageValue(cloudValue, localValue) : cloudValue;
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

    const resolvedValue = resolveCloudHydrationValue(key, cloudValue, localValue);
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
      return result.uploaded;
    } catch (error) {
      console.error('Managed sync failed.', error);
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
          force: pendingKeys.size > 0 || true,
        });
      }

      localStorage.setItem(ACTIVE_USER_ID_KEY, uid);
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
        scheduleManagedSync('storage-set');
      }
    };

    Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
      const hadPreviousValue = this === localStorage && MANAGED_SYNC_KEYS.has(key) && this.getItem(key) !== null;
      originalRemoveItem.call(this, key);
      if (this === localStorage && MANAGED_SYNC_KEYS.has(key) && hadPreviousValue && !suppressAutoSyncRef.current) {
        markPendingSyncKey(key);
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
      login: async (email, password) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      },
      register: async (email, password) => {
        if (!auth) throw new Error('Firebase yapilandirmasi eksik.');
        await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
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
        }
        await signOut(auth);
      },
      syncNow: async () => {
        if (!user) return;
        clearAutoSyncTimeout();
        await hydrateLocalFromCloudIfNeeded(user.uid);
      },
    }),
    [loading, syncing, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
