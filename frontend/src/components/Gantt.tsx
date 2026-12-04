"use client";

import { useMemo, useState } from "react";
import { fmtDateTime, fmtShortDate, fmtTime, fmtWeekday, statusLabel, tzOffsetMinutes } from "@/lib/format";

export interface GanttItem {
  id: string; order_code: string; operation_name: string; machine_code: string; start_at: string; end_at: string;
  status?: string; quantity?: number; worker_name?: string | null; completed_quantity?: number;
}

const DAY = 86_400_000;

/** Machine-by-time Gantt. Bars are positioned as a percentage of the visible range; "Hours" zoom widens each day. */
export function Gantt({ items, start, end, highlight, onItemClick }: {
  items: GanttItem[]; start: string; end: string; highlight?: string; onItemClick?: (i: GanttItem) => void;
}) {
  const hs = new Date(start).getTime();
  const lastEnd = items.reduce((m, i) => Math.max(m, new Date(i.end_at).getTime()), hs);
  const firstStart = items.reduce((m, i) => Math.min(m, new Date(i.start_at).getTime()), new Date(end).getTime());
  // Show whole days in the company zone, from the first to the last operation (never beyond the horizon end).
  const dayStart = (t: number) => { const off = tzOffsetMinutes(new Date(t)) * 60_000; return t - ((t + off) % DAY + DAY) % DAY; };
  const s = dayStart(Math.max(hs, Math.min(firstStart, new Date(end).getTime())));
  const days = Math.max(1, Math.ceil((Math.max(lastEnd, s + DAY) - s) / DAY));
  const e = s + days * DAY;
  const span = e - s;
  const [zoom, setZoom] = useState<"hours" | "days">(days <= 4 ? "hours" : "days");
  const dayWidth = zoom === "hours" ? 560 : 130;
  const sub = zoom === "hours" ? 6 : 1; // 4-hour grid lines in hour zoom
  const { machines, colorOf, orders } = useMemo(() => {
    const byMachine = new Map<string, GanttItem[]>();
    items.forEach((i) => byMachine.set(i.machine_code, [...(byMachine.get(i.machine_code) || []), i]));
    const ords = [...new Set(items.map((i) => i.order_code))].sort();
    return {
      machines: [...byMachine.entries()].sort(([a], [b]) => a.localeCompare(b)), orders: ords,
      colorOf: (o: string) => `g-${ords.indexOf(o) % 8}`,
    };
  }, [items]);
  const cols = { gridTemplateColumns: `repeat(${days}, 1fr)` };
  const lines = { gridTemplateColumns: `repeat(${days * sub}, 1fr)` };

  return (
    <>
      <div className="gantt-zoom" role="group" aria-label="Timeline zoom">
        <button className={zoom === "hours" ? "active" : ""} onClick={() => setZoom("hours")}>Hours</button>
        <button className={zoom === "days" ? "active" : ""} onClick={() => setZoom("days")}>Days</button>
      </div>
      <div className="gantt-scroll">
        <div className="gantt" style={{ minWidth: Math.max(1000, 150 + days * dayWidth) }} data-testid="gantt">
          <div className="gantt-head">
            <b>Machine / Station</b>
            <div>
              <div className="gantt-days" style={cols}>
                {Array.from({ length: days }).map((_, d) => <span key={d}>{fmtWeekday(new Date(s + d * DAY + DAY / 2))}</span>)}
              </div>
              {zoom === "hours" && (
                <div className="gantt-days gantt-hours" style={lines}>
                  {Array.from({ length: days * sub }).map((_, k) => <span key={k}>{fmtTime(new Date(s + (k * DAY) / sub))}</span>)}
                </div>
              )}
            </div>
          </div>
          {machines.map(([machine, list]) => (
            <div className="gantt-row" key={machine}>
              <b>{machine}</b>
              <div className="gantt-track">
                <div className="grid-lines" style={lines}>{Array.from({ length: days * sub }).map((_, d) => <span key={d} />)}</div>
                {list.map((i) => {
                  const left = ((new Date(i.start_at).getTime() - s) / span) * 100;
                  const width = ((new Date(i.end_at).getTime() - new Date(i.start_at).getTime()) / span) * 100;
                  const dim = highlight && i.order_code !== highlight;
                  return (
                    <button key={i.id} className={`gantt-bar ${colorOf(i.order_code)} status-${i.status || "pending"} ${dim ? "dim" : ""}`}
                      style={{ left: `${Math.max(0, left)}%`, width: `${Math.max(0.3, width)}%` }}
                      title={`${i.order_code} · ${i.operation_name}\n${fmtDateTime(i.start_at)} – ${fmtTime(i.end_at)}${i.worker_name ? `\n${i.worker_name}` : ""}${i.status ? `\n${statusLabel(i.status)}` : ""}`}
                      onClick={() => onItemClick?.(i)} aria-label={`${i.order_code} ${i.operation_name} ${fmtDateTime(i.start_at)}`}>
                      {i.order_code} · {i.operation_name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {orders.length > 0 && (
        <div className="gantt-legend">{orders.slice(0, 16).map((o) => <span key={o}><i className={colorOf(o)} />{o}</span>)}</div>
      )}
    </>
  );
}

const floor2h = (t: number) => {
  const off = tzOffsetMinutes(new Date(t)) * 60_000;
  const local = t + off;
  return local - (local % (2 * 3_600_000)) - off;
};

/** Picks the 10h window (2h-aligned in the company time zone) over the next upcoming operations that covers the most machines. */
function pickWindow(items: GanttItem[]): [number, number] {
  const now = Date.now();
  const sorted = [...items].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const upcoming = sorted.filter((i) => new Date(i.end_at).getTime() >= now);
  const pool = (upcoming.length ? upcoming : sorted).slice(0, 80);
  const len = 10 * 3_600_000;
  let best: [number, number] = [floor2h(new Date(pool[0].start_at).getTime()), 0];
  const candidates = [...new Set(pool.map((i) => floor2h(new Date(i.start_at).getTime())))];
  for (const c of candidates) {
    const machines = new Set(pool.filter((i) => new Date(i.start_at).getTime() < c + len && new Date(i.end_at).getTime() > c).map((i) => i.machine_code)).size;
    if (machines > best[1]) best = [c, machines];
    if (machines >= 5) break;
  }
  return [best[0], best[0] + len];
}

/** Compact timeline for dashboards and approval previews: first ~5 machines over a 10h window with 2h ticks. */
export function MiniTimeline({ items, maxRows = 5 }: { items: GanttItem[]; maxRows?: number }) {
  if (!items.length) return null;
  const [s, e] = pickWindow(items);
  const span = e - s;
  const inWindow = items.filter((i) => new Date(i.start_at).getTime() < e && new Date(i.end_at).getTime() > s);
  const byMachine = new Map<string, GanttItem[]>();
  inWindow.forEach((i) => byMachine.set(i.machine_code, [...(byMachine.get(i.machine_code) || []), i]));
  const rows = [...byMachine.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, maxRows);
  const ticks = Array.from({ length: 5 }, (_, k) => s + (span * k) / 5);
  const colors = ["timeline-teal", "timeline-blue", "timeline-purple"];
  return (
    <div className="timeline" data-testid="mini-timeline">
      <div className="timeline-head"><span>Resource · {fmtShortDate(new Date(s))}</span>{ticks.map((t) => <span key={t}>{fmtTime(new Date(t))}</span>)}</div>
      {rows.map(([machine, list], r) => (
        <div className="timeline-row" key={machine}>
          <b>{machine}</b>
          <div className="timeline-track">
            {list.map((i, k) => {
              const a = Math.max(s, new Date(i.start_at).getTime());
              const b = Math.min(e, new Date(i.end_at).getTime());
              return (
                <span key={i.id} className={`timeline-bar ${colors[(r + k) % 3]}`} title={`${i.order_code} · ${i.operation_name} · ${fmtDateTime(i.start_at)}–${fmtTime(i.end_at)}`}
                  style={{ left: `${((a - s) / span) * 100}%`, width: `${Math.max(1, ((b - a) / span) * 100)}%` }}>
                  {i.order_code} · {i.operation_name}
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
