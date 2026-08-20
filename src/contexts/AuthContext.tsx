import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, setTokens, clearTokens, getAccessToken } from '@/lib/api';
import { resetSocket } from '@/lib/socket';
import { AppRole, Profile } from '@/types';

interface AuthUser {
  id: string;
  email: string;
  email_verified: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  profile: Profile | null;
  role: AppRole | null;
  isLoading: boolean;
  signUp: (email: string, password: string, fullName: string, role: AppRole) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  updateProfile: (updates: Partial<Profile>) => Promise<{ error: Error | null }>;
  refreshMe: () => Promise<void>;
  completeVerification: (accessToken: string, refreshToken: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    return {
      user: null,
      profile: null,
      role: null,
      isLoading: true,
      signUp: async () => ({ error: new Error('AuthProvider not ready') }),
      signIn: async () => ({ error: new Error('AuthProvider not ready') }),
      signOut: async () => {},
      updateProfile: async () => ({ error: new Error('AuthProvider not ready') }),
      refreshMe: async () => {},
      completeVerification: async () => {},
    } as AuthContextType;
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadMe = useCallback(async () => {
    try {
      const me = await api.auth.me();
      setUser({ id: me.id, email: me.email, email_verified: me.email_verified });
      setProfile({
        id: me.id,
        full_name: me.full_name,
        avatar_url: me.avatar_url,
        organization_name: me.organization_name,
        organization_type: me.organization_type,
        bio: me.bio,
        website: me.website,
        created_at: '',
        updated_at: '',
      } as Profile);
      setRole((me.roles?.[0] as AppRole) ?? null);
    } catch (err) {
      // Token invalid/expired and refresh failed — treat as logged out
      clearTokens();
      setUser(null);
      setProfile(null);
      setRole(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (getAccessToken()) {
        await loadMe();
      }
      setIsLoading(false);
    })();
  }, [loadMe]);

  const signUp = async (email: string, password: string, fullName: string, selectedRole: AppRole) => {
    try {
      // Registration no longer returns tokens directly — the account is gated behind
      // OTP email verification. Auth.tsx handles showing the verification screen;
      // this just creates the account.
      await api.auth.register(email, password, fullName, selectedRole);
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const signIn = async (email: string, password: string) => {
    try {
      const result = await api.auth.login(email, password);
      setTokens(result.accessToken, result.refreshToken);
      await loadMe();
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const signOut = async () => {
    try {
      await api.auth.logout();
    } catch {
      // ignore — we clear local state regardless
    }
    clearTokens();
    resetSocket();
    setUser(null);
    setProfile(null);
    setRole(null);
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    try {
      const updated = await api.profiles.updateMe(updates);
      setProfile((prev) => (prev ? { ...prev, ...updated } : updated));
      return { error: null };
    } catch (err) {
      return { error: err as Error };
    }
  };

  const completeVerification = async (accessToken: string, refreshToken: string) => {
    setTokens(accessToken, refreshToken);
    await loadMe();
  };

  return (
    <AuthContext.Provider
      value={{ user, profile, role, isLoading, signUp, signIn, signOut, updateProfile, refreshMe: loadMe, completeVerification }}
    >
      {children}
    </AuthContext.Provider>
  );
};
