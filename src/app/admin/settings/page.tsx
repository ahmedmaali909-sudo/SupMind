import { requireServerAdmin } from "@/lib/auth/server";
import SettingsForm from "@/features/admin/ui/SettingsForm";
export default async function Page() {
  await requireServerAdmin("/auth/login","/chatbot");
  return <SettingsForm />;
}
