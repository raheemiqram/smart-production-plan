"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { api, request, tokens } from "./api";
import { setDisplayTimeZone } from "./format";
import type { Me, TokenPair } from "./types";

interface AuthCtx {
  me: Me | undefined;
  hasToken: boolean;
  loading: boolean;
  error: unknown;
  can: (perm: string) => boolean;
  login: (email: string, password: string) => Promise<Me>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

const subscribe = (cb: () => void) => {
  window.addEventListener("dp:tokens", cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener("dp:tokens", cb); window.removeEventListener("storage", cb); };
};

/** Token presence as external store; `null` during SSR/hydration so guards can wait. */
export function useHasToken(): boolean | null {
  return useSyncExternalStore(subscribe, () => !!tokens.access || !!tokens.refresh, () => null);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const router = useRouter();
  const hasToken = useHasToken();
  const meQuery = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me"), enabled: !!hasToken, staleTime: 60_000, retry: false });
  const me = meQuery.data;

  // Set synchronously so the very first authenticated render already formats in the company zone (idempotent).
  setDisplayTimeZone(me?.organization?.timezone);

  const login = useCallback(async (email: string, password: string) => {
    const pair = await request<TokenPair>("/auth/login", { method: "POST", body: { email, password }, auth: false });
    tokens.set(pair);
    qc.clear();
    const profile = await api.get<Me>("/auth/me");
    qc.setQueryData(["me"], profile);
    return profile;
  }, [qc]);

  const logout = useCallback(async () => {
    try { await api.post("/auth/logout"); } catch { /* stateless JWT; ignore */ }
    tokens.clear();
    qc.clear();
    router.replace("/login");
  }, [qc, router]);

  const value = useMemo<AuthCtx>(() => ({
    me, hasToken: !!hasToken, loading: hasToken === null || (!!hasToken && meQuery.isLoading), error: meQuery.error,
    can: (perm) => !!me?.permissions.includes(perm), login, logout,
  }), [me, hasToken, meQuery.isLoading, meQuery.error, login, logout]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

/** For pages inside the authenticated shell where `me` is guaranteed. */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error("useMe used before profile loaded");
  return me;
}
