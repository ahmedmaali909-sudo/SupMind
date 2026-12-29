import { requireServerAdmin } from "@/lib/auth/server";
import SettingsForm from "./SettingsForm";
export default async function Page() {
  await requireServerAdmin("/auth/login","/chatbot");
  return <SettingsForm />;
}
