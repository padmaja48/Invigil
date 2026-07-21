'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, AuthUser } from '@/lib/api';

const STORAGE_KEY = 'invigil_auth';
const REFRESHED_EVENT = 'invigil_auth_refreshed';

type AuthState = {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginOtp: (email: string, code: string) => Promise<void>;
  loginGoogle: (data: { credential?: string; email?: string; name?: string; googleId?: string }) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    function loadStoredAuth() {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        try {
          const { user, accessToken } = JSON.parse(raw);
          setUser(user);
          setToken(accessToken);
          return;
        } catch {
          localStorage.removeItem(STORAGE_KEY);
        }
      }
      setUser(null);
      setToken(null);
    }

    loadStoredAuth();
    setLoading(false);

    function handleRefresh(event: Event) {
      const detail = (event as CustomEvent<{ accessToken: string; user: AuthUser }>).detail;
      if (detail?.accessToken && detail?.user) {
        setToken(detail.accessToken);
        setUser(detail.user);
        return;
      }
      loadStoredAuth();
    }

    window.addEventListener(REFRESHED_EVENT, handleRefresh);
    return () => window.removeEventListener(REFRESHED_EVENT, handleRefresh);
  }, []);

  const persist = useCallback((accessToken: string, refreshToken: string, u: AuthUser) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessToken, refreshToken, user: u }));
    setToken(accessToken);
    setUser(u);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    persist(res.accessToken, res.refreshToken, res.user);
  }, [persist]);

  const loginOtp = useCallback(async (email: string, code: string) => {
    const res = await api.verifyOtp(email, code);
    persist(res.accessToken, res.refreshToken, res.user);
  }, [persist]);

  const loginGoogle = useCallback(async (data: { credential?: string; email?: string; name?: string; googleId?: string }) => {
    const res = await api.loginGoogle(data);
    persist(res.accessToken, res.refreshToken, res.user);
  }, [persist]);

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setUser(null);
    setToken(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, loginOtp, loginGoogle, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

import { dashboardPath as navDashboardPath } from '@/lib/navigation';

export function dashboardPath(role: string) {
  return navDashboardPath(role);
}
