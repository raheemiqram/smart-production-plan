"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import type { Page } from "./types";

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

type Params = Record<string, string | number | boolean | null | undefined>;

/** Server-paginated list with search; returns query + paging state. */
export function usePagedList<T>(key: string, path: string, params: Params = {}, limit = 10, enabled = true) {
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const paramsKey = JSON.stringify(params);
  // Reset to the first page whenever filters change.
  const [lastKey, setLastKey] = useState(paramsKey + dq);
  if (lastKey !== paramsKey + dq) { setLastKey(paramsKey + dq); setOffset(0); }
  const query = useQuery({
    queryKey: [key, "page", params, dq, offset, limit],
    queryFn: () => api.get<Page<T>>(path, { ...params, q: dq || undefined, limit, offset }),
    placeholderData: keepPreviousData,
    enabled,
  });
  return {
    query, q, setQ, offset, setOffset,
    pagination: query.data ? { total: query.data.total, limit, offset, onChange: setOffset } : undefined,
  };
}

/** Full list (up to 500) for lookups such as product or machine pickers. */
export function useAll<T>(key: string, path: string, params: Params = {}, enabled = true) {
  return useQuery({
    queryKey: [key, "all", params],
    queryFn: async () => (await api.get<Page<T>>(path, { ...params, limit: 500 })).items,
    enabled,
    staleTime: 30_000,
  });
}

/** Mutation that invalidates the given query-key prefixes on success. */
export function useApiMutation<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}

export function byId<T extends { id: string }>(items?: T[]) {
  const m = new Map<string, T>();
  items?.forEach((i) => m.set(i.id, i));
  return m;
}

const subscribeUrl = (cb: () => void) => { window.addEventListener("popstate", cb); return () => window.removeEventListener("popstate", cb); };
/** Reads a query-string parameter without useSearchParams (keeps pages statically renderable). */
export function useUrlParam(name: string): string | null {
  const search = useSyncExternalStore(subscribeUrl, () => window.location.search, () => "");
  return new URLSearchParams(search).get(name);
}

/** Stable "now" captured on mount (keeps render pure). */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
