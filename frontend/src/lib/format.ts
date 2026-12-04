import type { BadgeTone } from "@/components/ui";

let zone: string | undefined;
/** Dates render in the company's timezone (from /auth/me); falls back to the browser zone. */
export function setDisplayTimeZone(tz?: string | null) { zone = tz || undefined; }
export function displayTimeZone() { return zone || Intl.DateTimeFormat().resolvedOptions().timeZone; }

const fmt = (opts: Intl.DateTimeFormatOptions) => (v?: string | Date | null) => {
  if (!v) return "—";
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return "—";
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...opts }).format(d); }
  catch { return new Intl.DateTimeFormat("en-GB", opts).format(d); }
};
export const fmtDate = fmt({ day: "2-digit", month: "short", year: "numeric" });
export const fmtShortDate = fmt({ day: "2-digit", month: "short" });
export const fmtTime = fmt({ hour: "2-digit", minute: "2-digit", hour12: false });
export const fmtDateTime = fmt({ day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const fmtWeekday = fmt({ weekday: "short", day: "2-digit" });
/** Hour of day (0-23) in the company's timezone, for greetings and "today" logic. */
export function companyHour(d: Date = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(d));
}
export const fmtLongDay = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Calendar day (YYYY-MM-DD) of a timestamp in the display zone. */
export function dayKey(v: string | Date) {
  const d = typeof v === "string" ? new Date(v) : v;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return parts;
}

export function relTime(v?: string | null) {
  if (!v) return "—";
  const diff = (Date.now() - new Date(v).getTime()) / 1000;
  if (diff < 45) return "Just now";
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 172800) return "Yesterday";
  return fmtDate(v);
}

export function num(v: number | null | undefined, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return v.toLocaleString("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}
export function pct(v: number | null | undefined, digits = 1) {
  return v === null || v === undefined ? "—" : `${num(v, digits)}%`;
}
export function hours(v: number | null | undefined) {
  if (v === null || v === undefined) return "—";
  const d = Math.floor(v / 24);
  const h = Math.round(v % 24);
  return d ? `${d}d ${h}h` : `${num(v, 1)}h`;
}
export function kpiValue(value: number | null | undefined, unit: string) {
  if (value === null || value === undefined) return "—";
  if (unit === "%") return pct(value);
  if (unit === "hours") return hours(value);
  return `${num(value, 1)}${unit && unit !== "orders" && unit !== "units" ? ` ${unit}` : ""}`;
}

export const label = (s?: string | null) => (s ? s.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—");
export const initials = (name?: string) => (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

export const ROLE_LABEL: Record<string, string> = {
  platform_admin: "Platform Admin", admin: "Administrator", planner: "Planner", manager: "Manager", supervisor: "Supervisor",
};

export const OBJECTIVE_LABEL: Record<string, string> = {
  min_lateness: "Minimise late deliveries", max_throughput: "Maximise throughput", balance_utilisation: "Balance machine utilisation",
};

export const PRIORITY_LABEL = (p: number) => (p >= 5 ? "Urgent" : p === 4 ? "High" : p === 3 ? "Medium" : p === 2 ? "Low" : "Lowest");
export const priorityTone = (p: number): BadgeTone => (p >= 4 ? "danger" : p === 3 ? "warning" : "neutral");

const TONES: Record<string, BadgeTone> = {
  // schedules
  generated: "info", pending_approval: "warning", approved: "success", rejected: "danger", published: "success", superseded: "neutral",
  // runs
  queued: "neutral", running: "info", succeeded: "success", failed: "danger", cancelled: "neutral",
  optimal: "success", feasible: "success", infeasible: "danger", unknown: "warning", invalid_input: "danger", error: "danger",
  // orders
  open: "neutral", planned: "info", in_progress: "info", completed: "success",
  // items
  pending: "neutral", done: "success", blocked: "danger",
  // exceptions
  acknowledged: "warning", resolved: "success",
  low: "neutral", medium: "warning", high: "danger", critical: "danger",
  // generic
  active: "success", inactive: "neutral",
};
export const toneFor = (s?: string | null): BadgeTone => (s && TONES[s]) || "neutral";

export const STATUS_LABEL: Record<string, string> = {
  pending_approval: "Pending approval", in_progress: "In progress", generated: "Candidate", done: "Done",
};
export const statusLabel = (s?: string | null) => (s ? STATUS_LABEL[s] || label(s) : "—");

/** Converts an ISO timestamp to the value expected by <input type="datetime-local">. */
export function toLocalInput(v?: string | null) {
  if (!v) return "";
  const d = new Date(v);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v: string) { return v ? new Date(v).toISOString() : null; }

/** "Name (CODE)" unless the name already contains the code (template names often do). */
export function withCode(code: string, name: string) {
  return name.toLowerCase().includes(code.toLowerCase()) ? name : `${name} (${code})`;
}

/** Offset in minutes of the display time zone from UTC at the given instant. */
export function tzOffsetMinutes(d: Date) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  } catch { return -d.getTimezoneOffset(); }
}

/** Display names of the backend's industry templates (app/tenancy/templates.py). */
const INDUSTRIES: Record<string, string> = {
  furniture: "Furniture", metal_fabrication: "Metal fabrication", food_beverage: "Food & beverage",
  apparel: "Apparel & textile", blank: "Blank workspace",
};
export const industryLabel = (s?: string | null) => (s && INDUSTRIES[s]) || label(s);
