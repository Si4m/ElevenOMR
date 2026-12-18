"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  useEffect(() => router.replace(localStorage.getItem("smartomr_token") ? "/dashboard" : "/login"), [router]);
  return <main className="loading-screen">SmartOMR</main>;
}