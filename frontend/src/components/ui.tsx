"use client";

import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import { errorMessage } from "@/lib/api";

export type BadgeTone = "success" | "warning" | "danger" | "info" | "neutral" | "purple";

export function Button({ children, variant = "primary", icon, iconRight, className = "", loading, ...rest }: {
  children?: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName; iconRight?: IconName; loading?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading} className={`btn btn-${variant} ${className}`}>
      {loading ? <span className="btn-spinner" aria-hidden /> : icon && <Icon name={icon} />}
      {children}
      {iconRight && <Icon name={iconRight} />}
    </button>
  );
}

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`card ${className}`} {...rest}>{children}</div>;
}

export function CardHeader({ title, sub, action }: { title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card-header">
      <div><div className="card-title">{title}</div>{sub && <div className="card-sub">{sub}</div>}</div>
      {action}
    </div>
  );
}

export function Badge({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: BadgeTone; className?: string }) {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>;
}

export function PageHeader({ title, subtitle, actions, eyebrow = "DevPlanner workspace" }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="page-title">
      <div><div className="eyebrow">{eyebrow}</div><h1 className="title">{title}</h1>{subtitle && <div className="subtitle">{subtitle}</div>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, note, noteTone, icon, tone = "" }: {
  label: string; value: ReactNode; note?: ReactNode; noteTone?: BadgeTone; icon: IconName; tone?: "" | "blue" | "red" | "purple" | "amber";
}) {
  return (
    <Card className="kpi">
      <div className={`kpi-icon ${tone}`}><Icon name={icon} /></div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value-row"><div className="kpi-value">{value}</div>{note !== undefined && note !== null && <Badge tone={noteTone || "neutral"}>{note}</Badge>}</div>
    </Card>
  );
}

function FieldShell({ label, error, hint, id, children, srLabel }: { label?: ReactNode; error?: string | null; hint?: ReactNode; id: string; children: ReactNode; srLabel?: boolean }) {
  return (
    <div className="field">
      {label && <label htmlFor={id} className={srLabel ? "sr-only" : "field-label"}>{label}</label>}
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="error-text" role="alert"><Icon name="alert" size={14} />{error}</span>}
    </div>
  );
}

export function TextField({ label, error, hint, action, className = "", ...rest }: {
  label?: ReactNode; error?: string | null; hint?: ReactNode; action?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const id = rest.id || auto;
  return (
    <FieldShell label={label} error={error} hint={hint} id={id}>
      <div className={`field-box ${error ? "field-error" : ""} ${className}`}>
        <input id={id} aria-invalid={!!error} {...rest} />{action}
      </div>
    </FieldShell>
  );
}

export type Option = { value: string; label: string } | string;
export function SelectField({ label, error, hint, options, placeholder, srLabel, className = "", ...rest }: {
  label?: ReactNode; error?: string | null; hint?: ReactNode; options: Option[]; placeholder?: string; srLabel?: boolean;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const id = rest.id || auto;
  return (
    <FieldShell label={label} error={error} hint={hint} id={id} srLabel={srLabel}>
      <select id={id} className={`select ${error ? "field-error" : ""} ${className}`} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => typeof o === "string"
          ? <option key={o} value={o}>{o}</option>
          : <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </FieldShell>
  );
}

export function TextAreaField({ label, error, hint, ...rest }: { label?: ReactNode; error?: string | null; hint?: ReactNode } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const id = rest.id || auto;
  return <FieldShell label={label} error={error} hint={hint} id={id}><textarea id={id} {...rest} className={error ? "field-error" : ""} /></FieldShell>;
}

export function Checkbox({ label, className = "", ...rest }: { label: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className={`checkbox ${className}`}><input type="checkbox" {...rest} /><span>{label}</span></label>;
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="toggle-row">
      <span><b>{label}</b>{description && <small>{description}</small>}</span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}><i /></button>
    </label>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} className={t.value === value ? "active" : ""} onClick={() => onChange(t.value)}>{t.label}</button>
      ))}
    </div>
  );
}

export function Modal({ title, sub, children, onClose, footer, wide }: { title: ReactNode; sub?: ReactNode; children: ReactNode; onClose: () => void; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input,select,textarea,button:not(.modal-close)");
    first?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <div><div className="modal-title" id={titleId}>{title}</div>{sub && <div className="card-sub">{sub}</div>}</div>
          <button className="modal-close" onClick={onClose} aria-label="Close dialog"><Icon name="close" /></button>
        </div>
        {children}
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/** Confirmation for destructive or irreversible actions. Shows API errors inline. */
export function ConfirmDialog({ title, message, confirmLabel = "Confirm", danger, onConfirm, onClose, children }: {
  title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => Promise<unknown> | unknown; onClose: () => void; children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try { await onConfirm(); onClose(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} sub={message} onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant={danger ? "danger" : "primary"} icon={danger ? undefined : "check"} loading={busy} onClick={run}>{confirmLabel}</Button>
    </>}>
      {children}
      {error && <FormError message={error} />}
    </Modal>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return <div className="form-error" role="alert"><Icon name="alert" size={16} /><span>{message}</span></div>;
}

export function Spinner({ size = 40 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden />;
}

export function LoadingState({ label = "Loading…", rows = 0 }: { label?: string; rows?: number }) {
  if (rows) return <div className="skeleton-list" aria-busy="true" aria-label={label}>{Array.from({ length: rows }).map((_, i) => <i key={i} />)}</div>;
  return <div className="state-box" aria-busy="true"><Spinner size={28} /><span>{label}</span></div>;
}

export function EmptyState({ icon = "orders", title, message, action }: { icon?: IconName; title: string; message?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state-box">
      <span className="state-icon"><Icon name={icon} size={22} /></span>
      <b>{title}</b>{message && <span>{message}</span>}{action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="state-box state-error" role="alert">
      <span className="state-icon"><Icon name="alert" size={22} /></span>
      <b>Could not load data</b><span>{errorMessage(error)}</span>
      {onRetry && <Button variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** Renders loading / error states for a query, then children with the data. */
export function QueryState<T>({ query, children, loading, empty, isEmpty }: {
  query: { data: T | undefined; isLoading: boolean; error: unknown; refetch: () => unknown };
  children: (data: T) => ReactNode; loading?: ReactNode; empty?: ReactNode; isEmpty?: (d: T) => boolean;
}) {
  if (query.isLoading) return <>{loading ?? <LoadingState />}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (query.data === undefined) return null;
  if (empty && isEmpty?.(query.data)) return <>{empty}</>;
  return <>{children(query.data)}</>;
}

export function Progress({ value, slim }: { value: number; slim?: boolean }) {
  return <div className={`progress ${slim ? "slim" : ""}`} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function Notice({ icon = "alert", title, children, className = "" }: { icon?: IconName; title?: ReactNode; children?: ReactNode; className?: string }) {
  return <div className={`scenario-banner ${className}`}><Icon name={icon} /><div>{title && <b>{title}</b>}{children && <span>{children}</span>}</div></div>;
}
