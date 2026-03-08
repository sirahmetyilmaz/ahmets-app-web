import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { auth, db, firebaseEnabled } from './firebase';
import { SYNC_STORAGE_KEYS } from './syncKeys';

type StorageSnapshot = Record<string, string>;
type FirestoreReadableValue = null | string | number | boolean | FirestoreReadableValue[] | { [key: string]: FirestoreReadableValue };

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
const CLOUD_MAIN_DOC_ID = 'main';
const CLOUD_BACKUP_DOC_ID = 'mainBackup';

const readLocalSnapshot = (): StorageSnapshot => {
  const snapshot: StorageSnapshot = {};
  for (const key of SYNC_STORAGE_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) snapshot[key] = value;
  }
  return snapshot;
};

const writeLocalSnapshot = (snapshot: StorageSnapshot) => {
  Object.entries(snapshot).forEach(([key, value]) => {
    localStorage.setItem(key, value);
  });
};

const clearManagedLocalSnapshot = () => {
  for (const key of SYNC_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
};

const hasSnapshotData = (snapshot: StorageSnapshot) => Object.keys(snapshot).length > 0;

const parseReadableValue = (value: string): FirestoreReadableValue => {
  try {
    return JSON.parse(value) as FirestoreReadableValue;
  } catch {
    return value;
  }
};

const buildStructuredSnapshot = (snapshot: StorageSnapshot) => {
  const sections: Record<string, Record<string, FirestoreReadableValue>> = {};

  Object.entries(snapshot).forEach(([key, value]) => {
    const normalized = key.startsWith('@') ? key.slice(1) : key;
    const [sectionName, ...rest] = normalized.split(':');
    const itemName = rest.join(':') || 'value';
    const sectionKey = sectionName || 'misc';

    if (!sections[sectionKey]) {
      sections[sectionKey] = {};
    }

    sections[sectionKey][itemName] = parseReadableValue(value);
  });

  return sections;
};

const snapshotsEqual = (left: StorageSnapshot, right: StorageSnapshot) => {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => right[key] === left[key]);
};

const fetchCloudSnapshot = async (uid: string): Promise<StorageSnapshot> => {
  if (!db) return {};
  const ref = doc(db, 'users', uid, 'appData', CLOUD_MAIN_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) return {};
  const data = snap.data()?.data;
  if (!data || typeof data !== 'object') return {};
  return Object.entries(data).reduce<StorageSnapshot>((acc, [key, value]) => {
    if (typeof value === 'string') acc[key] = value;
    return acc;
  }, {});
};

const backupCloudSnapshot = async (uid: string, snapshot: StorageSnapshot, reason: string) => {
  if (!db || !hasSnapshotData(snapshot)) return;
  await setDoc(
    doc(db, 'users', uid, 'appData', CLOUD_BACKUP_DOC_ID),
    {
      data: snapshot,
      structuredData: buildStructuredSnapshot(snapshot),
      updatedAt: serverTimestamp(),
      reason,
      source: 'web',
      backupVersion: 2,
    },
    { merge: true }
  );
};

const uploadLocalToCloud = async (
  uid: string,
  options?: {
    cloudSnapshot?: StorageSnapshot;
    reason?: string;
    allowEmpty?: boolean;
  }
) => {
  if (!db) return { uploaded: false, skipped: 'db-unavailable' as const };
  const localSnapshot = readLocalSnapshot();
  const cloudSnapshot = options?.cloudSnapshot ?? (await fetchCloudSnapshot(uid));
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
    await backupCloudSnapshot(uid, cloudSnapshot, options?.reason || 'pre-upload');
  }

  await setDoc(
    doc(db, 'users', uid, 'appData', CLOUD_MAIN_DOC_ID),
    {
      data: localSnapshot,
      structuredData: buildStructuredSnapshot(localSnapshot),
      updatedAt: serverTimestamp(),
      lastSyncReason: options?.reason || 'manual',
      lastSyncSource: 'web',
    },
    { merge: true }
  );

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
      if (nextUser) {
        const previousUserId = localStorage.getItem(ACTIVE_USER_ID_KEY);
        const userChanged = Boolean(previousUserId) && previousUserId !== nextUser.uid;
        const cloud = await fetchCloudSnapshot(nextUser.uid);
        suppressAutoSyncRef.current = true;
        try {
          if (userChanged) {
            clearManagedLocalSnapshot();
          }
          if (hasSnapshotData(cloud)) {
            clearManagedLocalSnapshot();
            writeLocalSnapshot(cloud);
          } else {
            const localSnapshot = readLocalSnapshot();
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
      setLoading(false);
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
