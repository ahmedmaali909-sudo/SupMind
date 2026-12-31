"use client";

import { Globe } from "lucide-react";
import { localeNames, useI18n, type Locale } from "@/lib/i18n";

export default function LanguageSwitcher({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className={`relative inline-flex items-center ${className}`}>
      <Globe aria-hidden="true" className="pointer-events-none absolute start-3 h-4 w-4 opacity-70" />
      <span className="sr-only">{t("languageLabel")}</span>
      <select
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className={`${compact ? "max-sm:w-10 max-sm:appearance-none max-sm:text-transparent" : ""} h-10 cursor-pointer rounded-full border border-(--sup-border-strong) bg-(--sup-surface) text-(--sup-text) pe-3 ps-9 text-sm font-medium outline-none focus:ring-2 focus:ring-(--sup-ring)`}
        aria-label={t("languageLabel")}
      >
        {(Object.keys(localeNames) as Locale[]).map((item) => (
          <option key={item} value={item} className="bg-(--sup-surface) text-(--sup-text)">{localeNames[item]}</option>
        ))}
      </select>
    </label>
  );
}
