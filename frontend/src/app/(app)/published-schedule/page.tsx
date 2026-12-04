"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ItemStatusModal, scheduleLabel, StatusPill } from "@/components/domain";
import { Icon } from "@/components/Icon";
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, SelectField } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dayKey, fmtDateTime, fmtTime, withCode } from "@/lib/format";
import { useAll } from "@/lib/hooks";
import type { Machine, ScheduleDetail, ScheduleItem } from "@/lib/types";

export default function PublishedSchedulePage() {
  const { can } = useAuth();
  const router = useRouter();
  const canUpdate = can("execution:update");
  const machines = useAll<Machine>("machines", "/planning/machines");
  const [machine, setMachine] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [editing, setEditing] = useState<ScheduleItem | null>(null);
  // Machine filter is applied by the API; days are grouped client-side in the company time zone.
  const q = useQuery({
    queryKey: ["published", machine],
    queryFn: () => api.get<ScheduleDetail | null>("/schedules/published", { machine_id: machine || undefined }),
  });
  const s = q.data;
  const days = useMemo(() => {
    const keys = [...new Set((s?.items || []).map((i) => dayKey(i.start_at)))].sort();
    return keys;
  }, [s]);
  const today = dayKey(new Date());
  const activeDay = day && days.includes(day) ? day : days.find((d) => d >= today) || days[0];
  const items = (s?.items || []).filter((i) => dayKey(i.start_at) === activeDay).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const toneCls = (i: ScheduleItem) => (i.status === "in_progress" ? "current" : "");

  return (
    <>
      <PageHeader title="Approved Schedule" subtitle={s ? `${scheduleLabel(s)} · Approved & published ${fmtDateTime(s.published_at)}` : "Current published production plan"}
        actions={<SelectField srLabel label="Machine" value={machine} onChange={(e) => setMachine(e.target.value)} placeholder="All machines"
          options={(machines.data || []).map((m) => ({ value: m.id, label: withCode(m.code, m.name) }))} />} />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !s ? (
        <Card><EmptyState icon="calendar" title="No published schedule" message="Once a manager approves and publishes a schedule it will appear here." /></Card>
      ) : (
        <>
          <div className="schedule-date-strip" role="tablist" aria-label="Schedule day">
            {days.map((d) => {
              const date = new Date(`${d}T12:00:00`);
              return (
                <button key={d} role="tab" aria-selected={d === activeDay} className={d === activeDay ? "active" : ""} onClick={() => setDay(d)}>
                  <small>{date.toLocaleDateString("en-GB", { weekday: "short" })}</small><b>{date.getDate()}</b>
                </button>
              );
            })}
          </div>
          {items.length ? (
            <div className="mobile-task-list" data-testid="published-items">
              {items.map((i) => (
                <Card key={i.id} className={`mobile-task ${toneCls(i)}`} role={canUpdate ? "button" : undefined} tabIndex={canUpdate ? 0 : undefined}
                  onClick={canUpdate ? () => setEditing(i) : undefined} onKeyDown={(e) => { if (canUpdate && e.key === "Enter") setEditing(i); }}
                  aria-label={`${i.order_code} ${i.operation_name}`}>
                  <div className="task-card-head"><StatusPill status={i.status} /><span>{i.order_code}</span></div>
                  <div className="task-name">{i.operation_name}</div>
                  <div className="task-meta">
                    <span><Icon name="clock" size={14} />{fmtTime(i.start_at)} – {fmtTime(i.end_at)}</span>
                    <span><Icon name="machine" size={14} />{i.machine_code}{i.worker_name ? ` · ${i.worker_name}` : ""}</span>
                    <span><Icon name="check" size={14} />{i.completed_quantity} / {i.quantity} {i.product_code}</span>
                  </div>
                </Card>
              ))}
            </div>
          ) : <Card className="mb-4"><EmptyState icon="calendar" title="Nothing scheduled" message={machine ? "No operations for this machine." : "No operations on this day."} /></Card>}
          <Card className="schedule-safety">
            <Icon name="alert" />
            <div><b>Need to report a delay or breakdown?</b><span>Your report notifies the planning team. It does not replace this published schedule.</span></div>
            <Button variant="secondary" onClick={() => router.push("/exceptions")}>Report Issue</Button>
          </Card>
        </>
      )}
      {editing && <ItemStatusModal item={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
