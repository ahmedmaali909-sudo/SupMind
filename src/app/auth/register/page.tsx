import { redirect } from "next/navigation";
import RegisterForm from "@/features/auth/ui/RegisterForm";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";

export default async function RegisterPage() {
  const claims = await getServerClaims();
  if (claims) {
    const profile = await getServerProfile();
    if (profile?.role === "admin") redirect("/admin");
    redirect("/chatbot");
  }

  return <RegisterForm />;
}
