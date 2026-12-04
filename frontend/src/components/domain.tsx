"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { statusLabel, toneFor } from "@/lib/format";
import type { ItemStatus, ScheduleItem } from "@/lib/types";
import { useToast } from "./Toast";
import { Badge, Button, FormError, Modal, SelectField, TextField } from "./ui";

export function StatusPill({ status }: { status?: string | null }) {
  return <Badge tone={toneFor(status)}>{statusLabel(status)}</Badge>;
}

export function scheduleLabel(s: { name: string; version: number }) {
  return `${s.name}${/v\d+$/.test(s.name) ? "" : ` · v${s.version}`}`;
}

export function kpi(list: { key: string; value: number }[] | undefined, key: string): number | null {
  return list?.find((k) => k.key === key)?.value ?? null;
}

/** Shared mutation for supervisors/planners updating execution status of a published schedule item. */
export function useItemStatus() {
  const qc = useQueryClient();
  const toast = useToast();
  return async (id: string, status: ItemStatus, completed_quantity?: number) => {
    try {
      await api.patch<ScheduleItem>(`/schedules/items/${id}`, { status, completed_quantity: completed_quantity ?? null });
      await Promise.all([["dashboard"], ["published"], ["reports"]].map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(`Operation marked as ${statusLabel(status).toLowerCase()}.`);
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };
}

export function ItemStatusModal({ item, onClose }: {
  item: { id: string; order_code: string; operation_name: string; machine_code: string; quantity: number; completed_quantity: number; status: ItemStatus };
  onClose: () => void;
}) {
  const update = useItemStatus();
  const [status, setStatus] = useState<ItemStatus>(item.status);
  const [qty, setQty] = useState(String(item.completed_quantity ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 0 || n > item.quantity) { setError(`Completed quantity must be between 0 and ${item.quantity}.`); return; }
    setBusy(true); setError(null);
    try { await update(item.id, status, status === "done" && n === 0 ? item.quantity : n); onClose(); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Update operation status" sub={`${item.order_code} · ${item.operation_name} · ${item.machine_code}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon="check" loading={busy} onClick={save}>Save Update</Button></>}>
      <div className="modal-grid">
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as ItemStatus)}
          options={[{ value: "pending", label: "Pending" }, { value: "in_progress", label: "In progress" }, { value: "done", label: "Done" }, { value: "blocked", label: "Blocked" }]} />
        <TextField label={`Completed quantity (of ${item.quantity})`} type="number" min={0} max={item.quantity} value={qty} onChange={(e) => setQty(e.target.value)} />
      </div>
      <FormError message={error} />
    </Modal>
  );
}
