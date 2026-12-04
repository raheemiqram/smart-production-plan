"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, SearchBox } from "@/components/DataTable";
import { EntityFormModal, type FieldSpec } from "@/components/EntityForm";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { Badge, Button, Card, ConfirmDialog, PageHeader, SelectField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { fmtDate, relTime, ROLE_LABEL } from "@/lib/format";
import { usePagedList, useUrlParam } from "@/lib/hooks";
import type { UserRead } from "@/lib/types";
import { validatePassword } from "@/lib/validate";

const ROLES = ["planner", "manager", "supervisor", "admin"].map((r) => ({ value: r, label: ROLE_LABEL[r] }));
const isPending = (u: UserRead) => !u.is_active && !u.last_login_at;

export default function UsersPage() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [role, setRole] = useState("");
  const urlStatus = useUrlParam("status");
  const [statusPick, setStatus] = useState<string | null>(null);
  const status = statusPick ?? urlStatus ?? "";
  const wantsNew = useUrlParam("new") === "1";
  const [creatingState, setCreating] = useState<boolean | null>(null);
  const creating = creatingState ?? wantsNew;
  const [editing, setEditing] = useState<UserRead | null>(null);
  const [toggling, setToggling] = useState<UserRead | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { query, q, setQ, pagination } = usePagedList<UserRead>("users", "/users", { role: role || undefined, is_active: status === "active" ? true : status ? false : undefined }, 10);
  const rows = status === "pending" ? query.data?.items.filter(isPending) : status === "inactive" ? query.data?.items.filter((u) => !isPending(u)) : query.data?.items;
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["users"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);

  const activate = async (u: UserRead) => {
    setBusy(u.id);
    try { await api.patch(`/users/${u.id}`, { is_active: true }); await refresh(); toast.success(`${u.full_name} can now sign in.`, "Account activated"); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  const createFields: FieldSpec[] = [
    { name: "full_name", label: "Full name", required: true }, { name: "email", label: "Work email", required: true },
    { name: "role", label: "Role", type: "select", required: true, options: ROLES, default: "supervisor" }, { name: "department", label: "Department" },
    { name: "password", label: "Temporary password", required: true, hint: "Share securely; the user can change it in Profile.", full: true },
  ];
  const editFields: FieldSpec[] = [
    { name: "full_name", label: "Full name", required: true }, { name: "role", label: "Role", type: "select", required: true, options: ROLES },
    { name: "department", label: "Department" }, { name: "is_active", label: "Account active", type: "checkbox" },
  ];

  return (
    <>
      <PageHeader title="User Management" subtitle="Manage access, roles, and account status for your company"
        actions={<Button icon="plus" onClick={() => setCreating(true)}>Add User</Button>} />
      <Card>
        <DataTable rows={rows} rowKey={(u) => u.id} loading={query.isLoading} error={query.error} onRetry={() => query.refetch()}
          pagination={pagination && { ...pagination, noun: "users" }}
          toolbar={<>
            <SearchBox value={q} onChange={setQ} placeholder="Search users by name or email…" />
            <SelectField srLabel label="Role" value={role} onChange={(e) => setRole(e.target.value)} options={ROLES} placeholder="All roles" />
            <SelectField srLabel label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses"
              options={[{ value: "active", label: "Active" }, { value: "pending", label: "Pending activation" }, { value: "inactive", label: "Deactivated" }]} />
          </>}
          empty={{ icon: "users", title: "No users match these filters" }}
          columns={[
            { key: "n", header: "User", render: (u) => <b>{u.full_name}{u.id === me.id && <Badge tone="info" className="ml-2">You</Badge>}</b> },
            { key: "e", header: "Email", render: (u) => u.email },
            { key: "r", header: "Role", render: (u) => ROLE_LABEL[u.role] },
            { key: "d", header: "Department", render: (u) => u.department || "—" },
            { key: "s", header: "Status", render: (u) => u.is_active ? <Badge tone="success">Active</Badge> : isPending(u) ? <Badge tone="warning">Pending</Badge> : <Badge tone="neutral">Deactivated</Badge> },
            { key: "l", header: "Last active", render: (u) => u.last_login_at ? relTime(u.last_login_at) : `Joined ${fmtDate(u.created_at)}` },
            { key: "a", header: "", render: (u) => (
              <div className="row-actions">
                {!u.is_active && <Button className="btn-sm" icon="check" loading={busy === u.id} onClick={() => activate(u)}>Activate</Button>}
                <button className="more-btn" onClick={() => setEditing(u)} aria-label={`Edit ${u.full_name}`}><Icon name="edit" size={16} /></button>
                {u.is_active && u.id !== me.id && <button className="more-btn" onClick={() => setToggling(u)} aria-label={`Deactivate ${u.full_name}`} title="Deactivate"><Icon name="close" size={16} /></button>}
              </div>
            ) },
          ]} />
      </Card>
      {creating && (
        <EntityFormModal title="Add user" sub="The account is active immediately. Share the temporary password securely." fields={createFields}
          onClose={() => { setCreating(false); if (wantsNew) router.replace("/users"); }} submitLabel="Create User"
          onSubmit={async (body) => {
            const pw = validatePassword(String(body.password)); if (pw) throw new Error(`Password: ${pw}`);
            const u = await api.post<UserRead>("/users", body); await refresh(); toast.success(`${u.full_name} added as ${ROLE_LABEL[u.role]}.`);
          }} />
      )}
      {editing && (
        <EntityFormModal title="Edit user" sub={editing.email} fields={editFields} initial={editing as unknown as Record<string, unknown>} onClose={() => setEditing(null)}
          onSubmit={async (body) => { await api.patch(`/users/${editing.id}`, body); await refresh(); toast.success(`${editing.full_name} updated.`); }} />
      )}
      {toggling && (
        <ConfirmDialog danger title="Deactivate account?" confirmLabel="Deactivate" onClose={() => setToggling(null)}
          message={<><b>{toggling.full_name}</b> will no longer be able to sign in. You can reactivate the account later.</>}
          onConfirm={async () => { await api.patch(`/users/${toggling.id}`, { is_active: false }); await refresh(); toast.success(`${toggling.full_name} deactivated.`); }} />
      )}
    </>
  );
}
