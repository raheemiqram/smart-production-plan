"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Donut, PerformanceBars } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { scheduleLabel } from "@/components/domain";
import { useToast } from "@/components/Toast";
import { Button, Card, CardHeader, EmptyState, ErrorState, LoadingState, PageHeader, Progress, SelectField, StatCard } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDateTime, num, pct } from "@/lib/format";
import type { ReportSummary } from "@/lib/types";

function exportCsv(r: ReportSummary) {
  const lines = [
    ["DevPlanner report", `last ${r.period_days} days`, `generated ${r.generated_at}`],
    [],
    ["KPI", "Value"],
    ["Schedule adherence %", r.kpis.schedule_adherence ?? ""], ["Utilisation %", r.kpis.utilisation ?? ""],
    ["On-time delivery %", r.kpis.on_time_delivery ?? ""], ["Throughput units", r.kpis.throughput_units],
    ["Planned operations", r.kpis.planned_operations], ["Completed operations", r.kpis.completed_operations],
    [],
    ["Date", "Planned", "Completed"], ...r.trend.map((t) => [t.date, t.planned, t.completed]),
    [],
    ["Machine", "Busy hours", "Utilisation %"], ...r.machine_utilisation.map((m) => [m.machine_code, m.busy_hours, m.utilisation_pct]),
  ];
  const blob = new Blob([lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `devplanner-report-${r.period_days}d.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function ReportsPage() {
  const toast = useToast();
  const [days, setDays] = useState("7");
  const q = useQuery({ queryKey: ["reports", Number(days)], queryFn: () => api.get<ReportSummary>("/reports/summary", { days }) });
  const r = q.data;
  return (
    <>
      <PageHeader title="Reports & KPIs" subtitle="Production performance and planning effectiveness"
        actions={<>
          <SelectField srLabel label="Period" value={days} onChange={(e) => setDays(e.target.value)} options={[{ value: "7", label: "Last 7 days" }, { value: "14", label: "Last 14 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }]} />
          <Button variant="secondary" icon="download" disabled={!r} onClick={() => { exportCsv(r!); toast.success("Report exported as CSV."); }}>Export Report</Button>
        </>} />
      {q.isLoading ? <LoadingState /> : q.error || !r ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <div className="kpi-grid manager-kpis">
            <StatCard label="Schedule adherence" value={pct(r.kpis.schedule_adherence)} note="Done on time" icon="check" />
            <StatCard label="Overall utilisation" value={pct(r.kpis.utilisation)} note="Published plan" icon="chart" tone="blue" />
            <StatCard label="On-time delivery" value={pct(r.kpis.on_time_delivery)} note="Projected" icon="clock" tone="purple" />
            <StatCard label="Throughput" value={num(r.kpis.throughput_units)} note={`units · ${r.period_days}d`} icon="orders" tone="amber" />
          </div>
          <div className="dashboard-grid">
            <Card className="span-8">
              <CardHeader title="Throughput and completion trend" sub={`Last ${r.period_days} production days · ${r.kpis.completed_operations} of ${r.kpis.planned_operations} operations completed`} />
              <PerformanceBars data={r.trend} />
            </Card>
            <Card className="span-4">
              <CardHeader title="Order status mix" sub={r.published_schedule ? `Against ${scheduleLabel(r.published_schedule)}` : "No published schedule"} />
              <Donut center={String(r.order_status_mix.total)} sub="orders" segments={[
                { label: "On track", value: r.order_status_mix.on_track, color: "teal" }, { label: "At risk", value: r.order_status_mix.at_risk, color: "amber" },
                { label: "Late", value: r.order_status_mix.late, color: "red" }, { label: "Pending", value: r.order_status_mix.pending, color: "navy" },
              ]} />
            </Card>
            <Card className="span-12">
              <CardHeader title="Machine utilisation" sub={r.published_schedule ? `Planned busy time in ${scheduleLabel(r.published_schedule)} · published ${fmtDateTime(r.published_schedule.published_at)}` : undefined} />
              {r.machine_utilisation.length ? (
                <DataTable rows={[...r.machine_utilisation].sort((a, b) => b.utilisation_pct - a.utilisation_pct)} rowKey={(m) => m.machine_id}
                  columns={[
                    { key: "m", header: "Machine", render: (m) => <b>{m.machine_code}</b> },
                    { key: "h", header: "Busy hours", render: (m) => num(m.busy_hours, 1) },
                    { key: "u", header: "Utilisation", width: "50%", render: (m) => <div className="inline-progress"><Progress slim value={m.utilisation_pct} /><span>{pct(m.utilisation_pct)}</span></div> },
                  ]} />
              ) : <EmptyState icon="chart" title="No utilisation data" message="Utilisation appears once a schedule is published." />}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
