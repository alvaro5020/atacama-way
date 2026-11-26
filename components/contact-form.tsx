"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Status = "idle" | "sending" | "sent";

const buttonLabel: Record<Status, string> = {
  idle: "Enviar Mensaje",
  sending: "Enviando...",
  sent: "¡Mensaje Enviado!",
};

export function ContactForm() {
  const [status, setStatus] = useState<Status>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status !== "idle") return;

    const form = e.currentTarget;
    const formData = new FormData(form);

    setStatus("sending");
    setErrorMessage(null);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: String(formData.get("nombre") ?? "").trim(),
          email: String(formData.get("email") ?? "").trim(),
          mensaje: String(formData.get("mensaje") ?? "").trim(),
          consent_accepted: formData.get("consentimiento") === "on",
          policy_version: "v1.0-2026",
          source_url: window.location.href,
        }),
      });

      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.ok) {
        setErrorMessage(
          result?.error ||
            "No pudimos enviar tu mensaje. Intenta nuevamente en unos segundos."
        );
        setStatus("idle");
        return;
      }

      setStatus("sent");
      form.reset();

      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setStatus("idle"), 4000);
    } catch {
      setErrorMessage(
        "Error de conexión. Verifica tu internet e intenta nuevamente."
      );
      setStatus("idle");
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 backdrop-blur-sm sm:p-8"
    >
      <div className="space-y-2">
        <label htmlFor="nombre" className="text-sm font-medium text-zinc-300">
          Nombre
        </label>
        <Input
          id="nombre"
          name="nombre"
          autoComplete="name"
          placeholder="Tu nombre"
          maxLength={100}
          required
          disabled={status === "sending"}
          className="h-10"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="email" className="text-sm font-medium text-zinc-300">
          Email corporativo
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="tu@empresa.com"
          maxLength={150}
          required
          disabled={status === "sending"}
          className="h-10"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="mensaje" className="text-sm font-medium text-zinc-300">
          ¿Qué procesos te gustaría automatizar?
        </label>
        <Textarea
          id="mensaje"
          name="mensaje"
          rows={5}
          minLength={5}
          maxLength={1500}
          placeholder="Ej. atención por WhatsApp, seguimiento de leads, facturación…"
          required
          disabled={status === "sending"}
          className="min-h-32"
        />
      </div>
      <div className="flex items-start gap-3">
        <input
          id="consentimiento"
          name="consentimiento"
          type="checkbox"
          required
          disabled={status === "sending"}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-zinc-700 bg-zinc-900 accent-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none"
        />
        <label
          htmlFor="consentimiento"
          className="text-sm leading-relaxed text-zinc-400"
        >
          He leído y acepto la{" "}
          <Link
            href="/privacidad"
            target="_blank"
            className="font-medium text-zinc-200 underline underline-offset-4 transition-colors hover:text-zinc-50"
          >
            Política de Privacidad
          </Link>{" "}
          para el tratamiento de mis datos conforme a la Ley N° 21.719.
        </label>
      </div>
      {errorMessage && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
        >
          {errorMessage}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        disabled={status === "sending"}
        aria-live="polite"
        className={cn(
          "w-full",
          status === "sent" &&
            "bg-emerald-600 text-white hover:bg-emerald-600"
        )}
      >
        {buttonLabel[status]}
      </Button>
    </form>
  );
}