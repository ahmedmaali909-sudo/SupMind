import { redirect } from "next/navigation";
import LoginForm from "@/features/auth/ui/LoginForm";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";

export default async function LoginPage() {
  const claims = await getServerClaims();
  if (claims) {
    const profile = await getServerProfile();
    if (profile?.role === "admin") redirect("/admin");
    redirect("/chatbot");
  }

  return <LoginForm />;
}
