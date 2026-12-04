import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Badge, type BadgeTone } from "./ui";

export function AlertRow({ tone, title, meta, href, icon, unread, action }: {
  tone: "danger" | "warning" | "info"; title: ReactNode; meta: ReactNode; href?: string; icon?: IconName; unread?: boolean; action?: ReactNode;
}) {
  return (
    <div className={`alert-row ${unread ? "unread" : ""}`}>
      <span className={`alert-icon ${tone}`}><Icon name={icon || (tone === "info" ? "spark" : "alert")} /></span>
      <div><b>{title}</b><small>{meta}</small></div>
      {action}
      {href && <Link href={href} aria-label="Open"><Icon name="arrow" size={16} /></Link>}
    </div>
  );
}

export function ActivityRow({ icon, title, meta }: { icon: IconName; title: ReactNode; meta: ReactNode }) {
  return <div className="activity"><span><Icon name={icon} /></span><div><b>{title}</b><small>{meta}</small></div></div>;
}

export function MaintenanceRow({ title, meta, badge, tone = "warning" }: { title: ReactNode; meta: ReactNode; badge: string; tone?: BadgeTone }) {
  return <div className="maintenance-row"><span><Icon name="wrench" /></span><div><b>{title}</b><small>{meta}</small></div><Badge tone={tone}>{badge}</Badge></div>;
}

export function TaskMini({ time, title, machine, status, tone }: { time: string; title: string; machine: string; status: string; tone: BadgeTone }) {
  return <div className="task-mini"><span className="task-time">{time}</span><div><b>{title}</b><small>{machine}</small></div><Badge tone={tone}>{status}</Badge></div>;
}
