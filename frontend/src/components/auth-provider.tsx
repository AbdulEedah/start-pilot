"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { apiClient } from "@/lib/api-client";
import { authApi, type User } from "@/lib/api/auth";
import { profilesApi } from "@/lib/api/profiles";
import { getStoredSector, setStoredSector, normalizeSectorId } from "@/lib/sector-utils";

interface AuthContextType {
  isOnline: boolean;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sector: string;
  changeSector: (newSector: string) => void;
  /** Resolves with the signed-in user so callers can route by role. */
  login: (email: string, password: string) => Promise<User>;
  register: (email: string, password: string, name: string, phone?: string, session_id?: string) => Promise<boolean>;
  logout: () => Promise<void>;
  updateUser: (updates: Partial<User>) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [sector, setSectorState] = useState<string>("technology");

  // Fetch current user on mount if tokens exist
  useEffect(() => {
    const initialSector = getStoredSector();
    setSectorState(initialSector);

    if (apiClient.isAuthenticated()) {
      authApi
        .getMe()
        .then((userData) => {
          setUser(userData);
          setIsAuthenticated(true);
          // Sync founder's database sector to avoid any client mix-up
          if (userData.sector) {
            const norm = normalizeSectorId(userData.sector);
            setStoredSector(norm);
            setSectorState(norm);
          } else {
            profilesApi.getProfile().then((prof) => {
              if (prof && prof.sector) {
                const norm = normalizeSectorId(prof.sector);
                setStoredSector(norm);
                setSectorState(norm);
              }
            }).catch(() => {});
          }
        })
        .catch(() => {
          // Token invalid/expired – clear it
          apiClient.clearTokens();
          setUser(null);
          setIsAuthenticated(false);
        })
        .finally(() => {
          setIsLoading(false);
        });
    } else {
      setIsLoading(false);
    }

    const handleSectorChange = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        setSectorState(customEvent.detail);
      }
    };

    const handleUnauthorized = () => {
      apiClient.clearTokens();
      setUser(null);
      setIsAuthenticated(false);
      setIsLoading(false);
    };

    window.addEventListener("startpilot_sector_changed", handleSectorChange);
    window.addEventListener("startpilot_auth_unauthorized", handleUnauthorized);
    return () => {
      window.removeEventListener(
        "startpilot_sector_changed",
        handleSectorChange,
      );
      window.removeEventListener(
        "startpilot_auth_unauthorized",
        handleUnauthorized,
      );
    };
  }, []);

  const changeSector = (newSector: string) => {
    setStoredSector(newSector);
    setSectorState(newSector);
  };

  const login = useCallback(
    async (email: string, password: string): Promise<User> => {
      try {
        const response = await authApi.login({ email, password });
        apiClient.setTokens({
          access: response.access,
          refresh: response.refresh,
        });
        setUser(response.user);
        setIsAuthenticated(true);
        setIsLoading(false);
        if (response.user.sector) {
          const norm = normalizeSectorId(response.user.sector);
          setStoredSector(norm);
          setSectorState(norm);
        } else {
          try {
            const prof = await profilesApi.getProfile();
            if (prof && prof.sector) {
              const norm = normalizeSectorId(prof.sector);
              setStoredSector(norm);
              setSectorState(norm);
            }
          } catch (_) {}
        }
        return response.user;
      } catch (error: any) {
        const detail =
          error?.data?.detail ||
          error?.data?.non_field_errors?.[0] ||
          "Invalid email or password.";
        const err = new Error(detail);
        (err as any).data = error?.data;
        throw err;
      }
    },
    [],
  );

  const register = useCallback(
    async (
      email: string,
      password: string,
      name: string,
      phone?: string,
      session_id?: string
    ): Promise<boolean> => {
      try {
        const response = await authApi.register({
          email,
          full_name: name,
          phone: phone || "",
          session_id: session_id || undefined,
          password,
          password_confirm: password,
        });
        // Backend now returns tokens on registration (auto-login)
        apiClient.setTokens({
          access: response.access,
          refresh: response.refresh,
        });
        setUser(response.user);
        setIsAuthenticated(true);
        setIsLoading(false);
        if (response.user.sector) {
          const norm = normalizeSectorId(response.user.sector);
          setStoredSector(norm);
          setSectorState(norm);
        } else {
          try {
            const prof = await profilesApi.getProfile();
            if (prof && prof.sector) {
              const norm = normalizeSectorId(prof.sector);
              setStoredSector(norm);
              setSectorState(norm);
            }
          } catch (_) {}
        }
        return true;
      } catch (error: any) {
        const firstError =
          error?.data?.detail ||
          error?.data?.non_field_errors?.[0] ||
          (typeof error?.data === "object"
            ? Object.values(error.data).flat().join(", ")
            : null) ||
          error?.message;
        const err = new Error(firstError || "Registration failed.");
        (err as any).data = error?.data;
        throw err;
      }
    },
    [],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      const refreshToken =
        apiClient.getRefreshToken() ||
        (typeof window !== "undefined"
          ? localStorage.getItem("refresh_token")
          : null);
      if (refreshToken) {
        await authApi.logout(refreshToken);
      }
    } catch {
      // Even if the API call fails, clear local state
    } finally {
      apiClient.clearTokens();
      setUser(null);
      setIsAuthenticated(false);
      setIsLoading(false);
    }
  }, []);

  const updateUser = useCallback(
    async (updates: Partial<User>): Promise<void> => {
      setUser((prev) => (prev ? { ...prev, ...updates } : null));
    },
    [],
  );

  const value: AuthContextType = {
    isOnline,
    user,
    isAuthenticated,
    isLoading,
    sector,
    changeSector,
    login,
    register,
    logout,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
