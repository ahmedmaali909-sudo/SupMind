import { requireServerAdmin } from "@/lib/auth/server";
import AdminDocumentsClient from "@/features/admin/ui/AdminDocumentsClient";

export default async function Page() {
  await requireServerAdmin("/auth/login", "/chatbot");
  return <AdminDocumentsClient />;
}
