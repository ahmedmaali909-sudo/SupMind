import { requireDevAdmin } from "../guard";
import Users from "@/components/dev-admin/Users";
export default async function DevUsersPage() {
  await requireDevAdmin();
  return <Users />;
}
