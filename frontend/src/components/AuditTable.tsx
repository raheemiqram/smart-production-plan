"use client";

import { useState } from "react";
import { DataTable, SearchBox } from "./DataTable";
import { Modal, SelectField, TextField } from "./ui";
import { fmtDateTime, label } from "@/lib/format";
import { usePagedList } from "@/lib/hooks";
import type { AuditEntry } from "@/lib/types";

const ENTITIES = ["schedule", "schedule_item", "optimisation_run", "scenario", "production_orders", "products", "routing_operations", "product_materials", "machines", "maintenance_windows", "workers", "shifts", "materials", "execution_exception", "user", "factory_config", "ai_provider"];

/** Searchable audit trail; shared by the company and platform audit pages. */
export function AuditTable({ path, queryKey, extraParams = {}, entityFilter = true, extraColumns = [] }: {
  path: string; queryKey: string; extraParams?: Record<string, string | undefined>; entityFilter?: boolean;
  extraColumns?: { key: string; header: string; render: (a: AuditEntry) => React.ReactNode }[];
}) {
  const [entity, setEntity] = useState("");
  const [since, setSince] = useState("");
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const { query, q, setQ, pagination } = usePagedList<AuditEntry>(queryKey, path, {
    ...extraParams, entity_type: entityFilter ? entity || undefined : undefined, since: entityFilter && since ? new Date(`${since}T00:00:00`).toISOString() : undefined,
  }, 15);
  return (
    <>
      <DataTable rows={query.data?.items} rowKey={(a) => a.id} loading={query.isLoading} error={query.error} onRetry={() => query.refetch()}
        pagination={pagination && { ...pagination, noun: "events" }} onRowClick={setOpen}
        toolbar={<>
          <SearchBox value={q} onChange={setQ} placeholder="Search actor, action or summary…" />
          {entityFilter && <SelectField srLabel label="Entity" value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="All entities" options={ENTITIES.map((e) => ({ value: e, label: label(e) }))} />}
          {entityFilter && <TextField aria-label="Since date" type="date" value={since} onChange={(e) => setSince(e.target.value)} />}
        </>}
        empty={{ icon: "audit", title: "No audit events found" }}
        columns={[
          { key: "t", header: "Timestamp", render: (a) => <b>{fmtDateTime(a.created_at)}</b> },
          ...extraColumns,
          { key: "u", header: "Actor", render: (a) => a.actor_label },
          { key: "a", header: "Action", render: (a) => <span className="code-pill">{a.action}</span> },
          { key: "e", header: "Object", render: (a) => label(a.entity_type) },
          { key: "s", header: "Summary", className: "wrap", render: (a) => a.summary || "—" },
        ]} />
      {open && (
        <Modal title={open.action} sub={`${open.actor_label} · ${fmtDateTime(open.created_at)}`} onClose={() => setOpen(null)} wide>
          <div className="kv-list">
            <div>Entity<b>{label(open.entity_type)}</b></div>
            <div>Entity ID<b className="code-pill">{open.entity_id || "—"}</b></div>
            <div>Summary<b>{open.summary || "—"}</b></div>
            {open.ip_address && <div>IP address<b>{open.ip_address}</b></div>}
          </div>
          <div className="section-title mt-4 mb-2">Changes</div>
          <pre className="code-pill block whitespace-pre-wrap p-3 max-h-80 overflow-auto">{JSON.stringify(open.changes, null, 2)}</pre>
        </Modal>
      )}
    </>
  );
}
