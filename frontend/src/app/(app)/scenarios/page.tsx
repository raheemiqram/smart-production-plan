"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { FormFields, fromForm, toForm, type FieldSpec, type FormValues } from "@/components/EntityForm";
import { Icon } from "@/components/Icon";
import { conflictMessage, runRef, runResult } from "@/components/ScheduleView";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, FormError, LoadingState, Modal, Notice, PageHeader, SelectField, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime, kpiValue, withCode, OBJECTIVE_LABEL, relTime, toneFor } from "@/lib/format";
import { byId, useAll } from "@/lib/hooks";
import type { Comparison, Machine, Material, Objective, Page, Product, ProductionOrder, Run, Scenario, ScenarioChange, ScenarioChangeType, ScheduleDetail, Shift } from "@/lib/types";

const CHANGE_LABEL: Record<ScenarioChangeType, string> = {
  machine_downtime: "Machine downtime", shift_reduction: "Shift reduction", priority_change: "Priority change", urgent_order: "Urgent order", material_delay: "Material delay",
};
const CHANGE_TONE: Record<ScenarioChangeType, "danger" | "warning" | "info" | "purple"> = {
  machine_downtime: "danger", shift_reduction: "warning", priority_change: "info", urgent_order: "warning", material_delay: "purple",
};

function useLookups() {
  const machines = useAll<Machine>("machines", "/planning/machines");
  const shifts = useAll<Shift>("shifts", "/planning/shifts");
  const orders = useAll<ProductionOrder>("orders", "/planning/orders");
  const products = useAll<Product>("products", "/planning/products");
  const materials = useAll<Material>("materials", "/planning/materials");
  return { machines: byId(machines.data), shifts: byId(shifts.data), orders: byId(orders.data), products: byId(products.data), materials: byId(materials.data), raw: { machines, shifts, orders, products, materials } };
}
type Lookups = ReturnType<typeof useLookups>;

function describe(c: ScenarioChange, l: Lookups): [string, string] {
  switch (c.type) {
    case "machine_downtime": return [l.machines.get(c.machine_id)?.name ?? "Machine", `${fmtDateTime(c.start_at)} → ${fmtDateTime(c.end_at)}`];
    case "shift_reduction": return [l.shifts.get(c.shift_id)?.name ?? "Shift", `${c.workers_removed} worker(s) removed`];
    case "priority_change": return [l.orders.get(c.order_id)?.code ?? "Order", `Priority ${c.priority}${c.due_at ? ` · due ${fmtDateTime(c.due_at)}` : ""}`];
    case "urgent_order": return [`${c.quantity} × ${l.products.get(c.product_id)?.name ?? "product"}`, `Priority ${c.priority ?? 5} · due ${fmtDateTime(c.due_at)}`];
    case "material_delay": return [l.materials.get(c.material_id)?.name ?? "Material", `Delivery moved to ${fmtDateTime(c.new_incoming_at)}`];
  }
}

function changeFields(type: ScenarioChangeType, l: Lookups): FieldSpec[] {
  const opts = <T extends { id: string }>(items: T[] | undefined, f: (x: T) => string) => (items || []).map((x) => ({ value: x.id, label: f(x) }));
  switch (type) {
    case "machine_downtime": return [
      { name: "machine_id", label: "Machine", type: "select", required: true, options: opts(l.raw.machines.data, (m) => withCode(m.code, m.name)), full: true },
      { name: "start_at", label: "Down from", type: "datetime", required: true }, { name: "end_at", label: "Back at", type: "datetime", required: true }];
    case "shift_reduction": return [
      { name: "shift_id", label: "Shift", type: "select", required: true, options: opts(l.raw.shifts.data, (s) => s.name) },
      { name: "workers_removed", label: "Workers unavailable", type: "number", required: true, min: 1, integer: true, default: "1" }];
    case "priority_change": return [
      { name: "order_id", label: "Order", type: "select", required: true, options: opts(l.raw.orders.data, (o) => `${o.code} · ${o.customer ?? ""}`), full: true },
      { name: "priority", label: "New priority (1–5)", type: "number", required: true, min: 1, max: 5, integer: true, default: "5" },
      { name: "due_at", label: "New due date (optional)", type: "datetime" }];
    case "urgent_order": return [
      { name: "product_id", label: "Product", type: "select", required: true, options: opts(l.raw.products.data, (p) => withCode(p.code, p.name)), full: true },
      { name: "quantity", label: "Quantity", type: "number", required: true, min: 1, integer: true },
      { name: "due_at", label: "Due", type: "datetime", required: true },
      { name: "priority", label: "Priority (1–5)", type: "number", min: 1, max: 5, integer: true, default: "5" }];
    case "material_delay": return [
      { name: "material_id", label: "Material", type: "select", required: true, options: opts(l.raw.materials.data, (m) => withCode(m.code, m.name)), full: true },
      { name: "new_incoming_at", label: "New delivery time", type: "datetime", required: true }];
  }
}

function CreateScenarioModal({ l, onClose, onCreated }: { l: Lookups; onClose: () => void; onCreated: (s: Scenario) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [changes, setChanges] = useState<ScenarioChange[]>([]);
  const [type, setType] = useState<ScenarioChangeType>("machine_downtime");
  const fields = changeFields(type, l);
  const [values, setValues] = useState<FormValues>(() => toForm(fields));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pickType = (t: ScenarioChangeType) => { setType(t); setValues(toForm(changeFields(t, l))); setErrors({}); };
  const addChange = () => {
    const { body, errors: errs } = fromForm(fields, values);
    if (type === "machine_downtime" && body.start_at && body.end_at && String(body.end_at) <= String(body.start_at)) errs.end_at = "Must be after the start";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    Object.keys(body).forEach((k) => body[k] === null && delete body[k]);
    setChanges([...changes, { type, ...body } as ScenarioChange]);
    setValues(toForm(fields));
  };
  const save = async () => {
    if (!name.trim()) { setApiError("Give the scenario a name."); return; }
    if (!changes.length) { setApiError("Add at least one hypothetical change."); return; }
    setBusy(true); setApiError(null);
    try { onCreated(await api.post<Scenario>("/scenarios", { name: name.trim(), description: description.trim() || null, changes })); onClose(); }
    catch (e) { setApiError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Create what-if scenario" sub="Scenarios are simulated against a copy of your planning data. The published schedule is never changed." onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon="check" loading={busy} onClick={save}>Create Scenario</Button></>}>
      <div className="modal-grid">
        <TextField label="Scenario name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. M01 downtime + urgent order" />
        <TextField label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="section-title mt-5 mb-3">Hypothetical changes ({changes.length})</div>
      <div className="form-stack">
        {changes.map((c, i) => { const [t, sub] = describe(c, l); return (
          <div className="change-block" key={i}>
            <div><Badge tone={CHANGE_TONE[c.type]}>{CHANGE_LABEL[c.type]}</Badge><button onClick={() => setChanges(changes.filter((_, j) => j !== i))}>Remove</button></div>
            <b>{t}</b><span>{sub}</span>
          </div>); })}
        <div className="change-block" style={{ background: "#fbfcfd" }}>
          <div className="mb-3"><SelectField label="Change type" value={type} onChange={(e) => pickType(e.target.value as ScenarioChangeType)} options={Object.entries(CHANGE_LABEL).map(([value, label]) => ({ value, label }))} /></div>
          <FormFields fields={fields} values={values} setValues={setValues} errors={errors} />
          <div className="mt-3"><Button variant="secondary" icon="plus" onClick={addChange}>Add hypothetical change</Button></div>
        </div>
      </div>
      <FormError message={apiError} />
    </Modal>
  );
}

function CompareMetric({ label: l, base, value, delta, improved }: { label: string; base: string; value: string; delta: string | null; improved: boolean | null }) {
  return (
    <div className="compare-metric">
      <span>{l}</span>
      <div><small>Baseline</small><b>{base}</b></div><Icon name="arrow" />
      <div><small>Scenario</small><b>{value}</b></div>
      {delta && <Badge tone={improved === null ? "neutral" : improved ? "success" : "danger"}>{delta}</Badge>}
    </div>
  );
}

function ScenarioDetail({ s, l, canWrite, onDeleted }: { s: Scenario; l: Lookups; canWrite: boolean; onDeleted: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [objective, setObjective] = useState<Objective>("min_lateness");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [proposing, setProposing] = useState(false);
  const latest = s.latest_run;
  const run = useQuery({
    queryKey: ["runs", latest?.id], enabled: !!latest, initialData: latest ?? undefined,
    queryFn: () => api.get<Run>(`/runs/${latest!.id}`),
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.status) ? 1500 : false),
  });
  const done = run.data?.status === "succeeded";
  const comparison = useQuery({ queryKey: ["scenarios", s.id, "comparison", run.data?.id], enabled: done, queryFn: () => api.get<Comparison | null>(`/scenarios/${s.id}/comparison`) });
  const runIt = async () => {
    setBusy(true); setError(null);
    try { await api.post<Run>(`/scenarios/${s.id}/run`, { objective }); await qc.invalidateQueries({ queryKey: ["scenarios"] }); toast.info("Scenario simulation started.", "Running scenario"); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const propose = async () => {
    const sched = await api.get<ScheduleDetail>(`/schedules/${run.data!.schedule_id}`);
    try { await api.post(`/schedules/${sched.id}/submit`, { lock_version: sched.lock_version, reason: `Selected from what-if scenario “${s.name}”` }); }
    catch (e) { throw new Error(conflictMessage(e)); }
    await qc.invalidateQueries({ queryKey: ["schedules"] });
    toast.success(`${s.name} submitted as a proposal. The approved schedule was not changed.`);
  };
  const rows = comparison.data?.rows || [];
  const fmtDelta = (r: (typeof rows)[number]) => r.delta === null ? null : `${r.delta > 0 ? "+" : ""}${kpiValue(r.delta, r.unit)}`;
  const orderRows = (comparison.data && rows.filter((r) => ["on_time_rate", "utilisation", "target_attainment", "throughput"].includes(r.key))) || [];
  const maxBar = Math.max(1, ...orderRows.flatMap((r) => [r.baseline ?? 0, r.value]));

  return (
    <Card className="comparison">
      <CardHeader title={s.name} sub={`${s.description ? `${s.description} · ` : ""}Created ${relTime(s.created_at)}${s.base_schedule_id ? " · Based on published schedule" : " · No published baseline"}`}
        action={run.data && <Badge tone={toneFor(run.data.outcome || run.data.status)}>{runResult(run.data)}</Badge>} />
      <div className="form-stack mb-4">
        {s.changes.map((c, i) => { const [t, sub] = describe(c, l); return <div className="change-block" key={i}><div><Badge tone={CHANGE_TONE[c.type]}>{CHANGE_LABEL[c.type]}</Badge></div><b>{t}</b><span>{sub}</span></div>; })}
      </div>
      {canWrite && (
        <div className="flex flex-wrap gap-2 items-end mb-4">
          <SelectField label="Objective" value={objective} onChange={(e) => setObjective(e.target.value as Objective)} options={Object.entries(OBJECTIVE_LABEL).map(([value, label]) => ({ value, label }))} />
          <Button icon="spark" loading={busy} disabled={run.data && ["queued", "running"].includes(run.data.status)} onClick={runIt}>{latest ? "Re-run Scenario" : "Run Scenario"}</Button>
          <Button variant="danger" icon="trash" onClick={() => setDeleting(true)}>Delete</Button>
        </div>
      )}
      <FormError message={error} />
      {run.data && ["queued", "running"].includes(run.data.status) && <LoadingState label={`Simulating ${runRef(run.data.id)}…`} />}
      {run.data?.status === "failed" && <ErrorState error={new Error(run.data.error || "Scenario run failed")} />}
      {done && (comparison.isLoading ? <LoadingState /> : comparison.error ? <ErrorState error={comparison.error} onRetry={() => comparison.refetch()} /> : comparison.data ? (
        <>
          <div className="section-title mb-2">Baseline vs scenario</div>
          <div className="comparison-grid" data-testid="scenario-comparison">
            {rows.map((r) => <CompareMetric key={r.key} label={r.label} base={kpiValue(r.baseline, r.unit)} value={kpiValue(r.value, r.unit)} delta={fmtDelta(r)} improved={r.improved} />)}
          </div>
          {orderRows.length > 0 && (
            <div className="compare-chart">
              <div className="compare-head"><span /><span>Baseline schedule</span><span>{s.name}</span></div>
              {orderRows.map((r) => (
                <div key={r.key}><b>{r.label.replace("Planned machine ", "").replace("Projected ", "")}</b>
                  <span><i style={{ width: `${((r.baseline ?? 0) / maxBar) * 100}%` }} /></span>
                  <span><i className="scenario-bar" style={{ width: `${(r.value / maxBar) * 100}%` }} /></span></div>
              ))}
            </div>
          )}
          <div className="gantt-footer" style={{ margin: "16px -20px -20px", borderRadius: "0 0 14px 14px" }}>
            <div className="card-sub">Selecting this result creates a proposal only. A manager must approve before publication.</div>
            <div className="flex gap-2">
              {run.data?.schedule_id && <Link className="btn btn-secondary" href={`/schedules/${run.data.schedule_id}`}>View Schedule</Link>}
              {canWrite && <Button icon="check" onClick={() => setProposing(true)}>Select as Proposal</Button>}
            </div>
          </div>
        </>
      ) : <EmptyState icon="chart" title="No comparison available" message="Publish a baseline schedule to compare against." />)}
      {!latest && <EmptyState icon="flask" title="Not run yet" message="Run the scenario to compare it with the published schedule." />}
      {deleting && <ConfirmDialog danger title="Delete scenario?" confirmLabel="Delete" message={<>Delete <b>{s.name}</b> and its simulated results?</>} onClose={() => setDeleting(false)}
        onConfirm={async () => { await api.del(`/scenarios/${s.id}`); await qc.invalidateQueries({ queryKey: ["scenarios"] }); onDeleted(); toast.success("Scenario deleted."); }} />}
      {proposing && <ConfirmDialog title="Submit scenario result as a proposal?" confirmLabel="Submit Proposal" onClose={() => setProposing(false)} onConfirm={propose}
        message="The simulated schedule will be sent to production managers for approval. Scenarios that add hypothetical orders cannot be submitted." />}
    </Card>
  );
}

export default function ScenariosPage() {
  const { can } = useAuth();
  const canWrite = can("scenarios:write");
  const qc = useQueryClient();
  const l = useLookups();
  const list = useQuery({ queryKey: ["scenarios", "list"], queryFn: () => api.get<Page<Scenario>>("/scenarios", { limit: 100 }) });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const items = list.data?.items || [];
  const current = items.find((s) => s.id === selected) || items[0];
  return (
    <>
      <PageHeader title="What-if Scenario Workspace" subtitle="Explore hypothetical changes without modifying the approved schedule"
        actions={canWrite && <Button icon="plus" onClick={() => setCreating(true)}>Create Scenario</Button>} />
      <Notice icon="flask" title="Safe simulation workspace">Scenario changes do not modify the current approved schedule.</Notice>
      {list.isLoading ? <LoadingState /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
        <Card><EmptyState icon="flask" title="No scenarios yet" message="Model machine downtime, urgent orders, shift reductions or material delays." action={canWrite && <Button icon="plus" onClick={() => setCreating(true)}>Create Scenario</Button>} /></Card>
      ) : (
        <div className="scenario-grid">
          <Card className="product-list">
            <CardHeader title="Scenarios" sub={`${items.length} saved`} />
            {items.map((s) => (
              <button key={s.id} className={current?.id === s.id ? "active" : ""} onClick={() => setSelected(s.id)}>
                <span className="product-thumb"><Icon name="flask" size={16} /></span>
                <div><b>{s.name}</b><small>{s.changes.length} change(s) · {s.latest_run ? runResult(s.latest_run) : "Not run"}</small></div>
                <Icon name="arrow" size={16} />
              </button>
            ))}
          </Card>
          {current && <ScenarioDetail key={current.id} s={current} l={l} canWrite={canWrite} onDeleted={() => setSelected(null)} />}
        </div>
      )}
      {creating && <CreateScenarioModal l={l} onClose={() => setCreating(false)} onCreated={(s) => { qc.invalidateQueries({ queryKey: ["scenarios"] }); setSelected(s.id); }} />}
    </>
  );
}

