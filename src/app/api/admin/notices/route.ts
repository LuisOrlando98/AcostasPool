import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { sendServiceNotice } from "@/lib/notices/send";
import {
  SERVICE_NOTICE_MAX_RECIPIENTS,
  validateServiceNotice,
} from "@/lib/notices/service-notice";

/**
 * POST /api/admin/notices
 *
 * Body: { customerIds: string[], subject: string, message: string }
 * Envía un aviso a los clientes indicados: notificación en su portal y correo
 * (el worker lo envía por lotes). `{{customer_name}}` se sustituye por el
 * nombre de cada cliente.
 *
 * 200 { ok: true, recipients, emailQueued, withoutEmail }
 * 400 { error: "Invalid payload" | "Invalid subject" | "Invalid message" }
 */

const bodySchema = z
  .object({
    customerIds: z.array(z.string().min(1)).min(1).max(SERVICE_NOTICE_MAX_RECIPIENTS),
    subject: z.string(),
    message: z.string(),
  })
  .strict();

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }
  const validation = validateServiceNotice(parsed.data);
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.error === "subject" ? "Invalid subject" : "Invalid message" },
      { status: 400 }
    );
  }

  const result = await sendServiceNotice({
    customerIds: parsed.data.customerIds,
    notice: validation.notice,
    actorUserId: session.sub,
    source: "INFO_CENTER",
  });
  return NextResponse.json({
    ok: true,
    recipients: result.recipients,
    emailQueued: result.emailQueued,
    withoutEmail: result.withoutEmail,
  });
}
