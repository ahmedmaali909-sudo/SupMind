import AnswerFeedback from "./AnswerFeedback";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Message } from "@/features/chatbot/types";
import SourceBadge from "./SourceBadge";
import "./markdown.css";
import { safeMarkdownUrl } from "./markdown";

export default function MessageBubble({ message }: { message: Message }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div
          dir="auto"
          className="max-w-[85%] rounded-2xl rounded-tr-sm bg-(--sup-primary) px-4 py-2.5 text-sm break-words whitespace-pre-wrap text-(--sup-primary-text)"
        >
          {message.content}
        </div>
      </div>
    );
  }

  // Sens de lecture : de droite à gauche si la réponse commence en arabe.
  const dir = /^[^A-Za-zÀ-ÿ]*[\u0600-\u06FF]/.test(message.content) ? "rtl" : "ltr";

  return (
    <div className="max-w-full rounded-2xl rounded-tl-sm border border-(--sup-border) bg-(--sup-surface) p-4 text-sm leading-relaxed text-(--sup-text) sm:max-w-[85%]">
      <div dir={dir} className="markdown">
        <ReactMarkdown skipHtml urlTransform={safeMarkdownUrl} remarkPlugins={[remarkGfm]}
          components={{ img: () => null, a: ({ href, children }) => href
            ? <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a> : <span>{children}</span> }}>{message.content}</ReactMarkdown>
      </div>
      {message.answerId && <AnswerFeedback id={message.answerId} />}
      {message.sources && message.sources.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-[#32294f] pt-2">
          {message.sources.map((s) => (
            <SourceBadge key={s.chunkId ?? `${s.file}-${s.page}`} source={s} />
          ))}
        </div>
      )}
    </div>
  );
}
