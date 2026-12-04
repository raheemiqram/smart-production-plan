"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "./DataTable";
import { ItemStatusModal, kpi, scheduleLabel, StatusPill } from "./domain";
import { Gantt, type GanttItem } from "./Gantt";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { Badge, Button, Card, CardHeader, ErrorState, FormError, LoadingState, Modal, SelectField, TextAreaField } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate, fmtDateTime, hours, kpiValue, label, num, statusLabel } from "@/lib/format";
import type { Run, ScheduleDetail, ScheduleItem } from "@/lib/types";

export const runRef = (id: string) => `RUN-${id.slice(0, 8).toUpperCase()}`;
export function runResult(r: Pick<Run, "status" | "outcome">) {
  if (r.status === "succeeded") return `Completed — ${label(r.outcome || "unknown")}`;
  return statusLabel(r.status);
}

export function conflictMessage(e: unknown) {
  if (e instanceof ApiError && e.status === 409) return `${e.message}. The latest version has been loaded; review it and try again.`;
  return errorMessage(e);
}

export function useSchedule(id: string | undefined) {
  return useQuery({ queryKey: ["schedule", id], queryFn: () => api.get<ScheduleDetail>(`/schedules/${id}`), enabled: !!id });
}

export function ScheduleSummaryCards({ s, run }: { s: ScheduleDetail; run?: Run }) {
  const k = s.kpis.summary;
  return (
    <div className="schedule-summary">
      <Card><span><Icon name="check" /></span><div><small>Run status</small><b>{run ? runResult(run) : "—"}</b></div></Card>
      <Card><span><Icon name="calendar" /></span><div><small>Schedule version</small><b>{scheduleLabel(s)}</b></div></Card>
      <Card><span><Icon name="clock" /></span><div><small>Expected makespan</small><b>{hours(kpi(k, "makespan"))}</b></div></Card>
      <Card><span><Icon name="alert" /></span><div><small>Late orders</small><b>{num(kpi(k, "late_orders"))} of {s.kpis.orders?.length ?? 0}</b></div></Card>
    </div>
  );
}

/** Full schedule workspace: KPIs, Gantt by machine, export, submit-for-approval. */
export function ScheduleView({ id, title = "Generated schedule timeline" }: { id: string; title?: string }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSchedule(id);
  const run = useQuery({ queryKey: ["runs", q.data?.run_id], queryFn: () => api.get<Run>(`/runs/${q.data!.run_id}`), enabled: !!q.data?.run_id && can("runs:read") });
  const [order, setOrder] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState<ScheduleItem | null>(null);

  if (q.isLoading) return <LoadingState label="Loading schedule…" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const orders = [...new Set(s.items.map((i) => i.order_code))].sort();
  const valid = run.data ? run.data.outcome === "optimal" || run.data.outcome === "feasible" : s.items.length > 0;
  const canSubmit = s.status === "generated" && can("schedules:submit") && s.items.length > 0;
  const canUpdateItems = s.status === "published" && (can("execution:update") || can("schedules:submit"));

  return (
    <>
      <ScheduleSummaryCards s={s} run={run.data} />
      <Card className="gantt-card">
        <CardHeader title={title}
          sub={`${scheduleLabel(s)} · ${fmtDate(s.horizon_start)} – ${fmtDate(s.horizon_end)} · ${s.items.length} operations`}
          action={<div className="gantt-actions">
            <StatusPill status={s.status} />
            {valid && <Badge tone="success">Valid result</Badge>}
            <SelectField srLabel label="Highlight order" value={order} onChange={(e) => setOrder(e.target.value)} options={orders} placeholder="All orders" />
            <Button variant="ghost" icon="download" onClick={() => api.download(`/schedules/${s.id}/export.csv`, `${s.name.replace(/\s+/g, "_")}_v${s.version}.csv`).catch((e) => toast.error(errorMessage(e)))}>Export</Button>
          </div>} />
        {s.items.length
          ? <Gantt items={s.items as GanttItem[]} start={s.horizon_start} end={s.horizon_end} highlight={order || undefined}
            onItemClick={canUpdateItems ? (i) => setEditing(s.items.find((x) => x.id === i.id) || null) : undefined} />
          : <div className="p-5"><ErrorState error={new Error("This run produced no scheduled operations. Check the validation report.")} /></div>}
        <div className="gantt-footer">
          {s.status === "generated" ? <>
            <div><div className="card-title">Ready for planner review</div><div className="card-sub">Only this exact version will be submitted. The current published schedule remains unchanged.</div></div>
            {canSubmit && <Button icon="check" onClick={() => setSubmitting(true)}>Submit for Approval</Button>}
          </> : <>
            <div><div className="card-title">{statusLabel(s.status)}</div><div className="card-sub">
              {s.status === "pending_approval" ? `Submitted ${fmtDateTime(s.submitted_at)} · awaiting a production manager decision.`
                : s.status === "published" ? `Published ${fmtDateTime(s.published_at)} · this is the live production plan.`
                  : s.status === "rejected" ? "Rejected by the production manager. Revise the data and generate a new version." : `Last decision ${fmtDateTime(s.decided_at)}`}
            </div></div>
            {s.status !== "published" && <Link className="text-link" href="/approvals">View approvals →</Link>}
          </>}
        </div>
      </Card>
      <div className="dashboard-grid">
        <Card className="span-7">
          <CardHeader title="Schedule KPIs" sub="Projected from the optimisation result" />
          <DataTable rows={s.kpis.summary || []} rowKey={(k) => k.key} minWidth={420}
            columns={[
              { key: "l", header: "Indicator", render: (k) => <b>{k.label}</b> },
              { key: "v", header: "Value", render: (k) => kpiValue(k.value, k.unit) },
              { key: "b", header: "Basis", render: (k) => label(k.basis || "projected") },
            ]} />
        </Card>
        <Card className="span-5">
          <CardHeader title="Approval history" sub="Every decision on this version" />
          {s.approvals.length ? s.approvals.map((a) => (
            <div className="activity" key={a.id}>
              <span><Icon name={a.action === "reject" ? "close" : a.action === "submit" ? "send" : "check"} /></span>
              <div><b>{label(a.action)} · {a.actor_name}</b><small>{fmtDateTime(a.created_at)}{a.reason ? ` · “${a.reason}”` : ""}</small></div>
            </div>
          )) : <p className="card-sub">No decisions recorded yet.</p>}
        </Card>
      </div>
      {submitting && <SubmitModal s={s} onClose={() => setSubmitting(false)} onDone={async () => {
        await Promise.all([["schedule"], ["schedules"], ["dashboard"]].map((k) => qc.invalidateQueries({ queryKey: k })));
        toast.success(`${scheduleLabel(s)} submitted to the production manager for approval.`);
      }} onConflict={() => q.refetch()} />}
      {editing && <ItemStatusModal item={editing} onClose={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["schedule", id] }); }} />}
    </>
  );
}

function SubmitModal({ s, onClose, onDone, onConflict }: { s: ScheduleDetail; onClose: () => void; onDone: () => Promise<void>; onConflict: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.post(`/schedules/${s.id}/submit`, { lock_version: s.lock_version, reason: reason.trim() || null });
      await onDone(); onClose();
    } catch (e) {
      setError(conflictMessage(e));
      if (e instanceof ApiError && e.status === 409) onConflict();
    } finally { setBusy(false); }
  };
  return (
    <Modal title="Submit schedule for approval?" sub={`${scheduleLabel(s)} will be sent to production managers. It cannot be edited after submission.`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon="send" loading={busy} onClick={submit}>Submit for Approval</Button></>}>
      <div className="confirmation-box mb-4"><Icon name="calendar" /><div><b>{scheduleLabel(s)}</b><span>{s.items.length} operations · {fmtDate(s.horizon_start)} – {fmtDate(s.horizon_end)}</span></div></div>
      <TextAreaField label="Planner comments (optional)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain trade-offs or constraints the manager should know about…" />
      <FormError message={error} />
    </Modal>
  );
}
