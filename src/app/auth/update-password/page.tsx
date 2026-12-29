import { redirect } from "next/navigation";
import UpdatePasswordForm from "@/features/auth/ui/UpdatePasswordForm";
import { getAuthorizedRecoveryClient } from "@/lib/auth/recovery";

export default async function UpdatePasswordPage() {
  if (!await getAuthorizedRecoveryClient()) {
    redirect("/auth/login?error=recovery");
  }

  return <UpdatePasswordForm />;
}
