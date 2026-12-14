import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { getStripeClient, isStripeConfigured } from "@/lib/stripe/client";

/**
 * Transacción leída EN VIVO desde Stripe (PaymentIntents), con el vínculo al
 * registro local si existe. Es la fuente de verdad para saber qué está
 * pasando en Stripe aunque un webhook se haya perdido.
 */
export type StripeTransactionRow = {
  id: string;
  createdAt: Date;
  amountCents: number;
  currency: string;
  /** Estado del PaymentIntent tal cual lo reporta Stripe. */
  status: Stripe.PaymentIntent.Status;
  refunded: boolean;
  amountRefundedCents: number;
  description: string | null;
  /** Email que Stripe asocia al cobro (recibo o billing details). */
  email: string | null;
  methodType: string | null;
  receiptUrl: string | null;
  /** Cliente local vinculado, si el pago se pudo asociar. */
  customerId: string | null;
  customerName: string | null;
  /** Hay una fila Payment local con este PaymentIntent. */
  recordedLocally: boolean;
};

export type StripeTransactionsPage =
  | { configured: false }
  | {
      configured: true;
      items: StripeTransactionRow[];
      hasMore: boolean;
      nextCursor: string | null;
    };

const PAGE_SIZE = 25;

function latestChargeOf(intent: Stripe.PaymentIntent): Stripe.Charge | null {
  const charge = intent.latest_charge;
  return charge && typeof charge !== "string" ? charge : null;
}

export async function listStripeTransactions(options?: {
  startingAfter?: string;
}): Promise<StripeTransactionsPage> {
  if (!isStripeConfigured()) {
    return { configured: false };
  }

  const stripe = getStripeClient();
  const page = await stripe.paymentIntents.list({
    limit: PAGE_SIZE,
    starting_after: options?.startingAfter || undefined,
    expand: ["data.latest_charge"],
  });

  const intentIds = page.data.map((intent) => intent.id);
  const stripeCustomerIds = Array.from(
    new Set(
      page.data
        .map((intent) =>
          typeof intent.customer === "string"
            ? intent.customer
            : intent.customer?.id ?? null
        )
        .filter((value): value is string => Boolean(value))
    )
  );

  // Vínculos locales: por PaymentIntent registrado o por stripeCustomerId.
  const [localPayments, localCustomers] = await Promise.all([
    intentIds.length > 0
      ? prisma.payment.findMany({
          where: { stripePaymentIntentId: { in: intentIds } },
          select: {
            stripePaymentIntentId: true,
            customer: { select: { id: true, nombre: true, apellidos: true } },
          },
        })
      : Promise.resolve([]),
    stripeCustomerIds.length > 0
      ? prisma.customer.findMany({
          where: { stripeCustomerId: { in: stripeCustomerIds } },
          select: {
            id: true,
            nombre: true,
            apellidos: true,
            stripeCustomerId: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const paymentByIntent = new Map(
    localPayments.map((payment) => [payment.stripePaymentIntentId, payment])
  );
  const customerByStripeId = new Map(
    localCustomers.map((customer) => [customer.stripeCustomerId, customer])
  );

  const items: StripeTransactionRow[] = page.data.map((intent) => {
    const charge = latestChargeOf(intent);
    const localPayment = paymentByIntent.get(intent.id) ?? null;
    const stripeCustomerId =
      typeof intent.customer === "string"
        ? intent.customer
        : intent.customer?.id ?? null;
    const localCustomer =
      localPayment?.customer ??
      (stripeCustomerId ? customerByStripeId.get(stripeCustomerId) ?? null : null);

    return {
      id: intent.id,
      createdAt: new Date(intent.created * 1000),
      amountCents: intent.amount,
      currency: intent.currency,
      status: intent.status,
      refunded: Boolean(charge?.refunded),
      amountRefundedCents: charge?.amount_refunded ?? 0,
      description: intent.description ?? charge?.description ?? null,
      email:
        intent.receipt_email ??
        charge?.billing_details?.email ??
        charge?.receipt_email ??
        null,
      methodType: charge?.payment_method_details?.type ?? null,
      receiptUrl: charge?.receipt_url ?? null,
      customerId: localCustomer?.id ?? null,
      customerName: localCustomer
        ? `${localCustomer.nombre} ${localCustomer.apellidos}`.trim()
        : null,
      recordedLocally: Boolean(localPayment),
    };
  });

  return {
    configured: true,
    items,
    hasMore: page.has_more,
    nextCursor: items.length > 0 ? items[items.length - 1].id : null,
  };
}
