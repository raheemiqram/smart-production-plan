import { fmtWeekday } from "@/lib/format";

export function PerformanceBars({ data, labels = ["Planned", "Completed"] }: { data: { date: string; planned: number; completed: number }[]; labels?: [string, string] }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.planned, d.completed]));
  const compact = data.length > 14;
  return (
    <div className="chart-bars" role="img" aria-label={`${labels[0]} vs ${labels[1]} by day`}>
      {data.map((d) => (
        <div className="bar-group" key={d.date} title={`${d.date}: ${d.planned} ${labels[0].toLowerCase()}, ${d.completed} ${labels[1].toLowerCase()}`}>
          <div><i style={{ height: `${(d.planned / max) * 100}%`, width: compact ? 5 : undefined }} /><i style={{ height: `${(d.completed / max) * 100}%`, width: compact ? 5 : undefined }} /></div>
          <span>{compact ? new Date(`${d.date}T12:00:00`).getDate() : fmtWeekday(`${d.date}T12:00:00`).split(" ")[0]}</span>
        </div>
      ))}
      <div className="chart-legend"><span><i className="dot teal" />{labels[0]}</span><span><i className="dot navy" />{labels[1]}</span></div>
    </div>
  );
}

const COLORS: Record<string, string> = { teal: "var(--mint)", amber: "#f5c35f", red: "#f57c7c", navy: "var(--navy-2)" };

export function Donut({ segments, center, sub }: { segments: { label: string; value: number; color: keyof typeof COLORS }[]; center: string; sub: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  let acc = 0;
  const stops = total
    ? segments.map((s) => { const a = (acc / total) * 100; acc += s.value; return `${COLORS[s.color]} ${a}% ${(acc / total) * 100}%`; }).join(",")
    : "#e9eef3 0 100%";
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${stops})` }} role="img" aria-label={`${center} ${sub}`}>
        <span>{center}<small>{sub}</small></span>
      </div>
      <div className="legend-list">
        {segments.map((s) => <span key={s.label}><i className={`dot ${s.color}`} />{s.label} <b>{s.value}</b></span>)}
      </div>
    </div>
  );
}

export function ScoreRing({ value }: { value: number | null }) {
  const v = value ?? 0;
  return (
    <div className="score-ring" style={{ background: `conic-gradient(var(--mint) 0 ${Math.min(100, v)}%, #e9eef3 ${Math.min(100, v)}%)` }}>
      <div>{value === null ? "—" : Math.round(v)}{value !== null && <small>%</small>}</div>
    </div>
  );
}
