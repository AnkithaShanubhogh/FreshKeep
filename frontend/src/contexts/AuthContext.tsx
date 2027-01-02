import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { clearToken, getToken, setToken } from "../lib/session";
import type { RegisterInput, ShopProfile, User } from "../types";

interface AuthValue {
  user: User | null;
  shop: ShopProfile | null;
  booting: boolean;
  login: (username: string, password: string) => Promise<User>;
  register: (payload: RegisterInput) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      if (!getToken()) {
        setBooting(false);
        return;
      }
      try {
        const result = await api.me();
        if (!cancelled) {
          setUser(result.user);
          setShop(result.shop);
        }
      } catch {
        clearToken();
      } finally {
        if (!cancelled) setBooting(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      clearToken();
      setUser(null);
      setShop(null);
    };
    window.addEventListener("eg:session-expired", onExpired);
    return () => window.removeEventListener("eg:session-expired", onExpired);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const result = await api.login(username, password);
    setToken(result.access_token);
    setUser(result.user);
    setShop(result.shop);
    return result.user;
  }, []);

  const register = useCallback(async (payload: RegisterInput) => {
    const result = await api.register(payload);
    setToken(result.access_token);
    setUser(result.user);
    setShop(result.shop);
    return result.user;
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setShop(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const result = await api.me();
    setUser(result.user);
    setShop(result.shop);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, shop, booting, login, register, logout, refreshUser }),
    [user, shop, booting, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
