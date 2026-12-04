"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FieldSpec } from "@/components/EntityForm";
import { ResourceCrud } from "@/components/ResourceCrud";
import { StatusPill } from "@/components/domain";
import { Badge, Button, Card, PageHeader, SelectField } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { fmtDate, PRIORITY_LABEL, priorityTone, withCode } from "@/lib/format";
import { byId, useAll, useUrlParam } from "@/lib/hooks";
import type { Product, ProductionOrder } from "@/lib/types";

const STATUSES = [
  { value: "open", label: "Open" }, { value: "planned", label: "Planned" }, { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" },
];
const PRIORITIES = [5, 4, 3, 2, 1].map((p) => ({ value: String(p), label: `${p} · ${PRIORITY_LABEL(p)}` }));

export default function OrdersPage() {
  const { can } = useAuth();
  const router = useRouter();
  const canWrite = can("planning:write");
  const products = useAll<Product>("products", "/planning/products");
  const productMap = byId(products.data);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const wantsNew = useUrlParam("new") === "1";
  const [creating, setCreating] = useState<boolean | null>(null);

  const fields: FieldSpec[] = [
    { name: "code", label: "Order ID", required: true, placeholder: "e.g. ORD-101" },
    { name: "product_id", label: "Product", type: "select", required: true, options: (products.data || []).map((p) => ({ value: p.id, label: withCode(p.code, p.name) })) },
    { name: "quantity", label: "Quantity", type: "number", required: true, min: 1, integer: true },
    { name: "due_at", label: "Due date", type: "datetime", required: true },
    { name: "priority", label: "Priority", type: "select", required: true, options: PRIORITIES, default: "3" },
    { name: "status", label: "Status", type: "select", required: true, options: STATUSES, default: "open" },
    { name: "customer", label: "Customer", placeholder: "Optional" },
    { name: "release_at", label: "Release date (earliest start)", type: "datetime" },
  ];

  return (
    <>
      <PageHeader title="Production Orders" subtitle="Manage demand, priorities, and delivery commitments"
        actions={canWrite && <>
          <Button variant="secondary" icon="upload" onClick={() => router.push("/import?entity=orders")}>Import CSV</Button>
          <Button icon="plus" onClick={() => setCreating(true)}>Add Order</Button>
        </>} />
      <Card>
        <ResourceCrud<ProductionOrder>
          creating={creating ?? (wantsNew && canWrite)} setCreating={(v) => { setCreating(v); if (!v && wantsNew) router.replace("/orders"); }}
          cfg={{
            path: "/planning/orders", queryKey: "orders", noun: "order", addLabel: "Add Production Order", canWrite,
            label: (o) => o.code, searchPlaceholder: "Search orders or customers…", invalidate: ["validation"],
            filter: status ? `status:${status}` : priority ? `priority:${priority}` : undefined,
            rowFilter: status && priority ? (o) => String(o.priority) === priority : undefined,
            fields,
            toolbar: <>
              <SelectField srLabel label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUSES} placeholder="All statuses" />
              <SelectField srLabel label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={PRIORITIES} placeholder="All priorities" />
            </>,
            columns: [
              { key: "code", header: "Order ID", render: (o) => <b>{o.code}</b> },
              { key: "product", header: "Product", render: (o) => productMap.get(o.product_id)?.name ?? "…" },
              { key: "customer", header: "Customer", render: (o) => o.customer || "—" },
              { key: "qty", header: "Quantity", render: (o) => `${o.quantity} ${productMap.get(o.product_id)?.unit ?? "units"}` },
              { key: "due", header: "Due date", render: (o) => fmtDate(o.due_at) },
              { key: "priority", header: "Priority", render: (o) => <Badge tone={priorityTone(o.priority)}>{PRIORITY_LABEL(o.priority)}</Badge> },
              { key: "status", header: "Status", render: (o) => <StatusPill status={o.status} /> },
            ],
          }} />
      </Card>
    </>
  );
}
