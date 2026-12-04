"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAuth, useMe } from "@/lib/auth";
import { useLiveEvents } from "@/lib/events";
import { initials, ROLE_LABEL } from "@/lib/format";
import { navFor } from "@/lib/nav";
import type { AIStatus } from "@/lib/types";
import { Assistant } from "./Assistant";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { useToast } from "./Toast";

export function useAIStatus() {
  const me = useMe();
  return useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api.get<AIStatus>("/ai/status"),
    enabled: me.permissions.includes("ai:use"),
    staleTime: 60_000,
  });
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const { logout } = useAuth();
  const pathname = usePathname();
  const toast = useToast();
  const [drawer, setDrawer] = useState(false);
  const [ai, setAi] = useState(false);
  const isPlatform = me.role === "platform_admin";

  const unread = useQuery({
    queryKey: ["unread"],
    queryFn: () => api.get<{ count: number }>("/notifications/unread-count"),
    enabled: !isPlatform,
    refetchInterval: 60_000,
  });
  const pendingApprovals = useQuery({
    queryKey: ["approvals-count"],
    queryFn: async () => (await api.get<{ total: number }>("/schedules", { status: "pending_approval", limit: 1 })).total,
    enabled: me.permissions.includes("schedules:decide"),
  });
  const aiStatus = useAIStatus();
  const aiEnabled = !!aiStatus.data?.enabled;

  const onNotification = useCallback((n: { title?: string; message?: string }) => {
    if (n.title) toast.info(n.message || "", n.title);
  }, [toast]);
  useLiveEvents(!isPlatform, onNotification);

  // Close the mobile drawer on navigation.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) { setLastPath(pathname); setDrawer(false); }
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);

  const nav = navFor(me);
  const isActive = (href: string) => pathname === href || (href !== "/platform" && pathname.startsWith(`${href}/`))
    || (href === "/schedule" && pathname.startsWith("/schedules/"));
  const org = me.organization;
  const count = unread.data?.count || 0;

  return (
    <div className="app-shell">
      <div className={`sidebar-scrim ${drawer ? "show" : ""}`} onClick={() => setDrawer(false)} />
      <aside className={`sidebar ${drawer ? "open" : ""}`} aria-label="Main navigation">
        <div className="sidebar-top">
          <Link href={isPlatform ? "/platform" : "/dashboard"} aria-label="DevPlanner home"><Logo dark /></Link>
          <button className="sidebar-close" onClick={() => setDrawer(false)} aria-label="Close menu"><Icon name="close" /></button>
        </div>
        <nav className="nav-list">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} className={isActive(item.href) ? "active" : ""} aria-current={isActive(item.href) ? "page" : undefined}>
              <Icon name={item.icon} /><span>{item.label}</span>
              {item.badge === "approvals" && !!pendingApprovals.data && <small aria-label={`${pendingApprovals.data} pending`}>{pendingApprovals.data}</small>}
            </Link>
          ))}
          {aiEnabled && <button onClick={() => { setAi(true); setDrawer(false); }}><Icon name="spark" /><span>AI Assistant</span></button>}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-block">
            <span>{isPlatform ? "SaaS operator" : "Workspace"}</span>
            <div>
              <Icon name={isPlatform ? "shield" : "factory"} />
              <span data-testid="sidebar-workspace">
                <b>{org?.name || "DevPlanner Platform"}</b>
                <small>{org ? org.slug : "All companies"}</small>
              </span>
            </div>
          </div>
          <Link className="profile-mini" href="/profile">
            <span>{initials(me.full_name)}</span>
            <div><b>{me.full_name}</b><small>{ROLE_LABEL[me.role]}</small></div>
            <Icon name="settings" size={16} />
          </Link>
          <button className="logout-btn" onClick={logout}><Icon name="logout" /><span>Log out</span></button>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setDrawer(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <div className="header-context" data-testid="topbar-company">
            <Icon name={isPlatform ? "shield" : "factory"} />
            <span>{org?.name || "DevPlanner Platform Console"}</span>
            {org ? <span className="badge badge-success">{org.slug}</span> : <span className="badge badge-purple">Platform admin</span>}
          </div>
          <div className="header-actions">
            {aiEnabled && <button className="ai-header" onClick={() => setAi(true)}><Icon name="spark" /><span>Ask DevPlanner AI</span></button>}
            {!isPlatform && (
              <Link className="icon-btn" href="/notifications" aria-label={`Notifications${count ? ` (${count} unread)` : ""}`} data-testid="bell">
                <Icon name="bell" />{count > 0 && <span className="count">{count > 99 ? "99+" : count}</span>}
              </Link>
            )}
            <Link href="/profile" className="avatar" aria-label="Profile">{initials(me.full_name)}</Link>
            <div className="header-profile"><b>{me.full_name}</b><span>{ROLE_LABEL[me.role]}</span></div>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
      {aiEnabled && <>
        <button className="floating-ai" onClick={() => setAi(true)} aria-label="Open AI Assistant"><Icon name="spark" size={22} /></button>
        <Assistant open={ai} onClose={() => setAi(false)} status={aiStatus.data!} />
      </>}
    </div>
  );
}
