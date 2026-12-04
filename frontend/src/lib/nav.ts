import type { IconName } from "@/components/Icon";
import type { Me, Role } from "./types";

export interface NavItem { href: string; label: string; icon: IconName; perm?: string; badge?: "approvals" }

// Mirrors the Figma navigation per role; every item is also gated by a backend permission.
const NAV: Record<Role, NavItem[]> = {
  planner: [
    { href: "/dashboard", label: "Dashboard", icon: "grid" },
    { href: "/orders", label: "Production Orders", icon: "orders", perm: "planning:read" },
    { href: "/products", label: "Products & Routings", icon: "route", perm: "planning:read" },
    { href: "/resources", label: "Resources", icon: "machine", perm: "planning:read" },
    { href: "/import", label: "Planning Data Import", icon: "upload", perm: "planning:write" },
    { href: "/schedule", label: "Schedule Optimisation", icon: "calendar", perm: "runs:create" },
    { href: "/scenarios", label: "What-if Scenarios", icon: "flask", perm: "scenarios:read" },
    { href: "/approvals", label: "Schedule Approvals", icon: "check", perm: "schedules:read" },
    { href: "/reports", label: "Reports & KPIs", icon: "chart", perm: "schedules:published" },
    { href: "/notifications", label: "Notifications", icon: "bell" },
  ],
  manager: [
    { href: "/dashboard", label: "Manager Dashboard", icon: "grid" },
    { href: "/approvals", label: "Pending Approvals", icon: "check", perm: "schedules:decide", badge: "approvals" },
    { href: "/orders", label: "Production Orders", icon: "orders", perm: "planning:read" },
    { href: "/reports", label: "Reports & KPIs", icon: "chart", perm: "schedules:published" },
    { href: "/notifications", label: "Notifications", icon: "bell" },
  ],
  supervisor: [
    { href: "/dashboard", label: "Supervisor Home", icon: "grid" },
    { href: "/published-schedule", label: "Approved Schedule", icon: "calendar", perm: "schedules:published" },
    { href: "/exceptions", label: "Report Exception", icon: "alert", perm: "exceptions:report" },
    { href: "/notifications", label: "Notifications", icon: "bell" },
  ],
  admin: [
    { href: "/dashboard", label: "Admin Dashboard", icon: "grid" },
    { href: "/users", label: "User Management", icon: "users", perm: "users:manage" },
    { href: "/configuration", label: "Configuration", icon: "settings", perm: "config:write" },
    { href: "/audit", label: "Audit Log", icon: "audit", perm: "audit:read_all" },
  ],
  platform_admin: [
    { href: "/platform", label: "Companies", icon: "building", perm: "platform:manage" },
    { href: "/platform/audit", label: "Platform Audit", icon: "audit", perm: "platform:manage" },
  ],
};

export function navFor(me: Me): NavItem[] {
  return (NAV[me.role] || []).filter((i) => !i.perm || me.permissions.includes(i.perm));
}

export const homeFor = (me: Pick<Me, "role">) => (me.role === "platform_admin" ? "/platform" : "/dashboard");

// Route -> permission needed (any of). Routes not listed only need a company account.
const ROUTE_PERMS: [string, string[]][] = [
  ["/platform", ["platform:manage"]],
  ["/orders", ["planning:read"]],
  ["/products", ["planning:read"]],
  ["/resources", ["planning:read"]],
  ["/import", ["planning:write"]],
  ["/validation", ["planning:read"]],
  ["/schedules/", ["schedules:read"]],
  ["/schedule", ["runs:create"]],
  ["/scenarios", ["scenarios:read"]],
  ["/approvals", ["schedules:read"]],
  ["/reports", ["schedules:published"]],
  ["/published-schedule", ["schedules:published"]],
  ["/exceptions", ["exceptions:read", "exceptions:report"]],
  ["/users", ["users:manage"]],
  ["/configuration", ["config:write"]],
  ["/audit", ["audit:read_all", "audit:read_own"]],
];

export function canAccess(me: Me, path: string): boolean {
  const isPlatform = me.role === "platform_admin";
  if (path.startsWith("/platform")) return isPlatform;
  if (isPlatform) return path.startsWith("/profile");
  const rule = ROUTE_PERMS.find(([p]) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`) || path === p.replace(/\/$/, ""));
  return !rule || rule[1].some((perm) => me.permissions.includes(perm));
}
