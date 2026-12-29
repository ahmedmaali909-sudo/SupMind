import { requireServerAdmin } from "@/lib/auth/server";
import AdminUsersClient from "@/features/admin/ui/AdminUsersClient";

export default async function Page() {
  await requireServerAdmin("/auth/login", "/chatbot");
  return <AdminUsersClient />;
}
