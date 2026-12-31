// Mise en page commune à toutes les pages /admin.
// - Police Figtree, chargée seulement ici : les pages des collègues ne changent pas.
// - Couleurs : variables CSS venant de components/admin/theme.ts.
// - AdminProvider : profil et messages partagés.
// - CadreAdmin : menu de gauche + barre du haut.

import { requireServerAdmin } from "@/lib/auth/server";
import "@fontsource-variable/figtree/index.css";
import type { ReactNode } from "react";
import { AdminProvider } from "@/features/admin/ui/AdminContext";
import CadreAdmin from "@/features/admin/ui/CadreAdmin";
import { variablesCss } from "@/features/admin/ui/theme";


export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { id, full_name, role } = await requireServerAdmin("/auth/login", "/chatbot");
  return (
    <div className="admin-font" style={variablesCss}>
      <AdminProvider key={id} profil={{ id, full_name, role }}>
        <CadreAdmin>{children}</CadreAdmin>
      </AdminProvider>
    </div>
  );
}
