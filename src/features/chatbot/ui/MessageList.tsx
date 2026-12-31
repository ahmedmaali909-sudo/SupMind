import { useEffect, useRef } from "react";
import type { Message } from "@/features/chatbot/types";
import MessageBubble from "./MessageBubble";
import { useI18n } from "@/lib/i18n";

type Props = {
  messages: Message[];
  typing: boolean;
  onSuggest: (text: string) => void;
};

export default function MessageList({ messages, typing, onSuggest }: Props) {
  const end = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  const suggestions = [t("suggestionStage"), t("suggestionMission"), t("suggestionExams"), t("suggestionVision")];

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, typing]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        {messages.length === 0 && (
          <div className="pt-10 text-center">
            <div className="mx-auto mb-5 grid size-20 place-items-center rounded-full border border-(--sup-border) bg-(--sup-primary-soft) shadow-[0_12px_40px_rgba(101,65,216,.18)]">
              <svg width="44" height="44" viewBox="0 0 24 30" aria-label="SupMind"><path d="M22 1 3 9v8l19-8z" fill="#8b6cf6"/><path d="M3 12l19 6v3L3 17z" fill="#6541d8"/><path d="M22 13v8L2 29v-8z" fill="#5b4bd6"/></svg>
            </div>
            <h2 className="text-xl font-semibold text-(--sup-text)">{t("chatHelp")}</h2>
            <p className="mt-2 text-sm text-(--sup-text-muted)">{t("chatHelpText")}</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  dir="auto"
                  onClick={() => onSuggest(s)}
                  className="rounded-xl border border-(--sup-border) bg-(--sup-surface) p-3 text-sm text-(--sup-text) hover:border-(--sup-primary)"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} />
        ))}

        {typing && (
          <p role="status" className="animate-pulse text-xs text-(--sup-text-faint)">
            {t("chatThinking")}
          </p>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}
