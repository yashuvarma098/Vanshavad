/**
 * AuthContext.jsx — Global authentication state.
 * - Verifies stored JWT via GET /api/auth/me on mount
 * - Exposes refreshUser() so profile/password updates sync immediately
 * - Listens to 'vanshavad:auth-expired' events from axios interceptor
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getCurrentUser, getStoredUser, logout as clearStorage } from '../api/services';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('vanshavad_token');
    if (!token) {
      setUser(null);
      return null;
    }
    try {
      const userData = await getCurrentUser();
      setUser(userData);
      return userData;
    } catch (error) {
      if (error.response?.status === 401) {
        clearStorage();
        setUser(null);
        return null;
      }

      const cachedUser = getStoredUser();
      setUser(cachedUser);
      return cachedUser;
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => {
      clearStorage();
      setUser(null);
    };
    window.addEventListener('vanshavad:auth-expired', onExpired);
    return () => window.removeEventListener('vanshavad:auth-expired', onExpired);
  }, []);

  const login = (userData) => setUser(userData);

  const logout = () => {
    setUser(null);
    clearStorage();
  };

  return (
    <AuthContext.Provider value={{ user, isLoggedIn: !!user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};