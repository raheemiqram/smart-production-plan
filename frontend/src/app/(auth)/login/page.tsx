"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { Button, Checkbox, TextField } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { canAccess, homeFor } from "@/lib/nav";

export default function LoginPage() {
  const { login, me } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL after hydration
    if (params.get("expired")) setNotice("Your session expired. Please sign in again.");
  }, []);
  useEffect(() => { if (me) router.replace(homeFor(me)); }, [me, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !password) { setError("Enter a valid email and password."); return; }
    setBusy(true); setError(null);
    try {
      const profile = await login(email.trim(), password);
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next && next.startsWith("/") && canAccess(profile, next) ? next : homeFor(profile));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell quote="A unified planning workspace for optimized schedules, faster decisions, and resilient factory operations.">
      <div className="auth-card">
        <div className="mobile-auth-logo"><Logo /></div>
        <h1 className="auth-title">Welcome back</h1>
        <div className="auth-subtitle">Sign in to continue to the dashboard assigned to your account.</div>
        {notice && <div className="notice" style={{ marginTop: 0, marginBottom: 18 }}><Icon name="clock" /><span>{notice}</span></div>}
        <form className="form-stack" onSubmit={submit} noValidate>
          <TextField label="Work email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" name="email" />
          <TextField label="Password" type={show ? "text" : "password"} autoComplete="current-password" value={password} name="password"
            onChange={(e) => setPassword(e.target.value)} error={error} placeholder="Your password"
            action={<button className="input-action" onClick={() => setShow(!show)} type="button" aria-label={show ? "Hide password" : "Show password"}><Icon name="eye" /></button>} />
          <div className="form-row">
            <Checkbox label="Remember me" defaultChecked />
            <Link className="text-link" href="/forgot-password">Forgot password?</Link>
          </div>
          <Button type="submit" className="btn-block" loading={busy} iconRight={busy ? undefined : "arrow"}>Sign In</Button>
        </form>
        <div className="auth-switch">Don&apos;t have an account? <Link href="/register" className="font-bold text-[var(--teal)]">Register here</Link></div>
        <div className="demo-note"><Icon name="shield" /><span><b>Role-based access</b> Your dashboard and permissions are assigned by your company administrator after sign-in.</span></div>
      </div>
    </AuthShell>
  );
}
