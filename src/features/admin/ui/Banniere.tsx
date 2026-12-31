// Bannière d'accueil avec logo SupMind AI et vagues violettes décoratives.

import { couleurs } from "./theme";
import { useI18n } from "@/lib/i18n";

export default function Banniere({ nom }: { nom: string | null }) {
  const { t } = useI18n();
  return (
    <section className="relative overflow-hidden rounded-2xl border border-(--admin-bordure) bg-linear-to-r from-(--admin-banniere-debut) to-(--admin-banniere-fin) px-4 py-3.5 md:px-5">
      {/* Vagues décoratives à droite */}
      <svg
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 h-full w-1/2 max-w-md"
        aria-hidden="true"
      >
        <path d="M120 120C180 70 230 110 290 60S370 10 400 0V120z" fill={couleurs.accent} opacity="0.10" />
        <path d="M200 120C250 90 300 115 340 70S390 30 400 25V120z" fill={couleurs.accent} opacity="0.14" />
      </svg>

      <div className="relative flex items-center gap-4 md:gap-5">
        {/* Ordinateur : caché sur téléphone */}
        <LogoSupMind className="hidden size-20 shrink-0 sm:block" />

        <div className="min-w-0">
          <h1 className="text-[20px] leading-tight font-bold text-(--admin-texte) md:text-[24px]">
            {t("adminHello")}{nom ? ` ${nom}` : ""} ! <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-1 text-[14px] text-(--admin-texte)">
            {t("adminWelcome")}
          </p>
          <p className="text-[14px] text-(--admin-texte-doux)">
            {t("adminManage")}
          </p>
        </div>
      </div>
    </section>
  );
}

function LogoSupMind({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 30" className={className} aria-label="SupMind AI">
      <path d="M22 1 3 9v8l19-8z" fill="#8b6cf6" />
      <path d="M3 12l19 6v3L3 17z" fill="#6541d8" />
      <path d="M22 13v8L2 29v-8z" fill="#5b4bd6" />
    </svg>
  );
}
