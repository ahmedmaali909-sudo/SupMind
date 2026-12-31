"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";

export default function FAQ() {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const questions = [
    { q: t("faq1q"), a: t("faq1a") },
    { q: t("faq2q"), a: t("faq2a") },
    { q: t("faq3q"), a: t("faq3a") },
    { q: t("faq4q"), a: t("faq4a") },
  ];
  return (
    <section id="faq" className="border-t border-[#32294f] bg-[#0f0b1d]">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 md:grid-cols-[1fr_2fr]">
        <h2 className="m-0 text-3xl font-medium text-[#f4f2fb]">{t("faqTitle")}</h2>
        <div>
          {questions.map((item, index) => (
            <div key={item.q} className="border-b border-(--sup-border)">
              <button type="button" onClick={() => setOpen(open === index ? null : index)} aria-expanded={open === index}
                className="flex w-full items-center justify-between gap-4 py-5 text-start text-lg font-medium text-(--sup-text)">
                <span>{item.q}</span><span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full border border-(--sup-border) text-xl text-(--sup-primary-hover)">{open === index ? "−" : "+"}</span>
              </button>
              {open === index && <p className="m-0 pb-5 leading-7 text-(--sup-text-muted)">{item.a}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
