import { redirect } from "next/navigation";
import VerifyEmailForm from "@/features/auth/ui/VerifyEmailForm";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";

export default async function VerifyEmailPage() {
  const claims = await getServerClaims();
  if (claims) {
    const profile = await getServerProfile();
    redirect(profile?.role === "admin" ? "/admin" : "/chatbot");
  }
  return <VerifyEmailForm />;
}
