"use client";

import { ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SessionBoundary({ children }: { children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    const onUnauthorized = () => router.replace("/login");
    window.addEventListener("smartomr:unauthorized", onUnauthorized);
    return () => window.removeEventListener("smartomr:unauthorized", onUnauthorized);
  }, [router]);
  return children;
}
