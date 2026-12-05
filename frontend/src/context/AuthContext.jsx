/**
 * AuthContext.jsx — Global auth state.
 * Changes: login() now accepts full user object from verifyOTP response.
 * logout() clears localStorage and redirects to /login equivalent (activePage reset).
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { getCurrentUser, logout as clearStorage } from '../api/services';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('vanshavad_token');
      if (!token) { setLoading(false); return; }
      try {
        const userData = await getCurrentUser();
        setUser(userData);
      } catch {
        localStorage.removeItem('vanshavad_token');
        localStorage.removeItem('vanshavad_user');
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    checkAuth();
  }, []);

  const login = (userData) => setUser(userData);

  const logout = () => {
    setUser(null);
    clearStorage();
  };

  return (
    <AuthContext.Provider value={{ user, isLoggedIn: !!user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};