import { useState } from "react";
import { Send } from "lucide-react";
import { useI18n } from "@/lib/i18n";

type Props = { disabled: boolean; onSend: (text: string) => void };

export default function ChatInput({ disabled, onSend }: Props) {
  const [text, setText] = useState("");
  const { t } = useI18n();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const value = text.trim();
        if (!value || disabled) return;
        onSend(value);
        setText("");
      }}
      className="border-t border-(--sup-border) bg-(--sup-bg) p-3"
    >
      <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-[26px] border border-(--sup-border) bg-(--sup-surface) p-1.5 ps-3 focus-within:border-(--sup-ring)">
        <input
          dir="auto"
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("chatPlaceholder")}
          aria-label={t("chatPlaceholder")}
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-(--sup-text) placeholder:text-(--sup-text-faint) outline-none sm:text-sm"
        />
        <button
          type="submit"
          disabled={disabled || !text.trim()}
          aria-label={t("chatSend")}
          className="rounded-full bg-(--sup-primary) p-2.5 text-(--sup-primary-text) disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}
