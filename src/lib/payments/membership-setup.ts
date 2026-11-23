import crypto from "crypto";
import nodemailer from "nodemailer";
import type { MembershipSetupDelivery, MembershipSetupStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatCustomerName } from "@/lib/customers/format";
import { escapeHtml, renderEmailTemplate, resolveEmailTemplateLocale } from "@/lib/email-templates";
import { getEmailTemplatesConfig } from "@/lib/site-settings";
import { getPublicAppUrl } from "@/lib/app-url";
import { createMembershipCheckoutSession } from "@/lib/payments/checkout";
import { computeMembershipPricing } from "@/lib/payments/fee-math";

/**
 * Alta de membresía configurada desde la ficha del cliente.
 *
 * El equipo elige precio (de la propiedad), fecha del primer cobro y cómo se
 * recoge la tarjeta: por correo (ahora o en una fecha) o en persona. La fila
 * existe desde ese momento, así que la ficha muestra en qué punto está, se
 * puede reenviar el correo, cobrar en persona o cancelarla. Cuando Stripe
 * confirma la suscripción (webhook), la fila queda COMPLETED y enlazada a la
 * Membership. El contrato de servicio, si está pendiente, no bloquea nada.
 */

export const MEMBERSHIP_SETUP_TOKEN_TTL_DAYS = 90;
export const LIVE_SETUP_STATUSES = ["PENDING", "SENT"] as const satisfies readonly MembershipSetupStatus[];
/** Días desde el envío (o el último recordatorio) hasta el siguiente recordatorio. */
export const REMINDER_DELAYS_DAYS = [3, 4] as const;
export const MAX_REMINDERS = REMINDER_DELAYS_DAYS.length;
/** Stripe exige que `trial_end` esté al menos unos segundos en el futuro; se deja margen. */
const MIN_TRIAL_LEAD_MS = 5 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type NotifyResult = { ok: true } | { ok: false; error: string };

export type CreateMembershipSetupInput = {
  customerId: string;
  propertyId: string;
  /** Precio mensual del servicio (centavos). Si difiere del guardado, actualiza la propiedad. */
  servicePriceCents?: number | null;
  /** Cargo mensual adicional propio del cliente (centavos) y su concepto. */
  extraAmountCents?: number | null;
  extraLabel?: string | null;
  firstChargeOn: Date;
  delivery: MembershipSetupDelivery;
  scheduledSendAt?: Date | null;
  createdByUserId?: string | null;
};

export function membershipSetupPayPath(token: string) {
  return `/pay/membership/${token}`;
}

export function membershipSetupPayLink(token: string) {
  return `${getPublicAppUrl()}${membershipSetupPayPath(token)}`;
}

/** El primer cobro cae en el futuro: Stripe lo programa como fin de prueba. Si no, cobra ya. */
export function resolveTrialEnd(firstChargeOn: Date, now = new Date()): Date | null {
  return firstChargeOn.getTime() - now.getTime() > MIN_TRIAL_LEAD_MS ? firstChargeOn : null;
}

export async function findLiveMembershipSetup(propertyId: string) {
  return prisma.membershipSetup.findFirst({
    where: { propertyId, status: { in: [...LIVE_SETUP_STATUSES] } },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Crea la configuración y cancela cualquier otra viva de la misma propiedad: solo
 * puede haber un enlace de alta vigente por propiedad.
 */
export async function createMembershipSetup(input: CreateMembershipSetupInput) {
  const property = await prisma.property.findUnique({
    where: { id: input.propertyId },
    select: { id: true, customerId: true, servicePrice: true },
  });
  if (!property || property.customerId !== input.customerId) {
    throw new Error("Property not found");
  }
  const storedPriceCents =
    property.servicePrice === null ? null : Math.round(Number(property.servicePrice) * 100);
  const serviceCents = input.servicePriceCents ?? storedPriceCents;
  if (!serviceCents || serviceCents <= 0) {
    throw new Error("Property has no service price");
  }

  const pricing = computeMembershipPricing(serviceCents, input.extraAmountCents ?? 0);
  const extraLabel = pricing.extraCents > 0 ? input.extraLabel?.trim() || null : null;
  const token = crypto.randomBytes(32).toString("hex");
  const tokenExpiresAt = new Date(Date.now() + MEMBERSHIP_SETUP_TOKEN_TTL_DAYS * MS_PER_DAY);

  return prisma.$transaction(async (tx) => {
    // El precio elegido pasa a ser el de la ficha para que todo cuadre.
    if (storedPriceCents !== pricing.serviceCents) {
      await tx.property.update({
        where: { id: property.id },
        data: { servicePrice: pricing.serviceCents / 100 },
      });
    }
    await tx.membershipSetup.updateMany({
      where: { propertyId: property.id, status: { in: [...LIVE_SETUP_STATUSES] } },
      data: { status: "CANCELED" },
    });
    return tx.membershipSetup.create({
      data: {
        customerId: input.customerId,
        propertyId: property.id,
        baseAmountCents: pricing.serviceCents,
        extraAmountCents: pricing.extraCents,
        extraLabel,
        feeAmountCents: pricing.feeCents,
        totalAmountCents: pricing.totalCents,
        firstChargeOn: input.firstChargeOn,
        delivery: input.delivery,
        scheduledSendAt: input.delivery === "EMAIL" ? (input.scheduledSendAt ?? null) : null,
        token,
        tokenExpiresAt,
        createdByUserId: input.createdByUserId ?? null,
      },
    });
  });
}

export async function cancelMembershipSetup(setupId: string) {
  await prisma.membershipSetup.update({
    where: { id: setupId },
    data: { status: "CANCELED" },
  });
}

/** La llama el webhook de Stripe cuando la suscripción ya existe. */
export async function completeMembershipSetup(setupId: string, membershipId: string) {
  const setup = await prisma.membershipSetup.findUnique({ where: { id: setupId } });
  if (!setup || setup.status === "COMPLETED") {
    return;
  }
  await prisma.membershipSetup.update({
    where: { id: setupId },
    data: { status: "COMPLETED", membershipId },
  });
}

function createSmtpTransport() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? "587");
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;
  if (!host || !user || !pass || !from) {
    return null;
  }
  return {
    from,
    transporter: nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } }),
  };
}

/**
 * Envía el correo de alta (o un recordatorio) con el enlace sin login. Marca la
 * configuración como SENT y lleva la cuenta de recordatorios.
 */
export async function sendMembershipSetupEmail(
  setupId: string,
  options: { reminder?: boolean } = {}
): Promise<NotifyResult> {
  const setup = await prisma.membershipSetup.findUnique({
    where: { id: setupId },
    include: { customer: true, property: true },
  });
  if (!setup) {
    return { ok: false, error: "Configuración no encontrada" };
  }
  if (!LIVE_SETUP_STATUSES.includes(setup.status as (typeof LIVE_SETUP_STATUSES)[number])) {
    return { ok: false, error: "La configuración ya no está vigente" };
  }
  if (!setup.customer.email) {
    return { ok: false, error: "Cliente sin email" };
  }
  const smtp = createSmtpTransport();
  if (!smtp) {
    return { ok: false, error: "SMTP no configurado" };
  }

  const isSpanish = setup.customer.idiomaPreferencia === "ES";
  const intlLocale = isSpanish ? "es-US" : "en-US";
  const monthlyAmount = new Intl.NumberFormat(intlLocale, { style: "currency", currency: "USD" }).format(
    setup.totalAmountCents / 100
  );
  const customerName = formatCustomerName(setup.customer);
  const propertyAddress = setup.property.name?.trim() || setup.property.address;
  const templates = await getEmailTemplatesConfig(
    resolveEmailTemplateLocale(setup.customer.idiomaPreferencia)
  );
  const rendered = renderEmailTemplate(templates.MEMBERSHIP_START_INVITE, {
    customer_name: customerName,
    customer_name_html: escapeHtml(customerName),
    activation_link: membershipSetupPayLink(setup.token),
    property_address: propertyAddress,
    property_address_html: escapeHtml(propertyAddress),
    monthly_amount: monthlyAmount,
  });
  const subject = options.reminder
    ? `${isSpanish ? "Recordatorio" : "Reminder"}: ${rendered.subject}`
    : rendered.subject;

  await smtp.transporter.sendMail({
    from: smtp.from,
    to: setup.customer.email,
    subject,
    text: rendered.text,
    html: rendered.html,
  });

  const now = new Date();
  await prisma.membershipSetup.update({
    where: { id: setup.id },
    data: options.reminder
      ? { reminderCount: { increment: 1 }, lastReminderAt: now, status: "SENT" }
      : { sentAt: now, status: "SENT", scheduledSendAt: null },
  });

  return { ok: true };
}

export type MembershipSetupCheckoutContext = {
  /** Quién recoge la tarjeta: el cliente desde el enlace o el equipo en persona. */
  via: "PORTAL" | "IN_PERSON_ADMIN";
  authorizedByUserId?: string | null;
  authorizedIp?: string | null;
  authorizedUserAgent?: string | null;
  successUrl: string;
  cancelUrl: string;
};

/** Abre el checkout de Stripe para la configuración: guarda la tarjeta y programa el primer cobro. */
export async function createMembershipSetupCheckout(
  setupId: string,
  context: MembershipSetupCheckoutContext
) {
  const setup = await prisma.membershipSetup.findUnique({ where: { id: setupId } });
  if (!setup) {
    throw new Error("Membership setup not found");
  }
  if (!LIVE_SETUP_STATUSES.includes(setup.status as (typeof LIVE_SETUP_STATUSES)[number])) {
    throw new Error("Membership setup is no longer active");
  }

  const { url, sessionId } = await createMembershipCheckoutSession({
    customerId: setup.customerId,
    propertyId: setup.propertyId,
    baseAmountCents: setup.baseAmountCents,
    extraAmountCents: setup.extraAmountCents,
    extraLabel: setup.extraLabel,
    firstChargeOn: setup.firstChargeOn,
    membershipSetupId: setup.id,
    authorizedVia: context.via,
    authorizedByUserId: context.authorizedByUserId ?? null,
    authorizedIp: context.authorizedIp ?? null,
    authorizedUserAgent: context.authorizedUserAgent ?? null,
    successUrl: context.successUrl,
    cancelUrl: context.cancelUrl,
  });

  await prisma.membershipSetup.update({
    where: { id: setup.id },
    data: { stripeCheckoutSessionId: sessionId },
  });

  return url;
}

export type DispatchSummary = {
  scheduledSent: number;
  remindersSent: number;
  closed: number;
  failed: number;
};

/**
 * Tarea periódica (worker → endpoint interno): manda los correos programados
 * cuya fecha ya llegó y los recordatorios a quien aún no activó. Cierra las
 * configuraciones caducadas o cuya propiedad ya tiene membresía activa.
 */
export async function dispatchMembershipSetups(now = new Date()): Promise<DispatchSummary> {
  const summary: DispatchSummary = { scheduledSent: 0, remindersSent: 0, closed: 0, failed: 0 };

  const live = await prisma.membershipSetup.findMany({
    where: { status: { in: [...LIVE_SETUP_STATUSES] }, delivery: "EMAIL" },
    select: {
      id: true,
      propertyId: true,
      status: true,
      scheduledSendAt: true,
      sentAt: true,
      reminderCount: true,
      lastReminderAt: true,
      tokenExpiresAt: true,
    },
  });

  for (const setup of live) {
    if (setup.tokenExpiresAt <= now) {
      await prisma.membershipSetup.update({ where: { id: setup.id }, data: { status: "CANCELED" } });
      summary.closed += 1;
      continue;
    }
    const activeMembership = await prisma.membership.findFirst({
      where: { propertyId: setup.propertyId, status: { in: ["ACTIVE", "PAST_DUE"] } },
      select: { id: true },
    });
    if (activeMembership) {
      await prisma.membershipSetup.update({
        where: { id: setup.id },
        data: { status: "COMPLETED", membershipId: activeMembership.id },
      });
      summary.closed += 1;
      continue;
    }

    try {
      if (setup.status === "PENDING") {
        if (setup.scheduledSendAt && setup.scheduledSendAt > now) {
          continue;
        }
        const result = await sendMembershipSetupEmail(setup.id);
        if (!result.ok) {
          summary.failed += 1;
          continue;
        }
        summary.scheduledSent += 1;
        continue;
      }

      if (setup.reminderCount >= MAX_REMINDERS) {
        continue;
      }
      const since = setup.reminderCount === 0 ? setup.sentAt : setup.lastReminderAt;
      const delayDays = REMINDER_DELAYS_DAYS[setup.reminderCount] ?? REMINDER_DELAYS_DAYS[0];
      if (!since || now.getTime() - since.getTime() < delayDays * MS_PER_DAY) {
        continue;
      }
      const result = await sendMembershipSetupEmail(setup.id, { reminder: true });
      if (!result.ok) {
        summary.failed += 1;
        continue;
      }
      summary.remindersSent += 1;
    } catch (error) {
      console.error(`[membership-setup] dispatch failed for ${setup.id}`, error);
      summary.failed += 1;
    }
  }

  return summary;
}
