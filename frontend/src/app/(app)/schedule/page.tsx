"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DataTable } from "@/components/DataTable";
import { runRef, runResult, ScheduleView } from "@/components/ScheduleView";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, FormError, PageHeader, Progress, SelectField, Spinner, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { dayKey, fmtDateTime, OBJECTIVE_LABEL, toneFor } from "@/lib/format";
import { useAll, usePagedList } from "@/lib/hooks";
import type { FactoryConfig, Machine, MaintenanceWindow, Objective, Page, Run, ScheduleSummary, Shift } from "@/lib/types";

const today = () => dayKey(new Date());

export default function SchedulePage() {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const config = useQuery({ queryKey: ["config"], queryFn: () => api.get<FactoryConfig>("/planning/config"), retry: false });
  const machines = useAll<Machine>("machines", "/planning/machines");
  const shifts = useAll<Shift>("shifts", "/planning/shifts");
  const maint = useAll<MaintenanceWindow>("maintenance", "/planning/maintenance");
  const [start, setStart] = useState(today());
  const [days, setDays] = useState("");
  const [minPriority, setMinPriority] = useState("1");
  const [objective, setObjective] = useState<Objective>("min_lateness");
  const [runId, setRunId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // Pick up a run already in progress (e.g. after a page reload or auto re-optimisation).
  const active = useQuery({
    queryKey: ["runs", "active"],
    queryFn: async () => {
      const [q, r] = await Promise.all([api.get<Page<Run>>("/runs", { status_filter: "queued", limit: 1 }), api.get<Page<Run>>("/runs", { status_filter: "running", limit: 1 })]);
      return r.items[0] || q.items[0] || null;
    },
  });
  const trackedId = runId || active.data?.id || null;
  const run = useQuery({
    queryKey: ["runs", trackedId], enabled: !!trackedId,
    queryFn: () => api.get<Run>(`/runs/${trackedId}`),
    refetchInterval: (q) => (q.state.data && ["succeeded", "failed", "cancelled"].includes(q.state.data.status) ? false : 1500),
  });
  const [elapsed, setElapsed] = useState(0);
  const running = !!run.data && ["queued", "running"].includes(run.data.status);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    if (!runId || !run.data) return;
    if (run.data.status === "succeeded" && run.data.schedule_id) {
      qc.invalidateQueries({ queryKey: ["schedules"] });
      toast.success(`Optimisation ${runResult(run.data).toLowerCase()}.`, "Schedule generated");
      router.push(`/schedules/${run.data.schedule_id}`);
    }
  }, [run.data, runId, router, qc, toast]);

  const latest = useQuery({
    queryKey: ["schedules", "latest-candidate"],
    queryFn: async () => (await api.get<Page<ScheduleSummary>>("/schedules", { status: "generated", limit: 1 })).items[0] || null,
  });
  const history = usePagedList<Run>("runs", "/runs", {}, 6);

  const start_ = async () => {
    setStarting(true); setError(null); setElapsed(0);
    try {
      const r = await api.post<Run>("/runs", {
        objective, min_priority: Number(minPriority), horizon_start: start ? new Date(`${start}T00:00:00`).toISOString() : null,
        horizon_days: days ? Number(days) : null,
      });
      setRunId(r.id);
      qc.setQueryData(["runs", r.id], r);
      qc.invalidateQueries({ queryKey: ["runs", "page"] });
    } catch (e) { setError(errorMessage(e)); } finally { setStarting(false); }
  };
  const retry = async () => {
    if (!run.data) return;
    try { const r = await api.post<Run>(`/runs/${run.data.id}/retry`); setRunId(r.id); setElapsed(0); } catch (e) { setError(errorMessage(e)); }
  };
  const limit = run.data?.params.time_limit_seconds as number | undefined ?? config.data?.solver_time_limit_seconds ?? 20;

  return (
    <>
      <PageHeader title="Schedule Optimisation" subtitle="Generate a capacity-aware production schedule from live orders and resources"
        actions={<>
          <Button variant="secondary" icon="flask" onClick={() => router.push("/scenarios")}>Create What-if Scenario</Button>
          <Button icon="spark" onClick={start_} loading={starting} disabled={running}>{running ? "Optimising…" : "Generate Schedule"}</Button>
        </>} />
      <Card className="schedule-config">
        <div><span className="step-tag">01</span>
          <TextField label="Horizon start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <TextField label="Days" type="number" min={1} max={90} value={days} placeholder={String(config.data?.default_horizon_days ?? 7)} onChange={(e) => setDays(e.target.value)} className="w-24" />
        </div>
        <div><span className="step-tag">02</span><SelectField label="Orders included" value={minPriority} onChange={(e) => setMinPriority(e.target.value)}
          options={[{ value: "1", label: "All open orders" }, { value: "3", label: "Medium priority and above" }, { value: "4", label: "High priority and above" }, { value: "5", label: "Urgent only" }]} /></div>
        <div><span className="step-tag">03</span><SelectField label="Optimisation objective" value={objective} onChange={(e) => setObjective(e.target.value as Objective)}
          options={Object.entries(OBJECTIVE_LABEL).map(([value, label]) => ({ value, label }))} /></div>
        <div className="constraint-summary">
          <b>Active constraints</b>
          <span>{machines.data?.filter((m) => m.is_active).length ?? "…"} machines · {shifts.data?.length ?? "…"} shifts · {maint.data?.filter((w) => new Date(w.end_at) > new Date()).length ?? "…"} maintenance windows
            {config.data ? `${config.data.enforce_materials ? " · materials" : ""}${config.data.enforce_workforce ? " · workforce" : ""}` : ""}</span>
          <Link className="text-link text-xs" href="/validation">Check data quality →</Link>
        </div>
      </Card>
      <FormError message={error} />
      {run.data && running && (
        <Card className="job-running mb-4" data-testid="run-progress">
          <Spinner />
          <div>
            <div className="card-title">Optimisation run {runRef(run.data.id)} is {run.data.status}</div>
            <div className="card-sub">Evaluating machine capacity, shifts, maintenance and due-date constraints for {String(run.data.params.orders ?? "")} orders. Time limit {limit}s.</div>
            <Progress value={Math.min(95, (elapsed / Math.max(1, limit)) * 100)} />
          </div>
          <Badge tone="info">{run.data.status === "queued" ? "Queued" : "Running"}</Badge>
        </Card>
      )}
      {run.data && runId && run.data.status === "failed" && (
        <Card className="mb-4">
          <CardHeader title={`Run ${runRef(run.data.id)} failed`} sub={run.data.error || "The solver could not produce a schedule."} action={<Badge tone="danger">{runResult(run.data)}</Badge>} />
          {Array.isArray(run.data.params.warnings) && run.data.params.warnings.length > 0 && <ul className="card-sub list-disc pl-5 mb-3">{run.data.params.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div className="flex gap-2"><Button icon="refresh" onClick={retry}>Retry Run</Button><Link className="btn btn-secondary" href="/validation">Open Validation Report</Link></div>
        </Card>
      )}
      {!running && latest.data && <ScheduleView id={latest.data.id} title="Latest candidate schedule" />}
      {!running && latest.data === null && (
        <Card className="mb-4"><EmptyState icon="calendar" title="No candidate schedule" message="Configure the horizon and objective above, then generate a schedule." action={<Button icon="spark" onClick={start_} loading={starting}>Generate Schedule</Button>} /></Card>
      )}
      <Card className="mt-4">
        <CardHeader title="Optimisation run history" />
        <DataTable rows={history.query.data?.items} loading={history.query.isLoading} error={history.query.error} rowKey={(r) => r.id}
          pagination={history.pagination && { ...history.pagination, noun: "runs" }}
          empty={{ icon: "spark", title: "No optimisation runs yet" }}
          columns={[
            { key: "id", header: "Run ID", render: (r) => <b>{runRef(r.id)}</b> },
            { key: "s", header: "Started", render: (r) => fmtDateTime(r.started_at || r.created_at) },
            { key: "t", header: "Trigger", render: (r) => r.scenario_id ? "Scenario" : r.trigger === "manual" ? "Manual" : "Automatic" },
            { key: "o", header: "Objective", render: (r) => OBJECTIVE_LABEL[r.params.objective || "min_lateness"] },
            { key: "r", header: "Result", render: (r) => r.status === "succeeded" ? runResult(r) : <Badge tone={toneFor(r.outcome || r.status)}>{runResult(r)}</Badge> },
            { key: "sch", header: "Schedule", render: (r) => r.schedule_id ? <Link className="text-link" href={`/schedules/${r.schedule_id}`}>Open schedule <Icon name="arrow" size={14} /></Link> : <span>No schedule created</span> },
          ]} />
      </Card>
    </>
  );
}

