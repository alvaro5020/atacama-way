import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashIp(ip: string, salt: string): string {
  return crypto.createHash("sha256").update(`${ip}:${salt}`).digest("hex");
}

export async function POST(request: NextRequest) {
  try {
    const webhookUrl = process.env.N8N_LEADS_WEBHOOK_URL;
    const webhookSecret = process.env.N8N_WEBHOOK_SECRET;
    const ipHashSalt = process.env.IP_HASH_SALT || "atacama-way-default-salt";

    if (!webhookUrl || !webhookSecret) {
      console.error("Faltan variables de entorno N8N_LEADS_WEBHOOK_URL o N8N_WEBHOOK_SECRET");
      return NextResponse.json(
        { ok: false, error: "Servicio de contacto no configurado." },
        { status: 500 }
      );
    }

    const body = await request.json();

    const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const empresa = typeof body.empresa === "string" ? body.empresa.trim() : null;
    const telefono = typeof body.telefono === "string" ? body.telefono.trim() : null;
    const plan_interes = typeof body.plan_interes === "string" ? body.plan_interes.trim() : null;
    const mensaje = typeof body.mensaje === "string" ? body.mensaje.trim() : "";
    const consent_accepted = body.consent_accepted === true;
    const policy_version =
      typeof body.policy_version === "string" && body.policy_version.trim()
        ? body.policy_version.trim()
        : "v1.0-2026";
    const source_url =
      typeof body.source_url === "string" && body.source_url.trim()
        ? body.source_url.trim().slice(0, 255)
        : "https://atacamaway.com/#contacto";

    if (!nombre || nombre.length > 120) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un nombre válido." },
        { status: 400 }
      );
    }

    if (!email || !EMAIL_REGEX.test(email) || email.length > 254) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un correo electrónico válido." },
        { status: 400 }
      );
    }

    if (!mensaje || mensaje.length < 5) {
      return NextResponse.json(
        { ok: false, error: "Cuéntanos brevemente en qué podemos ayudarte." },
        { status: 400 }
      );
    }

    if (!consent_accepted) {
      return NextResponse.json(
        { ok: false, error: "Debes aceptar la Política de Privacidad para continuar." },
        { status: 400 }
      );
    }

    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
    const ip_hash = clientIp !== "unknown" ? hashIp(clientIp, ipHashSalt) : null;

    const payload = {
      nombre,
      email,
      empresa: empresa || null,
      telefono: telefono || null,
      plan_interes: plan_interes || null,
      mensaje,
      consent_accepted: true,
      policy_version,
      consent_accepted_at: new Date().toISOString(),
      ip_hash,
      source_url,
    };

    const n8nResponse = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-atacama-webhook-secret": webhookSecret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    if (!n8nResponse.ok) {
       console.error("Error desde n8n webhook:", n8nResponse.status);
    return NextResponse.json(
    { ok: false, error: "No pudimos registrar tu solicitud. Intenta nuevamente." },
    { status: 502 }
  );
}

    const result = await n8nResponse.json();
    return NextResponse.json(
      { ok: true, lead_id: result.lead_id, received_at: result.received_at },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en /api/contact:", error);
    return NextResponse.json(
      { ok: false, error: "Ocurrió un error al procesar tu solicitud." },
      { status: 500 }
    );
  }
}