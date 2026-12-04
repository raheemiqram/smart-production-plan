import type { ReactNode } from "react";
import { Logo } from "./Logo";

export function AuthShell({ children, quote }: { children: ReactNode; quote: string }) {
  return (
    <main className="auth-layout">
      <section className="auth-brand">
        <Logo dark />
        <div className="auth-message">
          <span className="badge badge-info">Production intelligence</span>
          <div className="auth-hero">Plan confidently.<br />Produce efficiently.</div>
          <div className="auth-copy">{quote}</div>
          <div className="auth-stat-row">
            <div><b>92%</b><span>Schedule adherence</span></div>
            <div><b>18%</b><span>Less idle time</span></div>
          </div>
        </div>
        <div className="auth-foot">University of Moratuwa · Team DevMatrix · Nagarro collaboration</div>
      </section>
      <section className="auth-form-wrap">{children}</section>
    </main>
  );
}
