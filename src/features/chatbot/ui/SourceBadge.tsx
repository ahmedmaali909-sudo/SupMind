import { FileText } from "lucide-react";
import type { Source } from "@/features/chatbot/types";

export default function SourceBadge({ source }: { source: Source }) {
  return (
    <details className="max-w-full text-[11px]">
      <summary dir="auto" className="inline-flex max-w-full cursor-pointer list-none items-center gap-1 rounded-full border border-[#4a3d75] bg-[#151027] px-2 py-0.5 text-[11px] font-medium text-[#b7a4ff]">
      <FileText className="h-3 w-3 shrink-0" />
      <span className="min-w-0 break-words">
      {source.id ? `[${source.id}] ` : ""}
      {source.file}
      {source.page ? `, p.${source.page}` : ""}
      </span>
      </summary>
      {source.excerpt && <p dir="auto" className="mt-2 max-w-xl rounded-lg border border-[#32294f] bg-[#0b0816] p-3 text-xs leading-relaxed break-words text-[#c9c3e0]">{source.excerpt}</p>}
    </details>
  );
}
