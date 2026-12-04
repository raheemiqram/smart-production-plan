"use client";

import { useMemo } from "react";
import { fmtDateTime, fmtTime, fmtWeekday, statusLabel } from "@/lib/format";

export interface GanttItem {
  id: string; order_code: string; operation_name: string; machine_code: string; start_at: string; end_at: string;
  status?: string; quantity?: number; worker_name?: string | null; completed_quantity?: number;
}

const DAY = 86_400_000;

/** Machine-by-time Gantt. Bars are positioned as a percentage of the horizon. */
export function Gantt({ items, start, end, highlight, onItemClick }: {
  items: GanttItem[]; start: string; end: string; highlight?: string; onItemClick?: (i: GanttItem) => void;
}) {
  const s = new Date(start).getTime();
  const e = Math.max(new Date(end).getTime(), s + DAY);
  const span = e - s;
  const days = Math.max(1, Math.ceil(span / DAY));
  const { machines, colorOf } = useMemo(() => {
    const byMachine = new Map<string, GanttItem[]>();
    items.forEach((i) => byMachine.set(i.machine_code, [...(byMachine.get(i.machine_code) || []), i]));
    const orders = [...new Set(items.map((i) => i.order_code))].sort();
    return {
      machines: [...byMachine.entries()].sort(([a], [b]) => a.localeCompare(b)),
      colorOf: (o: string) => `g-${orders.indexOf(o) % 8}`,
    };
  }, [items]);
  const cols = { gridTemplateColumns: `repeat(${days}, 1fr)` };
  const orders = [...new Set(items.map((i) => i.order_code))].sort();

  return (
    <>
      <div className="gantt-scroll">
        <div className="gantt" style={{ minWidth: Math.max(1000, 150 + days * 130) }} data-testid="gantt">
          <div className="gantt-head">
            <b>Machine / Station</b>
            <div className="gantt-days" style={cols}>
              {Array.from({ length: days }).map((_, d) => <span key={d}>{fmtWeekday(new Date(s + d * DAY))}</span>)}
            </div>
          </div>
          {machines.map(([machine, list]) => (
            <div className="gantt-row" key={machine}>
              <b>{machine}</b>
              <div className="gantt-track">
                <div className="grid-lines" style={cols}>{Array.from({ length: days }).map((_, d) => <span key={d} />)}</div>
                {list.map((i) => {
                  const left = ((new Date(i.start_at).getTime() - s) / span) * 100;
                  const width = ((new Date(i.end_at).getTime() - new Date(i.start_at).getTime()) / span) * 100;
                  const dim = highlight && i.order_code !== highlight;
                  return (
                    <button key={i.id} className={`gantt-bar ${colorOf(i.order_code)} status-${i.status || "pending"} ${dim ? "dim" : ""}`}
                      style={{ left: `${Math.max(0, left)}%`, width: `${Math.max(0.4, width)}%` }}
                      title={`${i.order_code} · ${i.operation_name}\n${fmtDateTime(i.start_at)} – ${fmtTime(i.end_at)}${i.worker_name ? `\n${i.worker_name}` : ""}${i.status ? `\n${statusLabel(i.status)}` : ""}`}
                      onClick={() => onItemClick?.(i)}>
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

/** Compact timeline for dashboards and approval previews (one row per machine, single window). */
export function MiniTimeline({ items, start, end, maxRows = 5 }: { items: GanttItem[]; start?: string; end?: string; maxRows?: number }) {
  if (!items.length) return null;
  const times = items.flatMap((i) => [new Date(i.start_at).getTime(), new Date(i.end_at).getTime()]);
  const s = start ? new Date(start).getTime() : Math.min(...times);
  const e = end ? new Date(end).getTime() : Math.max(...times);
  const span = Math.max(e - s, 3_600_000);
  const byMachine = new Map<string, GanttItem[]>();
  items.forEach((i) => byMachine.set(i.machine_code, [...(byMachine.get(i.machine_code) || []), i]));
  const rows = [...byMachine.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, maxRows);
  const ticks = Array.from({ length: 5 }, (_, k) => s + (span * k) / 5);
  const multiDay = span > DAY;
  const colors = ["timeline-teal", "timeline-blue", "timeline-purple"];
  return (
    <div className="timeline">
      <div className="timeline-head"><span>Resource</span>{ticks.map((t) => <span key={t}>{multiDay ? fmtWeekday(new Date(t)) : fmtTime(new Date(t))}</span>)}</div>
      {rows.map(([machine, list], r) => (
        <div className="timeline-row" key={machine}>
          <b>{machine}</b>
          <div className="timeline-track">
            {list.map((i, k) => {
              const left = ((new Date(i.start_at).getTime() - s) / span) * 100;
              const width = ((new Date(i.end_at).getTime() - new Date(i.start_at).getTime()) / span) * 100;
              if (left > 100 || left + width < 0) return null;
              return (
                <span key={i.id} className={`timeline-bar ${colors[(r + k) % 3]}`} title={`${i.order_code} · ${i.operation_name} · ${fmtTime(i.start_at)}–${fmtTime(i.end_at)}`}
                  style={{ left: `${Math.max(0, left)}%`, width: `${Math.min(100 - Math.max(0, left), Math.max(1, width))}%` }}>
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
