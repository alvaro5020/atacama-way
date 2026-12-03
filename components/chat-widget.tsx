"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send, X } from "lucide-react";

import { cn } from "@/lib/utils";

const CHAT_URL = process.env.NEXT_PUBLIC_N8N_CHAT_URL;

const SESSION_KEY = "atacamaway_chat_session";
const COUNT_KEY = "atacamaway_chat_count";
const MAX_MESSAGES = 15;
const MAX_CHARS = 500;
const TIMEOUT_MS = 25_000;

const FALLBACK_MESSAGE =
  "En este momento nuestro asistente automático está realizando una actualización breve. Para atenderte de inmediato, puedes escribirnos por WhatsApp al +56 9 7238 5229 o a contacto@atacamaway.com y Alvaro Cruz o el equipo te responderá en menos de 24 horas hábiles.";

const LIMIT_MESSAGE =
  "Has alcanzado el límite de mensajes con el asistente automático. Para continuar la conversación, escríbenos por WhatsApp al +56 9 7238 5229 o a contacto@atacamaway.com y te responderemos personalmente.";

const WELCOME_MESSAGE =
  "¡Hola! Soy el asistente de Atacama Way. ¿En qué podemos ayudarte a automatizar hoy?";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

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

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", role: "assistant", text: WELCOME_MESSAGE },
  ]);
  const [input, setInput] = useState("");
  const [isWaiting, setIsWaiting] = useState(false);
  const [sentCount, setSentCount] = useState(0);

  const sessionIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const limitReached = sentCount >= MAX_MESSAGES;

  useEffect(() => () => abortRef.current?.abort(), []);

  function toggleOpen() {
    if (!open && sessionIdRef.current === null) {
      sessionIdRef.current = getSessionId();
      const stored = Number.parseInt(safeGet(COUNT_KEY) ?? "0", 10);
      setSentCount(Number.isFinite(stored) && stored > 0 ? stored : 0);
    }
    setOpen(!open);
  }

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
          aria-label="Chat con el asistente de IA"
          className="fixed right-4 bottom-24 z-50 flex h-[min(32rem,calc(100dvh-8rem))] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/95 shadow-2xl shadow-black/50 backdrop-blur-sm sm:right-6"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              <p className="text-sm font-medium text-zinc-100">
                Asistente Atacama Way
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar chat"
              className="rounded-md p-1 text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:outline-none"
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
                  "max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap",
                  m.role === "user"
                    ? "ml-auto bg-primary text-primary-foreground"
                    : "mr-auto border border-zinc-800 bg-zinc-900/70 text-zinc-200"
                )}
              >
                {m.text}
              </div>
            ))}
            {isWaiting && (
              <div className="mr-auto rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-400 italic">
                escribiendo...
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-zinc-800 p-3"
          >
            {limitReached ? (
              <p className="text-center text-xs leading-relaxed text-zinc-400">
                Continúa por WhatsApp al{" "}
                <a
                  href="https://wa.me/56972385229"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-zinc-200 underline underline-offset-2"
                >
                  +56 9 7238 5229
                </a>{" "}
                o a{" "}
                <a
                  href="mailto:contacto@atacamaway.com"
                  className="text-zinc-200 underline underline-offset-2"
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
                    className="h-10 flex-1 rounded-md border border-zinc-800 bg-zinc-900/50 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:outline-none disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    aria-label="Enviar mensaje"
                    disabled={isWaiting || !input.trim()}
                    className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground transition-opacity focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:outline-none disabled:opacity-50"
                  >
                    <Send aria-hidden className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1.5 flex justify-between text-[11px] text-zinc-500">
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
        className="fixed right-6 bottom-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-2xl shadow-black/50 transition-transform duration-300 ease-out hover:scale-110 focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none"
      >
        <MessageCircle aria-hidden className="h-6 w-6" />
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
