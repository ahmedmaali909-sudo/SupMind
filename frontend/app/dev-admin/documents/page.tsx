import { requireDevAdmin } from "../guard";
import Documents from "@/components/dev-admin/Documents";
export default async function DevDocumentsPage() {
  await requireDevAdmin();
  return <Documents />;
}
