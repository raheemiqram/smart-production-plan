"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, EmptyState, ErrorState, LoadingState } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { canAccess, homeFor } from "@/lib/nav";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, hasToken, loading, error } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !hasToken) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, hasToken, router, pathname]);

  if (loading || !hasToken) return <div className="full-center"><LoadingState label="Loading your workspace…" /></div>;
  if (error || !me) return <div className="full-center"><ErrorState error={error} onRetry={() => window.location.reload()} /></div>;

  return (
    <AppShell>
      {canAccess(me, pathname) ? children : (
        <div className="card">
          <EmptyState icon="shield" title="You don't have access to this page"
            message="Your role does not include permission for this area. Contact your company administrator if you need access."
            action={<Button onClick={() => router.replace(homeFor(me))}>Go to my dashboard</Button>} />
        </div>
      )}
    </AppShell>
  );
}
