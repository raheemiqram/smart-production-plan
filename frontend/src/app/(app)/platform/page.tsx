"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DataTable, SearchBox } from "@/components/DataTable";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, ErrorState, FormError, LoadingState, Modal, PageHeader, SelectField, StatCard, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { fmtDate, fmtDateTime, industryLabel, num, relTime } from "@/lib/format";
import { usePagedList } from "@/lib/hooks";
import type { Industry, Organization, PlatformStats, Template } from "@/lib/types";
import { isEmail, validatePassword } from "@/lib/validate";

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC", "Asia/Colombo"];
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

function CreateCompanyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (o: Organization) => void }) {
  const templates = useQuery({ queryKey: ["platform", "templates"], queryFn: () => api.get<Template[]>("/platform/templates"), staleTime: Infinity });
  const [f, setF] = useState({ name: "", slug: "", slugTouched: false, industry: "furniture" as Industry, timezone: "Asia/Colombo", country: "", sample_data: true, admin_name: "", admin_email: "", admin_password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.name.trim().length < 2) errs.name = "Enter the company name";
    if (f.slug && !/^[a-z0-9][a-z0-9-]{1,62}$/.test(f.slug)) errs.slug = "Lowercase letters, numbers and dashes only";
    if (!f.admin_name.trim()) errs.admin_name = "Enter the administrator's name";
    if (!isEmail(f.admin_email)) errs.admin_email = "Enter a valid email";
    const pw = validatePassword(f.admin_password); if (pw) errs.admin_password = pw;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setErr(null);
    try {
      const o = await api.post<Organization>("/platform/organizations", {
        name: f.name.trim(), slug: f.slug || null, industry: f.industry, timezone: f.timezone, country: f.country.trim() || null,
        sample_data: f.industry !== "blank" && f.sample_data, admin_name: f.admin_name.trim(), admin_email: f.admin_email.trim(), admin_password: f.admin_password,
      });
      onCreated(o); onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Create company workspace" sub="Provision a new tenant with an industry template and its first administrator." onClose={onClose}>
      <form onSubmit={save} noValidate>
        <div className="modal-grid">
          <TextField label="Company name" value={f.name} error={errors.name} onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, name: v, slug: x.slugTouched ? x.slug : slugify(v) })); }} placeholder="e.g. Kandy Textiles" />
          <TextField label="Workspace code" value={f.slug} error={errors.slug} onChange={(e) => setF((x) => ({ ...x, slug: e.target.value.toLowerCase(), slugTouched: true }))} hint="Employees enter this code when registering." />
          <SelectField label="Time zone" value={f.timezone} onChange={(e) => set("timezone", e.target.value)} options={ZONES} />
          <TextField label="Country (optional)" value={f.country} onChange={(e) => set("country", e.target.value)} placeholder="e.g. Sri Lanka" />
        </div>
        <div className="section-title mt-5 mb-2">Industry template</div>
        {templates.isLoading ? <LoadingState rows={1} /> : templates.error ? <ErrorState error={templates.error} /> : (
          <div className="template-grid" role="radiogroup" aria-label="Industry template">
            {templates.data!.map((t) => (
              <button type="button" key={t.industry} role="radio" aria-checked={f.industry === t.industry} className={`template-option ${f.industry === t.industry ? "active" : ""}`} onClick={() => set("industry", t.industry)}>
                <b>{t.label}</b><span>{t.description}</span>
                <small>{t.machines} machines · {t.products} products · {t.sample_orders} sample orders</small>
              </button>
            ))}
          </div>
        )}
        <div className="mt-3"><Checkbox label="Load sample orders so the company can try optimisation immediately" checked={f.sample_data && f.industry !== "blank"} disabled={f.industry === "blank"} onChange={(e) => set("sample_data", e.target.checked)} /></div>
        <div className="section-title mt-5 mb-2">First company administrator</div>
        <div className="modal-grid">
          <TextField label="Full name" value={f.admin_name} error={errors.admin_name} onChange={(e) => set("admin_name", e.target.value)} />
          <TextField label="Email" type="email" value={f.admin_email} error={errors.admin_email} onChange={(e) => set("admin_email", e.target.value)} />
          <TextField label="Initial password" type="password" autoComplete="new-password" value={f.admin_password} error={errors.admin_password} onChange={(e) => set("admin_password", e.target.value)} hint="8+ characters · one number · one uppercase letter" />
        </div>
        <FormError message={err} />
        <div className="modal-footer"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" icon="check" loading={busy}>Create Company</Button></div>
      </form>
    </Modal>
  );
}

function CompanyDrawer({ org, onClose }: { org: Organization; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["platform", "org", org.id], queryFn: () => api.get<Organization>(`/platform/organizations/${org.id}`), initialData: org });
  const o = q.data;
  const [f, setF] = useState({ name: o.name, timezone: o.timezone, country: o.country || "", plan: o.plan });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const refresh = () => Promise.all([["platform"]].map((k) => qc.invalidateQueries({ queryKey: k })));
  const save = async () => {
    if (!f.name.trim()) { setErr("Company name is required."); return; }
    setBusy(true); setErr(null);
    try { await api.patch(`/platform/organizations/${o.id}`, { name: f.name.trim(), timezone: f.timezone, country: f.country.trim() || null, plan: f.plan.trim() || null }); await refresh(); toast.success(`${f.name} updated.`); }
    catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${o.name} details`}>
        <div className="drawer-head">
          <div><div className="modal-title">{o.name}</div><div className="card-sub"><span className="code-pill">{o.slug}</span> · {industryLabel(o.industry)} · created {fmtDate(o.created_at)}</div></div>
          <button className="close" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="drawer-body">
          <div className="flex gap-2 items-center">{o.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Suspended</Badge>}<Badge tone="info">{o.plan}</Badge></div>
          <div className="detail-grid">
            <div><small>Users</small><b>{o.active_users} active / {o.users}</b></div>
            <div><small>Open orders</small><b>{num(o.open_orders)}</b></div>
            <div><small>Machines</small><b>{num(o.machines)}</b></div>
            <div><small>Last activity</small><b>{o.last_activity_at ? fmtDateTime(o.last_activity_at) : "—"}</b></div>
          </div>
          <div className="section-title">Workspace settings</div>
          <TextField label="Company name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <SelectField label="Time zone" value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} options={ZONES} />
          <TextField label="Country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} />
          <TextField label="Plan" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} />
          <FormError message={err} />
        </div>
        <div className="drawer-foot">
          {o.is_active
            ? <Button variant="danger" onClick={() => setConfirm(true)}>Suspend Company</Button>
            : <Button variant="secondary" icon="check" onClick={() => setConfirm(true)}>Reactivate Company</Button>}
          <Button icon="check" loading={busy} onClick={save}>Save Changes</Button>
        </div>
      </aside>
      {confirm && (
        <ConfirmDialog danger={o.is_active} title={o.is_active ? `Suspend ${o.name}?` : `Reactivate ${o.name}?`} confirmLabel={o.is_active ? "Suspend" : "Reactivate"}
          message={o.is_active ? "All users of this company will be signed out at their next request and cannot sign in until it is reactivated. Data is kept." : "Users of this company will be able to sign in again."}
          onClose={() => setConfirm(false)}
          onConfirm={async () => { await api.patch(`/platform/organizations/${o.id}`, { is_active: !o.is_active }); await refresh(); toast.success(`${o.name} ${o.is_active ? "suspended" : "reactivated"}.`); }} />
      )}
    </>
  );
}

export default function PlatformPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["platform", "stats"], queryFn: () => api.get<PlatformStats>("/platform/stats") });
  const [active, setActive] = useState("");
  const { query, q, setQ, pagination } = usePagedList<Organization>("platform", "/platform/organizations", { is_active: active === "" ? undefined : active === "true" }, 10);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Organization | null>(null);
  const s = stats.data;
  return (
    <>
      <PageHeader eyebrow="DevPlanner platform" title="Companies" subtitle="Provision and manage company workspaces on the DevPlanner SaaS"
        actions={<Button icon="plus" onClick={() => setCreating(true)}>Create Company</Button>} />
      {stats.error ? <ErrorState error={stats.error} onRetry={() => stats.refetch()} /> : (
        <div className="kpi-grid planner-kpis">
          <StatCard label="Companies" value={s ? s.organizations : "…"} note={s ? `${s.active_organizations} active` : undefined} noteTone="success" icon="building" />
          <StatCard label="Suspended" value={s ? s.organizations - s.active_organizations : "…"} note="Workspaces" icon="pause" tone="red" />
          <StatCard label="Users" value={s ? s.users : "…"} note="All companies" icon="users" tone="blue" />
          <StatCard label="Pending users" value={s ? s.pending_users : "…"} note="Awaiting activation" noteTone={s?.pending_users ? "warning" : "neutral"} icon="clock" tone="amber" />
          <StatCard label="Published schedules" value={s ? s.schedules_published : "…"} note="Live plans" icon="calendar" tone="purple" />
          <StatCard label="Runs (7 days)" value={s ? s.runs_last_7_days : "…"} note="Optimisations" icon="spark" />
        </div>
      )}
      <div className="dashboard-grid">
        <Card className="span-12">
          <CardHeader title="Company workspaces" sub="Click a company to view usage, edit settings or suspend access" />
          <DataTable rows={query.data?.items} rowKey={(o) => o.id} loading={query.isLoading} error={query.error} onRetry={() => query.refetch()}
            pagination={pagination && { ...pagination, noun: "companies" }} onRowClick={setOpen}
            toolbar={<>
              <SearchBox value={q} onChange={setQ} placeholder="Search by company name or workspace code…" />
              <SelectField srLabel label="Status" value={active} onChange={(e) => setActive(e.target.value)} placeholder="All statuses" options={[{ value: "true", label: "Active" }, { value: "false", label: "Suspended" }]} />
            </>}
            empty={{ icon: "building", title: q ? "No companies match your search" : "No companies yet", action: !q && <Button icon="plus" onClick={() => setCreating(true)}>Create Company</Button> }}
            columns={[
              { key: "n", header: "Company", render: (o) => <><b>{o.name}</b><div className="card-sub" style={{ marginTop: 2 }}>{o.country || o.timezone}</div></> },
              { key: "s", header: "Workspace code", render: (o) => <span className="code-pill">{o.slug}</span> },
              { key: "i", header: "Industry", render: (o) => industryLabel(o.industry) },
              { key: "u", header: "Users", render: (o) => `${o.active_users} / ${o.users}` },
              { key: "o", header: "Open orders", render: (o) => o.open_orders },
              { key: "l", header: "Last activity", render: (o) => o.last_activity_at ? relTime(o.last_activity_at) : "—" },
              { key: "st", header: "Status", render: (o) => o.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Suspended</Badge> },
            ]} />
        </Card>
        <Card className="span-12">
          <CardHeader title="Companies by industry" />
          <div className="role-bars industry-bars">
            {Object.entries(s?.by_industry || {}).map(([k, v]) => (
              <div key={k}><span>{industryLabel(k)}<b>{v}</b></span><i><em style={{ width: `${(v / Math.max(1, ...Object.values(s!.by_industry))) * 100}%` }} /></i></div>
            ))}
          </div>
        </Card>
      </div>
      {creating && <CreateCompanyModal onClose={() => setCreating(false)} onCreated={(o) => {
        qc.invalidateQueries({ queryKey: ["platform"] });
        toast.success(`${o.name} is ready. Its administrator can now sign in.`, "Company created");
      }} />}
      {open && <CompanyDrawer key={open.id} org={open} onClose={() => setOpen(null)} />}
    </>
  );
}
