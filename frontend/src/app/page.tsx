"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth, useHasToken } from "@/lib/auth";
import { homeFor } from "@/lib/nav";
import { LoadingState } from "@/components/ui";

export default function Index() {
  const router = useRouter();
  const hasToken = useHasToken();
  const { me, error } = useAuth();
  useEffect(() => {
    if (hasToken === false || error) router.replace("/login");
    else if (me) router.replace(homeFor(me));
  }, [hasToken, me, error, router]);
  return <div className="full-center"><LoadingState label="Opening DevPlanner…" /></div>;
}
