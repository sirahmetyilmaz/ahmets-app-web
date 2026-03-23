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
const ACTIVE_USER_ID_KEY = '@Auth:activeUserId';

const uploadLocalToCloud = async (
  uid: string,
  options?: {
    cloudSnapshot?: StorageSnapshot;
    reason?: string;
    allowEmpty?: boolean;
  }
) => {
  const localSnapshot = createManagedLocalSnapshot();
  const cloudSnapshot = options?.cloudSnapshot ?? (await fetchModularCloudSnapshot(uid));
  const hasLocal = hasSnapshotData(localSnapshot);
  const hasCloud = hasSnapshotData(cloudSnapshot);

  if (!hasLocal && hasCloud && !options?.allowEmpty) {
    return { uploaded: false, skipped: 'empty-local-with-cloud' as const };
  }

  if (!hasLocal && !hasCloud && !options?.allowEmpty) {
    return { uploaded: false, skipped: 'empty-local-and-cloud' as const };
  }

  if (hasCloud && snapshotsEqual(localSnapshot, cloudSnapshot)) {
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

  const runManagedSync = async () => {
    const activeUser = userRef.current;
    if (!activeUser || syncingRef.current) return;
    setSyncing(true);
    try {
      await uploadLocalToCloud(activeUser.uid, { reason: 'auto-sync' });
    } catch (error) {
      console.error('Managed sync failed.', error);
    } finally {
      setSyncing(false);
    }
  };

  const scheduleManagedSync = () => {
    if (!userRef.current || suppressAutoSyncRef.current) return;
    clearAutoSyncTimeout();
    autoSyncTimeoutRef.current = window.setTimeout(() => {
      autoSyncTimeoutRef.current = null;
      void runManagedSync();
    }, AUTO_SYNC_DEBOUNCE_MS);
  };

  useEffect(() => {
    const originalSetItem = Storage.prototype.setItem;
    const originalRemoveItem = Storage.prototype.removeItem;

    Storage.prototype.setItem = function patchedSetItem(key: string, value: string) {
      originalSetItem.call(this, key, value);
      if (this === localStorage && MANAGED_SYNC_KEYS.has(key)) {
        scheduleManagedSync();
      }
    };

    Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
      originalRemoveItem.call(this, key);
      if (this === localStorage && MANAGED_SYNC_KEYS.has(key)) {
        scheduleManagedSync();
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
          const previousUserId = localStorage.getItem(ACTIVE_USER_ID_KEY);
          const userChanged = Boolean(previousUserId) && previousUserId !== nextUser.uid;
          let cloud = await fetchModularCloudSnapshot(nextUser.uid);
          if (!hasSnapshotData(cloud)) {
            const legacySnapshot = await fetchLegacyAppDataSnapshot(nextUser.uid);
            if (hasSnapshotData(legacySnapshot)) {
              await migrateLegacySnapshotToCollections(nextUser.uid, legacySnapshot);
              cloud = await fetchModularCloudSnapshot(nextUser.uid);
            }
          }
          suppressAutoSyncRef.current = true;
          try {
            if (userChanged) {
              clearManagedLocalSnapshot();
            }
            if (hasSnapshotData(cloud)) {
              clearManagedLocalSnapshot();
              writeManagedLocalSnapshot(cloud);
            } else {
              const localSnapshot = createManagedLocalSnapshot();
              if (hasSnapshotData(localSnapshot)) {
                await uploadLocalToCloud(nextUser.uid, {
                  cloudSnapshot: cloud,
                  reason: userChanged ? 'initial-seed-after-user-change' : 'initial-seed',
                });
              }
            }
            localStorage.setItem(ACTIVE_USER_ID_KEY, nextUser.uid);
          } finally {
            suppressAutoSyncRef.current = false;
          }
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
    const id = window.setInterval(() => {
      void runManagedSync();
    }, 20000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearAutoSyncTimeout();
        void runManagedSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      syncing,
      login: async (email, password) => {
        if (!auth) throw new Error('Firebase yapılandırması eksik.');
        await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      },
      register: async (email, password) => {
        if (!auth) throw new Error('Firebase yapılandırması eksik.');
        await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      },
      resetPassword: async (email) => {
        if (!auth) throw new Error('Firebase yapılandırması eksik.');
        await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      },
      logout: async () => {
        if (!auth) return;
        if (auth.currentUser) {
          clearAutoSyncTimeout();
          await runManagedSync();
        }
        await signOut(auth);
      },
      syncNow: async () => {
        if (!user) return;
        clearAutoSyncTimeout();
        await runManagedSync();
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
