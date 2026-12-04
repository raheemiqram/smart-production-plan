"use client";

import { useState } from "react";
import { AuditTable } from "@/components/AuditTable";
import { Card, PageHeader, SelectField } from "@/components/ui";
import { useAll } from "@/lib/hooks";
import type { Organization } from "@/lib/types";

export default function PlatformAuditPage() {
  const orgs = useAll<Organization>("platform", "/platform/organizations");
  const [org, setOrg] = useState("");
  return (
    <>
      <PageHeader eyebrow="DevPlanner platform" title="Platform Audit" subtitle="Company provisioning, suspensions and other operator actions"
        actions={<SelectField srLabel label="Company" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="All companies" options={(orgs.data || []).map((o) => ({ value: o.id, label: o.name }))} />} />
      <Card><AuditTable path="/platform/audit" queryKey="platform-audit" entityFilter={false} extraParams={{ organization_id: org || undefined }} /></Card>
    </>
  );
}
