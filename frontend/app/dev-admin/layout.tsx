import type { ReactNode } from "react";
import type { Metadata } from "next";
import { requireDevAdmin } from "./guard";
import DevAdminShell from "@/components/dev-admin/DevAdminShell";
import "./dev-admin.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "DEV ADMIN — SupMind", robots: { index: false, follow: false } };
export default async function DevAdminLayout({ children }: { children: ReactNode }) {
  const admin = await requireDevAdmin();
  return <DevAdminShell admin={{ id: admin.id, fullName: admin.full_name }}>{children}</DevAdminShell>;
}
