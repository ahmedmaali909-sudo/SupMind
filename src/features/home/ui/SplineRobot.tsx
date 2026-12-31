"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { Application } from "@splinetool/runtime";

export default function SplineRobot() {
  const { t } = useI18n();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let application: Application | null = null;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      cancelled = true;
      application?.dispose();
      application = null;
      setStatus("error");
    }, 45_000);

    void import("@splinetool/runtime").then(({ Application: RuntimeApplication }) => {
      if (cancelled) return;
      application = new RuntimeApplication(canvas, { wasmPath: "/3d/draco" });
      return application.load("/3d/scene.splinecode").then(() => {
        if (cancelled) return;
        application?.setZoom(0.75);
        application?.setBackgroundColor("transparent");
      });
    }).then(() => {
      window.clearTimeout(timeout);
      if (!cancelled) setStatus("ready");
    }).catch(() => {
      window.clearTimeout(timeout);
      if (!cancelled) setStatus("error");
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      application?.dispose();
    };
  }, [attempt]);

  return (
    <div className="relative h-full w-full" aria-label={t("robotLabel")}>
      {status !== "error" && (
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={t("robotLabel")} />
      )}
      {status === "loading" && (
        <div className="absolute inset-0 grid place-items-center bg-[#0b0816]/20" role="status">
          <span className="size-8 animate-spin rounded-full border-2 border-[#a890ff]/30 border-t-[#a890ff]" />
          <span className="sr-only">{t("loadingRobot")}</span>
        </div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 grid place-content-center gap-3 px-6 text-center">
          <p className="text-sm text-[#d7d1e8]">{t("robotError")}</p>
          <button type="button" onClick={() => { setStatus("loading"); setAttempt((n) => n + 1); }}
            className="rounded-full border border-[#8b6cf6]/60 px-4 py-2 text-sm hover:bg-[#8b6cf6]/10">
            {t("retry")}
          </button>
        </div>
      )}
    </div>
  );
}
