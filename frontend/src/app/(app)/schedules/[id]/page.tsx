"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ScheduleView, useSchedule } from "@/components/ScheduleView";
import { scheduleLabel } from "@/components/domain";
import { PageHeader } from "@/components/ui";
import { Icon } from "@/components/Icon";

export default function ScheduleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const q = useSchedule(id);
  return (
    <>
      <PageHeader title={q.data ? scheduleLabel(q.data) : "Schedule"} subtitle={q.data?.scenario_id ? "What-if scenario result" : "Optimised production schedule"}
        actions={<Link className="btn btn-secondary" href="/schedule"><Icon name="calendar" />Schedule Optimisation</Link>} />
      <ScheduleView id={id} />
    </>
  );
}
