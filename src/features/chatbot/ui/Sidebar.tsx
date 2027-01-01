import { LayoutDashboard, LogOut, MessageSquare, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import type { Conversation } from "@/features/chatbot/types";
import { useI18n } from "@/lib/i18n";
import LanguageSwitcher from "@/features/home/ui/LanguageSwitcher";
import { useMemo, useState } from "react";

type Props = {
  isAdmin: boolean;
  conversations: Conversation[];
  activeId: string;
  open: boolean;
  onClose: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onLogout: () => void;
  loggingOut: boolean;
  logoutError: string;
};

export default function Sidebar(props: Props) {
  const { conversations, activeId, open, onClose } = props;
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => conversations.filter((conversation) =>
    conversation.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  ), [conversations, query]);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={onClose} />
      )}
      <aside
        className={`fixed inset-y-0 start-0 z-40 flex w-72 flex-col border-e border-(--sup-border) bg-(--sup-sidebar) text-(--sup-text) transition-transform lg:static lg:visible lg:translate-x-0 ${
          open ? "translate-x-0" : "max-lg:invisible max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between p-4">
          <p className="font-bold">SupMind AI</p>
          <button onClick={onClose} aria-label={t("chatCloseMenu")} className="p-1 lg:hidden">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-3">
          <button
            onClick={props.onNew}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#5b4bd6] to-[#8e45d6] py-3 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> {t("chatNew")}
          </button>
        </div>

        <p className="px-5 pt-5 pb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          {t("chatHistory")}
        </p>
        <div className="px-3 pb-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("chatSearch")}
            aria-label={t("chatSearch")}
            className="w-full rounded-xl border border-(--sup-border) bg-(--sup-input) px-3 py-2 text-sm text-(--sup-text) placeholder:text-(--sup-text-faint) outline-none focus:border-(--sup-ring)"
          />
        </div>
        <ul className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {filtered.length === 0 && (
            <li className="px-2 text-xs text-[#aaa3c2]">{t("chatNone")}</li>
          )}
          {filtered.map((c) => (
            <li
              key={c.id}
              className={`flex items-center rounded-lg ${
                c.id === activeId
                  ? "bg-[#32294f]"
                  : "hover:bg-[#221a3d]"
              }`}
            >
              <button
                onClick={() => props.onSelect(c.id)}
                className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-xs"
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span dir="auto" className="truncate">{c.title}</span>
              </button>
              <button
                onClick={() => {
                  if (confirm(t("chatDeleteConfirm"))) props.onDelete(c.id);
                }}
                aria-label={`${t("chatDelete")} « ${c.title} »`}
                className="p-2 text-slate-400 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-[#32294f] p-3">
          {props.isAdmin && <Link href="/admin" onClick={onClose}
            className="mb-2 flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-(--sup-text) hover:bg-(--sup-primary-soft)">
            <LayoutDashboard className="h-4 w-4" /> {t("adminDashboard")}
          </Link>}
          <LanguageSwitcher className="mb-2 w-full text-[#c9c3e0]" />
          <button type="button" onClick={props.onLogout} disabled={props.loggingOut}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-(--sup-text) hover:bg-(--sup-primary-soft) disabled:cursor-wait disabled:opacity-60">
            <LogOut className="h-4 w-4" />
            {props.loggingOut ? t("chatLogoutLoading") : t("chatLogout")}
          </button>
        </div>
      </aside>
    </>
  );
}
