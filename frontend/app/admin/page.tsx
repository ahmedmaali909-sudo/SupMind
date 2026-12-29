import { requireServerAdmin } from "@/lib/auth/server";
import AdminDashboardClient from "./AdminDashboardClient";

export default async function Page() {
  await requireServerAdmin("/auth/login", "/chatbot");
  return <AdminDashboardClient />;
}
