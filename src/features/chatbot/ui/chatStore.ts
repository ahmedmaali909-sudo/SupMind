// Cache local provisoire. L'autorisation PostgreSQL restera assurée par le serveur et RLS.
import type { Conversation, Message } from "@/features/chatbot/types";

const EMPTY: Conversation[] = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const newId = () => crypto.randomUUID();

export type Submission = Readonly<{ conversationId: string; requestId: string }>;

function isMessage(value: unknown): value is Message {
  if (!value || typeof value !== "object") return false;
  const message = value as Message;
  return UUID.test(message.id) && (message.role === "user" || message.role === "assistant")
    && typeof message.content === "string"
    && (message.answerId === undefined || (typeof message.answerId === "string" && UUID.test(message.answerId)))
    && (message.sources === undefined || (Array.isArray(message.sources)
      && message.sources.every((source) => source && typeof source.file === "string"
        && (source.page === undefined || (Number.isInteger(source.page) && source.page > 0))
        && (source.id === undefined || (Number.isInteger(source.id) && source.id > 0 && source.id <= 12))
        && (source.documentId === undefined || UUID.test(source.documentId))
        && (source.chunkId === undefined || UUID.test(source.chunkId))
        && (source.excerpt === undefined || (typeof source.excerpt === "string" && source.excerpt.length <= 400)))));
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const conversation = value as Conversation;
  return UUID.test(conversation.id) && typeof conversation.title === "string"
    && Number.isFinite(conversation.updatedAt) && Array.isArray(conversation.messages)
    && conversation.messages.every(isMessage);
}

// Une instance appartient à une seule identité vérifiée par la page serveur.
// Aucun import ou affichage de l'ancienne clé non cloisonnée « supnum-conversations ».
export function createConversationStore(userId: string) {
  if (!UUID.test(userId)) throw new Error("Identité de conversation invalide.");
  const key = `supnum-conversations:v1:${userId}`;
  let cache: Conversation[] | null = null;
  // Attendre que le navigateur confirme l'identité de la page serveur.
  let active = false;
  const requests = new Map<string, Submission>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  function read(): Conversation[] {
    if (!active) return EMPTY;
    if (cache) return cache;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      cache = saved?.version === 1 && saved.userId === userId && Array.isArray(saved.conversations)
        ? saved.conversations.filter(isConversation).map((conversation: Conversation) => ({ ...conversation, messages: conversation.messages.map(message =>
          message.role === "assistant" && /Réponse simulée : informations fictives|إجابة تجريبية: المعلومات وهمية/u.test(message.content)
            ? { ...message, content: "Cette ancienne réponse de démonstration n'est plus disponible. Posez à nouveau votre question.", sources: [] } : message) })) : [];
    } catch {
      cache = [];
    }
    return cache!;
  }

  function write(next: Conversation[]) {
    if (!active) return;
    cache = next;
    try {
      localStorage.setItem(key, JSON.stringify({ version: 1, userId, conversations: next }));
    } catch {
      // Le mode mémoire reste disponible si le stockage est bloqué ou plein.
    }
    notify();
  }

  function storageChanged(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    cache = null;
    const existing = new Set(read().map((conversation) => conversation.id));
    for (const id of requests.keys()) if (!existing.has(id)) requests.delete(id);
    notify();
  }

  return {
    getSnapshot: read,
    getServerSnapshot: () => EMPTY,
    isActive: () => active,
    subscribe(listener: () => void) {
      if (listeners.size === 0) window.addEventListener("storage", storageChanged);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener("storage", storageChanged);
      };
    },
    activate() {
      active = true;
      cache = null;
      notify();
    },
    clearMemory() {
      active = false;
      cache = null;
      requests.clear();
      notify();
    },
    startSubmission(conversationId: string, text: string): Submission | null {
      // Verrou synchrone : les clics multiples avant un nouveau rendu sont refusés.
      if (!active || requests.size > 0 || !text.trim()) return null;
      const all = read();
      const current = conversationId ? all.find((item) => item.id === conversationId) : undefined;
      if (conversationId && !current) return null;
      const conversation = current ?? {
        id: newId(), title: text.trim().slice(0, 40), messages: [], updatedAt: 0,
      };
      const submission = Object.freeze({ conversationId: conversation.id, requestId: newId() });
      requests.set(conversation.id, submission);
      write([{
        ...conversation,
        messages: [...conversation.messages, { id: newId(), role: "user", content: text.trim() }],
        updatedAt: Date.now(),
      }, ...all.filter((item) => item.id !== conversation.id)]);
      return submission;
    },
    hasSubmission(submission: Submission) { return active && requests.get(submission.conversationId) === submission; },
    cancelSubmission(submission: Submission) {
      if (requests.get(submission.conversationId) === submission) requests.delete(submission.conversationId);
    },
    retrySubmission(conversationId: string): Submission | null {
      if (!active || requests.size > 0) return null;
      const conversation = read().find(item => item.id === conversationId);
      if (!conversation || conversation.messages.at(-1)?.role !== "user") return null;
      const submission = Object.freeze({ conversationId, requestId: newId() });
      requests.set(conversationId, submission); return submission;
    },
    completeSubmission(submission: Submission, reply: Pick<Message, "content" | "sources" | "answerId">): boolean {
      if (!active || requests.get(submission.conversationId) !== submission) return false;
      requests.delete(submission.conversationId);
      const all = read();
      const current = all.find((item) => item.id === submission.conversationId);
      // Une réponse tardive ne peut jamais créer une conversation.
      if (!current) return false;
      write([{
        ...current,
        messages: [...current.messages, { id: newId(), role: "assistant", ...reply }],
        updatedAt: Date.now(),
      }, ...all.filter((item) => item.id !== current.id)]);
      return true;
    },
    deleteConversation(conversationId: string) {
      requests.delete(conversationId);
      write(read().filter((item) => item.id !== conversationId));
    },
  };
}
