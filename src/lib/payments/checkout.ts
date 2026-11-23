import { getStripeClient } from "@/lib/stripe/client";
import { prisma } from "@/lib/db";
import { toCents } from "@/lib/payments/service";
import {
  CARD_FEE_LABEL,
  computeCardProcessingFeeCents,
  computeMembershipPricing,
} from "@/lib/payments/fees";
import { nextPaymentDayDate } from "@/lib/payments/membership";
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
  /** Día del mes del primer cobro; se ignora si llega `firstChargeOn`. */
  paymentDay?: number | null;
  /**
   * Fecha exacta del primer cobro (alta configurada desde la ficha). Si ya pasó
   * o es inminente, la tarjeta se cobra al activar.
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
/** Stripe exige `trial_end` en el futuro; por debajo de este margen se cobra ya. */
const MIN_TRIAL_LEAD_MS = 5 * 60 * 1000;

function resolveMembershipTrialEnd(input: MembershipCheckoutInput): Date | null {
  if (input.firstChargeOn) {
    return input.firstChargeOn.getTime() - Date.now() > MIN_TRIAL_LEAD_MS ? input.firstChargeOn : null;
  }
  return nextPaymentDayDate(input.paymentDay);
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

  const trialEnd = resolveMembershipTrialEnd(input);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: stripeCustomerId,
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: pricing.serviceCents,
          recurring: { interval: "month" },
          product_data: { name: "AcostasPool - Monthly membership" },
        },
        quantity: 1,
      },
      ...(pricing.extraCents > 0
        ? [
            {
              price_data: {
                currency: "usd",
                unit_amount: pricing.extraCents,
                recurring: { interval: "month" as const },
                product_data: { name: extraLabel },
              },
              quantity: 1,
            },
          ]
        : []),
      {
        price_data: {
          currency: "usd",
          unit_amount: pricing.feeCents,
          recurring: { interval: "month" },
          product_data: {
            name: `Payment processing fee (${CARD_FEE_LABEL})`,
          },
        },
        quantity: 1,
      },
    ],
    metadata,
    subscription_data: {
      metadata,
      ...(trialEnd ? { trial_end: Math.floor(trialEnd.getTime() / 1000) } : {}),
    },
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
