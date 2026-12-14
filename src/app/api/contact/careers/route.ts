import { NextResponse } from "next/server";
import { z } from "zod";
import { escapeHtml, renderEmailTemplate } from "@/lib/email-templates";
import { getMailConfig, sendMailAndLog } from "@/lib/mail/transport";
import { getEmailTemplatesConfig } from "@/lib/site-settings";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { normalizeEmail } from "@/lib/auth/email";

export const runtime = "nodejs";

/**
 * Solicitud de empleo desde la sección "Estamos contratando" de la landing.
 * El teléfono es obligatorio: el compromiso del sitio es llamar en menos de
 * 24 horas.
 */
const applicationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  phone: z.string().trim().min(7).max(40),
  notes: z.string().trim().max(2000).optional(),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const ipRate = await checkRateLimit({
    key: `contact:careers:ip:${ip}`,
    limit: 10,
    windowMs: 60 * 60_000,
  });
  if (!ipRate.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(ipRate.retryAfterSeconds) },
      }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = applicationSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  const accountRate = await checkRateLimit({
    key: `contact:careers:email:${normalizedEmail}`,
    limit: 4,
    windowMs: 60 * 60_000,
  });
  if (!accountRate.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(accountRate.retryAfterSeconds) },
      }
    );
  }

  const mailConfig = getMailConfig();
  // Bandeja de solicitudes de empleo. CAREERS_INBOX_EMAIL permite cambiarla
  // sin tocar código; si no está definida, van al correo de contratación.
  const inboxEmail =
    process.env.CAREERS_INBOX_EMAIL?.trim() || "luisdacosta1011@gmail.com";

  if (!mailConfig) {
    return NextResponse.json({ error: "SMTP not configured" }, { status: 500 });
  }

  const { name, phone, notes } = parsed.data;
  const email = normalizedEmail;
  const safeNotes = notes || "-";
  const safeNotesHtml = escapeHtml(safeNotes).replaceAll("\n", "<br/>");

  const templates = await getEmailTemplatesConfig();
  const rendered = renderEmailTemplate(templates.JOB_APPLICATION, {
    name,
    name_html: escapeHtml(name),
    email,
    email_html: escapeHtml(email),
    phone,
    phone_html: escapeHtml(phone),
    notes: safeNotes,
    notes_html: safeNotesHtml,
  });

  const sent = await sendMailAndLog({
    to: inboxEmail,
    recipientName: "Careers inbox",
    recipientRole: "ADMIN",
    template: "JOB_APPLICATION",
    replyTo: email,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  });

  if (!sent.ok) {
    return NextResponse.json({ error: "Could not send email" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
