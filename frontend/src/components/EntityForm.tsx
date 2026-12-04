"use client";

import { useState, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import { Button, Checkbox, FormError, Modal, SelectField, TextAreaField, TextField, type Option } from "./ui";

export type FieldType = "text" | "number" | "datetime" | "date" | "time" | "select" | "checkbox" | "textarea" | "tags" | "days";
export interface FieldSpec {
  name: string; label: string; type?: FieldType; required?: boolean; options?: Option[]; placeholder?: string;
  min?: number; max?: number; step?: number; hint?: string; full?: boolean; integer?: boolean; default?: unknown;
}
export type FormValues = Record<string, string | boolean | string[]>;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Converts API data into string form values for the given spec. */
export function toForm(fields: FieldSpec[], data?: Record<string, unknown>): FormValues {
  const out: FormValues = {};
  fields.forEach((f) => {
    const v = data ? data[f.name] : f.default;
    if (f.type === "checkbox") out[f.name] = v === undefined ? true : !!v;
    else if (f.type === "days") out[f.name] = ((v as number[] | undefined) ?? [0, 1, 2, 3, 4]).map(String);
    else if (f.type === "tags") out[f.name] = ((v as string[] | undefined) ?? []).join(", ");
    else if (f.type === "datetime") out[f.name] = toLocalInput(v as string | null);
    else if (f.type === "date") out[f.name] = v ? String(v).slice(0, 10) : "";
    else if (f.type === "time") out[f.name] = v ? String(v).slice(0, 5) : "";
    else out[f.name] = v === null || v === undefined ? "" : String(v);
  });
  return out;
}

/** Validates and converts string form values to an API payload. Returns errors keyed by field. */
export function fromForm(fields: FieldSpec[], values: FormValues): { body: Record<string, unknown>; errors: Record<string, string> } {
  const body: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  fields.forEach((f) => {
    const raw = values[f.name];
    if (f.type === "checkbox") { body[f.name] = !!raw; return; }
    if (f.type === "days") { const d = (raw as string[]).map(Number).sort(); if (!d.length) errors[f.name] = "Pick at least one day"; body[f.name] = d; return; }
    if (f.type === "tags") { body[f.name] = String(raw).split(",").map((s) => s.trim()).filter(Boolean); return; }
    const s = String(raw ?? "").trim();
    if (!s) { if (f.required) errors[f.name] = `${f.label} is required`; else body[f.name] = null; return; }
    if (f.type === "number") {
      const n = Number(s);
      if (Number.isNaN(n)) errors[f.name] = "Enter a number";
      else if (f.integer && !Number.isInteger(n)) errors[f.name] = "Enter a whole number";
      else if (f.min !== undefined && n < f.min) errors[f.name] = `Must be at least ${f.min}`;
      else if (f.max !== undefined && n > f.max) errors[f.name] = `Must be at most ${f.max}`;
      body[f.name] = n;
    } else if (f.type === "datetime") body[f.name] = fromLocalInput(s);
    else if (f.type === "date") body[f.name] = new Date(`${s}T17:00:00`).toISOString();
    else body[f.name] = s;
  });
  return { body, errors };
}

export function FormFields({ fields, values, setValues, errors }: { fields: FieldSpec[]; values: FormValues; setValues: (v: FormValues) => void; errors: Record<string, string> }) {
  const set = (name: string, v: string | boolean | string[]) => setValues({ ...values, [name]: v });
  return (
    <div className="modal-grid">
      {fields.map((f) => {
        const common = { key: f.name, label: f.label, error: errors[f.name], hint: f.hint };
        const wrap = (node: ReactNode) => <div key={f.name} style={f.full || f.type === "textarea" || f.type === "days" ? { gridColumn: "1 / -1" } : undefined}>{node}</div>;
        switch (f.type) {
          case "select":
            return wrap(<SelectField {...common} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} options={f.options || []} placeholder={f.required ? "Select…" : "— None —"} />);
          case "checkbox":
            return wrap(<div className="field"><span className="field-label">&nbsp;</span><Checkbox label={f.label} checked={!!values[f.name]} onChange={(e) => set(f.name, e.target.checked)} /></div>);
          case "textarea":
            return wrap(<TextAreaField {...common} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} placeholder={f.placeholder} />);
          case "days": {
            const sel = (values[f.name] as string[]) || [];
            return wrap(
              <div className="field"><span className="field-label">{f.label}</span>
                <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => (
                  <Checkbox key={d} label={d} checked={sel.includes(String(i))}
                    onChange={(e) => set(f.name, e.target.checked ? [...sel, String(i)] : sel.filter((x) => x !== String(i)))} />
                ))}</div>
                {errors[f.name] && <span className="error-text">{errors[f.name]}</span>}
              </div>);
          }
          default:
            return wrap(<TextField {...common} type={f.type === "datetime" ? "datetime-local" : f.type === "tags" ? "text" : f.type || "text"}
              value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} placeholder={f.placeholder}
              min={f.min} max={f.max} step={f.step ?? (f.type === "number" ? "any" : undefined)} required={f.required} />);
        }
      })}
    </div>
  );
}

export function EntityFormModal({ title, sub, fields, initial, onSubmit, onClose, submitLabel = "Save" }: {
  title: string; sub?: string; fields: FieldSpec[]; initial?: Record<string, unknown>;
  onSubmit: (body: Record<string, unknown>) => Promise<unknown>; onClose: () => void; submitLabel?: string;
}) {
  const [values, setValues] = useState<FormValues>(() => toForm(fields, initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const { body, errors: errs } = fromForm(fields, values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setApiError(null);
    try { await onSubmit(body); onClose(); } catch (err) { setApiError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <FormFields fields={fields} values={values} setValues={setValues} errors={errors} />
        <FormError message={apiError} />
        <div className="modal-footer">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" icon="check" loading={busy}>{submitLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
