import type { Metadata } from "next";
import SessionBoundary from "../components/session-boundary";
import "./globals.css";

export const metadata: Metadata = {
  title: "SmartOMR | Results, without the paperwork",
  description: "Secure OMR checking and result management for teachers.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><SessionBoundary>{children}</SessionBoundary></body></html>;
}