import Link from "next/link";
import { AuthShell } from "./AuthShell";
import { Icon } from "./Icon";

export function AuthSuccess({ type }: { type: "register" | "forgot" }) {
  const reg = type === "register";
  return (
    <AuthShell quote="Secure, role-aware access keeps planning decisions and production records protected.">
      <div className="auth-card success-card">
        <span className="success-icon"><Icon name={reg ? "check" : "send"} size={30} /></span>
        <h1 className="auth-title">{reg ? "Request received" : "Check your inbox"}</h1>
        <div className="auth-subtitle">{reg
          ? "Your account request is pending administrator approval. You can sign in once a company administrator activates your account."
          : "If an account exists for that email, we've sent password reset instructions. The link expires in 30 minutes."}</div>
        <div className="notice"><Icon name="clock" /><span>{reg ? "Typical review time: 1 business day" : "Didn't receive it? Check spam or request another link."}</span></div>
        <Link href="/login" className="btn btn-primary btn-block">Back to Login</Link>
      </div>
    </AuthShell>
  );
}
