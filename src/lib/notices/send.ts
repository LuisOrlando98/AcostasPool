import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { logAuditEvent } from "@/lib/audit/log";
import { formatCustomerName } from "@/lib/customers/format";
import { createNotification } from "@/lib/notifications/create";
import {
  personalizeNoticeText,
  SERVICE_NOTICE_AUDIT_ACTION,
  SERVICE_NOTICE_EVENT,
  type ServiceNoticeDraft,
} from "@/lib/notices/service-notice";

/**
 * Envío de un aviso a un grupo de clientes.
 *
 * Crea una Notification SERVICE_NOTICE por cliente (campana + inicio del
 * portal). Las que tienen correo quedan QUEUED y el worker las envía por lotes
 * con su reclamo idempotente; las de clientes sin correo nacen FAILED (solo
 * portal) para que el worker no las intente. Un registro de auditoría guarda
 * el historial del envío.
 */

export type SendServiceNoticeInput = {
  readonly customerIds: readonly string[];
  readonly notice: ServiceNoticeDraft;
  readonly actorUserId: string;
  /** Origen del aviso, para el historial. */
  readonly source: "INFO_CENTER" | "DAY_CHANGE";
};

export type SendServiceNoticeResult = {
  readonly broadcastId: string;
  /** Clientes que recibieron el aviso en su portal. */
  readonly recipients: number;
  /** De ellos, los que además lo recibirán por correo. */
  readonly emailQueued: number;
  readonly withoutEmail: number;
};

export async function sendServiceNotice(
  input: SendServiceNoticeInput
): Promise<SendServiceNoticeResult> {
  const broadcastId = randomUUID();
  const uniqueIds = [...new Set(input.customerIds)];
  const customers =
    uniqueIds.length > 0
      ? await prisma.customer.findMany({
          where: { id: { in: uniqueIds } },
          select: { id: true, nombre: true, apellidos: true, email: true },
        })
      : [];

  let emailQueued = 0;
  let withoutEmail = 0;
  for (const customer of customers) {
    const customerName = formatCustomerName(customer);
    const hasEmail = customer.email.trim().length > 0;
    await createNotification({
      customerId: customer.id,
      recipientRole: "CUSTOMER",
      eventType: SERVICE_NOTICE_EVENT,
      severity: "WARNING",
      status: hasEmail ? "QUEUED" : "FAILED",
      actorUserId: input.actorUserId,
      payload: {
        subject: personalizeNoticeText(input.notice.subject, customerName),
        message: personalizeNoticeText(input.notice.message, customerName),
        broadcastId,
      },
    });
    if (hasEmail) {
      emailQueued += 1;
    } else {
      withoutEmail += 1;
    }
  }

  if (customers.length > 0) {
    await logAuditEvent({
      userId: input.actorUserId,
      action: SERVICE_NOTICE_AUDIT_ACTION,
      entity: "Notification",
      entityId: broadcastId,
      metadata: {
        subject: input.notice.subject,
        message: input.notice.message,
        source: input.source,
        recipients: customers.length,
        emailQueued,
        withoutEmail,
        customerNames: customers.map((customer) => formatCustomerName(customer)),
      },
    });
  }

  return { broadcastId, recipients: customers.length, emailQueued, withoutEmail };
}
