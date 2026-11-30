import { createContext } from 'react';
import type { Profile, SystemRole } from '@/types/domain';
import type { Session, User } from '@supabase/supabase-js';

export type AuthStatus =
  | 'INITIALIZING'
  | 'UNCONFIGURED'
  | 'UNAUTHENTICATED'
  | 'AUTHENTICATING'
  | 'PROFILE_LOADING'
  | 'AUTHENTICATED'
  | 'PROFILE_ERROR'
  | 'DISABLED_ACCOUNT'
  | 'SESSION_EXPIRED';

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (fullName: string, email: string, password: string) => Promise<{ needsEmailConfirm: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasRole: (roles: SystemRole[]) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
