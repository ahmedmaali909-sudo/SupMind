import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as jsx from "react/jsx-runtime";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { renderToStaticMarkup } from "react-dom/server";
import { chatModules, hit, USER, OTHER } from "./fixtures/chat.mjs";

test("real chatbot adapter sends authenticated same-origin JSON and maps only validated citation metadata", async () => {
  let sent;
  const load = chatModules({}, {}, async (url, options) => {
    sent = { url, options };
    return Response.json({ answer: "Une réponse citée. [1]", language: "fr", grounded: true, responseType: "answer", sources: [{ id: 1, documentId: hit.document_id,
      chunkId: hit.chunk_id, documentTitle: hit.document_title, pageNumber: 1, excerpt: hit.content }] });
  });
  const signal = new AbortController().signal;
  const result = await load("src/features/chatbot/ui/chatApi.ts").askAssistant("Mission ?", { requestId: USER, conversationId: OTHER, signal });
  assert.equal(sent.url, "/api/chat"); assert.equal(sent.options.signal, signal); assert.equal(sent.options.credentials, "same-origin");
  assert.deepEqual(JSON.parse(sent.options.body), { message: "Mission ?", requestId: USER, conversationId: OTHER });
  assert.equal(result.sources[0].file, hit.document_title); assert.equal(result.sources[0].chunkId, hit.chunk_id);
});
test("provider diagnostics and network errors never appear in frontend errors, including English and Arabic", async () => {
  for (const [question, expected] of [["What is the mission?", /temporarily unavailable/], ["ما هي الرسالة؟", /غير متاحة/], ["Quelle mission ?", /temporairement indisponible/]]) {
    for (const fail of [async () => new Response("Groq API_KEY=secret", { status: 503 }), async () => { throw Error("private URL secret"); }]) {
      const api = chatModules({}, {}, fail)("src/features/chatbot/ui/chatApi.ts");
      await assert.rejects(api.askAssistant(question, { requestId: USER, conversationId: OTHER, signal: new AbortController().signal }), error => expected.test(error.message) && !/Groq|secret|URL/.test(error.message));
    }
  }
});
test("actual Markdown rendering removes raw HTML, images and unsafe links while preserving safe links and permanent dark styling", () => {
  const load = chatModules({ "react/jsx-runtime": jsx, "react-markdown": { default: ReactMarkdown }, "remark-gfm": { default: remarkGfm }, "lucide-react": { FileText: () => jsx.jsx("svg", {}) } });
  const Bubble = load("src/features/chatbot/ui/MessageBubble.tsx").default;
  const content = '<script>alert("x")</script>\n\n![tracker](https://evil.test/tracker.png)\n\n[bad](javascript:alert%281%29) [safe](https://example.test)';
  const html = renderToStaticMarkup(jsx.jsx(Bubble, { message: { id: USER, role: "assistant", content, sources: [{ file: "Official title", page: 2, id: 1, excerpt: "<script>malicious</script>" }] } }));
  assert.doesNotMatch(html, /<script|<img|href="javascript:/); assert.match(html, /noopener noreferrer/); assert.match(html, /--sup-surface/);
  assert.match(html, /Official title/); assert.match(html, /p\.2/); assert.match(html, /&lt;script&gt;/);
});
test("chatbot production integration contains no mock response dependency or separate dev-chat route", () => {
  const client = readFileSync(new URL("../src/features/chatbot/ui/ChatbotClient.tsx", import.meta.url), "utf8");
  assert.match(client, /chatApi/); assert.doesNotMatch(client, /mockChat|Réponse simulée/);
  assert.match(client, /cancelRequest/); assert.match(client, /onLogout=\{logout\}/);
});
