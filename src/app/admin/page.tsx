import { requireServerAdmin } from "@/lib/auth/server";
import AdminDashboardClient from "@/features/admin/ui/AdminDashboardClient";

export default async function Page() {
  await requireServerAdmin("/auth/login", "/chatbot");
  return <AdminDashboardClient />;
}
