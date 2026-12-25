import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  clearStoredToken,
  getStoredToken,
  registerSessionInvalidHandler,
  setStoredToken,
} from '@/services/api';
import { authService } from '@/services/authService';
import type { AuthUser, LoginPayload } from '@/types/auth';
import { AuthContext, type AuthStatus } from './auth-context';

export interface AuthProviderProps {
  children: ReactNode;
  /** Optional initial user for deterministic component and route tests. */
  initialUser?: AuthUser | null;
}

export function AuthProvider({ children, initialUser }: AuthProviderProps) {
  const hasExplicitInitial = initialUser !== undefined;
  const initialToken = hasExplicitInitial ? (initialUser ? 'test-token' : null) : getStoredToken();

  const [user, setUser] = useState<AuthUser | null>(initialUser ?? null);
  const [token, setToken] = useState<string | null>(initialToken);
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (hasExplicitInitial) return initialUser ? 'authenticated' : 'unauthenticated';
    return initialToken ? 'loading' : 'unauthenticated';
  });
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const clearSession = useCallback((notice?: string) => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setStatus('unauthenticated');
    if (notice) setSessionNotice(notice);
  }, []);

  useEffect(() => {
    registerSessionInvalidHandler((reason) => {
      clearSession(reason);
    });
    return () => {
      registerSessionInvalidHandler(null);
    };
  }, [clearSession]);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    const activeToken = getStoredToken();
    if (!activeToken) {
      setUser(null);
      setToken(null);
      setStatus('unauthenticated');
      return null;
    }

    try {
      const liveUser = await authService.me();
      if (!liveUser.is_active) {
        clearSession('Your account has been deactivated. Contact the Platform Admin.');
        return null;
      }
      setUser(liveUser);
      setToken(activeToken);
      setStatus('authenticated');
      return liveUser;
    } catch {
      clearSession();
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    if (hasExplicitInitial) return;
    if (!getStoredToken()) return;
    void refreshUser();
  }, [hasExplicitInitial, refreshUser]);

  const login = useCallback(async (payload: LoginPayload): Promise<AuthUser> => {
    const response = await authService.login(payload);
    setStoredToken(response.access_token);
    setToken(response.access_token);
    setUser(response.user);
    setStatus('authenticated');
    setSessionNotice(null);
    return response.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    if (getStoredToken()) {
      await authService.logout();
    }
    clearSession();
  }, [clearSession]);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const value = useMemo(
    () => ({
      user,
      token,
      status,
      isAuthenticated: status === 'authenticated' && user !== null,
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshUser,
    }),
    [user, token, status, sessionNotice, clearSessionNotice, login, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
