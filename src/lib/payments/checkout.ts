import { getStripeClient } from "@/lib/stripe/client";
import { prisma } from "@/lib/db";
import { toCents } from "@/lib/payments/service";
import {
  CARD_FEE_LABEL,
  computeCardProcessingFeeCents,
  computeMembershipPricing,
} from "@/lib/payments/fees";
import { nextPaymentDayDate } from "@/lib/payments/membership";
import { resolveNextAutoChargeDate } from "@/lib/payments/billing-schedule";
import { BUSINESS_TIMEZONE } from "@/lib/timezone";
import { getPublicAppUrl } from "@/lib/app-url";

function baseAppUrl() {
  return getPublicAppUrl();
}

async function ensureStripeCustomerId(customer: {
  id: string;
  email: string;
  nombre: string;
  apellidos: string;
  stripeCustomerId: string | null;
}) {
  if (customer.stripeCustomerId) {
    return customer.stripeCustomerId;
  }

  const stripe = getStripeClient();
  const created = await stripe.customers.create({
    email: customer.email,
    name: `${customer.nombre} ${customer.apellidos}`.trim(),
    metadata: { customerId: customer.id },
  });

  await prisma.customer.update({
    where: { id: customer.id },
    data: { stripeCustomerId: created.id },
  });

  return created.id;
}

export async function createInvoiceCheckoutSession(invoiceId: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      customer: true,
      payments: { select: { amountCents: true } },
    },
  });
  if (!invoice) {
    throw new Error("Invoice not found");
  }
  if (invoice.status === "PAID") {
    throw new Error("Invoice already paid");
  }

  // Charge only what is still owed (manual partial payments may exist).
  const paidSoFarCents = invoice.payments.reduce(
    (sum, payment) => sum + payment.amountCents,
    0
  );
  const balanceCents = toCents(Number(invoice.total)) - paidSoFarCents;
  if (balanceCents <= 0) {
    throw new Error("Invoice has no outstanding balance");
  }
  const { baseCents, feeCents } = computeCardProcessingFeeCents(balanceCents);

  const stripeCustomerId = await ensureStripeCustomerId(invoice.customer);
  const stripe = getStripeClient();
  const appUrl = baseAppUrl();

  const metadata: Record<string, string> = {
    invoiceId,
    baseAmountCents: String(baseCents),
    feeAmountCents: String(feeCents),
  };

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: stripeCustomerId,
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: baseCents,
          product_data: { name: `AcostasPool - Invoice ${invoice.number}` },
        },
        quantity: 1,
      },
      {
        price_data: {
          currency: "usd",
          unit_amount: feeCents,
          product_data: {
            name: `Card processing fee (${CARD_FEE_LABEL})`,
          },
        },
        quantity: 1,
      },
    ],
    metadata,
    payment_intent_data: { metadata },
    success_url: `${appUrl}/client/invoices?payment=success`,
    cancel_url: `${appUrl}/client/invoices?payment=cancelled`,
  });

  if (!session.url) {
    throw new Error("Stripe did not return a checkout URL");
  }

  await prisma.invoice.update({
    where: { id: invoiceId },
    data: { stripeCheckoutSessionId: session.id },
  });

  return session.url;
}

type MembershipCheckoutInput = {
  customerId: string;
  propertyId: string;
  baseAmountCents: number;
  /** Cargo mensual adicional propio del cliente (centavos) y su concepto. */
  extraAmountCents?: number | null;
  extraLabel?: string | null;
  /** Día del mes del cobro automático; se ignora si llega `firstChargeOn`. */
  paymentDay?: number | null;
  /**
   * Fecha elegida para el SIGUIENTE cobro automático (alta configurada desde
   * la ficha). El primer mes se cobra siempre al guardar la tarjeta; si esta
   * fecha ya pasó o es inminente se pasa al mismo día del mes siguiente (ver
   * `resolveNextAutoChargeDate`). El nombre del campo es histórico.
   */
  firstChargeOn?: Date | null;
  /** Configuración de alta que origina este checkout; el webhook la marca completa. */
  membershipSetupId?: string | null;
  authorizedVia: "PORTAL" | "IN_PERSON_ADMIN";
  authorizedByUserId?: string | null;
  authorizedIp?: string | null;
  authorizedUserAgent?: string | null;
  successUrl?: string;
  cancelUrl?: string;
};

/** Concepto de la línea extra cuando el equipo no escribe uno. */
export const DEFAULT_EXTRA_CHARGE_LABEL = "Additional monthly charge";
/** Stripe limita cada valor de metadata a 500 caracteres. */
const MAX_METADATA_VALUE_LENGTH = 500;

/**
 * Fecha del siguiente cobro automático, o null si no hay día de pago definido
 * (entonces la suscripción cobra hoy y cada mes en este mismo día).
 */
export function resolveMembershipNextCharge(
  input: Pick<MembershipCheckoutInput, "firstChargeOn" | "paymentDay">,
  now: Date = new Date()
): Date | null {
  const chosen = input.firstChargeOn ?? nextPaymentDayDate(input.paymentDay);
  return chosen ? resolveNextAutoChargeDate(chosen, now) : null;
}

type MembershipLineItem = { name: string; amountCents: number };

/**
 * Líneas del checkout. Las recurrentes son la suscripción mensual. Cuando hay
 * fecha de siguiente cobro, Stripe deja la suscripción en espera hasta ese día
 * (lo llama "trial"), así que el primer mes se añade como cargos ÚNICOS con
 * los mismos importes: Stripe los cobra en el acto, al guardar la tarjeta.
 * Sin esas líneas el cliente no pagaría nada hasta la fecha elegida.
 */
export function buildMembershipCheckoutLineItems(
  items: MembershipLineItem[],
  chargeFirstMonthNow: boolean
) {
  const recurring = items.map((item) => ({
    price_data: {
      currency: "usd",
      unit_amount: item.amountCents,
      recurring: { interval: "month" as const },
      product_data: { name: item.name },
    },
    quantity: 1,
  }));
  if (!chargeFirstMonthNow) {
    return recurring;
  }
  const firstMonth = items.map((item) => ({
    price_data: {
      currency: "usd",
      unit_amount: item.amountCents,
      product_data: { name: `${item.name} - ${FIRST_MONTH_LABEL}` },
    },
    quantity: 1,
  }));
  return [...recurring, ...firstMonth];
}

const FIRST_MONTH_LABEL = "First month";
/** Formato de fecha legible en el aviso del checkout, en la zona del negocio. */
function formatNextChargeDate(date: Date, spanish: boolean) {
  return new Intl.DateTimeFormat(spanish ? "es-US" : "en-US", {
    dateStyle: "long",
    timeZone: BUSINESS_TIMEZONE,
  }).format(date);
}

export async function createMembershipCheckoutSession(
  input: MembershipCheckoutInput
) {
  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
  });
  if (!customer) {
    throw new Error("Customer not found");
  }

  const stripeCustomerId = await ensureStripeCustomerId(customer);
  const stripe = getStripeClient();
  const appUrl = baseAppUrl();
  const pricing = computeMembershipPricing(input.baseAmountCents, input.extraAmountCents ?? 0);
  const extraLabel = input.extraLabel?.trim() || DEFAULT_EXTRA_CHARGE_LABEL;

  const metadata: Record<string, string> = {
    customerId: input.customerId,
    propertyId: input.propertyId,
    authorizedVia: input.authorizedVia,
    authorizedByUserId: input.authorizedByUserId ?? "",
    authorizedIp: input.authorizedIp ?? "",
    authorizedUserAgent: input.authorizedUserAgent ?? "",
    baseAmountCents: String(pricing.serviceCents),
    extraAmountCents: String(pricing.extraCents),
    extraLabel: pricing.extraCents > 0 ? extraLabel.slice(0, MAX_METADATA_VALUE_LENGTH) : "",
    feeAmountCents: String(pricing.feeCents),
    membershipSetupId: input.membershipSetupId ?? "",
  };

  const nextChargeOn = resolveMembershipNextCharge(input);
  if (nextChargeOn) {
    metadata.firstMonthChargedAtCheckout = "true";
    metadata.nextChargeOn = nextChargeOn.toISOString();
  }
  const isSpanish = customer.idiomaPreferencia === "ES";
  const monthlyTotal = new Intl.NumberFormat(isSpanish ? "es-US" : "en-US", {
    style: "currency",
    currency: "USD",
  }).format(pricing.totalCents / 100);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: stripeCustomerId,
    line_items: buildMembershipCheckoutLineItems(
      [
        { name: "AcostasPool - Monthly membership", amountCents: pricing.serviceCents },
        ...(pricing.extraCents > 0
          ? [{ name: extraLabel, amountCents: pricing.extraCents }]
          : []),
        {
          name: `Payment processing fee (${CARD_FEE_LABEL})`,
          amountCents: pricing.feeCents,
        },
      ],
      Boolean(nextChargeOn)
    ),
    metadata,
    subscription_data: {
      metadata,
      ...(nextChargeOn ? { trial_end: Math.floor(nextChargeOn.getTime() / 1000) } : {}),
    },
    // Stripe llama "prueba gratis" a la espera hasta el siguiente cobro: este
    // texto aclara que hoy se paga el primer mes y cuándo es el siguiente cobro.
    ...(nextChargeOn
      ? {
          custom_text: {
            submit: {
              message: isSpanish
                ? `Hoy pagas tu primer mes (${monthlyTotal}). No es una prueba gratis: tu siguiente cobro automatico de ${monthlyTotal} sera el ${formatNextChargeDate(nextChargeOn, true)} y despues cada mes.`
                : `Today you pay your first month (${monthlyTotal}). This is not a free trial: your next automatic charge of ${monthlyTotal} will be on ${formatNextChargeDate(nextChargeOn, false)}, then monthly.`,
            },
          },
        }
      : {}),
    success_url: input.successUrl ?? `${appUrl}/client/invoices?membership=success`,
    cancel_url:
      input.cancelUrl ??
      `${appUrl}/client/membership/activate?propertyId=${input.propertyId}&membership=cancelled`,
  });

  if (!session.url) {
    throw new Error("Stripe did not return a checkout URL");
  }

  return { url: session.url, sessionId: session.id };
}
