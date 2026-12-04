"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { usePagedList } from "@/lib/hooks";
import { DataTable, SearchBox, type Column } from "./DataTable";
import { EntityFormModal, type FieldSpec } from "./EntityForm";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { Button, ConfirmDialog } from "./ui";

export interface CrudConfig<T> {
  path: string;              // e.g. /planning/machines
  queryKey: string;          // cache prefix
  noun: string;              // "machine"
  columns: Column<T>[];
  fields: FieldSpec[];
  label: (row: T) => string; // used in confirmations and toasts
  searchPlaceholder?: string;
  canWrite: boolean;
  filter?: string;           // `key:value` server filter
  toolbar?: ReactNode;
  limit?: number;
  addLabel?: string;
  invalidate?: string[];
  rowFilter?: (row: T) => boolean; // extra client-side filter when the API supports only one server filter
}

/** Server-paginated table with search plus create/edit/delete modals for a planning resource. */
export function ResourceCrud<T extends { id: string }>({ cfg, creating, setCreating }: { cfg: CrudConfig<T>; creating?: boolean; setCreating?: (v: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { query, q, setQ, pagination } = usePagedList<T>(cfg.queryKey, cfg.path, { filter: cfg.filter }, cfg.limit ?? 10);
  const [editing, setEditing] = useState<T | null>(null);
  const [deleting, setDeleting] = useState<T | null>(null);
  const [localCreate, setLocalCreate] = useState(false);
  const isCreating = creating ?? localCreate;
  const setCreate = setCreating ?? setLocalCreate;
  const refresh = () => Promise.all([cfg.queryKey, ...(cfg.invalidate || []), "dashboard"].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  const columns: Column<T>[] = cfg.canWrite ? [...cfg.columns, {
    key: "_actions", header: "", className: "text-right",
    render: (row) => (
      <div className="row-actions">
        <button className="more-btn" onClick={(e) => { e.stopPropagation(); setEditing(row); }} aria-label={`Edit ${cfg.label(row)}`} title="Edit"><Icon name="edit" size={16} /></button>
        <button className="more-btn" onClick={(e) => { e.stopPropagation(); setDeleting(row); }} aria-label={`Delete ${cfg.label(row)}`} title="Delete"><Icon name="trash" size={16} /></button>
      </div>
    ),
  }] : cfg.columns;

  return (
    <>
      <DataTable
        toolbar={<><SearchBox value={q} onChange={setQ} placeholder={cfg.searchPlaceholder || `Search ${cfg.noun}s…`} />{cfg.toolbar}</>}
        columns={columns} rows={cfg.rowFilter ? query.data?.items.filter(cfg.rowFilter) : query.data?.items} rowKey={(r) => r.id} loading={query.isLoading} error={query.error} onRetry={() => query.refetch()}
        pagination={pagination && { ...pagination, noun: `${cfg.noun}s` }}
        empty={{ title: q ? `No ${cfg.noun}s match “${q}”` : `No ${cfg.noun}s yet`, message: cfg.canWrite && !q ? `Add your first ${cfg.noun} or import a CSV.` : undefined,
          action: cfg.canWrite && !q ? <Button icon="plus" onClick={() => setCreate(true)}>{cfg.addLabel || `Add ${cfg.noun}`}</Button> : undefined }}
      />
      {isCreating && (
        <EntityFormModal title={cfg.addLabel || `Add ${cfg.noun}`} fields={cfg.fields} onClose={() => setCreate(false)} submitLabel={`Save ${cfg.noun}`}
          onSubmit={async (body) => { const r = await api.post<T>(cfg.path, body); await refresh(); toast.success(`${cfg.label(r)} created.`); }} />
      )}
      {editing && (
        <EntityFormModal title={`Edit ${cfg.noun}`} sub={cfg.label(editing)} fields={cfg.fields} initial={editing as unknown as Record<string, unknown>} onClose={() => setEditing(null)}
          onSubmit={async (body) => { await api.patch(`${cfg.path}/${editing.id}`, body); await refresh(); toast.success(`${cfg.label(editing)} updated.`); }} />
      )}
      {deleting && (
        <ConfirmDialog danger title={`Delete ${cfg.noun}?`} confirmLabel="Delete"
          message={<>This permanently removes <b>{cfg.label(deleting)}</b>. This cannot be undone.</>}
          onClose={() => setDeleting(null)}
          onConfirm={async () => { await api.del(`${cfg.path}/${deleting.id}`); await refresh(); toast.success(`${cfg.label(deleting)} deleted.`); }} />
      )}
    </>
  );
}
