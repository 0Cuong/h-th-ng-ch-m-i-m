import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { APP_CONFIG } from '@/app/app-config';
import { getSupabaseClient } from '@/lib/supabase/client';
import { logStructuredError } from '@/lib/utils/errors';
import { supabaseApi } from '@/services/supabase-api';
import type { Profile, SystemRole } from '@/types/domain';
import type { Session, User } from '@supabase/supabase-js';

export type AuthStatus =
  | 'UNCONFIGURED'
  | 'LOADING'
  | 'AUTHENTICATED'
  | 'UNAUTHENTICATED'
  | 'DISABLED_ACCOUNT';

interface AuthContextValue {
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

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>(
    APP_CONFIG.isSupabaseConfigured ? 'LOADING' : 'UNCONFIGURED',
  );
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadProfileForSession = useCallback(async (nextSession: Session | null) => {
    if (!nextSession?.user) {
      setSession(null);
      setProfile(null);
      setStatus(APP_CONFIG.isSupabaseConfigured ? 'UNAUTHENTICATED' : 'UNCONFIGURED');
      return;
    }

    setSession(nextSession);
    try {
      const prof = await supabaseApi.fetchProfile(nextSession.user.id);
      if (prof && !prof.is_active) {
        const client = getSupabaseClient();
        await client?.auth.signOut();
        setSession(null);
        setProfile(null);
        setAuthError('Tài khoản của bạn đã bị quản trị viên vô hiệu hóa.');
        setStatus('DISABLED_ACCOUNT');
        return;
      }
      setProfile(prof);
      setAuthError(null);
      setStatus('AUTHENTICATED');
    } catch (err) {
      const classified = logStructuredError('AuthProvider.loadProfile', err);
      setAuthError(classified.userMessage);
      setStatus('AUTHENTICATED');
    }
  }, []);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let active = true;

    void client.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthError(logStructuredError('Auth.getSession', error).userMessage);
          setStatus('UNAUTHENTICATED');
          return;
        }
        void loadProfileForSession(data.session);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(logStructuredError('Auth.getSession.catch', err).userMessage);
        setStatus('UNAUTHENTICATED');
      });

    const { data: subscription } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      void loadProfileForSession(nextSession);
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void client.auth.getSession().then(({ data }) => {
          if (active && data.session?.user?.id !== session?.user?.id) {
            void loadProfileForSession(data.session);
          }
        });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadProfileForSession, session?.user?.id]);

  const signIn = useCallback(async (email: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Supabase chưa được cấu hình trong biến môi trường.');
    }
    setAuthError(null);
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw logStructuredError('signIn', error);
    await loadProfileForSession(data.session);
  }, [loadProfileForSession]);

  const signUp = useCallback(async (fullName: string, email: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Supabase chưa được cấu hình trong biến môi trường.');
    }
    setAuthError(null);
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
      },
    });
    if (error) throw logStructuredError('signUp', error);
    if (data.session) {
      await loadProfileForSession(data.session);
      return { needsEmailConfirm: false };
    }
    return { needsEmailConfirm: true };
  }, [loadProfileForSession]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Supabase chưa được cấu hình.');
    }
    const redirectTo = `${window.location.origin}${window.location.pathname}#/profile`;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw logStructuredError('sendPasswordReset', error);
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setAuthError(null);
    setStatus(APP_CONFIG.isSupabaseConfigured ? 'UNAUTHENTICATED' : 'UNCONFIGURED');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.user) return;
    await loadProfileForSession(session);
  }, [loadProfileForSession, session]);

  const hasRole = useCallback(
    (roles: SystemRole[]) => {
      if (!profile) return false;
      return roles.includes(profile.system_role);
    },
    [profile],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      session,
      profile,
      authError,
      signIn,
      signUp,
      sendPasswordReset,
      signOut,
      refreshProfile,
      hasRole,
    }),
    [status, session, profile, authError, signIn, signUp, sendPasswordReset, signOut, refreshProfile, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth phải được gọi bên trong AuthProvider');
  }
  return ctx;
}
