"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import SplineRobot from "./SplineRobot";

export default function Hero() {
  const { t, locale } = useI18n();
  return (
    <section id="home" className="relative isolate min-h-[calc(100dvh-76px)] overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_75%_35%,rgba(139,108,246,.17),transparent_28%),radial-gradient(circle_at_15%_15%,rgba(101,65,216,.12),transparent_30%)]" />
      <div className="mx-auto grid min-h-[calc(100dvh-76px)] max-w-[1200px] items-center gap-10 px-5 py-10 md:grid-cols-[.95fr_1.05fr] lg:py-14">
        <div className="relative z-10 flex max-w-[620px] flex-col items-start gap-6">
          <span className="text-xs font-medium tracking-[0.22em] text-[#b7a4ff]">{t("eyebrow")}</span>
          <h1 className="m-0 text-[clamp(40px,5.4vw,68px)] leading-[1.05] font-normal tracking-tight text-[#f4f2fb]">
            {t("heroTitle").includes("SupNum")
              ? (() => {
                  const [before, after] = t("heroTitle").split("SupNum");
                  return <>{before}<span className="text-[#a890ff]">SupNum</span>{after}</>;
                })()
              : t("heroTitle")}
          </h1>
          <p className="max-w-[560px] text-lg leading-8 text-[#b9b3cf] sm:text-xl">
            {t("heroText")}
          </p>
          <div className="flex items-center gap-3">
            <Link href="/chatbot" className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-gradient-to-r from-[#5b4bd6] to-[#8e45d6] px-7 font-medium text-white shadow-[0_12px_40px_rgba(139,108,246,.28)] transition hover:-translate-y-0.5">
              {t("start")} <ArrowRight className={`h-4 w-4 ${locale === "ar" ? "rotate-180" : ""}`} />
            </Link>
          </div>
        </div>
        <div className="relative mx-auto h-[min(55vh,520px)] w-full max-w-[620px] md:h-[min(68vh,620px)]">
          <svg className="ribbon absolute -inset-x-[8%] top-[5%] h-[90%] w-[116%]" viewBox="0 0 1050 400" preserveAspectRatio="none" fill="none" aria-hidden="true">
            <path d="M-50 220C200 20 380 380 620 200S960 40 1100 180" stroke="#8b6cf6" strokeOpacity=".75" strokeWidth="2.4"/>
            <path d="M-50 229C200 34 380 374 620 207S960 56 1100 188" stroke="#c264e8" strokeOpacity=".65" strokeWidth="2.05"/>
            <path d="M-50 238C200 48 380 368 620 214S960 72 1100 196" stroke="#4f8cff" strokeOpacity=".55" strokeWidth="1.7"/>
            <path d="M-50 247C200 62 380 362 620 221S960 88 1100 204" stroke="#6541d8" strokeOpacity=".45" strokeWidth="1.35"/>
            <path d="M-50 256C200 76 380 356 620 228S960 104 1100 212" stroke="#46c8e6" strokeOpacity=".35" strokeWidth="1"/>
          </svg>
          <div className="absolute inset-0 z-10">
            <SplineRobot />
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-[720px] px-5 pb-12">
        <div className="rounded-[24px] border border-[#32294f] bg-[#151027]/95 p-5 shadow-[0_24px_80px_rgba(0,0,0,.22)] sm:p-7">
          <span className="text-xs text-[#b9b3cf]">{t("sample")}</span>
          <p className="ms-auto mt-3 w-fit max-w-[85%] rounded-2xl rounded-ee-sm bg-[#6541d8] px-4 py-3" dir="auto">{t("question")}</p>
          <p className="mt-3 rounded-2xl rounded-es-sm bg-[#221a3d] p-4 leading-7 text-[#e5e1f2]">{t("sampleAnswer")}</p>
          <p className="mt-3 rounded-xl border border-[#4a3d75] px-4 py-3 text-sm text-[#c9c3e0]">{t("source")} : {t("sourceText")}</p>
        </div>
      </div>
    </section>
  );
}
