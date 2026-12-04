"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Donut, PerformanceBars, ScoreRing } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { ItemStatusModal, kpi, scheduleLabel, StatusPill, useItemStatus } from "@/components/domain";
import { MiniTimeline, type GanttItem } from "@/components/Gantt";
import { Icon } from "@/components/Icon";
import { ActivityRow, AlertRow, MaintenanceRow, TaskMini } from "@/components/rows";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Progress, StatCard } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { dayKey, fmtDateTime, fmtLongDay, fmtShortDate, fmtTime, label, num, pct, relTime, ROLE_LABEL, statusLabel, toneFor } from "@/lib/format";
import type { DashboardStats, DashItem, Page, ScheduleDetail, ScheduleSummary } from "@/lib/types";

const activityIcon = (action: string) =>
  action.includes("publish") || action.includes("approve") ? "check" : action.includes("import") ? "upload"
    : action.includes("maintenance") ? "wrench" : action.includes("run") ? "spark" : action.includes("user") ? "users" : "orders";

function Availability({ d }: { d: DashboardStats }) {
  const m = d.machine_availability;
  if (!m) return null;
  return (
    <Card className="span-4">
      <CardHeader title="Machine availability" sub={`${m.available} of ${m.total} resources available`} />
      <Donut center={m.total ? `${Math.round((m.available / m.total) * 100)}%` : "—"} sub="available"
        segments={[{ label: "Available", value: m.available, color: "teal" }, { label: "Maintenance", value: m.maintenance, color: "amber" }, { label: "Unavailable", value: m.unavailable, color: "red" }]} />
    </Card>
  );
}

function Alerts({ d, span = "span-5", title = "Alerts & exceptions" }: { d: DashboardStats; span?: string; title?: string }) {
  const total = d.open_exceptions.length + d.at_risk_orders.length;
  return (
    <Card className={span}>
      <CardHeader title={title} action={total ? <Badge tone="danger">{total} open</Badge> : <Badge tone="success">All clear</Badge>} />
      <div className="alert-list">
        {d.open_exceptions.map((e) => (
          <AlertRow key={e.id} tone={e.severity === "high" || e.severity === "critical" ? "danger" : "warning"} title={e.title}
            meta={`${label(e.type)} · ${e.reported_by_name} · ${relTime(e.created_at)}`} href="/exceptions" />
        ))}
        {d.at_risk_orders.slice(0, 4).map((code) => (
          <AlertRow key={code} tone="warning" title={`${code} is projected to finish late`} meta="Published schedule · delivery risk" href="/orders" />
        ))}
        {d.pending_approvals.length > 0 && d.role !== "manager" && (
          <AlertRow tone="info" title={`${d.pending_approvals.length} schedule(s) awaiting approval`} meta={`Latest: ${scheduleLabel(d.pending_approvals[0])}`} href="/approvals" />
        )}
        {total === 0 && d.pending_approvals.length === 0 && <EmptyState icon="check" title="No open alerts" message="No exceptions or late orders right now." />}
      </div>
    </Card>
  );
}

function Performance({ d, span }: { d: DashboardStats; span: string }) {
  return (
    <Card className={span}>
      <CardHeader title="Production performance" sub="Planned vs completed operations · last 7 days" />
      {d.performance.length ? <PerformanceBars data={d.performance} /> : <EmptyState icon="chart" title="No performance data yet" />}
    </Card>
  );
}

/** Items for the dashboard preview: the published schedule (so the first working day can be shown), else today's API preview. */
function usePreviewItems(d: DashboardStats): GanttItem[] {
  const published = useQuery({
    queryKey: ["published", "dashboard-preview"], enabled: !!d.published_schedule,
    queryFn: () => api.get<ScheduleDetail | null>("/schedules/published"),
  });
  return published.data?.items?.length ? published.data.items : d.schedule_preview;
}

/** Decisions this month, computed client-side when the API omits approved/rejected counters. */
function useDecisionCounts(c: DashboardStats["counters"]) {
  const q = useQuery({
    queryKey: ["schedules", "decisions-month"], enabled: c.approved_this_month === undefined,
    queryFn: () => api.get<Page<ScheduleSummary>>("/schedules", { limit: 200, include_scenarios: true }),
  });
  if (c.approved_this_month !== undefined) return { approved: c.approved_this_month, rejected: c.rejected_this_month ?? 0 };
  const month = dayKey(new Date()).slice(0, 7);
  const decided = (q.data?.items || []).filter((s) => s.decided_at && dayKey(s.decided_at).startsWith(month));
  return {
    approved: decided.filter((s) => ["approved", "published", "superseded"].includes(s.status)).length,
    rejected: decided.filter((s) => s.status === "rejected").length,
  };
}

export function PlannerDashboard({ d }: { d: DashboardStats }) {
  const router = useRouter();
  const preview = usePreviewItems(d);
  const c = d.counters;
  const m = d.machine_availability;
  const me = useMe();
  return (
    <>
      <PageHeader title="Production Overview" subtitle={`${fmtLongDay(new Date())} · ${me.organization?.name ?? ""}`}
        actions={<Button icon="spark" onClick={() => router.push("/schedule")}>Generate Schedule</Button>} />
      <div className="kpi-grid planner-kpis">
        <StatCard label="Active orders" value={c.active_orders} note={`+${c.new_orders_this_week} this week`} noteTone="success" icon="orders" />
        <StatCard label="Available machines" value={m ? `${m.available}/${m.total}` : "—"} note={m?.total ? `${Math.round((m.available / m.total) * 100)}% available` : undefined} noteTone="success" icon="machine" />
        <StatCard label="Scheduled operations" value={c.scheduled_operations ?? (d.published_schedule ? preview.length : 0)} note={`${c.operations_today ?? preview.filter((i) => dayKey(i.start_at) === dayKey(new Date())).length} today`} icon="calendar" tone="blue" />
        <StatCard label="Orders at risk" value={c.orders_at_risk} note={c.orders_at_risk ? "Needs review" : "On track"} noteTone={c.orders_at_risk ? "danger" : "success"} icon="alert" tone="red" />
        <StatCard label="Machine utilisation" value={pct(c.utilisation)} note={d.published_schedule ? "Published plan" : "No plan"} icon="chart" tone="purple" />
        <StatCard label="Pending approvals" value={c.pending_approvals} note="Awaiting manager" icon="clock" tone="amber" />
      </div>
      <div className="dashboard-grid">
        <Card className="span-8">
          <CardHeader title="Production schedule preview"
            sub={d.published_schedule ? `Published schedule · ${scheduleLabel(d.published_schedule)}` : "No published schedule yet"}
            action={<Link className="text-link" href="/schedule">Open workspace →</Link>} />
          {preview.length ? <MiniTimeline items={preview} />
            : <EmptyState icon="calendar" title={d.published_schedule ? "Nothing scheduled today" : "No published schedule"}
              message={d.published_schedule ? "Operations for today will appear here." : "Generate a schedule and submit it for approval."} />}
        </Card>
        <Availability d={d} />
        <Performance d={d} span="span-7" />
        <Alerts d={d} />
        <Card className="span-4">
          <CardHeader title="Upcoming maintenance" />
          {d.upcoming_maintenance.length ? d.upcoming_maintenance.map((w) => (
            <MaintenanceRow key={w.id} title={`${w.machine_code} · ${w.notes || label(w.kind)}`} meta={`${fmtDateTime(w.start_at)} – ${fmtTime(w.end_at)}`}
              badge={w.active ? "Active" : label(w.kind)} tone={w.active ? "danger" : "warning"} />
          )) : <EmptyState icon="wrench" title="No maintenance planned" />}
        </Card>
        <Card className="span-4">
          <CardHeader title="Recent planning activity" />
          {d.recent_activity.length ? d.recent_activity.slice(0, 4).map((a) => (
            <ActivityRow key={a.id} icon={activityIcon(a.action)} title={a.summary || label(a.action)} meta={`${a.actor} · ${relTime(a.created_at)}`} />
          )) : <EmptyState icon="audit" title="No recent activity" />}
        </Card>
        <Card className="span-4 quick-card">
          <CardHeader title="Quick actions" />
          <div className="quick-grid">
            <button onClick={() => router.push("/orders?new=1")}><Icon name="plus" /><span>Add order</span></button>
            <button onClick={() => router.push("/import")}><Icon name="upload" /><span>Import data</span></button>
            <button onClick={() => router.push("/scenarios")}><Icon name="flask" /><span>New scenario</span></button>
            <button onClick={() => router.push("/reports")}><Icon name="chart" /><span>View reports</span></button>
          </div>
        </Card>
      </div>
    </>
  );
}

export function ManagerDashboard({ d }: { d: DashboardStats }) {
  const router = useRouter();
  const c = d.counters;
  const pk = d.published_schedule?.kpis;
  const decisions = useDecisionCounts(c);
  return (
    <>
      <PageHeader title="Manager Decision Centre" subtitle="Approval, risk, and production performance overview"
        actions={<Button icon="check" onClick={() => router.push("/approvals")}>{c.pending_approvals ? `Review ${c.pending_approvals} Approval${c.pending_approvals > 1 ? "s" : ""}` : "Open Approvals"}</Button>} />
      <div className="kpi-grid manager-kpis">
        <StatCard label="Pending approvals" value={c.pending_approvals} note={c.pending_approvals ? "Needs review" : "Up to date"} noteTone={c.pending_approvals ? "warning" : "success"} icon="clock" tone="amber" />
        <StatCard label="Approved schedules" value={decisions.approved} note="This month" noteTone="success" icon="check" />
        <StatCard label="Rejected schedules" value={decisions.rejected} note="This month" icon="close" tone="red" />
        <StatCard label="Orders at risk" value={c.orders_at_risk} note={c.orders_at_risk ? "Needs review" : "On track"} noteTone={c.orders_at_risk ? "danger" : "success"} icon="alert" tone="red" />
      </div>
      <div className="dashboard-grid">
        <Card className="span-8">
          <CardHeader title="Schedules awaiting your decision" sub="Review exact versions before publishing" action={<Link className="text-link" href="/approvals">View all →</Link>} />
          <DataTable rows={d.pending_approvals} rowKey={(s) => s.id} minWidth={520}
            empty={{ icon: "check", title: "Nothing to review", message: "New submissions from planners will appear here." }}
            columns={[
              { key: "s", header: "Schedule", render: (s) => <b>{s.name}</b> },
              { key: "v", header: "Version", render: (s) => `v${s.version}` },
              { key: "t", header: "Submitted", render: (s) => relTime(s.submitted_at) },
              { key: "st", header: "Status", render: (s) => <StatusPill status={s.status} /> },
              { key: "a", header: "", render: (s) => <Link className="text-link" href={`/approvals?id=${s.id}`}>Review</Link> },
            ]} />
        </Card>
        <Card className="span-4">
          <CardHeader title="Target attainment" sub="Current published plan" />
          <ScoreRing value={c.target_attainment} />
          <div className="metric-lines">
            <span>On-time completion <b>{pct(c.on_time_rate)}</b></span>
            <span>Machine utilisation <b>{pct(c.utilisation)}</b></span>
            <span>Late orders <b>{num(kpi(pk, "late_orders"))}</b></span>
          </div>
        </Card>
        <Performance d={d} span="span-7" />
        <Alerts d={d} title="Active exceptions" />
      </div>
    </>
  );
}

export function SupervisorDashboard({ d }: { d: DashboardStats }) {
  const me = useMe();
  const router = useRouter();
  const update = useItemStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<DashItem | null>(null);
  const t = d.today;
  const p = d.published_schedule;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const cur = t?.current_task;
  const act = async (status: "in_progress" | "done" | "blocked") => {
    if (!cur) return;
    setBusy(status);
    try { await update(cur.id, status, status === "done" ? cur.quantity : undefined); } catch { /* toast shown */ } finally { setBusy(null); }
  };
  return (
    <>
      <PageHeader title={`${greet}, ${me.full_name.split(" ")[0]}`} subtitle={fmtLongDay(new Date())}
        actions={<Button icon="alert" onClick={() => router.push("/exceptions")}>Report Issue</Button>} />
      <Card className="supervisor-hero">
        <div>
          <Badge tone={p ? "success" : "warning"}>{p ? "Approved & published" : "No published schedule"}</Badge>
          <div className="supervisor-title">Today&apos;s production schedule</div>
          <div className="card-sub" style={{ color: "#94a3b8" }}>{p ? `${scheduleLabel(p)} · Published ${fmtDateTime(p.published_at)}` : "Your planner has not published a schedule yet."}</div>
        </div>
        <div className="shift-progress">
          <span><b>{t?.done ?? 0}</b> of {t?.total ?? 0} tasks complete</span>
          <div><i style={{ width: `${t?.progress_pct ?? 0}%` }} /></div>
          <small>{t?.progress_pct ?? 0}% shift progress</small>
        </div>
        <Button variant="secondary" iconRight="arrow" onClick={() => router.push("/published-schedule")}>View Full Schedule</Button>
      </Card>
      <div className="supervisor-grid">
        <Card>
          <CardHeader title="Current task" action={cur && <StatusPill status={cur.status} />} />
          {cur ? (
            <>
              <div className="task-order">{cur.order_code} · {cur.quantity} × {cur.product_code}</div>
              <div className="task-name">{cur.operation_name}</div>
              <div className="task-detail-grid">
                <span><small>Machine</small><b>{cur.machine_code}</b></span>
                <span><small>Planned time</small><b>{fmtTime(cur.start_at)} – {fmtTime(cur.end_at)}</b></span>
                <span><small>Completed</small><b>{cur.completed_quantity} / {cur.quantity} units</b></span>
              </div>
              <Progress value={(cur.completed_quantity / Math.max(1, cur.quantity)) * 100} />
              <div className="task-actions">
                <Button variant="secondary" onClick={() => setEditing(cur)}>Update Progress</Button>
                {cur.status === "pending"
                  ? <Button icon="play" loading={busy === "in_progress"} onClick={() => act("in_progress")}>Start Task</Button>
                  : <Button icon="check" loading={busy === "done"} onClick={() => act("done")}>Mark Complete</Button>}
              </div>
            </>
          ) : <EmptyState icon="check" title="No active task" message={t?.total ? "All due tasks are done or not started yet." : "No operations are scheduled for today."} />}
        </Card>
        <Card>
          <CardHeader title="Up next" />
          {t?.up_next.length ? t.up_next.map((i) => (
            <TaskMini key={i.id} time={fmtTime(i.start_at)} title={`${i.operation_name} · ${i.order_code}`} machine={i.machine_code} status={statusLabel(i.status)} tone={toneFor(i.status)} />
          )) : <EmptyState icon="calendar" title="Nothing queued" message="Upcoming operations for today appear here." />}
        </Card>
      </div>
      {editing && <ItemStatusModal item={editing} onClose={() => setEditing(null)} />}
      <nav className="mobile-bottom-nav" aria-label="Quick navigation">
        <button className="active" onClick={() => router.push("/dashboard")}><Icon name="grid" /><span>Home</span></button>
        <button onClick={() => router.push("/published-schedule")}><Icon name="calendar" /><span>Schedule</span></button>
        <button onClick={() => router.push("/exceptions")}><Icon name="alert" /><span>Report</span></button>
        <button onClick={() => router.push("/notifications")}><Icon name="bell" /><span>Alerts</span></button>
      </nav>
    </>
  );
}

export function AdminDashboard({ d }: { d: DashboardStats }) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const u = d.users;
  const [busy, setBusy] = useState<string | null>(null);
  const activate = async (id: string, name: string) => {
    setBusy(id);
    try {
      await api.patch(`/users/${id}`, { is_active: true });
      toast.success(`${name} can now sign in.`, "Account activated");
      await Promise.all([qc.invalidateQueries({ queryKey: ["dashboard"] }), qc.invalidateQueries({ queryKey: ["users"] })]);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  const maxRole = Math.max(1, ...Object.values(u?.role_distribution || {}));
  return (
    <>
      <PageHeader title="Administration Overview" subtitle="User access, configuration, and system governance"
        actions={<Button icon="plus" onClick={() => router.push("/users?new=1")}>Add User</Button>} />
      <div className="kpi-grid manager-kpis">
        <StatCard label="Total users" value={u?.total ?? "—"} note={`+${u?.new_this_month ?? 0} this month`} noteTone="success" icon="users" />
        <StatCard label="Active accounts" value={u?.active ?? "—"} note={u?.total ? `${Math.round((u.active / u.total) * 100)}% active` : undefined} noteTone="success" icon="check" />
        <StatCard label="Pending requests" value={u?.pending_requests ?? 0} note={u?.pending_requests ? "Needs review" : "None waiting"} noteTone={u?.pending_requests ? "warning" : "success"} icon="clock" tone="amber" />
        <StatCard label="Machines" value={d.machine_availability?.total ?? "—"} note={d.machine_availability ? `${d.machine_availability.available} available` : undefined} noteTone="success" icon="factory" tone="blue" />
      </div>
      <div className="dashboard-grid">
        <Card className="span-7">
          <CardHeader title="Pending access requests" action={<Link className="text-link" href="/users?status=pending">Manage requests →</Link>} />
          <DataTable rows={u?.pending_list || []} rowKey={(r) => r.id} minWidth={560}
            empty={{ icon: "users", title: "No pending requests", message: "New registrations awaiting activation appear here." }}
            columns={[
              { key: "n", header: "User", render: (r) => <><b>{r.full_name}</b><div className="card-sub" style={{ marginTop: 2 }}>{r.email}</div></> },
              { key: "r", header: "Requested role", render: (r) => ROLE_LABEL[r.role] },
              { key: "d", header: "Requested", render: (r) => fmtShortDate(r.created_at) },
              { key: "a", header: "", render: (r) => <Button className="btn-sm" icon="check" loading={busy === r.id} onClick={() => activate(r.id, r.full_name)}>Activate</Button> },
            ]} />
        </Card>
        <Card className="span-5">
          <CardHeader title="Role distribution" />
          <div className="role-bars">
            {Object.entries(u?.role_distribution || {}).map(([role, n]) => (
              <div key={role}><span>{ROLE_LABEL[role]}s<b>{n}</b></span><i><em style={{ width: `${(n / maxRole) * 100}%` }} /></i></div>
            ))}
          </div>
        </Card>
        <Card className="span-12">
          <CardHeader title="Recent system activity" action={<Link className="text-link" href="/audit">Open audit log →</Link>} />
          <DataTable rows={d.recent_activity} rowKey={(a) => a.id} empty={{ icon: "audit", title: "No activity yet" }}
            columns={[
              { key: "t", header: "Time", render: (a) => <b>{fmtDateTime(a.created_at)}</b> },
              { key: "u", header: "Actor", render: (a) => a.actor },
              { key: "a", header: "Action", render: (a) => <span className="code-pill">{a.action}</span> },
              { key: "e", header: "Details", render: (a) => a.summary || label(a.entity_type) },
            ]} />
        </Card>
      </div>
    </>
  );
}
