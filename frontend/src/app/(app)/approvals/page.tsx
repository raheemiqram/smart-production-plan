"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/DataTable";
import { kpi, scheduleLabel, StatusPill } from "@/components/domain";
import { MiniTimeline } from "@/components/Gantt";
import { Icon } from "@/components/Icon";
import { conflictMessage, runResult, useSchedule } from "@/components/ScheduleView";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, FormError, LoadingState, Modal, PageHeader, SelectField, Tabs, TextAreaField } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime, hours, kpiValue, num, pct, relTime } from "@/lib/format";
import { usePagedList, useUrlParam } from "@/lib/hooks";
import type { Comparison, Run, ScheduleDetail, ScheduleSummary } from "@/lib/types";

type Decision = "approve" | "reject" | "publish";

function DecisionModal({ s, kind, onClose, onDone }: { s: ScheduleDetail; kind: Decision; onClose: () => void; onDone: (msg: string) => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compare = useQuery({ queryKey: ["schedules", s.id, "compare"], queryFn: () => api.get<Comparison>(`/schedules/${s.id}/compare`), enabled: kind !== "reject" });
  const submit = async () => {
    if (kind === "reject" && reason.trim().length < 3) { setError("A written reason is required so the planner can revise the proposal."); return; }
    setBusy(true); setError(null);
    try {
      const body = { lock_version: s.lock_version, reason: reason.trim() || null };
      if (kind === "approve") await api.post(`/schedules/${s.id}/approve`, body, { publish: true });
      else if (kind === "publish") await api.post(`/schedules/${s.id}/publish`, body);
      else await api.post(`/schedules/${s.id}/reject`, { lock_version: s.lock_version, reason: reason.trim() });
      await Promise.all([["schedule"], ["schedules"], ["dashboard"], ["published"], ["approvals-count"], ["reports"]].map((k) => qc.invalidateQueries({ queryKey: k })));
      onDone(kind === "reject" ? "Schedule rejected. The planner has been notified." : `${scheduleLabel(s)} approved and published successfully.`);
      onClose();
    } catch (e) {
      setError(conflictMessage(e));
      if (e instanceof ApiError && e.status === 409) qc.invalidateQueries({ queryKey: ["schedule", s.id] });
    } finally { setBusy(false); }
  };
  const title = kind === "reject" ? "Reject schedule" : kind === "publish" ? "Publish approved schedule?" : "Approve and publish schedule?";
  const sub = kind === "reject" ? "A reason is required so the planner can revise the proposal."
    : `You are approving ${scheduleLabel(s)}. This exact version will become the published production schedule and supersede the current one.`;
  return (
    <Modal title={title} sub={sub} onClose={onClose} wide={kind !== "reject"}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>
        {kind === "reject" ? <Button variant="danger" loading={busy} onClick={submit}>Confirm Rejection</Button>
          : <Button icon="check" loading={busy} onClick={submit}>{kind === "publish" ? "Publish" : "Approve & Publish"}</Button>}</>}>
      {kind === "reject" ? (
        <TextAreaField label="Rejection reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain the constraints or changes required…" />
      ) : (
        <>
          <div className="confirmation-box"><Icon name="check" /><div><b>{scheduleLabel(s)}</b><span>Submitted {fmtDateTime(s.submitted_at)} · {s.items.length} operations · lock v{s.lock_version}</span></div></div>
          <div className="section-title mt-5 mb-2">Compared with the published schedule</div>
          {compare.isLoading ? <LoadingState rows={3} /> : compare.error ? <ErrorState error={compare.error} /> : (
            <DataTable rows={compare.data?.rows} rowKey={(r) => r.key} minWidth={560}
              columns={[
                { key: "l", header: "Indicator", render: (r) => <b>{r.label}</b> },
                { key: "b", header: "Published", render: (r) => r.baseline === null ? "—" : kpiValue(r.baseline, r.unit) },
                { key: "v", header: "This version", render: (r) => kpiValue(r.value, r.unit) },
                { key: "d", header: "Change", render: (r) => r.delta === null ? <Badge>New</Badge> : <Badge tone={r.improved === null ? "neutral" : r.improved ? "success" : "danger"}>{r.delta > 0 ? "+" : ""}{kpiValue(r.delta, r.unit)}</Badge> },
              ]} />
          )}
          <div className="mt-4"><TextAreaField label="Comment (optional)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ minHeight: 70 }} /></div>
        </>
      )}
      <FormError message={error} />
    </Modal>
  );
}

function Detail({ id, canDecide }: { id: string; canDecide: boolean }) {
  const toast = useToast();
  const { can } = useAuth();
  const q = useSchedule(id);
  const run = useQuery({ queryKey: ["runs", q.data?.run_id], queryFn: () => api.get<Run>(`/runs/${q.data!.run_id}`), enabled: !!q.data && can("runs:read") });
  const [modal, setModal] = useState<Decision | null>(null);
  if (q.isLoading) return <Card><LoadingState /></Card>;
  if (q.error || !q.data) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const s = q.data;
  const k = s.kpis.summary;
  const submit = [...s.approvals].reverse().find((a) => a.action === "submit");
  const rejection = [...s.approvals].reverse().find((a) => a.action === "reject");
  return (
    <Card className="approval-detail" data-testid="approval-detail">
      <CardHeader title={scheduleLabel(s)} sub={submit ? `Submitted by ${submit.actor_name} · ${fmtDateTime(submit.created_at)}` : `Created ${fmtDateTime(s.created_at)}`} action={<StatusPill status={s.status} />} />
      <div className="approval-kpis">
        <span><small>Result</small><b>{run.data ? runResult(run.data).replace("Completed — ", "") : "—"}</b></span>
        <span><small>Late orders</small><b>{num(kpi(k, "late_orders"))} / {s.kpis.orders?.length ?? 0}</b></span>
        <span><small>Utilisation</small><b>{pct(kpi(k, "utilisation"))}</b></span>
        <span><small>Makespan</small><b>{hours(kpi(k, "makespan"))}</b></span>
      </div>
      {s.items.length ? <MiniTimeline items={s.items} maxRows={4} /> : <EmptyState icon="calendar" title="No operations" />}
      {(submit?.reason || rejection) && (
        <div className="comments">
          <b>{rejection ? "Rejection reason" : "Planner comments"}</b>
          <p>{rejection ? rejection.reason : submit?.reason}</p>
        </div>
      )}
      {canDecide && s.status === "pending_approval" ? (
        <div className="approval-actions">
          <Button variant="danger" onClick={() => setModal("reject")}>Reject Schedule</Button>
          <Button icon="check" onClick={() => setModal("approve")}>Approve Version {s.version}</Button>
        </div>
      ) : canDecide && s.status === "approved" && can("schedules:publish") ? (
        <div className="approval-actions"><Button icon="check" onClick={() => setModal("publish")}>Publish Version {s.version}</Button></div>
      ) : (
        <div className="flex items-center justify-between gap-3 mt-4 flex-wrap">
          {!canDecide && <div className="permission-note" style={{ margin: 0 }}><Icon name="alert" /><span>Only Production Managers can approve or reject submitted schedules.</span></div>}
          {can("schedules:read") && <Link className="text-link" href={`/schedules/${s.id}`}>Open full schedule →</Link>}
        </div>
      )}
      {modal && <DecisionModal s={s} kind={modal} onClose={() => setModal(null)} onDone={(m) => toast.success(m)} />}
    </Card>
  );
}

export default function ApprovalsPage() {
  const { can } = useAuth();
  const canDecide = can("schedules:decide");
  const urlId = useUrlParam("id");
  const [tab, setTab] = useState<"pending" | "all">(canDecide ? "pending" : "all");
  const [status, setStatus] = useState("");
  const statusFilter = tab === "pending" ? "pending_approval" : status || undefined;
  const list = usePagedList<ScheduleSummary>("schedules", "/schedules", { status: statusFilter, include_scenarios: true }, 8);
  const [picked, setPicked] = useState<string | null>(null);
  const rows = list.query.data?.items || [];
  const selected = picked || urlId || rows[0]?.id;
  return (
    <>
      <PageHeader title={canDecide ? "Pending Schedule Approvals" : "Schedule Approvals"}
        subtitle={canDecide ? "Review submitted versions and publish approved production plans" : "Track schedules submitted for manager review"} />
      {canDecide && <Tabs tabs={[{ value: "pending", label: "Awaiting decision" }, { value: "all", label: "Approval history" }]} value={tab} onChange={(t) => { setTab(t); setPicked(null); }} />}
      <div className="approval-layout">
        <Card>
          <CardHeader title={tab === "pending" ? "Awaiting your decision" : "Approval history"} sub={`${list.query.data?.total ?? 0} schedules · newest first`}
            action={tab === "all" && <SelectField srLabel label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses"
              options={[{ value: "generated", label: "Candidate" }, { value: "pending_approval", label: "Pending approval" }, { value: "approved", label: "Approved" }, { value: "published", label: "Published" }, { value: "rejected", label: "Rejected" }, { value: "superseded", label: "Superseded" }]} />} />
          <DataTable rows={rows} rowKey={(r) => r.id} loading={list.query.isLoading} error={list.query.error} onRetry={() => list.query.refetch()} minWidth={520}
            pagination={list.pagination && { ...list.pagination, noun: "schedules" }}
            onRowClick={(r) => setPicked(r.id)} rowClassName={(r) => (r.id === selected ? "selected-row" : "")}
            empty={{ icon: "check", title: tab === "pending" ? "Nothing awaiting approval" : "No schedules yet", message: tab === "pending" ? "You're all caught up." : undefined }}
            columns={[
              { key: "s", header: "Schedule", render: (r) => <b>{r.name}{r.scenario_id && <Badge tone="purple" className="ml-2">Scenario</Badge>}</b> },
              { key: "v", header: "Version", render: (r) => `v${r.version}` },
              { key: "t", header: "Submitted", render: (r) => r.submitted_at ? relTime(r.submitted_at) : "—" },
              { key: "st", header: "Status", render: (r) => <StatusPill status={r.status} /> },
              { key: "a", header: "", render: (r) => <button className="text-link" onClick={() => setPicked(r.id)}>{canDecide && r.status === "pending_approval" ? "Review" : "View"}</button> },
            ]} />
        </Card>
        {selected ? <Detail key={selected} id={selected} canDecide={canDecide} /> : <Card><EmptyState icon="calendar" title="Select a schedule" message="Choose a schedule to see its details." /></Card>}
      </div>
    </>
  );
}
