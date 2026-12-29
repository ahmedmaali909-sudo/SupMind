import { notFound } from "next/navigation";
import TestAuthClient from "@/features/auth/ui/TestAuthClient";

// Diagnostic local : inaccessible dans tous les environnements hors développement.
export default function TestAuthPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  return <TestAuthClient />;
}
