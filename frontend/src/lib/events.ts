"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { API_BASE, tokens } from "./api";

// SSE event -> query-key prefixes to refresh.
const INVALIDATE: Record<string, string[][]> = {
  "run.updated": [["runs"], ["dashboard"], ["scenarios"], ["schedules"]],
  "schedule.updated": [["schedules"], ["schedule"], ["published"], ["dashboard"], ["reports"], ["approvals-count"]],
  "schedule.item": [["published"], ["schedule"], ["dashboard"], ["reports"]],
  "exception.updated": [["exceptions"], ["dashboard"]],
  notification: [["notifications"], ["unread"]],
};

/** Subscribes to /events/stream and keeps cached queries fresh. Reconnects with fresh tokens. */
export function useLiveEvents(enabled: boolean, onNotification?: (data: { title?: string; message?: string }) => void) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      const token = tokens.access;
      if (!token || closed) return;
      es = new EventSource(`${API_BASE}/events/stream?access_token=${encodeURIComponent(token)}`);
      es.onopen = () => { attempts = 0; };
      Object.entries(INVALIDATE).forEach(([event, keys]) => {
        es!.addEventListener(event, (e) => {
          keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
          if (event === "notification" && onNotification) {
            try { onNotification(JSON.parse((e as MessageEvent).data)); } catch { /* ignore */ }
          }
        });
      });
      es.onerror = () => {
        if (es?.readyState === EventSource.CLOSED) {
          // Usually an expired token: the /auth/me query refreshes tokens, then reconnect.
          es.close();
          attempts += 1;
          qc.invalidateQueries({ queryKey: ["me"] });
          retry = setTimeout(connect, Math.min(30_000, 2000 * attempts));
        }
      };
    };
    connect();
    const onTokens = () => { es?.close(); clearTimeout(retry); connect(); };
    window.addEventListener("dp:tokens", onTokens);
    return () => { closed = true; es?.close(); clearTimeout(retry); window.removeEventListener("dp:tokens", onTokens); };
  }, [enabled, qc, onNotification]);
}
