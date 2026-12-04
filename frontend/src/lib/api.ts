import type { TokenPair } from "./types";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "/api/v1").replace(/\/$/, "");
const ACCESS = "dp.access";
const REFRESH = "dp.refresh";

export const tokens = {
  get access() { return typeof window === "undefined" ? null : localStorage.getItem(ACCESS); },
  get refresh() { return typeof window === "undefined" ? null : localStorage.getItem(REFRESH); },
  set(pair: TokenPair) {
    localStorage.setItem(ACCESS, pair.access_token);
    localStorage.setItem(REFRESH, pair.refresh_token);
    window.dispatchEvent(new Event("dp:tokens"));
  },
  clear() {
    localStorage.removeItem(ACCESS);
    localStorage.removeItem(REFRESH);
    window.dispatchEvent(new Event("dp:tokens"));
  },
};

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

/** Normalises both `{"error": {...}}` and FastAPI's `{"detail": ...}` shapes into one message. */
function toError(status: number, body: unknown): ApiError {
  const b = body as { error?: { message?: string; code?: string; details?: unknown }; detail?: unknown } | null;
  if (b?.error?.message) return new ApiError(b.error.message, status, b.error.code, b.error.details);
  if (typeof b?.detail === "string") return new ApiError(b.detail, status);
  if (Array.isArray(b?.detail)) {
    const msg = (b.detail as { loc?: (string | number)[]; msg?: string }[])
      .map((d) => `${(d.loc || []).filter((x) => x !== "body").join(".")}${d.loc?.length ? ": " : ""}${d.msg}`)
      .join("; ");
    return new ApiError(msg || "Validation failed", status, "validation_error", b.detail);
  }
  const fallback: Record<number, string> = { 403: "You do not have permission to do that.", 404: "Not found.", 500: "Server error. Please try again." };
  return new ApiError(fallback[status] || `Request failed (${status})`, status);
}

let refreshing: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const refresh = tokens.refresh;
  if (!refresh) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!res.ok) return false;
      tokens.set((await res.json()) as TokenPair);
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => { refreshing = null; }, 0);
    }
  })();
  return refreshing;
}

export function onAuthExpired() {
  tokens.clear();
  if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    // Hard navigation on purpose: clears all in-memory client state after the session ends.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/login?expired=1`);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;
export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  query?: Query;
  raw?: boolean; // return the Response (for downloads)
  auth?: boolean;
}

export function buildUrl(path: string, query?: Query) {
  const qs = new URLSearchParams();
  Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") qs.set(k, String(v)); });
  const s = qs.toString();
  return `${API_BASE}${path}${s ? `?${s}` : ""}`;
}

export async function request<T>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  const auth = opts.auth !== false;
  if (auth && tokens.access) headers.authorization = `Bearer ${tokens.access}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(opts.body); }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), { method: opts.method || (body ? "POST" : "GET"), headers, body });
  } catch {
    throw new ApiError("Cannot reach the DevPlanner server. Check your connection.", 0, "network");
  }
  if (res.status === 401 && auth) {
    if (!retried && (await refreshTokens())) return request<T>(path, opts, true);
    onAuthExpired();
    throw new ApiError("Your session has expired. Please sign in again.", 401, "unauthorized");
  }
  if (!res.ok) {
    let data: unknown = null;
    try { data = await res.json(); } catch { /* not json */ }
    throw toError(res.status, data);
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  const type = res.headers.get("content-type") || "";
  return (type.includes("json") ? res.json() : res.text()) as Promise<T>;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>(path, { query }),
  post: <T>(path: string, body?: unknown, query?: Query) => request<T>(path, { method: "POST", body: body ?? {}, query }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body }),
  del: (path: string) => request<void>(path, { method: "DELETE" }),
  upload: <T>(path: string, file: File, query?: Query) => {
    const form = new FormData();
    form.append("file", file);
    return request<T>(path, { method: "POST", form, query });
  },
  async download(path: string, filename: string, query?: Query) {
    const res = await request<Response>(path, { raw: true, query });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
