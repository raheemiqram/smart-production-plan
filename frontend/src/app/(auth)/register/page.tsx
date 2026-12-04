"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { Logo } from "@/components/Logo";
import { Button, Checkbox, FormError, SelectField, TextField } from "@/components/ui";
import { errorMessage, request } from "@/lib/api";
import { validatePassword } from "@/lib/validate";

type Form = { full_name: string; email: string; company_code: string; department: string; requested_role: string; password: string; confirm: string };
const empty: Form = { full_name: "", email: "", company_code: "", department: "", requested_role: "supervisor", password: "", confirm: "" };

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState<Form>(empty);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!f.full_name.trim()) errs.full_name = "Enter your full name";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) errs.email = "Enter a valid work email";
    if (!/^[a-z0-9-]{2,}$/.test(f.company_code.trim())) errs.company_code = "Enter the workspace code from your administrator (e.g. moratuwa-furniture)";
    const pw = validatePassword(f.password);
    if (pw) errs.password = pw;
    if (f.confirm !== f.password) errs.confirm = "Passwords do not match";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setApiError(null);
    try {
      await request("/auth/register", { method: "POST", auth: false, body: {
        full_name: f.full_name.trim(), email: f.email.trim(), password: f.password, company_code: f.company_code.trim(),
        department: f.department.trim() || null, requested_role: f.requested_role,
      } });
      router.push("/register/success");
    } catch (err) { setApiError(errorMessage(err)); setBusy(false); }
  };

  return (
    <AuthShell quote="Join a controlled planning environment. Access and privileged roles are reviewed by an administrator.">
      <div className="auth-card auth-card-wide">
        <div className="mobile-auth-logo"><Logo /></div>
        <Link className="back-link block" href="/login">← Back to sign in</Link>
        <h1 className="auth-title">Request access</h1>
        <div className="auth-subtitle">Create an account in your company workspace. An administrator activates it and confirms your role.</div>
        <form onSubmit={submit} noValidate>
          <div className="form-grid">
            <TextField label="Full name" placeholder="e.g. Amaya Perera" value={f.full_name} onChange={set("full_name")} error={errors.full_name} autoComplete="name" />
            <TextField label="Work email address" type="email" placeholder="name@company.com" value={f.email} onChange={set("email")} error={errors.email} autoComplete="email" />
            <TextField label="Company workspace code" placeholder="e.g. moratuwa-furniture" value={f.company_code} onChange={set("company_code")} error={errors.company_code} hint="Ask your company administrator for this code." />
            <TextField label="Department (optional)" placeholder="e.g. Assembly" value={f.department} onChange={set("department")} />
            <SelectField label="Requested role" value={f.requested_role} onChange={set("requested_role")}
              options={[{ value: "supervisor", label: "Production Supervisor" }, { value: "planner", label: "Production Planner" }, { value: "manager", label: "Production Manager" }]} />
            <TextField label="Password" type="password" placeholder="Minimum 8 characters" value={f.password} onChange={set("password")} error={errors.password} autoComplete="new-password" />
            <TextField label="Confirm password" type="password" placeholder="Repeat your password" value={f.confirm} onChange={set("confirm")} error={errors.confirm} autoComplete="new-password" />
          </div>
          <div className="password-guide"><b>Password requirements</b><span>8+ characters · one number · one uppercase letter</span></div>
          <Checkbox className="terms" label="I agree to the Terms of Use and Privacy Notice." checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <div className="h-4" />
          <Button type="submit" disabled={!agreed} loading={busy} className="btn-block">Request Access</Button>
          <FormError message={apiError} />
        </form>
        <div className="auth-switch">Already have an account? <Link href="/login" className="font-bold text-[var(--teal)]">Sign in</Link></div>
      </div>
    </AuthShell>
  );
}
