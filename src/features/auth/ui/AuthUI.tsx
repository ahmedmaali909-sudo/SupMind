"use client";

import Brand from "@/features/home/ui/Brand";
import Link from "next/link";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import LanguageSwitcher from "@/features/home/ui/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";

export const isValidEmail = (value: string) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(value.trim());

export const emailError = (value: string) =>
  !value.trim() ? "Saisissez votre adresse e-mail." : !isValidEmail(value) ? "Adresse e-mail invalide (exemple : nom@domaine.com)." : "";

export const linkClass = "font-medium text-(--sup-primary-hover) underline-offset-4 hover:underline";

export const secondaryButtonClass = "flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-(--sup-border-strong) bg-(--sup-surface) py-2.5 font-medium text-(--sup-text) hover:bg-(--sup-primary-soft) disabled:cursor-wait disabled:opacity-60";

export function AuthCard({ title, subtitle, success, children, footer }: {
  title: string; subtitle: string; success: string; children: ReactNode; footer: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <main className="auth-screen relative flex min-h-dvh items-center justify-center text-(--sup-text)">
      <header className="absolute inset-x-0 top-0 flex h-16 items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-white">
          <Brand />
        </Link>
        <LanguageSwitcher className="text-[#c9c3e0]" />
      </header>
      <div className="relative z-10 grid w-full max-w-[944px] items-stretch gap-16 min-[801px]:grid-cols-[1fr_440px]">
        <aside className="hidden flex-col justify-center min-[801px]:flex">
          <h2 className="m-0 text-[42px] leading-[1.05] font-normal">{t("authIntro")}<br/><span className="text-[#a890ff]">{t("authIntroAccent")}</span></h2>
          <p className="mt-5 max-w-[420px] text-lg leading-8 text-[#b9b3cf]">{t("authIntroText")}</p>
        </aside>
        <div className="w-full max-w-[440px] justify-self-center auth-card rounded-[22px] border border-(--sup-border) bg-(--sup-surface)/95 px-5 py-4 shadow-[0_24px_80px_rgba(0,0,0,.45)] sm:px-[30px] sm:py-5">
          <h1 className="text-[25px] font-medium">{title}</h1>
          <p className="mt-1 mb-3 text-sm leading-6 text-[#b9b3cf]">{subtitle}</p>
          <div role="status">
            {success && (
              <p className="mb-4 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-300">{t(success)}</p>
            )}
          </div>
          {children}
          <div className="mt-3 text-center text-sm text-[#b9b3cf]">{footer}</div>
        </div>
      </div>
    </main>
  );
}

export function Field({ label, id, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; error?: string }) {
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <input
        id={id}
        name={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-10 w-full rounded-[10px] border border-(--sup-input-border) bg-(--sup-input) px-4 py-1.5 text-[15px] text-(--sup-text) placeholder:text-(--sup-text-faint) outline-none focus:border-(--sup-ring) focus:ring-2 focus:ring-(--sup-ring)/30 aria-invalid:border-red-500"
        {...props}
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-red-300">{t(error)}</p>}
    </div>
  );
}

export function PasswordField({ label, id, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; error?: string }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <div className="relative">
        <input
          {...props}
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-10 w-full rounded-[10px] border border-(--sup-input-border) bg-(--sup-input) px-4 py-2.5 pe-12 text-[15px] text-(--sup-text) placeholder:text-(--sup-text-faint) outline-none focus:border-(--sup-ring) focus:ring-2 focus:ring-(--sup-ring)/30 aria-invalid:border-red-500"
        />
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? t("hidePassword") : t("showPassword")}
          aria-pressed={visible}
          className="absolute inset-y-0 end-1 grid w-10 place-items-center text-[#c9c3e0]"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-red-300">{t(error)}</p>}
    </div>
  );
}

export function SubmitButton({ pending, loading, disabled, children }: {
  pending: boolean; loading: string; disabled?: boolean; children: ReactNode;
}) {
  return (
    <button type="submit" disabled={pending || disabled} className="w-full cursor-pointer rounded-full bg-gradient-to-r from-[#5b4bd6] to-[#8e45d6] min-h-10 py-2 font-medium text-white shadow-[0_10px_30px_rgba(139,108,246,.18)] disabled:cursor-wait disabled:opacity-60">
      {pending ? loading : children}
    </button>
  );
}

export function GoogleButton({ pending, disabled, onClick }: { pending: boolean; disabled: boolean; onClick: () => void | Promise<void> }) {
  const { t } = useI18n();
  return (
    <>
      <p className="my-2 text-center text-sm text-[#b9b3cf]">{t("authOr")}</p>
      <button type="button" onClick={onClick} disabled={disabled} className={secondaryButtonClass}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
          <path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.482h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.702-1.567 2.684-3.875 2.684-6.615z"/>
          <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.909-2.258c-.806.54-1.836.86-3.047.86-2.344 0-4.328-1.585-5.036-3.715H.957v2.332A9 9 0 0 0 9 18z"/>
          <path fill="#FBBC05" d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z"/>
          <path fill="#EA4335" d="M9 3.578c1.321 0 2.507.454 3.44 1.345l2.581-2.581C13.463.891 11.426 0 9 0A9 9 0 0 0 .957 4.961l3.007 2.332C4.672 5.163 6.656 3.578 9 3.578z"/>
        </svg>
        {pending ? "Google…" : t("authGoogle")}
      </button>
    </>
  );
}
