"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PaginationBar } from "@/components/DataTable";
import { AlertRow } from "@/components/rows";
import { useToast } from "@/components/Toast";
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Tabs } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { relTime } from "@/lib/format";
import { usePagedList } from "@/lib/hooks";
import type { NotificationRead } from "@/lib/types";

const toneOf = (n: NotificationRead): "danger" | "warning" | "info" =>
  /reject|fail|breakdown|exception|late|block/i.test(`${n.type} ${n.title}`) ? "danger" : /pending|maintenance|delay|risk/i.test(`${n.type} ${n.title}`) ? "warning" : "info";

/** Maps API links (which may point at backend resources) to frontend routes. */
function routeFor(link: string | null): string | null {
  if (!link) return null;
  const m = link.match(/schedules\/([0-9a-f-]{36})/);
  if (m) return `/approvals?id=${m[1]}`;
  if (/exception/.test(link)) return "/exceptions";
  if (/runs|optimisation/.test(link)) return "/schedule";
  if (link === "/m") return "/dashboard";
  if (/users/.test(link)) return "/users";
  return link.startsWith("/") && !link.startsWith("/api") ? link : null;
}

export default function NotificationsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const { query, pagination } = usePagedList<NotificationRead>("notifications", "/notifications", { unread_only: tab === "unread" || undefined }, 15);
  const [busy, setBusy] = useState(false);
  const mark = async (ids?: string[]) => {
    try {
      await api.post("/notifications/read", { ids: ids ?? null });
      await Promise.all([qc.invalidateQueries({ queryKey: ["notifications"] }), qc.invalidateQueries({ queryKey: ["unread"] })]);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const open = async (n: NotificationRead) => {
    if (!n.is_read) await mark([n.id]);
    const r = routeFor(n.link);
    if (r) router.push(r);
  };
  return (
    <>
      <PageHeader title="Notifications" subtitle="Planning updates, exceptions, and approval activity"
        actions={<Button variant="secondary" icon="check" loading={busy} onClick={async () => { setBusy(true); await mark(); setBusy(false); toast.success("All notifications marked as read."); }}>Mark All as Read</Button>} />
      <Tabs tabs={[{ value: "all", label: "All" }, { value: "unread", label: "Unread" }]} value={tab} onChange={setTab} />
      <Card>
        {query.isLoading ? <LoadingState rows={4} /> : query.error ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : !query.data?.items.length ? (
          <EmptyState icon="bell" title={tab === "unread" ? "No unread notifications" : "No notifications yet"} message="Updates about schedules, approvals and exceptions appear here in real time." />
        ) : (
          <div className="alert-list wide">
            {query.data.items.map((n) => (
              <AlertRow key={n.id} tone={toneOf(n)} title={n.title} meta={`${n.message} · ${relTime(n.created_at)}`} unread={!n.is_read}
                icon={toneOf(n) === "info" ? "spark" : "alert"}
                action={<button className="row-link" onClick={() => open(n)} aria-label={`Open ${n.title}`}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M5 12h14m-5-5 5 5-5 5" /></svg></button>} />
            ))}
          </div>
        )}
        {pagination && <PaginationBar {...pagination} noun="notifications" />}
      </Card>
    </>
  );
}
