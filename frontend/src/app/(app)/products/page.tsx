"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, SearchBox } from "@/components/DataTable";
import { EntityFormModal, type FieldSpec } from "@/components/EntityForm";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate, num, withCode } from "@/lib/format";
import { byId, useAll } from "@/lib/hooks";
import type { BomLine, Machine, Material, Page, Product, RoutingOperation } from "@/lib/types";

const productFields: FieldSpec[] = [
  { name: "code", label: "Product code", required: true, placeholder: "e.g. PRD-010" },
  { name: "name", label: "Name", required: true },
  { name: "unit", label: "Unit", required: true, default: "pcs" },
  { name: "description", label: "Description", type: "textarea" },
];

type Dialog =
  | { kind: "product"; item?: Product } | { kind: "op"; item?: RoutingOperation } | { kind: "bom"; item?: BomLine }
  | { kind: "delete-product"; item: Product } | { kind: "delete-op"; item: RoutingOperation } | { kind: "delete-bom"; item: BomLine };

export default function ProductsPage() {
  const { can } = useAuth();
  const canWrite = can("planning:write");
  const qc = useQueryClient();
  const toast = useToast();
  const products = useAll<Product>("products", "/planning/products");
  const machines = useAll<Machine>("machines", "/planning/machines");
  const materials = useAll<Material>("materials", "/planning/materials");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const list = (products.data || []).filter((p) => `${p.code} ${p.name}`.toLowerCase().includes(q.toLowerCase()));
  const selected = products.data?.find((p) => p.id === selectedId) || list[0];

  const ops = useQuery({
    queryKey: ["routing", selected?.id], enabled: !!selected,
    queryFn: async () => (await api.get<Page<RoutingOperation>>("/planning/routing-operations", { filter: `product_id:${selected!.id}`, limit: 500 })).items.sort((a, b) => a.sequence - b.sequence),
  });
  const bom = useQuery({
    queryKey: ["bom", selected?.id], enabled: !!selected,
    queryFn: async () => (await api.get<Page<BomLine>>("/planning/bom", { filter: `product_id:${selected!.id}`, limit: 500 })).items,
  });
  const matMap = byId(materials.data);
  const machineTypes = [...new Set((machines.data || []).map((m) => m.machine_type))].sort();
  const machinesFor = (type: string) => (machines.data || []).filter((m) => m.machine_type === type && m.is_active).map((m) => m.code).join(" / ") || "No active machine of this type";
  const refresh = (...keys: string[]) => Promise.all([...keys, "validation"].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  const opFields: FieldSpec[] = [
    { name: "sequence", label: "Sequence", type: "number", required: true, min: 1, integer: true, default: String((ops.data?.at(-1)?.sequence ?? 0) + 10) },
    { name: "name", label: "Operation", required: true, placeholder: "e.g. Cutting" },
    { name: "machine_type", label: "Machine type", type: "select", required: true, options: machineTypes },
    { name: "required_skill", label: "Required skill", placeholder: "Optional" },
    { name: "setup_minutes", label: "Setup (minutes)", type: "number", min: 0, integer: true, default: "0" },
    { name: "run_minutes_per_unit", label: "Run time per unit (minutes)", type: "number", required: true, min: 0.01 },
  ];
  const bomFields: FieldSpec[] = [
    { name: "material_id", label: "Material", type: "select", required: true, options: (materials.data || []).map((m) => ({ value: m.id, label: `${withCode(m.code, m.name)} · ${m.unit}` })) },
    { name: "qty_per_unit", label: "Quantity per unit", type: "number", required: true, min: 0.0001 },
  ];

  if (products.isLoading) return <LoadingState label="Loading products…" />;
  if (products.error) return <ErrorState error={products.error} onRetry={() => products.refetch()} />;

  return (
    <>
      <PageHeader title="Products & Routings" subtitle="Define required manufacturing steps, eligible resources and materials"
        actions={canWrite && <Button icon="plus" onClick={() => setDialog({ kind: "product" })}>Add Product</Button>} />
      {!products.data?.length ? (
        <Card><EmptyState icon="route" title="No products yet" message="Add a product or import products and routings from CSV." action={canWrite && <Button icon="plus" onClick={() => setDialog({ kind: "product" })}>Add Product</Button>} /></Card>
      ) : (
        <div className="product-layout">
          <Card className="product-list">
            <CardHeader title="Products" sub={`${products.data.length} products`} />
            <SearchBox value={q} onChange={setQ} placeholder="Search products…" />
            {list.map((p) => (
              <button key={p.id} className={selected?.id === p.id ? "active" : ""} onClick={() => setSelectedId(p.id)} aria-pressed={selected?.id === p.id}>
                <span className="product-thumb">{p.name.slice(0, 2).toUpperCase()}</span>
                <div><b>{p.name}</b><small>{p.code} · {p.unit}</small></div><Icon name="arrow" size={16} />
              </button>
            ))}
            {!list.length && <EmptyState icon="search" title="No match" />}
          </Card>
          {selected && (
            <Card className="routing-card">
              <CardHeader title={`${selected.name} routing`} sub={`${selected.code} · Updated ${fmtDate(selected.updated_at)}${selected.description ? ` · ${selected.description}` : ""}`}
                action={canWrite && <div className="flex gap-2">
                  <Button variant="secondary" className="btn-sm" icon="edit" onClick={() => setDialog({ kind: "product", item: selected })}>Edit</Button>
                  <Button variant="danger" className="btn-sm" icon="trash" onClick={() => setDialog({ kind: "delete-product", item: selected })}>Delete</Button>
                </div>} />
              {ops.isLoading ? <LoadingState rows={2} /> : ops.error ? <ErrorState error={ops.error} onRetry={() => ops.refetch()} /> : ops.data?.length ? (
                <div className="routing-scroll">
                  <div className="routing-flow" style={{ gridTemplateColumns: `repeat(${ops.data.length}, minmax(190px,1fr))`, minWidth: ops.data.length * 218 }}>
                    {ops.data.map((op, i) => (
                      <div className="routing-step" key={op.id}>
                        <div className="flex items-center justify-between">
                          <span className="routing-number">{String(i + 1).padStart(2, "0")}</span>
                          {canWrite && <span className="flex gap-1">
                            <button className="more-btn" onClick={() => setDialog({ kind: "op", item: op })} aria-label={`Edit ${op.name}`}><Icon name="edit" size={15} /></button>
                            <button className="more-btn" onClick={() => setDialog({ kind: "delete-op", item: op })} aria-label={`Delete ${op.name}`}><Icon name="trash" size={15} /></button>
                          </span>}
                        </div>
                        <div className="routing-operation"><small>Operation · seq {op.sequence}</small><b>{op.name}</b></div>
                        <div className="routing-machine"><small>Eligible machines ({op.machine_type})</small><b>{machinesFor(op.machine_type)}</b>{op.required_skill && <small style={{ marginTop: 6 }}>Skill: {op.required_skill}</small>}</div>
                        <div className="routing-duration"><small>Processing time</small><Badge tone="neutral">{op.setup_minutes} min setup + {num(op.run_minutes_per_unit, 2)} min/unit</Badge></div>
                        {i < ops.data!.length - 1 && <i className="routing-connector" />}
                      </div>
                    ))}
                  </div>
                </div>
              ) : <EmptyState icon="route" title="No routing operations" message="Add the manufacturing steps for this product." />}
              {canWrite && <div className="mb-4"><Button variant="secondary" icon="plus" onClick={() => setDialog({ kind: "op" })}>Add Operation</Button></div>}
              <div className="routing-note"><Icon name="alert" /><span>This routing defines the required operation sequence and eligible machine types. Actual time slots are assigned during optimisation.</span></div>
              <CardHeader title="Material requirements (BOM)" action={canWrite && <Button variant="secondary" className="btn-sm" icon="plus" onClick={() => setDialog({ kind: "bom" })}>Add Material</Button>} />
              <DataTable rows={bom.data} rowKey={(b) => b.id} loading={bom.isLoading} error={bom.error} onRetry={() => bom.refetch()} minWidth={520}
                empty={{ icon: "orders", title: "No materials defined", message: "Materials are optional; add them to enforce stock constraints." }}
                columns={[
                  { key: "m", header: "Material", render: (b) => <b>{matMap.get(b.material_id)?.name ?? "…"}</b> },
                  { key: "q", header: "Quantity / unit", render: (b) => `${num(b.qty_per_unit, 3)} ${matMap.get(b.material_id)?.unit ?? ""}` },
                  { key: "s", header: "Current stock", render: (b) => { const m = matMap.get(b.material_id); return m ? `${num(m.on_hand_qty)} ${m.unit}` : "—"; } },
                  { key: "st", header: "Status", render: (b) => { const m = matMap.get(b.material_id); return m && m.on_hand_qty > 0 ? <Badge tone="success">Available</Badge> : <Badge tone="warning">Out of stock</Badge>; } },
                  ...(canWrite ? [{ key: "a", header: "", render: (b: BomLine) => <div className="row-actions">
                    <button className="more-btn" onClick={() => setDialog({ kind: "bom", item: b })} aria-label="Edit material line"><Icon name="edit" size={15} /></button>
                    <button className="more-btn" onClick={() => setDialog({ kind: "delete-bom", item: b })} aria-label="Delete material line"><Icon name="trash" size={15} /></button>
                  </div> }] : []),
                ]} />
            </Card>
          )}
        </div>
      )}

      {dialog?.kind === "product" && (
        <EntityFormModal title={dialog.item ? "Edit product" : "Add product"} fields={productFields} initial={dialog.item as unknown as Record<string, unknown>} onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            const r = dialog.item ? await api.patch<Product>(`/planning/products/${dialog.item.id}`, body) : await api.post<Product>("/planning/products", body);
            await refresh("products"); setSelectedId(r.id); toast.success(`${r.name} saved.`);
          }} />
      )}
      {dialog?.kind === "op" && selected && (
        <EntityFormModal title={dialog.item ? "Edit operation" : "Add routing operation"} sub={selected.name} fields={opFields} initial={dialog.item as unknown as Record<string, unknown>} onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            if (dialog.item) await api.patch(`/planning/routing-operations/${dialog.item.id}`, body);
            else await api.post("/planning/routing-operations", { ...body, product_id: selected.id });
            await refresh("routing"); toast.success("Routing saved.");
          }} />
      )}
      {dialog?.kind === "bom" && selected && (
        <EntityFormModal title={dialog.item ? "Edit material line" : "Add material"} sub={selected.name} fields={bomFields} initial={dialog.item as unknown as Record<string, unknown>} onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            if (dialog.item) await api.patch(`/planning/bom/${dialog.item.id}`, body);
            else await api.post("/planning/bom", { ...body, product_id: selected.id });
            await refresh("bom"); toast.success("Bill of materials saved.");
          }} />
      )}
      {dialog?.kind === "delete-product" && (
        <ConfirmDialog danger title="Delete product?" confirmLabel="Delete" onClose={() => setDialog(null)}
          message={<>Delete <b>{dialog.item.name}</b>? Products referenced by orders cannot be deleted.</>}
          onConfirm={async () => { await api.del(`/planning/products/${dialog.item.id}`); setSelectedId(null); await refresh("products"); toast.success("Product deleted."); }} />
      )}
      {dialog?.kind === "delete-op" && (
        <ConfirmDialog danger title="Delete operation?" confirmLabel="Delete" onClose={() => setDialog(null)} message={<>Remove <b>{dialog.item.name}</b> from this routing?</>}
          onConfirm={async () => { await api.del(`/planning/routing-operations/${dialog.item.id}`); await refresh("routing"); toast.success("Operation removed."); }} />
      )}
      {dialog?.kind === "delete-bom" && (
        <ConfirmDialog danger title="Remove material?" confirmLabel="Remove" onClose={() => setDialog(null)} message="This material will no longer be required for this product."
          onConfirm={async () => { await api.del(`/planning/bom/${dialog.item.id}`); await refresh("bom"); toast.success("Material removed."); }} />
      )}
    </>
  );
}
