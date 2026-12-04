"use client";

import { AuditTable } from "@/components/AuditTable";
import { Card, PageHeader } from "@/components/ui";

export default function AuditPage() {
  return (
    <>
      <PageHeader title="Audit Log" subtitle="Trace role, schedule, and configuration changes" />
      <Card><AuditTable path="/audit" queryKey="audit" /></Card>
    </>
  );
}
