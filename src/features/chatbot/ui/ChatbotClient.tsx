"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Menu, Moon, Sun } from "lucide-react";
import ChatInput from "@/features/chatbot/ui/ChatInput";
import MessageList from "@/features/chatbot/ui/MessageList";
import Sidebar from "@/features/chatbot/ui/Sidebar";
import { createConversationStore, type Submission } from "@/features/chatbot/ui/chatStore";
import { askAssistant, ChatRequestError } from "@/features/chatbot/ui/chatApi";
import { useTheme } from "@/features/chatbot/ui/theme";
import { onAuthChange, signOut } from "@/lib/auth/client";

type Running = { submission: Submission; controller: AbortController };
function cancelRequest(store: ReturnType<typeof createConversationStore>, running: { current: Running | null }) {
  const task = running.current;
  running.current = null;
  if (task) { store.cancelSubmission(task.submission); task.controller.abort(); }
}

export default function ChatbotPage({ userId }: { userId: string }) {
  const [store] = useState(() => createConversationStore(userId));
  const conversations = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const { isDark, toggle } = useTheme();
  const [activeId, setActiveId] = useState(""); // "" = nouvelle conversation
  const [pending, setPending] = useState<string[]>([]); // conversations en attente
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const logoutLock = useRef(false);
  const running = useRef<Running | null>(null);
  const [failure, setFailure] = useState<{ id: string; message: string; retryAt: number } | null>(null);
  const [retryWait, setRetryWait] = useState(0);
  useEffect(() => {
    if (!failure) return;
    const update = () => setRetryWait(Math.max(0, Math.ceil((failure.retryAt - Date.now()) / 1000)));
    update(); const timer = setInterval(update, 1000); return () => clearInterval(timer);
  }, [failure]);

  useEffect(() => {
    let validIdentity = true;
    const unsubscribe = onAuthChange((event, currentUserId) => {
      if (event === "SIGNED_OUT" || currentUserId !== userId) {
        validIdentity = false;
        cancelRequest(store, running);
        store.clearMemory();
        setActiveId("");
        setPending([]);
        window.location.replace(currentUserId && event !== "SIGNED_OUT" ? "/chatbot" : "/auth/login");
      } else if (validIdentity && !logoutLock.current && !store.isActive()) {
        store.activate();
      }
    }, { defer: false });
    // Un retour via le cache du navigateur doit aussi relire la protection serveur.
    const revalidate = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", revalidate);
    const stopStale = store.subscribe(() => {
      if (running.current && !store.hasSubmission(running.current.submission)) {
        cancelRequest(store, running); setPending([]);
      }
    });
    return () => {
      unsubscribe();
      stopStale();
      cancelRequest(store, running);
      store.clearMemory();
      window.removeEventListener("pageshow", revalidate);
    };
  }, [store, userId]);

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    setLogoutError("");
    cancelRequest(store, running);
    store.clearMemory();
    setActiveId("");
    setPending([]);
    try {
      const result = await signOut();
      if (result.error) {
        setLogoutError(result.error);
        setLoggingOut(false);
        logoutLock.current = false;
        return;
      }
      // Efface aussi le cache du routeur client avant de relire les cookies côté serveur.
      window.location.replace("/auth/login");
    } catch {
      setLogoutError("Déconnexion impossible. Vérifiez votre connexion et réessayez.");
      setLoggingOut(false);
      logoutLock.current = false;
    }
  }

  const active = conversations.find((c) => c.id === activeId);
  const typing = pending.includes(activeId);

  async function send(text: string, retry = false) {
    if (logoutLock.current) return;
    const submission = retry ? store.retrySubmission(activeId) : store.startSubmission(activeId, text);
    if (!submission) return;
    const id = submission.conversationId;
    const controller = new AbortController();
    const task = { submission, controller }; running.current = task;
    setFailure(null); setRetryWait(0);
    setActiveId(id);
    setPending([id]);

    try {
      const reply = await askAssistant(text, { requestId: submission.requestId, conversationId: id, signal: controller.signal });
      if (!controller.signal.aborted && running.current === task) store.completeSubmission(submission, reply);
    } catch (error) {
      if (!controller.signal.aborted && running.current === task && store.hasSubmission(submission)) {
        store.cancelSubmission(submission);
        setFailure({ id, message: error instanceof ChatRequestError ? error.message : /[\u0600-\u06ff]/.test(text)
          ? "الخدمة غير متاحة مؤقتًا. يُرجى إعادة المحاولة." : "Le service est temporairement indisponible. Veuillez réessayer.",
          retryAt: Date.now() + (error instanceof ChatRequestError ? error.retryAfter : 0) * 1000 });
        setRetryWait(error instanceof ChatRequestError ? error.retryAfter : 0);
      }
    } finally {
      if (running.current === task) { running.current = null; if (store.isActive()) setPending((p) => p.filter((x) => x !== id)); }
    }
  }

  function open(id: string) {
    cancelRequest(store, running); setPending([]); setFailure(null);
    setActiveId(id);
    setMenuOpen(false);
  }

  return (
    <div className="flex h-dvh bg-slate-50 text-slate-800 dark:bg-slate-900 dark:text-slate-100">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onNew={() => open("")}
        onSelect={open}
        onLogout={logout}
        loggingOut={loggingOut}
        logoutError={logoutError}
        onDelete={(id) => {
          if (running.current?.submission.conversationId === id) cancelRequest(store, running);
          store.deleteConversation(id);
          setPending((p) => p.filter((item) => item !== id));
          if (id === activeId) setActiveId("");
        }}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
          <button onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu" className="lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="flex-1 truncate text-sm font-semibold">SupMind · Assistant Pédagogique & Admin</h1>
          <button onClick={toggle} aria-label={isDark ? "Activer le thème clair" : "Activer le thème sombre"} aria-pressed={isDark} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800">
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <MessageList messages={active?.messages ?? []} typing={typing} onSuggest={send} />
        {failure?.id === activeId && <p role="alert" dir="auto" className="mx-auto w-full max-w-3xl px-4 py-2 text-sm text-red-700 dark:text-red-300">{failure.message}</p>}
        {!typing && !loggingOut && active?.messages.at(-1)?.role === "user" && <div className="mx-auto w-full max-w-3xl px-4 pb-2">
          <button disabled={retryWait > 0 || !store.isActive()} onClick={() => void send(active.messages.at(-1)!.content, true)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700">
            {/[\u0600-\u06ff]/.test(active.messages.at(-1)!.content)
              ? retryWait > 0 ? `أعد المحاولة بعد ${retryWait} ث` : "إعادة المحاولة"
              : /\b(what|who|when|how|are|is|the)\b/i.test(active.messages.at(-1)!.content)
                ? retryWait > 0 ? `Retry in ${retryWait} s` : "Retry"
                : retryWait > 0 ? `Réessayer dans ${retryWait} s` : "Réessayer"}
          </button>
        </div>}
        {/* key : le champ se vide quand on change de conversation */}
        <ChatInput key={activeId} disabled={pending.length > 0 || loggingOut || !store.isActive()} onSend={send} />
      </main>
    </div>
  );
}
