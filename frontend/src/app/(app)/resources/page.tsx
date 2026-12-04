"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { FieldSpec } from "@/components/EntityForm";
import { Icon } from "@/components/Icon";
import { ResourceCrud, type CrudConfig } from "@/components/ResourceCrud";
import { Badge, Button, Card, CardHeader, PageHeader, Progress, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime, label, num, pct, withCode } from "@/lib/format";
import { byId, useAll, useNow } from "@/lib/hooks";
import type { Machine, MaintenanceWindow, Material, ReportSummary, Shift, Worker } from "@/lib/types";

type Tab = "machines" | "maintenance" | "workers" | "shifts" | "materials";
const TABS: { value: Tab; label: string; noun: string }[] = [
  { value: "machines", label: "Machines", noun: "machine" }, { value: "maintenance", label: "Maintenance", noun: "maintenance window" },
  { value: "workers", label: "Workforce", noun: "worker" }, { value: "shifts", label: "Shifts", noun: "shift" }, { value: "materials", label: "Materials", noun: "material" },
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const activeBadge = (on: boolean) => <Badge tone={on ? "success" : "neutral"}>{on ? "Active" : "Inactive"}</Badge>;

export default function ResourcesPage() {
  const { can } = useAuth();
  const canWrite = can("planning:write");
  const [tab, setTab] = useState<Tab>("machines");
  const [creating, setCreating] = useState(false);
  const machines = useAll<Machine>("machines", "/planning/machines");
  const shifts = useAll<Shift>("shifts", "/planning/shifts");
  const maint = useAll<MaintenanceWindow>("maintenance", "/planning/maintenance");
  const report = useQuery({ queryKey: ["reports", 7], queryFn: () => api.get<ReportSummary>("/reports/summary", { days: 7 }), enabled: can("schedules:published") });
  const util = new Map((report.data?.machine_utilisation || []).map((m) => [m.machine_id, m.utilisation_pct]));
  const machineMap = byId(machines.data);
  const shiftMap = byId(shifts.data);
  const now = useNow();
  const inMaint = new Set((maint.data || []).filter((w) => new Date(w.start_at).getTime() <= now && new Date(w.end_at).getTime() >= now).map((w) => w.machine_id));
  const machineTypes = [...new Set((machines.data || []).map((m) => m.machine_type))];
  const machineOpts = (machines.data || []).map((m) => ({ value: m.id, label: withCode(m.code, m.name) }));

  const configs: Record<Tab, CrudConfig<never>> = {
    machines: {
      path: "/planning/machines", queryKey: "machines", noun: "machine", label: (m: Machine) => m.code, canWrite, searchPlaceholder: "Search machines by code, name or type…",
      fields: [
        { name: "code", label: "Code", required: true, placeholder: "e.g. M07" }, { name: "name", label: "Name", required: true },
        { name: "machine_type", label: "Machine type", required: true, placeholder: machineTypes.slice(0, 3).join(", ") || "e.g. cutting", hint: "Routings match machines by type." },
        { name: "capacity", label: "Parallel capacity", type: "number", min: 1, integer: true, default: "1" },
        { name: "is_active", label: "Active (available to the scheduler)", type: "checkbox" },
      ] satisfies FieldSpec[],
      columns: [
        { key: "code", header: "Resource", render: (m: Machine) => <b>{withCode(m.code, m.name)}</b> },
        { key: "type", header: "Type", render: (m: Machine) => label(m.machine_type) },
        { key: "cap", header: "Capacity", render: (m: Machine) => m.capacity },
        { key: "av", header: "Availability", render: (m: Machine) => !m.is_active ? <Badge tone="neutral">Inactive</Badge> : inMaint.has(m.id) ? <Badge tone="warning">In maintenance</Badge> : <Badge tone="success">Available</Badge> },
        { key: "u", header: "Utilisation", render: (m: Machine) => util.has(m.id) ? <div className="inline-progress"><Progress slim value={util.get(m.id)!} /><span>{pct(util.get(m.id))}</span></div> : "—" },
      ],
    },
    maintenance: {
      path: "/planning/maintenance", queryKey: "maintenance", noun: "maintenance window", addLabel: "Add maintenance window", label: (w: MaintenanceWindow) => `${machineMap.get(w.machine_id)?.code ?? "Machine"} ${label(w.kind)}`, canWrite,
      searchPlaceholder: "Search notes…",
      fields: [
        { name: "machine_id", label: "Machine", type: "select", required: true, options: machineOpts },
        { name: "kind", label: "Type", type: "select", required: true, default: "planned", options: [{ value: "planned", label: "Planned" }, { value: "breakdown", label: "Breakdown" }, { value: "calibration", label: "Calibration" }] },
        { name: "start_at", label: "Start", type: "datetime", required: true }, { name: "end_at", label: "End", type: "datetime", required: true },
        { name: "notes", label: "Notes", type: "textarea" },
      ],
      columns: [
        { key: "m", header: "Resource", render: (w: MaintenanceWindow) => <b>{machineMap.get(w.machine_id) ? withCode(machineMap.get(w.machine_id)!.code, machineMap.get(w.machine_id)!.name) : "…"}</b> },
        { key: "k", header: "Type", render: (w: MaintenanceWindow) => <Badge tone={w.kind === "breakdown" ? "danger" : "warning"}>{label(w.kind)}</Badge> },
        { key: "s", header: "Start", render: (w: MaintenanceWindow) => fmtDateTime(w.start_at) },
        { key: "e", header: "End", render: (w: MaintenanceWindow) => fmtDateTime(w.end_at) },
        { key: "n", header: "Notes", className: "wrap", render: (w: MaintenanceWindow) => w.notes || "—" },
        { key: "st", header: "Status", render: (w: MaintenanceWindow) => new Date(w.end_at).getTime() < now ? <Badge tone="success">Complete</Badge> : new Date(w.start_at).getTime() <= now ? <Badge tone="danger">Active</Badge> : <Badge tone="warning">Planned</Badge> },
      ],
    },
    workers: {
      path: "/planning/workers", queryKey: "workers", noun: "worker", label: (w: Worker) => w.name, canWrite, searchPlaceholder: "Search workers…",
      fields: [
        { name: "code", label: "Employee code", required: true }, { name: "name", label: "Full name", required: true },
        { name: "skills", label: "Skills", type: "tags", placeholder: "cutting, assembly", hint: "Comma-separated; matched against routing skills." },
        { name: "shift_id", label: "Shift", type: "select", options: (shifts.data || []).map((s) => ({ value: s.id, label: s.name })) },
        { name: "is_active", label: "Active", type: "checkbox" },
      ],
      columns: [
        { key: "c", header: "Code", render: (w: Worker) => <b>{w.code}</b> }, { key: "n", header: "Name", render: (w: Worker) => w.name },
        { key: "s", header: "Skills", className: "wrap", render: (w: Worker) => w.skills.length ? <span className="flex flex-wrap gap-1">{w.skills.map((s) => <Badge key={s} tone="info">{s}</Badge>)}</span> : "—" },
        { key: "sh", header: "Shift", render: (w: Worker) => (w.shift_id && shiftMap.get(w.shift_id)?.name) || "Unassigned" },
        { key: "a", header: "Status", render: (w: Worker) => activeBadge(w.is_active) },
      ],
    },
    shifts: {
      path: "/planning/shifts", queryKey: "shifts", noun: "shift", label: (s: Shift) => s.name, canWrite, searchPlaceholder: "Search shifts…",
      fields: [
        { name: "name", label: "Shift name", required: true, full: true }, { name: "start_time", label: "Start time", type: "time", required: true },
        { name: "end_time", label: "End time", type: "time", required: true }, { name: "days_of_week", label: "Working days", type: "days" },
      ],
      columns: [
        { key: "n", header: "Shift", render: (s: Shift) => <b>{s.name}</b> },
        { key: "t", header: "Hours", render: (s: Shift) => `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}` },
        { key: "d", header: "Days", render: (s: Shift) => s.days_of_week.map((d) => DAYS[d]).join(", ") },
      ],
    },
    materials: {
      path: "/planning/materials", queryKey: "materials", noun: "material", label: (m: Material) => m.name, canWrite, searchPlaceholder: "Search materials…",
      fields: [
        { name: "code", label: "Code", required: true }, { name: "name", label: "Name", required: true },
        { name: "unit", label: "Unit", required: true, default: "kg" }, { name: "on_hand_qty", label: "On hand", type: "number", min: 0, default: "0" },
        { name: "incoming_qty", label: "Incoming quantity", type: "number", min: 0, default: "0" }, { name: "incoming_at", label: "Incoming at", type: "datetime" },
      ],
      columns: [
        { key: "c", header: "Material", render: (m: Material) => <b>{withCode(m.code, m.name)}</b> },
        { key: "o", header: "On hand", render: (m: Material) => `${num(m.on_hand_qty, 2)} ${m.unit}` },
        { key: "i", header: "Incoming", render: (m: Material) => m.incoming_qty ? `${num(m.incoming_qty, 2)} ${m.unit} · ${fmtDateTime(m.incoming_at)}` : "—" },
        { key: "s", header: "Status", render: (m: Material) => m.on_hand_qty > 0 ? <Badge tone="success">Available</Badge> : m.incoming_qty ? <Badge tone="warning">Awaiting delivery</Badge> : <Badge tone="danger">Out of stock</Badge> },
      ],
    },
  };
  const current = TABS.find((t) => t.value === tab)!;
  const top = (machines.data || []).slice(0, 4);

  return (
    <>
      <PageHeader title="Resource Management" subtitle="Monitor capacity, availability, workforce, shifts and planned maintenance"
        actions={canWrite && <Button icon="plus" onClick={() => setCreating(true)}>Add {current.noun.replace(/^\w/, (c) => c.toUpperCase())}</Button>} />
      <Tabs tabs={TABS} value={tab} onChange={(t) => { setTab(t); setCreating(false); }} />
      {tab === "machines" && top.length > 0 && (
        <div className="resource-cards">
          {top.map((m) => {
            const u = util.get(m.id) ?? 0;
            const state = !m.is_active ? ["Inactive", "neutral"] : inMaint.has(m.id) ? ["In maintenance", "warning"] : ["Available", "success"];
            return (
              <Card className="resource-card" key={m.id}>
                <div className="resource-icon"><Icon name="machine" /></div>
                <Badge tone={state[1] as "success"}>{state[0]}</Badge>
                <b>{withCode(m.code, m.name)}</b>
                <span>Planned utilisation <strong>{pct(u)}</strong></span>
                <Progress slim value={u} />
              </Card>
            );
          })}
        </div>
      )}
      <Card>
        <CardHeader title={`${current.label} directory`} sub={tab === "machines" ? "Eligibility and current production status" : `Current ${current.label.toLowerCase()} planning data`} />
        <ResourceCrud key={tab} cfg={configs[tab]} creating={creating} setCreating={setCreating} />
      </Card>
    </>
  );
}
