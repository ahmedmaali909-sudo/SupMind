import { requireDevAdmin } from "./guard";
import Dashboard from "@/components/dev-admin/Dashboard";
export default async function DevAdminPage() {
  await requireDevAdmin();
  return <Dashboard />;
}
