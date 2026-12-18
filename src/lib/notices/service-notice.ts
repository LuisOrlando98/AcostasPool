import { escapeHtml } from "@/lib/email-templates";

/**
 * Avisos del equipo a los clientes (lluvia, cambios del día, comunicados).
 *
 * Un aviso es una Notification `SERVICE_NOTICE` por cliente: aparece en la
 * campana y en el inicio del portal, y el worker la convierte en correo
 * (src/lib/worker/customer-notifications.ts). Este módulo no toca la base de
 * datos: solo valida, personaliza y da formato, para poder usarse tanto en el
 * servidor web como en el worker y en componentes cliente.
 */

export const SERVICE_NOTICE_EVENT = "SERVICE_NOTICE";
export const SERVICE_NOTICE_AUDIT_ACTION = "CUSTOMER_NOTICE_SENT";
export const SERVICE_NOTICE_SUBJECT_MAX = 150;
export const SERVICE_NOTICE_MESSAGE_MAX = 4000;
/** Tope de destinatarios por envío. */
export const SERVICE_NOTICE_MAX_RECIPIENTS = 1000;
/** Token que se sustituye por el nombre de cada cliente. */
export const SERVICE_NOTICE_NAME_TOKEN = "{{customer_name}}";

const NAME_TOKEN_PATTERN = /\{\{\s*customer_name\s*\}\}/gi;

export type ServiceNoticeDraft = {
  readonly subject: string;
  readonly message: string;
};

export type ServiceNoticeValidation =
  | { readonly ok: true; readonly notice: ServiceNoticeDraft }
  | { readonly ok: false; readonly error: "subject" | "message" };

/** Recorta y valida asunto y mensaje; el asunto queda en una sola línea. */
export function validateServiceNotice(input: {
  subject: unknown;
  message: unknown;
}): ServiceNoticeValidation {
  const subject =
    typeof input.subject === "string" ? input.subject.replace(/\s+/g, " ").trim() : "";
  const message =
    typeof input.message === "string" ? input.message.replace(/\r\n/g, "\n").trim() : "";
  if (!subject || subject.length > SERVICE_NOTICE_SUBJECT_MAX) {
    return { ok: false, error: "subject" };
  }
  if (!message || message.length > SERVICE_NOTICE_MESSAGE_MAX) {
    return { ok: false, error: "message" };
  }
  return { ok: true, notice: { subject, message } };
}

/** Sustituye `{{customer_name}}` por el nombre del cliente. */
export function personalizeNoticeText(text: string, customerName: string): string {
  return text.replace(NAME_TOKEN_PATTERN, customerName.trim());
}

export type ServiceNoticePayload = ServiceNoticeDraft & {
  readonly broadcastId: string | null;
};

/** Lee el payload de una Notification SERVICE_NOTICE; null si no es válido. */
export function readServiceNoticePayload(payload: unknown): ServiceNoticePayload | null {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const subject = typeof record.subject === "string" ? record.subject.trim() : "";
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!subject || !message) {
    return null;
  }
  return {
    subject,
    message,
    broadcastId: typeof record.broadcastId === "string" ? record.broadcastId : null,
  };
}

function buildMessageHtml(message: string): string {
  return message
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.65;">${escapeHtml(
          paragraph
        ).replaceAll("\n", "<br />")}</p>`
    )
    .join("");
}

export type ServiceNoticeEmail = {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
};

/**
 * Correo del aviso, con la misma cabecera de marca que el resto de correos.
 * `portalUrl` (opcional) añade el enlace al portal del cliente.
 */
export function buildServiceNoticeEmail(input: {
  subject: string;
  message: string;
  locale: "EN" | "ES";
  portalUrl?: string | null;
}): ServiceNoticeEmail {
  const isSpanish = input.locale === "ES";
  const kicker = isSpanish ? "Aviso de servicio" : "Service notice";
  const portalLabel = isSpanish ? "Ver en mi portal" : "View in my portal";
  const footer = isSpanish
    ? "Recibe este correo porque es cliente de AcostasPool."
    : "You are receiving this email because you are an AcostasPool customer.";
  const portalText = input.portalUrl ? `\n\n${portalLabel}: ${input.portalUrl}` : "";
  const portalHtml = input.portalUrl
    ? `<p style="margin:18px 0 0;"><a href="${escapeHtml(
        input.portalUrl
      )}" style="display:inline-block;padding:10px 18px;border-radius:999px;background-color:#0b4f7f;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">${portalLabel}</a></p>`
    : "";

  const html = [
    "<!DOCTYPE html>",
    `<html lang="${isSpanish ? "es" : "en"}">`,
    "<body style=\"margin:0;padding:0;background-color:#edf2f7;font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;\">",
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#edf2f7" style="width:100%;border-collapse:collapse;background-color:#edf2f7;">',
    '<tr><td align="center" style="padding:24px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:680px;border-collapse:separate;">',
    '<tr><td style="border:1px solid #d7e3f0;border-radius:20px;background-color:#ffffff;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;">',
    '<tr><td bgcolor="#0b4f7f" style="padding:18px 22px;background-color:#0b4f7f;background-image:linear-gradient(140deg,#0b3b66,#0ea5e9);border-radius:20px 20px 0 0;color:#ffffff;">',
    '<p style="margin:0;font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:800;color:#e8f7ff;">ACOSTASPOOL</p>',
    `<h2 style="margin:8px 0 0;font-size:19px;line-height:1.3;font-weight:800;color:#ffffff;">${escapeHtml(
      input.subject
    )}</h2>`,
    `<p style="margin:8px 0 0;font-size:13px;line-height:1.45;color:#eaf7ff;">${kicker}</p>`,
    "</td></tr>",
    `<tr><td style="padding:22px;">${buildMessageHtml(input.message)}${portalHtml}</td></tr>`,
    `<tr><td style="padding:14px 22px 20px;border-top:1px solid #e2e8f0;"><p style="margin:0;font-size:11px;line-height:1.5;color:#94a3b8;">${footer}</p></td></tr>`,
    "</table>",
    "</td></tr>",
    "</table>",
    "</td></tr>",
    "</table>",
    "</body>",
    "</html>",
  ].join("");

  return {
    subject: input.subject,
    text: `${input.message}${portalText}`,
    html,
  };
}
