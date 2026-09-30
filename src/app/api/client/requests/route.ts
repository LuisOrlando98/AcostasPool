import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { createNotification } from "@/lib/notifications/create";
import { logAuditEvent } from "@/lib/audit/log";
import { getServiceTierChecklist } from "@/lib/service-tiers";
import { resolveCustomerServiceTierId } from "@/lib/customers/service-tier";
import { combineDateAndTime } from "@/lib/jobs/scheduling";
import { MIN_BOOKING_LEAD_DAYS, getLeadStartDate, toDateKey } from "@/lib/jobs/capacity";
import { getBusinessTimeParts } from "@/lib/timezone";
import { getRequestLocale, getTranslations } from "@/i18n/server";
import {
  normalizeRequestCategory,
  normalizeRequestIssue,
} from "@/lib/customers/request-categories";

const requestSchema = z.object({
  propertyId: z.string().min(1),
  category: z.string().min(1),
  issue: z.string().optional(),
  description: z.string().min(1),
  urgent: z.boolean().optional(),
  availableWeekdays: z.array(z.number().int().min(0).max(6)).min(1),
});

const DEFAULT_REQUEST_TIME = "09:00";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "CUSTOMER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  }

  const { propertyId, description, availableWeekdays, urgent } = parsed.data;
  const category = normalizeRequestCategory(parsed.data.category);
  if (!category) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  }
  const issue = parsed.data.issue ? normalizeRequestIssue(category, parsed.data.issue) : null;

  const customer = await prisma.customer.findUnique({
    where: { userId: session.sub },
    select: {
      id: true,
      allowWeekendBooking: true,
      estadoCuenta: true,
    },
  });

  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  if (customer.estadoCuenta !== "ACTIVE") {
    return NextResponse.json(
      { error: "Account is inactive. Contact support." },
      { status: 403 }
    );
  }

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { id: true, customerId: true },
  });
  if (!property || property.customerId !== customer.id) {
    return NextResponse.json({ error: "Invalid property" }, { status: 403 });
  }

  const allowedWeekdays = customer.allowWeekendBooking
    ? availableWeekdays
    : availableWeekdays.filter((day) => day !== 0 && day !== 6);
  if (allowedWeekdays.length === 0) {
    return NextResponse.json(
      { error: "Select at least one available weekday." },
      { status: 400 }
    );
  }

  // scheduledDate is a required column, but this job isn't actually placed
  // on the calendar yet - the admin picks the real day (from the customer's
  // available weekdays below) when assigning a technician in /admin/requests.
  // technicianId stays null until then, and the routes calendar query
  // excludes on-demand jobs in that state so this placeholder never shows up
  // as if it were a confirmed slot.
  const leadStart = getLeadStartDate(new Date(), MIN_BOOKING_LEAD_DAYS);
  const scheduledDate = combineDateAndTime(
    toDateKey(leadStart),
    DEFAULT_REQUEST_TIME
  );

  // La solicitud nace con el paquete contratado por el cliente.
  const defaultTierId = await resolveCustomerServiceTierId(customer.id);
  const checklist = await getServiceTierChecklist(defaultTierId);

  const locale = await getRequestLocale();
  const t = await getTranslations(locale);
  const weekdayFormatter = new Intl.DateTimeFormat(locale === "es" ? "es-US" : "en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  // 2024-01-07 is a UTC Sunday, so offsetting by `day` (0=Sun..6=Sat) lands
  // on the matching weekday regardless of what "today" is.
  const weekdayLabel = (day: number) => {
    const label = weekdayFormatter.format(new Date(Date.UTC(2024, 0, 7 + day)));
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  const availableDaysLabel = allowedWeekdays.slice().sort().map(weekdayLabel).join(", ");

  const categoryLabel = t(`client.request.categories.${category}`);
  const issueLabel = issue ? t(`client.request.issues.${issue}`) : null;
  const reasonSummary = issueLabel ? `${categoryLabel} - ${issueLabel}` : categoryLabel;

  const customerNotes = [
    `${t("client.request.fields.reason")}: ${reasonSummary}`,
    `${t("client.request.fields.description")}: ${description.trim()}`,
    `${t("client.request.fields.availableDays")}: ${availableDaysLabel}`,
  ]
    .filter(Boolean)
    .join("\n");

  const now = new Date();
  const sortOrder =
    (getBusinessTimeParts(scheduledDate)?.hour ?? 0) * 60 +
    (getBusinessTimeParts(scheduledDate)?.minute ?? 0);

  const job = await prisma.job.create({
    data: {
      customerId: customer.id,
      propertyId,
      scheduledDate,
      sortOrder,
      status: "PENDING",
      type: "ON_DEMAND",
      priority: urgent ? "URGENT" : "NORMAL",
      serviceTierId: defaultTierId,
      checklist,
      customerNotes,
      requestCategory: category,
      requestIssue: issue,
      requestAvailableWeekdays: allowedWeekdays,
      requestedAt: now,
      requestedByUserId: session.sub,
    },
    select: { id: true, scheduledDate: true, status: true },
  });

  await createNotification({
    customerId: customer.id,
    recipientRole: "CUSTOMER",
    eventType: "SERVICE_SCHEDULED",
    severity: "INFO",
    actorUserId: session.sub,
    payload: {
      jobId: job.id,
      reviewRequired: true,
    },
  });

  await createNotification({
    customerId: customer.id,
    recipientRole: "ADMIN",
    eventType: "CUSTOMER_REQUEST",
    severity: "WARNING",
    actorUserId: session.sub,
    payload: {
      jobId: job.id,
      count: 1,
      requestedAt: now.toISOString(),
      reason: reasonSummary,
      reviewRequired: true,
    },
  });

  await logAuditEvent({
    userId: session.sub,
    action: "CUSTOMER_REQUEST_CREATED",
    entity: "Job",
    metadata: {
      customerId: customer.id,
      propertyId,
      jobIds: [job.id],
      reason: reasonSummary,
      category,
      issue,
      urgent: Boolean(urgent),
      availableWeekdays: allowedWeekdays,
    },
  });

  return NextResponse.json({ ok: true, jobId: job.id });
}
