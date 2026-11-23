import type { User } from 'firebase/auth';
import { createContext, useContext } from 'react';

import type { SyncDecisionEntry } from './cloudSync';

export interface AuthContextValue {
  user: User | null;
  loading: boolean;
  syncing: boolean;
  /** Changes whenever synced keys in localStorage were replaced by newer cloud data. */
  dataChange: { version: number; keys: string[] };
  lastSyncAt: number | null;
  pendingSyncCount: number;
  syncError: string | null;
  isOnline: boolean;
  getSyncCenterSnapshot: () => Promise<{ checkedAt: number; entries: SyncDecisionEntry[] }>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, userName?: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** The Worker features can require a verified e-mail (REQUIRE_EMAIL_VERIFIED). */
  emailVerified: boolean;
  sendVerificationEmail: () => Promise<void>;
  /** Reloads the user and the token; true when the e-mail is now verified. */
  refreshEmailVerification: () => Promise<boolean>;
  logout: () => Promise<void>;
  /** Re-checks the password, deletes all cloud data + the Firebase account, then wipes this browser. Irreversible. */
  deleteAccount: (password: string, onProgress?: (deleted: number, total: number) => void) => Promise<void>;
  syncNow: () => Promise<void>;
  updateProfileName: (userName: string) => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
