"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, FormError, PageHeader, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { displayTimeZone, fmtDateTime, industryLabel, ROLE_LABEL } from "@/lib/format";
import { validatePassword } from "@/lib/validate";
import type { Me } from "@/lib/types";

export default function ProfilePage() {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(me.full_name);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  const [apiErr, setApiErr] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setNameErr("Enter your full name"); return; }
    setSavingName(true); setNameErr(null);
    try { qc.setQueryData(["me"], await api.patch<Me>("/auth/me", { full_name: name.trim() })); toast.success("Your profile has been updated."); }
    catch (err) { setNameErr(errorMessage(err)); } finally { setSavingName(false); }
  };
  const savePw = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!pw.current) errs.current = "Enter your current password";
    const v = validatePassword(pw.next); if (v) errs.next = v;
    if (pw.confirm !== pw.next) errs.confirm = "Passwords do not match";
    setPwErr(errs); setApiErr(null);
    if (Object.keys(errs).length) return;
    setSavingPw(true);
    try { await api.patch<Me>("/auth/me", { current_password: pw.current, new_password: pw.next }); setPw({ current: "", next: "", confirm: "" }); toast.success("Password changed."); }
    catch (err) { setApiErr(errorMessage(err)); } finally { setSavingPw(false); }
  };

  return (
    <>
      <PageHeader title="Profile & Settings" subtitle="Manage your profile, password, and workspace details" />
      <Card>
        <div className="settings-grid">
          <form onSubmit={saveName}>
            <div className="card-title">Personal details</div>
            <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} error={nameErr} />
            <TextField label="Work email" value={me.email} disabled hint="Contact your administrator to change your sign-in email." />
            <Button type="submit" loading={savingName} disabled={name.trim() === me.full_name}>Save Changes</Button>
          </form>
          <div>
            <div className="card-title">Workspace</div>
            <div className="kv-list">
              <div>Company<b>{me.organization?.name ?? "DevPlanner Platform"}</b></div>
              {me.organization && <div>Workspace code<b>{me.organization.slug}</b></div>}
              {me.organization && <div>Industry<b>{industryLabel(me.organization.industry)}</b></div>}
              <div>Time zone<b>{me.organization?.timezone ?? displayTimeZone()}</b></div>
              <div>Role<b>{ROLE_LABEL[me.role]}</b></div>
              {me.department && <div>Department<b>{me.department}</b></div>}
              <div>Last sign-in<b>{fmtDateTime(me.last_login_at)}</b></div>
            </div>
          </div>
          <form onSubmit={savePw}>
            <div className="card-title">Change password</div>
            <TextField label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} error={pwErr.current} />
            <TextField label="New password" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} error={pwErr.next} hint="8+ characters · one number · one uppercase letter" />
            <TextField label="Confirm new password" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} error={pwErr.confirm} />
            <Button type="submit" variant="secondary" loading={savingPw}>Update Password</Button>
            <FormError message={apiErr} />
          </form>
        </div>
      </Card>
    </>
  );
}
