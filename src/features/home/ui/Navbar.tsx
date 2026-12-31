"use client";

import Brand from "./Brand";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import LanguageSwitcher from "./LanguageSwitcher";

export default function Navbar() {
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0b0816]/85 backdrop-blur-xl">
      <nav className="mx-auto flex min-h-[76px] max-w-[1200px] items-center justify-between gap-2 px-3 sm:px-5">
        <Link href="/" className="flex items-center gap-2.5 text-base sm:text-xl font-semibold text-white" aria-label="SupMind AI">
          <Brand />
        </Link>
        <div className="hidden items-center gap-8 text-sm text-[#c9c3e0] lg:flex">
          <a className="inline-flex min-h-11 items-center hover:text-white" href="#home">{t("navHome")}</a>
          <a className="inline-flex min-h-11 items-center hover:text-white" href="#features">{t("navFeatures")}</a>
          <Link className="inline-flex min-h-11 items-center hover:text-white" href="/chatbot">{t("footerAssistant")}</Link>
          <a className="inline-flex min-h-11 items-center hover:text-white" href="#faq">{t("navFaq")}</a>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <LanguageSwitcher compact className="text-[#c9c3e0]" />
          <Link href="/auth/login" className="inline-flex min-h-11 items-center px-1 sm:px-3 text-[#c9c3e0] hover:text-white ">{t("login")}</Link>
          <Link href="/auth/register" className="rounded-full border border-[#6d4fe0] px-2 sm:px-4 py-2.5 text-[#f4f2fb] hover:bg-[#6541d8]/20">{t("register")}</Link>
        </div>
      </nav>
    </header>
  );
}
