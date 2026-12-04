"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

type ToastKind = "success" | "error" | "info";
interface ToastItem { id: number; kind: ToastKind; title: string; message?: string }
interface ToastApi { success: (message: string, title?: string) => void; error: (message: string, title?: string) => void; info: (message: string, title?: string) => void }

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback((kind: ToastKind, message: string, title?: string) => {
    const id = Date.now() + Math.random();
    const fallback = kind === "error" ? "Action failed" : kind === "info" ? "Update" : "Action completed";
    setItems((all) => [...all.slice(-2), { id, kind, title: title || fallback, message }]);
    setTimeout(() => dismiss(id), kind === "error" ? 7000 : 4500);
  }, [dismiss]);
  const api = useMemo<ToastApi>(() => ({
    success: (m, t) => push("success", m, t), error: (m, t) => push("error", m, t), info: (m, t) => push("info", m, t),
  }), [push]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
            <span><Icon name={t.kind === "error" ? "alert" : t.kind === "info" ? "bell" : "check"} /></span>
            <div><b>{t.title}</b>{t.message && <small>{t.message}</small>}</div>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss notification"><Icon name="close" /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast outside ToastProvider");
  return ctx;
}
