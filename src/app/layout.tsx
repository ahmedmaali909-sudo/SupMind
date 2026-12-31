import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/globals.css";
import { I18nProvider } from "@/lib/i18n";

export const metadata: Metadata = { title: "SupMind AI", description: "Assistant universitaire dédié à SupNum" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="fr" dir="ltr"><body><I18nProvider>{children}</I18nProvider></body></html>;
}

