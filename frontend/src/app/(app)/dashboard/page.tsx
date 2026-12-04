"use client";

import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/lib/auth";
import { api } from "@/lib/api";
import type { DashboardStats } from "@/lib/types";
import { ErrorState, LoadingState } from "@/components/ui";
import { PlannerDashboard, ManagerDashboard, SupervisorDashboard, AdminDashboard } from "./views";

export default function DashboardPage() {
  const me = useMe();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<DashboardStats>("/dashboard"), refetchInterval: 60_000 });
  if (q.isLoading) return <LoadingState label="Loading dashboard…" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (me.role === "manager") return <ManagerDashboard d={d} />;
  if (me.role === "supervisor") return <SupervisorDashboard d={d} />;
  if (me.role === "admin") return <AdminDashboard d={d} />;
  return <PlannerDashboard d={d} />;
}
