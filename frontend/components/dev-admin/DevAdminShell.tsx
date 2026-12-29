"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, FileText, FlaskConical, LayoutDashboard, LogOut, Menu, Moon, ShieldCheck, Sun, Users, X } from "lucide-react";
import { onAuthChange, signOut } from "@/lib/auth/client";
import { useDevTheme } from "./theme";

type Identity = { id: string; fullName: string | null };
const AdminIdentity = createContext<Identity | null>(null);
export function useAdminIdentity() {
  const admin = useContext(AdminIdentity);
  if (!admin) throw new Error("Contexte administrateur absent.");
  return admin;
}
const links = [
  { href: "/dev-admin", title: "Vue d'ensemble", icon: LayoutDashboard },
  { href: "/dev-admin/documents", title: "Documents", icon: FileText },
  { href: "/dev-admin/users", title: "Utilisateurs", icon: Users },
];
export default function DevAdminShell({ admin, children }: { admin: Identity; children: ReactNode }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [ended, setEnded] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const logoutLock = useRef(false);
  const { dark, toggle } = useDevTheme();
  useEffect(() => onAuthChange((event, userId) => {
    if (event === "SIGNED_OUT" || userId !== admin.id) {
      setEnded(true);
      window.location.replace("/auth/login");
    }
  }, { defer: false }), [admin.id]);
  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true; setEnded(true); setLogoutError("");
    try {
      const result = await signOut();
      if (result.error) { setLogoutError(result.error); logoutLock.current = false; return; }
      window.location.replace("/auth/login");
    } catch { setLogoutError("Déconnexion impossible. Réessayez."); logoutLock.current = false; }
  }
  return <AdminIdentity.Provider value={admin}>
    <div className="dev-admin-app min-h-dvh" data-dev-theme={dark ? "dark" : "light"}>
      <a href="#dev-main" className="dev-skip">Aller au contenu</a>
      {menu && <button className="dev-overlay fixed inset-0 z-30 lg:hidden" onClick={() => setMenu(false)} aria-label="Fermer la navigation" />}
      <aside className={`dev-sidebar fixed inset-y-0 left-0 z-40 flex w-72 flex-col px-5 py-6 transition-transform lg:translate-x-0 ${menu ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="mb-8 flex items-center gap-3 px-2">
          <span className="dev-brand flex size-11 items-center justify-center rounded-2xl"><BookOpen size={23} /></span>
          <div><p className="text-lg font-bold tracking-tight">SupMind<span className="dev-accent">.</span></p><p className="dev-muted text-xs">Espace de validation backend</p></div>
          <button className="dev-icon ml-auto lg:hidden" onClick={() => setMenu(false)} aria-label="Fermer"><X size={18} /></button>
        </div>
        <p className="dev-muted mb-3 px-3 text-[11px] font-semibold tracking-[.16em] uppercase">Administration</p>
        <nav aria-label="Navigation de test" className="space-y-1">
          {links.map(({ href, title, icon: Icon }) => <Link key={href} href={href} onClick={() => setMenu(false)}
            className={`dev-nav flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium ${pathname === href ? "dev-nav-active" : ""}`}
            aria-current={pathname === href ? "page" : undefined}><Icon size={19} />{title}</Link>)}
        </nav>
        <div className="dev-note mt-auto rounded-2xl p-4">
          <FlaskConical size={20} className="dev-accent mb-3" /><p className="mb-1 text-sm font-semibold">Environnement de test</p>
          <p className="dev-muted text-xs leading-5">Interface temporaire. Les données affichées proviennent des API permanentes.</p>
        </div>
        <div className="dev-sidebar-footer mt-5 border-t pt-5">
          <div className="mb-4 flex items-center gap-3"><span className="dev-avatar flex size-10 shrink-0 items-center justify-center rounded-full font-semibold">{(admin.fullName || "A").slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0"><p className="truncate text-sm font-semibold">{admin.fullName || "Administrateur"}</p><p className="dev-muted flex items-center gap-1 text-xs"><ShieldCheck size={12} />Administrateur authentifié</p></div></div>
          <button onClick={logout} className="dev-button-secondary flex w-full items-center justify-center gap-2"><LogOut size={16} />Se déconnecter</button>
        </div>
      </aside>
      <div className="lg:pl-72">
        <header className="dev-topbar sticky top-0 z-20 flex min-h-20 items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-3"><button className="dev-icon lg:hidden" onClick={() => setMenu(true)} aria-label="Ouvrir la navigation"><Menu size={21} /></button>
            <span className="dev-badge inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-semibold sm:text-xs"><FlaskConical size={14} />DEV ADMIN — Interface temporaire</span></div>
          <button className="dev-icon" onClick={toggle} aria-label={dark ? "Activer le thème clair" : "Activer le thème sombre"} aria-pressed={dark}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
        </header>
        <main id="dev-main" className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-9">
          {ended ? <div className="dev-panel p-8" role="status"><p>Session fermée ou en cours de déconnexion.</p>{logoutError && <p role="alert" className="dev-error mt-3">{logoutError}</p>}
            <button className="dev-button mt-5" onClick={logout}>Réessayer la déconnexion</button></div> : children}
        </main>
      </div>
    </div>
  </AdminIdentity.Provider>;
}
