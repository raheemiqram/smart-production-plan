"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { DataTable } from "@/components/DataTable";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, ErrorState, FormError, LoadingState, PageHeader, SelectField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { label } from "@/lib/format";
import { useUrlParam } from "@/lib/hooks";
import type { ImportEntity, ImportResult } from "@/lib/types";

const MAX_BYTES = 10 * 1024 * 1024;
const INVALIDATES: Record<string, string[]> = {
  "routing-operations": ["routing"], bom: ["bom"], orders: ["orders", "dashboard"], machines: ["machines", "dashboard"],
};

export default function ImportPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const entities = useQuery({ queryKey: ["import-entities"], queryFn: () => api.get<ImportEntity[]>("/planning/import/entities"), staleTime: Infinity });
  const urlEntity = useUrlParam("entity");
  const [picked, setPicked] = useState<string | null>(null);
  const entity = picked || urlEntity || "orders";
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [committed, setCommitted] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"check" | "commit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const spec = entities.data?.find((e) => e.entity === entity);

  const reset = () => { setFile(null); setPreview(null); setCommitted(null); setError(null); if (input.current) input.current.value = ""; };
  const check = async (f: File, ent = entity) => {
    reset();
    if (!/\.csv$/i.test(f.name)) { setError("Only .csv files are supported. Export your spreadsheet as CSV (UTF-8)."); return; }
    if (f.size > MAX_BYTES) { setError("The file is larger than 10 MB."); return; }
    setFile(f); setBusy("check");
    try { setPreview(await api.upload<ImportResult>(`/planning/import/${ent}`, f, { dry_run: true })); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const commit = async () => {
    if (!file) return;
    setBusy("commit"); setError(null);
    try {
      const r = await api.upload<ImportResult>(`/planning/import/${entity}`, file, { dry_run: false });
      if (r.errors.length) { setPreview(r); setError("The file changed or became invalid. Nothing was imported."); return; }
      setCommitted(r); setPreview(null);
      toast.success(`${r.created} created, ${r.updated} updated.`, `${label(entity)} imported`);
      await Promise.all([entity, ...(INVALIDATES[entity] || []), "validation"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const total = preview ? preview.valid_rows + preview.errors.length : 0;

  if (entities.isLoading) return <LoadingState />;
  if (entities.error) return <ErrorState error={entities.error} onRetry={() => entities.refetch()} />;

  return (
    <>
      <PageHeader title="Planning Data Import" subtitle="Validate production data before adding it to the planning workspace"
        actions={<>
          <Link href="/validation" className="btn btn-secondary"><Icon name="check" />Validation Report</Link>
          <Button variant="secondary" icon="download" onClick={() => api.download(`/planning/import/${entity}/template`, `${entity}-template.csv`).catch((e) => toast.error(errorMessage(e)))}>Download Template</Button>
        </>} />
      <div className="import-layout">
        <Card>
          <CardHeader title="1. Upload planning data" sub="CSV (UTF-8) · Maximum 10 MB · Rows are matched by code, so re-importing updates existing records" />
          <div className="mb-4 max-w-md">
            <SelectField label="Data type" value={entity} onChange={(e) => { setPicked(e.target.value); reset(); }}
              options={(entities.data || []).map((e) => ({ value: e.entity, label: label(e.entity) }))} />
          </div>
          {spec && <p className="card-sub mb-3">Columns: {spec.columns.map((c) => <span key={c} className="code-pill mr-1 inline-block mb-1">{c}</span>)}</p>}
          <button type="button" className="dropzone" style={drag ? { borderColor: "var(--teal)", background: "#f2fbf9" } : undefined}
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) check(f); }}>
            <span><Icon name="upload" size={28} /></span>
            <b>Drop a file here or click to browse</b>
            <small>{label(entity)} · CSV with a header row</small>
          </button>
          <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV file" data-testid="import-file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) check(f); }} />
          {file && (
            <div className="file-row">
              <span className="file-icon">CSV</span>
              <div><b>{file.name}</b><small>{(file.size / 1024).toFixed(1)} KB · {busy === "check" ? "Validating…" : committed ? "Imported" : "Upload complete"}</small></div>
              {preview && <Badge tone={preview.errors.length ? "danger" : "success"}>{preview.errors.length ? "Has errors" : "Ready"}</Badge>}
              {committed && <Badge tone="success">Imported</Badge>}
              <button className="more-btn" onClick={reset} aria-label="Remove file"><Icon name="close" /></button>
            </div>
          )}
          <FormError message={error} />
        </Card>
        {committed && (
          <Card>
            <CardHeader title="Import complete" sub={`${label(entity)} were added to the planning workspace.`} action={<Badge tone="success">Committed</Badge>} />
            <div className="validation-kpis">
              <div><span className="valid"><Icon name="plus" /></span><b>{committed.created}</b><small>Created</small></div>
              <div><span><Icon name="refresh" /></span><b>{committed.updated}</b><small>Updated</small></div>
              <div><span className="valid"><Icon name="check" /></span><b>0</b><small>Errors</small></div>
            </div>
          </Card>
        )}
        {preview && (
          <>
            <Card>
              <CardHeader title="2. Validation summary" sub="Dry run — nothing has been saved yet. Review every issue before importing." />
              <div className="validation-kpis" data-testid="import-summary">
                <div><span className="valid"><Icon name="check" /></span><b>{preview.valid_rows}</b><small>Valid records</small></div>
                <div><span className="invalid"><Icon name="alert" /></span><b>{preview.errors.length}</b><small>Invalid records</small></div>
                <div><span><Icon name="orders" /></span><b>{total}</b><small>Total rows</small></div>
              </div>
            </Card>
            <Card>
              <CardHeader title={preview.errors.length ? "Validation errors" : "Ready to import"}
                action={preview.errors.length ? <Badge tone="danger">{preview.errors.length} rows blocked</Badge> : <Badge tone="success">No issues</Badge>} />
              {preview.errors.length > 0 && (
                <DataTable rows={preview.errors} rowKey={(e) => String(e.line)} minWidth={640}
                  columns={[
                    { key: "l", header: "Line", render: (e) => <b>{e.line}</b> },
                    { key: "ref", header: "Record", render: (e) => e.row.code || e.row.name || e.row.product_code || e.row.machine_code || "—" },
                    { key: "i", header: "Issue", className: "wrap", render: (e) => <ul className="list-disc pl-4">{e.errors.map((m, i) => <li key={i}>{m}</li>)}</ul> },
                  ]} />
              )}
              <div className="import-footer">
                <div className="card-sub">{preview.errors.length
                  ? "Imports are all-or-nothing: fix the listed lines in your file and upload it again."
                  : `${preview.valid_rows} records will be created or updated.`}</div>
                <Button icon="check" disabled={preview.errors.length > 0 || preview.valid_rows === 0} loading={busy === "commit"} onClick={commit}>
                  Import {preview.valid_rows} Valid Records
                </Button>
              </div>
            </Card>
          </>
        )}
      </div>
    </>
  );
}
