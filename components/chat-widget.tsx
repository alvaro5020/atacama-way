"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Mountain, Send, X } from "lucide-react";

import { cn } from "@/lib/utils";

const CHAT_URL = process.env.NEXT_PUBLIC_N8N_CHAT_URL;

const SESSION_KEY = "atacamaway_chat_session";
const COUNT_KEY = "atacamaway_chat_count";
const MESSAGES_KEY = "atacamaway_chat_messages";
const MAX_MESSAGES = 15;
const MAX_CHARS = 500;
const TIMEOUT_MS = 25_000;

const FALLBACK_MESSAGE =
  "En este momento nuestro asistente automático está realizando una actualización breve. Para atenderte de inmediato, puedes escribirnos por WhatsApp al +56 9 7238 5229 o a contacto@atacamaway.com y Alvaro Cruz o el equipo te responderá en menos de 24 horas hábiles.";

const LIMIT_MESSAGE =
  "Has alcanzado el límite de mensajes con el asistente automático. Para continuar la conversación, escríbenos por WhatsApp al +56 9 7238 5229 o a contacto@atacamaway.com y te responderemos personalmente.";

const WELCOME_MESSAGE =
  "Hola, soy el Empleado Digital de Atacama Way. Estoy aquí para asesorarte sobre nuestros servicios. ¿Cuál es tu principal objetivo?";

/** Evento global para abrir el chat desde otros puntos de la página (p. ej. el Hero). */
const OPEN_CHAT_EVENT = "atacamaway:open-chat";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

const WELCOME: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text: WELCOME_MESSAGE,
};

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.text === "string"
  );
}

/** Recupera el historial guardado; devuelve null si no existe o está corrupto. */
function loadStoredMessages(): ChatMessage[] | null {
  try {
    const raw = window.localStorage.getItem(MESSAGES_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      parsed.length === 0 ||
      !parsed.every(isChatMessage)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* almacenamiento no disponible: se ignora */
  }
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getSessionId(): string {
  const existing = safeGet(SESSION_KEY);
  if (existing) return existing;
  const id = newId();
  safeSet(SESSION_KEY, id);
  return id;
}

function extractReply(data: unknown): string | null {
  if (!data) return null;
  const obj = data as Record<string, unknown>;
  const first = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  const candidate = obj.output ?? obj.text ?? first?.output;
  return typeof candidate === "string" && candidate.trim()
    ? candidate.trim()
    : null;
}

/** Avatar de marca: montaña de Atacama Way en círculo oscuro con borde luminoso. */
export function MountainAvatar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-zinc-950 text-teal-300 ring-1 ring-teal-400/50 shadow-[0_0_14px_rgba(45,212,191,0.35)]",
        className ?? "h-9 w-9"
      )}
    >
      <Mountain className="h-1/2 w-1/2" strokeWidth={2} />
    </span>
  );
}

/** Convierte **negritas** en <strong>; los saltos de línea se respetan vía whitespace-pre-wrap. */
function renderFormatted(text: string): ReactNode {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold text-zinc-50">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

/** Barra tipo píldora del Hero que abre el mismo widget de chat. */
export function ChatLauncherBar() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_CHAT_EVENT))}
      aria-label="Abrir chat con el Empleado Digital de Atacama Way"
      className="group mt-6 flex w-full max-w-2xl items-center gap-3 rounded-full border border-teal-400/35 bg-zinc-950/70 py-2 pr-5 pl-2 text-left shadow-[0_0_30px_rgba(45,212,191,0.18)] backdrop-blur-xl transition-all duration-300 hover:border-teal-400/60 hover:shadow-[0_0_36px_rgba(45,212,191,0.3)] focus-visible:ring-2 focus-visible:ring-teal-400/70 focus-visible:outline-none"
    >
      <MountainAvatar className="h-10 w-10" />
      <span className="min-w-0 flex-1 text-sm leading-snug text-pretty text-zinc-400 transition-colors group-hover:text-zinc-200">
        Pregúntale a nuestro Empleado Digital sobre planes o agenda tu
        auditoría...
      </span>
      <Send
        aria-hidden
        className="h-4 w-4 shrink-0 text-teal-400"
      />
    </button>
  );
}

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState("");
  const [isWaiting, setIsWaiting] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  /** Evita sobrescribir el historial guardado antes de haberlo leído. */
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const sessionIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const limitReached = sentCount >= MAX_MESSAGES;

  useEffect(() => () => abortRef.current?.abort(), []);

  // Restaura el historial solo en el cliente, tras la hidratación.
  // Debe ocurrir en un efecto (no en el estado inicial) para que el HTML del
  // servidor y el primer render del cliente coincidan.
  useEffect(() => {
    const stored = loadStoredMessages();
    /* eslint-disable react-hooks/set-state-in-effect -- sincroniza con localStorage tras hidratar */
    if (stored) setMessages(stored);
    setHistoryLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Persiste el historial cada vez que cambia (solo después de haberlo leído).
  useEffect(() => {
    if (!historyLoaded) return;
    safeSet(MESSAGES_KEY, JSON.stringify(messages));
  }, [messages, historyLoaded]);

  function openChat() {
    if (sessionIdRef.current === null) {
      sessionIdRef.current = getSessionId();
      const stored = Number.parseInt(safeGet(COUNT_KEY) ?? "0", 10);
      setSentCount(Number.isFinite(stored) && stored > 0 ? stored : 0);
    }
    setOpen(true);
  }

  function toggleOpen() {
    if (open) setOpen(false);
    else openChat();
  }

  useEffect(() => {
    const handler = () => openChat();
    window.addEventListener(OPEN_CHAT_EVENT, handler);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, handler);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, isWaiting, open]);

  function pushAssistant(text: string) {
    setMessages((prev) => [...prev, { id: newId(), role: "assistant", text }]);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = input.trim().slice(0, MAX_CHARS);
    if (!text || isWaiting || limitReached) return;

    const nextCount = sentCount + 1;
    setSentCount(nextCount);
    safeSet(COUNT_KEY, String(nextCount));

    setMessages((prev) => [...prev, { id: newId(), role: "user", text }]);
    setInput("");

    if (!CHAT_URL) {
      pushAssistant(FALLBACK_MESSAGE);
      return;
    }

    setIsWaiting(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(CHAT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sendMessage",
          sessionId: sessionIdRef.current ?? getSessionId(),
          chatInput: text,
        }),
        signal: controller.signal,
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data: unknown = await response.json();
      pushAssistant(extractReply(data) ?? FALLBACK_MESSAGE);
    } catch {
      pushAssistant(FALLBACK_MESSAGE);
    } finally {
      clearTimeout(timer);
      abortRef.current = null;
      setIsWaiting(false);
    }

    if (nextCount >= MAX_MESSAGES) {
      pushAssistant(LIMIT_MESSAGE);
    }
  }

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-label="Chat con el Asistente Comercial de Atacama Way"
          className="fixed right-4 bottom-24 z-50 flex h-[min(34rem,calc(100dvh-8rem))] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-teal-400/35 bg-zinc-950/85 shadow-[0_0_30px_rgba(45,212,191,0.18)] backdrop-blur-xl sm:right-6"
        >
          <div className="flex items-center justify-between border-b border-teal-400/15 bg-gradient-to-r from-teal-400/[0.06] to-transparent px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="relative">
                <MountainAvatar className="h-10 w-10" />
                <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-zinc-950 bg-emerald-500" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-semibold text-white">
                  Asistente Comercial
                </p>
                <p className="text-xs font-medium text-teal-400">Atacama Way</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar chat"
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-teal-400/70 focus-visible:outline-none"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          <div
            ref={scrollRef}
            aria-live="polite"
            className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
          >
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn(
                  "max-w-[85%] px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap",
                  m.role === "user"
                    ? "ml-auto rounded-2xl rounded-br-md border border-teal-400/25 bg-gradient-to-br from-teal-500/20 to-cyan-900/30 text-zinc-50"
                    : "mr-auto rounded-2xl rounded-bl-md border border-white/[0.07] bg-zinc-900/80 text-zinc-200"
                )}
              >
                {m.role === "assistant" ? renderFormatted(m.text) : m.text}
              </div>
            ))}
            {isWaiting && (
              <div
                className="mr-auto flex items-center gap-1 rounded-2xl rounded-bl-md border border-white/[0.07] bg-zinc-900/80 px-3.5 py-3"
                aria-label="escribiendo..."
              >
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400/80 [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400/80 [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400/80" />
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-teal-400/15 p-3"
          >
            {limitReached ? (
              <p className="text-center text-xs leading-relaxed text-zinc-400">
                Continúa por WhatsApp al{" "}
                <a
                  href="https://wa.me/56972385229"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal-300 underline underline-offset-2"
                >
                  +56 9 7238 5229
                </a>{" "}
                o a{" "}
                <a
                  href="mailto:contacto@atacamaway.com"
                  className="text-teal-300 underline underline-offset-2"
                >
                  contacto@atacamaway.com
                </a>
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))}
                    maxLength={MAX_CHARS}
                    placeholder="Escribe tu mensaje..."
                    aria-label="Mensaje"
                    disabled={isWaiting}
                    className="h-10 flex-1 rounded-full border border-white/10 bg-zinc-900/60 px-4 text-base text-zinc-100 placeholder:text-zinc-500 focus-visible:border-teal-400/50 focus-visible:ring-2 focus-visible:ring-teal-400/30 focus-visible:outline-none disabled:opacity-60 sm:text-sm"
                  />
                  <button
                    type="submit"
                    aria-label="Enviar mensaje"
                    disabled={isWaiting || !input.trim()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-400 text-zinc-950 shadow-[0_0_14px_rgba(45,212,191,0.4)] transition-all hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none disabled:opacity-40 disabled:shadow-none"
                  >
                    <Send aria-hidden className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1.5 flex justify-between px-1 text-[11px] text-zinc-500">
                  <span>
                    {MAX_MESSAGES - sentCount} mensajes disponibles
                  </span>
                  <span>
                    {input.length}/{MAX_CHARS}
                  </span>
                </p>
              </>
            )}
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-label="Abrir chat con el asistente de IA"
        className="fixed right-6 bottom-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-zinc-950/90 text-teal-300 ring-1 ring-teal-400/50 shadow-[0_0_24px_rgba(45,212,191,0.35)] backdrop-blur-xl transition-all duration-300 ease-out hover:scale-110 hover:ring-teal-400/80 hover:shadow-[0_0_32px_rgba(45,212,191,0.5)] focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none"
      >
        {open ? (
          <X aria-hidden className="h-6 w-6" />
        ) : (
          <Mountain aria-hidden className="h-6 w-6" strokeWidth={2} />
        )}
        <span className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5">
          <span
            aria-hidden
            className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60"
          />
          <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-zinc-950 bg-emerald-500" />
          <span className="sr-only">Asistente en línea</span>
        </span>
      </button>
    </>
  );
}
