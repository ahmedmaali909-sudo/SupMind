"use client";

import { useI18n } from "@/lib/i18n";
import Link from "next/link";

export default function Footer() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-(--sup-border) bg-(--sup-bg-soft) px-5 pt-12 text-sm text-(--sup-text-muted)">
      <div className="mx-auto grid max-w-[1200px] gap-10 pb-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-(--sup-text)">
            <svg width="24" height="30" viewBox="0 0 24 30" aria-hidden="true"><path d="M22 1 3 9v8l19-8z" fill="#8b6cf6"/><path d="M3 12l19 6v3L3 17z" fill="#6541d8"/><path d="M22 13v8L2 29v-8z" fill="#5b4bd6"/></svg>
            SupMind AI
          </Link>
          <p className="mt-4 max-w-[260px] leading-7">{t("footerDescription")}</p>
        </div>
        <div>
          <h2 className="font-semibold text-(--sup-text)">{t("footerNavTitle")}</h2>
          <div className="mt-4 flex flex-col gap-3"><Link href="/">{t("footerHome")}</Link><Link href="/chatbot">{t("footerAssistant")}</Link></div>
        </div>
        <div>
          <h2 className="font-semibold text-(--sup-text)">{t("footerResourcesTitle")}</h2>
          <div className="mt-4 flex flex-col gap-3"><Link href="/#faq">{t("footerFaq")}</Link><a href="https://www.supnum.mr" target="_blank" rel="noopener noreferrer">{t("footerSupnum")}</a></div>
        </div>
        <div>
          <h2 className="font-semibold text-(--sup-text)">{t("footerContactTitle")}</h2>
          <a className="mt-4 block break-all text-(--sup-primary-hover)" href="mailto:supmind.ai@gmail.com">supmind.ai@gmail.com</a>
        </div>
      </div>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-2 border-t border-(--sup-border) py-5 sm:flex-row sm:justify-between">
        <p>© {new Date().getFullYear()} SupMind AI</p>
        <p>{t("footerProjectCredit")}</p>
      </div>
    </footer>
  );
}
