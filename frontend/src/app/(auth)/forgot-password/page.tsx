"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { Logo } from "@/components/Logo";
import { Button, FormError, TextField } from "@/components/ui";
import { errorMessage, request } from "@/lib/api";

export default function ForgotPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError("Enter a valid work email"); return; }
    setError(null); setBusy(true); setApiError(null);
    try {
      await request("/auth/forgot-password", { method: "POST", auth: false, body: { email: email.trim() } });
      router.push("/forgot-password/success");
    } catch (err) { setApiError(errorMessage(err)); setBusy(false); }
  };
  return (
    <AuthShell quote="Recover access securely without contacting your production planning team.">
      <div className="auth-card">
        <div className="mobile-auth-logo"><Logo /></div>
        <Link className="back-link block" href="/login">← Back to login</Link>
        <h1 className="auth-title">Reset your password</h1>
        <div className="auth-subtitle">Enter your work email and we&apos;ll send secure reset instructions.</div>
        <form className="form-stack" onSubmit={submit} noValidate>
          <TextField label="Work email address" type="email" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} error={error} autoComplete="email" />
          <Button type="submit" className="btn-block" loading={busy}>Send Reset Link</Button>
          <FormError message={apiError} />
        </form>
      </div>
    </AuthShell>
  );
}
