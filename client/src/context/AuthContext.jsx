import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, reconnectAuthenticatedSocket, disconnectSocket } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [loading, setLoading] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [lockReason, setLockReason] = useState(null);
  const [activeLeave, setActiveLeave] = useState(null);

  useEffect(() => {
    async function loadUser() {
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const res = await api.getMe();
        if (res.success && res.user) {
          setUser(res.user);
          setIsLocked(!!res.is_locked);
          setLockReason(res.lock_reason || null);
          setActiveLeave(res.active_leave || null);
        } else {
          logout();
        }
      } catch (err) {
        console.error('Failed to restore user session:', err);
        logout();
      } finally {
        setLoading(false);
      }
    }
    loadUser();
  }, [token]);

  // The API layer emits this when a request returns 401 (expired or revoked session).
  useEffect(() => {
    const handleExpired = () => {
      disconnectSocket();
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);
    };
    window.addEventListener('auth-expired', handleExpired);
    return () => window.removeEventListener('auth-expired', handleExpired);
  }, []);

  const login = async (username, password) => {
    const res = await api.login(username, password);
    if (res.success && res.token) {
      localStorage.setItem('token', res.token);
      setToken(res.token);
      setUser(res.user);
      setLockStatus({ locked: false, reason: null, leave: null });
      reconnectAuthenticatedSocket();
      return res.user;
    }
    throw new Error(res.message || 'فشل تسجيل الدخول');
  };

  const logout = () => {
    const existingToken = localStorage.getItem('token');
    if (existingToken) {
      api.logout().catch(() => {});
    }
    disconnectSocket();
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    setIsLocked(false);
    setLockReason(null);
    setActiveLeave(null);
  };

  const setLockStatus = ({ locked, reason, leave }) => {
    setIsLocked(locked);
    if (reason !== undefined) setLockReason(reason);
    if (leave !== undefined) setActiveLeave(leave);
  };

  const refreshUser = async () => {
    try {
      const res = await api.getMe();
      if (res.success && res.user) {
        setUser(res.user);
        setIsLocked(!!res.is_locked);
        setLockReason(res.lock_reason || null);
        setActiveLeave(res.active_leave || null);
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      token, 
      loading, 
      login, 
      logout, 
      refreshUser,
      isLocked,
      lockReason,
      activeLeave,
      setLockStatus
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
