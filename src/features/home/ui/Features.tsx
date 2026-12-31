 "use client";

import { ShieldCheck, Sparkles, Library } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function Features() {
  const { t } = useI18n();
  const features = [
    { Icon: Library, title: t("featureSourcesTitle"), text: t("featureSourcesText") },
    { Icon: Sparkles, title: t("featureLifeTitle"), text: t("featureLifeText") },
    { Icon: ShieldCheck, title: t("featureSecureTitle"), text: t("featureSecureText") },
  ];
  return (
    <section id="features" className="mx-auto max-w-[1200px] px-5 py-16 sm:py-20">
      <h2 className="text-center text-3xl font-medium text-[#f4f2fb] sm:text-[36px]">{t("featuresTitle")}</h2>
      <div className="mt-8 grid gap-5 md:grid-cols-3">
        {features.map(({ Icon, title, text }) => (
          <article key={title} className="rounded-[24px] border border-[#32294f] bg-[#151027] p-6 text-[#b9b3cf] transition hover:-translate-y-1 hover:border-[#6541d8]/70">
            <span className="mb-5 grid size-11 place-items-center rounded-2xl bg-[#6541d8]/20 text-[#b7a4ff]"><Icon className="h-5 w-5" /></span>
            <h3 className="text-lg font-medium text-[#f4f2fb]">{title}</h3>
            <p className="mt-2 leading-7">{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}