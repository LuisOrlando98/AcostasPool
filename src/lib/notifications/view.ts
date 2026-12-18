import { formatInBusinessTimeZone } from "@/lib/timezone";

type TranslateFn = (key: string, values?: Record<string, string | number>) => string;

type NotificationItem = {
  eventType: string;
  createdAt: string;
  status?: string;
  customerName?: string | null;
  payload?: Record<string, unknown> | null;
};

function asString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown) {
  return typeof value === "boolean" ? value : null;
}

function word(locale: string, en: string, es: string) {
  return locale.toLowerCase().startsWith("es") ? es : en;
}

function formatDateTime(value: string | null, locale: string) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return formatInBusinessTimeZone(date, locale, {
    dateStyle: "short",
    timeStyle: "short",
  });
}

/**
 * Fecha sin hora: los servicios se agendan por día y la hora guardada es
 * nominal (09:00 por defecto), así que de un servicio programado no se enseña.
 */
function formatDate(value: string | null, locale: string) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return formatInBusinessTimeZone(date, locale, { dateStyle: "short" });
}

function formatChangeType(changeType: string | null, locale: string) {
  if (!changeType) {
    return null;
  }
  const map: Record<string, [string, string]> = {
    ASSIGNED: ["Assigned", "Asignado"],
    UNASSIGNED: ["Unassigned", "Desasignado"],
    RESCHEDULED: ["Rescheduled", "Reprogramado"],
    REORDERED: ["Reordered", "Reordenado"],
  };
  const pair = map[changeType];
  if (!pair) {
    return changeType;
  }
  return locale.toLowerCase().startsWith("es") ? pair[1] : pair[0];
}

export function getNotificationTitle(eventType: string, t: TranslateFn) {
  const titleMap: Record<string, string> = {
    JOB_COMPLETED: t("notifications.jobCompleted"),
    CUSTOMER_REQUEST: t("notifications.customerRequest"),
    SERVICE_SCHEDULED: t("notifications.serviceScheduled"),
    SERVICE_RESCHEDULED: t("notifications.serviceRescheduled"),
    ROUTE_UPDATED: t("notifications.routeUpdated"),
    INVOICE_SENT: t("notifications.invoiceSent"),
    PAYMENT_RECEIVED: t("notifications.paymentReceived"),
    MEMBERSHIP_PAYMENT_FAILED: t("notifications.membershipPaymentFailed"),
    MEMBERSHIP_SETUP_OVERDUE: t("notifications.membershipSetupOverdue"),
    SERVICE_NOTICE: t("notifications.serviceNotice"),
  };
  return titleMap[eventType] ?? eventType.replaceAll("_", " ");
}

export function getNotificationDetail(
  item: NotificationItem,
  locale: string,
  t: TranslateFn
) {
  const payload =
    item.payload && typeof item.payload === "object"
      ? (item.payload as Record<string, unknown>)
      : {};

  const createdAt = formatDateTime(item.createdAt, locale);
  const scheduledDate = formatDate(asString(payload.scheduledDate), locale);
  const completedAt = formatDateTime(asString(payload.completedAt), locale);
  const preferredDate = formatDate(asString(payload.preferredDate), locale);
  const requestedAt = formatDateTime(asString(payload.requestedAt), locale);
  const count = asNumber(payload.count);
  const reason = asString(payload.reason);
  const email = asString(payload.email);
  const invoiceNumber =
    asString(payload.invoiceNumber) ??
    asString(payload.number) ??
    asString(payload.invoiceNo);
  const technicianName = asString(payload.technicianName);
  const changeType = formatChangeType(asString(payload.changeType), locale);
  const reviewRequired = asBoolean(payload.reviewRequired);
  const partial = asBoolean(payload.partial);

  if (item.eventType === "SERVICE_NOTICE") {
    return asString(payload.subject) ?? createdAt ?? "";
  }

  if (item.eventType === "JOB_COMPLETED") {
    const parts = [
      technicianName ?? t("notifications.source.team"),
      completedAt ?? createdAt,
      asBoolean(payload.hasTechNote) ? t("notifications.techNoteLeft") : null,
    ].filter(Boolean);
    return parts.join(" - ");
  }

  if (item.eventType === "CUSTOMER_REQUEST") {
    const parts = [
      requestedAt ?? createdAt,
      reason ?? t("notifications.requested"),
      count ? `${count} ${word(locale, "visit(s)", "visita(s)")}` : null,
      reviewRequired ? word(locale, "manual review", "revision manual") : null,
      partial ? word(locale, "partial schedule", "agenda parcial") : null,
      preferredDate
        ? `${word(locale, "preferred", "preferida")}: ${preferredDate}`
        : null,
    ].filter(Boolean);
    return parts.join(" - ");
  }

  if (item.eventType === "SERVICE_SCHEDULED") {
    const parts = [
      scheduledDate ?? createdAt,
      count ? `${count} ${word(locale, "visit(s)", "visita(s)")}` : null,
      reviewRequired ? word(locale, "manual review", "revision manual") : null,
      partial ? word(locale, "partial schedule", "agenda parcial") : null,
    ].filter(Boolean);
    return parts.join(" - ");
  }

  if (item.eventType === "SERVICE_RESCHEDULED") {
    return scheduledDate ?? createdAt ?? "";
  }

  if (item.eventType === "ROUTE_UPDATED") {
    const parts = [changeType, scheduledDate ?? createdAt].filter(Boolean);
    return parts.join(" - ");
  }

  if (item.eventType === "PAYMENT_RECEIVED") {
    const amountCents = asNumber(payload.amountCents);
    const amountLabel =
      amountCents !== null
        ? new Intl.NumberFormat(locale.toLowerCase().startsWith("es") ? "es-US" : "en-US", {
            style: "currency",
            currency: "USD",
          }).format(amountCents / 100)
        : null;
    const sourceLabel = asString(payload.source);
    const parts = [amountLabel, sourceLabel, createdAt].filter(Boolean);
    return parts.join(" - ");
  }

  if (
    item.eventType === "MEMBERSHIP_PAYMENT_FAILED" ||
    item.eventType === "MEMBERSHIP_SETUP_OVERDUE"
  ) {
    const amountCents = asNumber(payload.amountCents);
    const amountLabel =
      amountCents !== null
        ? new Intl.NumberFormat(locale.toLowerCase().startsWith("es") ? "es-US" : "en-US", {
            style: "currency",
            currency: "USD",
          }).format(amountCents / 100)
        : null;
    const parts = [amountLabel, createdAt].filter(Boolean);
    return parts.join(" - ");
  }

  if (item.eventType === "INVOICE_SENT") {
    const delivery =
      item.status === "FAILED"
        ? word(locale, "delivery failed", "envio fallido")
        : word(locale, "sent by email", "enviada por correo");
    const invoiceLabel = invoiceNumber
      ? `${word(locale, "Invoice", "Factura")} ${invoiceNumber}`
      : null;
    const emailLabel = email ? `${word(locale, "to", "a")} ${email}` : null;
    const parts = [
      invoiceLabel,
      delivery,
      emailLabel,
    ].filter(Boolean);
    return parts.join(" - ");
  }

  return createdAt ?? "";
}

export function getNotificationSource(
  item: NotificationItem,
  t: TranslateFn
) {
  const payload =
    item.payload && typeof item.payload === "object"
      ? (item.payload as Record<string, unknown>)
      : {};

  if (item.eventType === "SERVICE_NOTICE") {
    return t("notifications.source.team");
  }

  const explicitName =
    item.customerName ??
    asString(payload.technicianName) ??
    asString(payload.actorName) ??
    asString(payload.requestedByName) ??
    asString(payload.customerName);

  if (explicitName) {
    return explicitName;
  }

  if (
    item.eventType === "INVOICE_SENT" ||
    item.eventType === "PAYMENT_RECEIVED" ||
    item.eventType === "MEMBERSHIP_PAYMENT_FAILED" ||
    item.eventType === "MEMBERSHIP_SETUP_OVERDUE"
  ) {
    return t("notifications.source.billing");
  }

  if (item.eventType === "ROUTE_UPDATED") {
    return t("notifications.source.operations");
  }

  return t("notifications.source.team");
}
