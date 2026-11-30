import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  | 'INITIALIZING'
  | 'UNCONFIGURED'
  | 'UNAUTHENTICATED'
  | 'AUTHENTICATING'
  | 'PROFILE_LOADING'
  | 'AUTHENTICATED'
  | 'PROFILE_ERROR'
  | 'DISABLED_ACCOUNT'
  | 'SESSION_EXPIRED';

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
    APP_CONFIG.isSupabaseConfigured ? 'INITIALIZING' : 'UNCONFIGURED',
  );
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const activeUserIdRef = useRef<string | null>(null);
  const requestSeqRef = useRef<number>(0);

  const loadProfileForSession = useCallback(
    async (
      nextSession: Session | null,
      options: { wasAuthenticated?: boolean; event?: string } = {},
    ) => {
      const seq = ++requestSeqRef.current;

      if (!nextSession?.user) {
        activeUserIdRef.current = null;
        setSession(null);
        setProfile(null);
        if (!APP_CONFIG.isSupabaseConfigured) {
          setStatus('UNCONFIGURED');
          return;
        }
        if (options.wasAuthenticated && options.event !== 'SIGNED_OUT') {
          setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          setStatus('SESSION_EXPIRED');
        } else {
          setStatus((prev) => (prev === 'DISABLED_ACCOUNT' ? 'DISABLED_ACCOUNT' : 'UNAUTHENTICATED'));
        }
        return;
      }

      const isSameUser = profile?.id === nextSession.user.id;
      activeUserIdRef.current = nextSession.user.id;
      setSession(nextSession);
      if (!isSameUser) {
        // Never keep the previous account's role/profile visible while a new profile loads.
        setProfile(null);
        setAuthError(null);
      }
      setStatus((prev) => (prev === 'AUTHENTICATED' && isSameUser ? 'AUTHENTICATED' : 'PROFILE_LOADING'));

      try {
        const prof = await supabaseApi.fetchProfile(nextSession.user.id);
        if (seq !== requestSeqRef.current) return;

        if (!prof) {
          setProfile(null);
          setAuthError('Không tìm thấy hồ sơ người dùng trên hệ thống.');
          setStatus('PROFILE_ERROR');
          return;
        }

        if (!prof.is_active) {
          const client = getSupabaseClient();
          // Commit the disabled state before signOut emits SIGNED_OUT and starts another auth event.
          activeUserIdRef.current = null;
          setSession(null);
          setProfile(null);
          setAuthError('Tài khoản của bạn đã bị quản trị viên vô hiệu hóa.');
          setStatus('DISABLED_ACCOUNT');
          try {
            await client?.auth.signOut();
          } catch (signOutError) {
            logStructuredError('AuthProvider.disabledAccountSignOut', signOutError);
          }
          return;
        }

        setProfile(prof);
        setAuthError(null);
        setStatus('AUTHENTICATED');
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        const classified = logStructuredError('AuthProvider.loadProfile', err);
        setAuthError(classified.userMessage);
        setStatus(classified.code === 'AUTH_ERROR' ? 'SESSION_EXPIRED' : 'PROFILE_ERROR');
      }
    },
    [profile?.id],
  );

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

    const { data: subscription } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      const hadUser = Boolean(activeUserIdRef.current);
      if (event === 'TOKEN_REFRESHED' && nextSession?.user?.id === activeUserIdRef.current) {
        setSession(nextSession);
        return;
      }
      void loadProfileForSession(nextSession, { wasAuthenticated: hadUser, event });
    });

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      void client.auth.getSession().then(({ data }) => {
        if (!active) return;
        const nextId = data.session?.user?.id ?? null;
        if (nextId !== activeUserIdRef.current) {
          void loadProfileForSession(data.session, {
            wasAuthenticated: Boolean(activeUserIdRef.current),
          });
        }
      });
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadProfileForSession]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const client = getSupabaseClient();
      if (!client) {
        throw new Error('Supabase chưa được cấu hình trong biến môi trường.');
      }
      setAuthError(null);
      setStatus('AUTHENTICATING');
      try {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw logStructuredError('signIn', error);
        await loadProfileForSession(data.session);
      } catch (err) {
        setStatus((prev) => (prev === 'DISABLED_ACCOUNT' ? 'DISABLED_ACCOUNT' : 'UNAUTHENTICATED'));
        throw err;
      }
    },
    [loadProfileForSession],
  );

  const signUp = useCallback(
    async (fullName: string, email: string, password: string) => {
      const client = getSupabaseClient();
      if (!client) {
        throw new Error('Supabase chưa được cấu hình trong biến môi trường.');
      }
      setAuthError(null);
      setStatus('AUTHENTICATING');
      try {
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
        setStatus('UNAUTHENTICATED');
        return { needsEmailConfirm: true };
      } catch (err) {
        setStatus('UNAUTHENTICATED');
        throw err;
      }
    },
    [loadProfileForSession],
  );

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
    requestSeqRef.current += 1;
    activeUserIdRef.current = null;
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
      if (
        status !== 'AUTHENTICATED' ||
        !session?.user?.id ||
        !profile ||
        profile.id !== session.user.id ||
        !profile.is_active
      ) {
        return false;
      }
      return roles.includes(profile.system_role);
    },
    [profile, session?.user?.id, status],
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
