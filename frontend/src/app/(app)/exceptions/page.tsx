"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, SearchBox } from "@/components/DataTable";
import { StatusPill } from "@/components/domain";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, FormError, Modal, Notice, PageHeader, SelectField, Tabs, TextAreaField, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime, fmtTime, label, toneFor, withCode } from "@/lib/format";
import { byId, useAll, usePagedList, useNow } from "@/lib/hooks";
import type { ExceptionType, ExecException, Machine, ScheduleDetail, Severity } from "@/lib/types";

const TYPES: { value: ExceptionType; label: string }[] = [
  { value: "machine_breakdown", label: "Machine breakdown" }, { value: "workforce_shortage", label: "Workforce shortage" },
  { value: "material_shortage", label: "Material shortage" }, { value: "quality_issue", label: "Quality issue" }, { value: "other", label: "Other" },
];
const SEVERITIES: { value: Severity; label: string }[] = [
  { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "critical", label: "Critical" },
];

function ReportForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const machines = useAll<Machine>("machines", "/planning/machines");
  const published = useQuery({ queryKey: ["published", ""], queryFn: () => api.get<ScheduleDetail | null>("/schedules/published") });
  const now = useNow();
  const tasks = (published.data?.items || []).filter((i) => new Date(i.end_at).getTime() > now - 12 * 3_600_000).slice(0, 60);
  const [f, setF] = useState({ item: "", machine: "", type: "machine_breakdown" as ExceptionType, severity: "medium" as Severity, title: "", description: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiErr, setApiErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pickItem = (id: string) => {
    const it = tasks.find((t) => t.id === id);
    setF({ ...f, item: id, machine: it ? it.machine_id : f.machine });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.title.trim().length < 3) errs.title = "Give the issue a short title";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setApiErr(null);
    try {
      await api.post<ExecException>("/exceptions", {
        schedule_item_id: f.item || null, machine_id: f.machine || null, type: f.type, severity: f.severity,
        title: f.title.trim(), description: f.description.trim() || null,
      });
      await Promise.all([qc.invalidateQueries({ queryKey: ["exceptions"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
      toast.success("Exception submitted. The planning team has been notified.");
      setF({ ...f, item: "", title: "", description: "" });
      onDone();
    } catch (err) { setApiErr(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <Card className="exception-form">
      <form onSubmit={submit} noValidate>
        <div className="form-grid">
          <SelectField label="Affected task" value={f.item} onChange={(e) => pickItem(e.target.value)} placeholder={tasks.length ? "Not linked to a task" : "No published tasks"}
            options={tasks.map((t) => ({ value: t.id, label: `${t.order_code} · ${t.operation_name} · ${fmtTime(t.start_at)}–${fmtTime(t.end_at)} · ${t.machine_code}` }))} />
          <SelectField label="Machine / station" value={f.machine} onChange={(e) => setF({ ...f, machine: e.target.value })} placeholder="Not machine-specific"
            options={(machines.data || []).map((m) => ({ value: m.id, label: withCode(m.code, m.name) }))} />
          <SelectField label="Exception type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ExceptionType })} options={TYPES} />
          <SelectField label="Severity" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as Severity })} options={SEVERITIES} />
        </div>
        <div className="my-4"><TextField label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} error={errors.title} placeholder="e.g. Cutting M01 spindle failure" /></div>
        <TextAreaField label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Describe what happened and any immediate action taken…" />
        <div className="h-4" />
        <Notice title="This report does not change the published schedule">The planner will review the exception and initiate replanning if necessary.</Notice>
        <Button type="submit" className="btn-block" icon="send" loading={busy}>Submit Exception</Button>
        <FormError message={apiErr} />
      </form>
    </Card>
  );
}

function ResolveModal({ exc, onClose }: { exc: ExecException; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState(exc.status === "open" ? "acknowledged" : "resolved");
  const [note, setNote] = useState(exc.resolution_note || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api.patch(`/exceptions/${exc.id}`, { status, resolution_note: note.trim() || null });
      await Promise.all([qc.invalidateQueries({ queryKey: ["exceptions"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
      toast.success(`Exception marked ${label(status).toLowerCase()}.`); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Update exception" sub={exc.title} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon="check" loading={busy} onClick={save}>Save</Button></>}>
      <div className="form-stack">
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "acknowledged", label: "Acknowledged" }, { value: "resolved", label: "Resolved" }, { value: "open", label: "Open" }]} />
        <TextAreaField label="Resolution note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was done?" />
      </div>
      <FormError message={err} />
    </Modal>
  );
}

export default function ExceptionsPage() {
  const { can } = useAuth();
  const canReport = can("exceptions:report");
  const canResolve = can("exceptions:resolve");
  const [tab, setTab] = useState<"report" | "history">(canReport ? "report" : "history");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const machines = useAll<Machine>("machines", "/planning/machines");
  const mm = byId(machines.data);
  const { query, q, setQ, pagination } = usePagedList<ExecException>("exceptions", "/exceptions", { status: status || undefined, type: type || undefined }, 10, tab === "history");
  const [resolving, setResolving] = useState<ExecException | null>(null);
  return (
    <>
      <PageHeader title="Execution Exceptions" subtitle="Report production issues for planner review" />
      <Tabs tabs={[...(canReport ? [{ value: "report" as const, label: "Report issue" }] : []), { value: "history" as const, label: "Exception history" }]} value={tab} onChange={setTab} />
      {tab === "report" ? <ReportForm onDone={() => undefined} /> : (
        <Card>
          <DataTable rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => query.refetch()} rowKey={(e) => e.id}
            pagination={pagination && { ...pagination, noun: "exceptions" }}
            toolbar={<>
              <SearchBox value={q} onChange={setQ} placeholder="Search exceptions…" />
              <SelectField srLabel label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={[{ value: "open", label: "Open" }, { value: "acknowledged", label: "Acknowledged" }, { value: "resolved", label: "Resolved" }]} />
              <SelectField srLabel label="Type" value={type} onChange={(e) => setType(e.target.value)} placeholder="All types" options={TYPES} />
            </>}
            empty={{ icon: "check", title: "No exceptions reported", message: "Issues reported by supervisors appear here." }}
            columns={[
              { key: "r", header: "Reference", render: (e) => <b>EXC-{e.id.slice(0, 6).toUpperCase()}</b> },
              { key: "t", header: "Reported", render: (e) => fmtDateTime(e.created_at) },
              { key: "ti", header: "Issue", className: "wrap", render: (e) => <><b>{e.title}</b>{e.description && <div className="card-sub" style={{ marginTop: 2 }}>{e.description}</div>}</> },
              { key: "ty", header: "Type", render: (e) => label(e.type) },
              { key: "sev", header: "Severity", render: (e) => <Badge tone={toneFor(e.severity)}>{label(e.severity)}</Badge> },
              { key: "m", header: "Affected resource", render: (e) => (e.machine_id && mm.get(e.machine_id)?.name) || "—" },
              { key: "by", header: "Reported by", render: (e) => e.reported_by_name },
              { key: "s", header: "Status", render: (e) => <StatusPill status={e.status} /> },
              ...(canResolve ? [{ key: "a", header: "", render: (e: ExecException) => <button className="text-link" onClick={() => setResolving(e)}>{e.status === "resolved" ? "Edit" : "Resolve"}</button> }] : []),
            ]} />
        </Card>
      )}
      {resolving && <ResolveModal exc={resolving} onClose={() => setResolving(null)} />}
    </>
  );
}
