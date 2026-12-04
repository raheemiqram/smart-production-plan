"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AIProviders } from "./AIProviders";
import { useToast } from "@/components/Toast";
import { Button, Card, CardHeader, ErrorState, FormError, LoadingState, PageHeader, SelectField, TextField, Toggle } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import type { FactoryConfig } from "@/lib/types";

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC", "Asia/Colombo", "Europe/London"];
type NumKey = "default_horizon_days" | "solver_time_limit_seconds" | "weight_tardiness" | "weight_makespan" | "target_units_per_day";
const NUMS: { key: NumKey; label: string; min: number; max?: number; hint: string }[] = [
  { key: "default_horizon_days", label: "Default planning horizon (days)", min: 1, max: 90, hint: "Used when a run does not specify a horizon." },
  { key: "solver_time_limit_seconds", label: "Solver time limit (seconds)", min: 1, max: 600, hint: "Longer limits may find better schedules." },
  { key: "weight_tardiness", label: "Lateness weight", min: 0, hint: "Penalty for finishing orders after their due date." },
  { key: "weight_makespan", label: "Makespan weight", min: 0, hint: "Penalty for the overall schedule length." },
  { key: "target_units_per_day", label: "Target units per day", min: 0, hint: "Used for target attainment KPIs (0 = off)." },
];

function ConfigForm({ cfg }: { cfg: FactoryConfig }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const [f, setF] = useState(() => ({ ...cfg, ...Object.fromEntries(NUMS.map((n) => [n.key, String(cfg[n.key])])) } as unknown as Record<string, string | boolean>));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!String(f.name).trim()) errs.name = "Enter the factory name";
    NUMS.forEach((n) => {
      const v = Number(f[n.key]);
      if (String(f[n.key]).trim() === "" || Number.isNaN(v) || v < n.min || (n.max !== undefined && v > n.max)) errs[n.key] = `Enter a value ${n.max !== undefined ? `between ${n.min} and ${n.max}` : `≥ ${n.min}`}`;
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setErr(null);
    try {
      const body = {
        name: String(f.name).trim(), timezone: f.timezone, enforce_workforce: f.enforce_workforce, enforce_materials: f.enforce_materials, auto_reoptimise: f.auto_reoptimise,
        ...Object.fromEntries(NUMS.map((n) => [n.key, Number(f[n.key])])),
      };
      qc.setQueryData(["config"], await api.patch<FactoryConfig>("/planning/config", body));
      if (f.timezone !== me?.organization?.timezone) qc.invalidateQueries({ queryKey: ["me"] });
      toast.success("Factory configuration saved.");
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  return (
    <form onSubmit={save} noValidate>
      <div className="settings-grid" style={{ maxWidth: "none" }}>
        <div>
          <div className="card-title">Factory</div>
          <TextField label="Factory name" value={String(f.name)} onChange={(e) => set("name", e.target.value)} error={errors.name} />
          <SelectField label="Time zone" value={String(f.timezone)} onChange={(e) => set("timezone", e.target.value)} options={ZONES} hint="Schedules and dashboards are shown in this zone." />
          {NUMS.slice(0, 2).map((n) => <TextField key={n.key} label={n.label} type="number" min={n.min} max={n.max} value={String(f[n.key])} onChange={(e) => set(n.key, e.target.value)} error={errors[n.key]} hint={n.hint} />)}
        </div>
        <div>
          <div className="card-title">Optimisation policy</div>
          {NUMS.slice(2).map((n) => <TextField key={n.key} label={n.label} type="number" min={n.min} value={String(f[n.key])} onChange={(e) => set(n.key, e.target.value)} error={errors[n.key]} hint={n.hint} />)}
          <div>
            <Toggle label="Enforce workforce" description="Operations need a qualified worker on shift." checked={!!f.enforce_workforce} onChange={(v) => set("enforce_workforce", v)} />
            <Toggle label="Enforce materials" description="Operations wait for material stock or deliveries." checked={!!f.enforce_materials} onChange={(v) => set("enforce_materials", v)} />
            <Toggle label="Auto re-optimise" description="Generate a new candidate when planning data changes." checked={!!f.auto_reoptimise} onChange={(v) => set("auto_reoptimise", v)} />
          </div>
        </div>
      </div>
      <FormError message={err} />
      <div className="flex items-center justify-between gap-3 mt-5 flex-wrap">
        <span className="card-sub">Last updated {fmtDateTime(cfg.updated_at)}</span>
        <Button type="submit" icon="check" loading={busy}>Save Configuration</Button>
      </div>
    </form>
  );
}

export default function ConfigurationPage() {
  const q = useQuery({ queryKey: ["config"], queryFn: () => api.get<FactoryConfig>("/planning/config") });
  return (
    <>
      <PageHeader title="Factory Configuration" subtitle="Planning defaults, optimisation policy and AI assistant providers" />
      <Card className="mb-4">
        <CardHeader title="Planning & optimisation" sub="Changes apply to the next optimisation run" />
        {q.isLoading ? <LoadingState /> : q.error || !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <ConfigForm key={q.data.updated_at} cfg={q.data} />}
      </Card>
      <AIProviders />
    </>
  );
}
