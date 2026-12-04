"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/DataTable";
import { Icon } from "@/components/Icon";
import { Badge, Button, Card, CardHeader, ErrorState, LoadingState, PageHeader, SelectField, TextField } from "@/components/ui";
import { api } from "@/lib/api";
import { label } from "@/lib/format";
import type { ValidationReport } from "@/lib/types";

export default function ValidationPage() {
  const [days, setDays] = useState("");
  const [sev, setSev] = useState("");
  const q = useQuery({
    queryKey: ["validation", days],
    queryFn: () => api.get<ValidationReport>("/planning/validation", { horizon_days: days || undefined }),
  });
  const issues = (q.data?.issues || []).filter((i) => !sev || i.severity === sev);
  return (
    <>
      <PageHeader title="Validation Report" subtitle="Checks planning data for problems that would block or weaken optimisation"
        actions={<>
          <Link className="btn btn-secondary" href="/import"><Icon name="upload" />Import Data</Link>
          <Button icon="refresh" variant="secondary" onClick={() => q.refetch()} loading={q.isFetching}>Re-run Checks</Button>
        </>} />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <div className="import-layout" style={{ maxWidth: "none" }}>
          <Card>
            <CardHeader title={q.data.valid ? "Planning data is ready to schedule" : "Planning data needs attention"}
              sub="Errors block optimisation; warnings may reduce schedule quality."
              action={<Badge tone={q.data.valid ? "success" : "danger"}>{q.data.valid ? "Valid" : "Blocked"}</Badge>} />
            <div className="validation-kpis">
              <div><span className={q.data.valid ? "valid" : "invalid"}><Icon name={q.data.valid ? "check" : "alert"} /></span><b>{q.data.valid ? "Yes" : "No"}</b><small>Ready to optimise</small></div>
              <div><span className="invalid"><Icon name="alert" /></span><b>{q.data.errors}</b><small>Errors</small></div>
              <div><span><Icon name="clock" /></span><b>{q.data.warnings}</b><small>Warnings</small></div>
            </div>
          </Card>
          <Card>
            <DataTable rows={issues} rowKey={(i) => `${i.entity}-${i.entity_ref}-${i.message}`}
              toolbar={<>
                <SelectField srLabel label="Severity" value={sev} onChange={(e) => setSev(e.target.value)} placeholder="All severities" options={[{ value: "error", label: "Errors" }, { value: "warning", label: "Warnings" }]} />
                <TextField aria-label="Horizon days" type="number" min={1} max={90} placeholder="Horizon days (default)" value={days} onChange={(e) => setDays(e.target.value)} />
              </>}
              empty={{ icon: "check", title: "No issues found", message: "All orders, routings and resources passed validation." }}
              columns={[
                { key: "s", header: "Severity", render: (i) => <Badge tone={i.severity === "error" ? "danger" : "warning"}>{label(i.severity)}</Badge> },
                { key: "e", header: "Entity", render: (i) => label(i.entity) },
                { key: "r", header: "Reference", render: (i) => <b>{i.entity_ref}</b> },
                { key: "m", header: "Issue", className: "wrap", render: (i) => i.message },
              ]} />
          </Card>
        </div>
      )}
    </>
  );
}
