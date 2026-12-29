// Bannière d'accueil (environ 110px de haut), avec un petit ordinateur en SVG
// et des vagues vertes décoratives à droite.

import { couleurs } from "./theme";

export default function Banniere({ nom }: { nom: string | null }) {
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
        <OrdinateurSupNum className="hidden w-28 shrink-0 sm:block" />

        <div className="min-w-0">
          <h1 className="text-[20px] leading-tight font-bold text-(--admin-texte) md:text-[24px]">
            Bonjour{nom ? ` ${nom}` : ""} ! <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-1 text-[14px] text-(--admin-texte)">
            Bienvenue sur votre espace d&apos;administration SupNum Assistant IA.
          </p>
          <p className="text-[14px] text-(--admin-texte-doux)">
            Gérez les documents, suivez l&apos;activité et assurez la qualité des réponses du chatbot.
          </p>
        </div>
      </div>
    </section>
  );
}

// Dessin d'un ordinateur portable avec le logo SupNum à l'écran.
function OrdinateurSupNum({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 130" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="ecran-supnum" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#064E45" />
          <stop offset="1" stopColor="#0B7A66" />
        </linearGradient>
      </defs>

      {/* Petits traits « d'éclat » en haut à gauche */}
      <g stroke={couleurs.accent} strokeWidth="4" strokeLinecap="round">
        <path d="M16 24 7 17" />
        <path d="M13 39H3" />
        <path d="M25 13l-4-9" />
      </g>

      {/* Écran */}
      <rect x="32" y="12" width="136" height="88" rx="7" fill="#0F2F2A" />
      <rect x="39" y="19" width="122" height="74" rx="4" fill="url(#ecran-supnum)" />

      {/* Chapeau de diplômé */}
      <g fill="white" transform="translate(84 26) scale(1.35)">
        <path d="M12 3 1 8.5 12 14l9-4.5V16h2V8.5z" />
        <path d="M5.5 11.8V16c0 1.9 2.9 3.5 6.5 3.5s6.5-1.6 6.5-3.5v-4.2L12 15.1z" />
      </g>
      <text x="100" y="82" textAnchor="middle" fill="white" fontSize="17" fontWeight="700">
        SupNum
      </text>

      {/* Socle */}
      <path d="M14 101h172l-9 13H23z" fill="#B9C9C4" />
      <rect x="14" y="99" width="172" height="5" rx="2" fill="#DCE6E3" />
      <rect x="86" y="99" width="28" height="3" rx="1.5" fill="#A3B5AF" />
    </svg>
  );
}
