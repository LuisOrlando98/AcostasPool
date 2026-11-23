import { prisma } from "@/lib/db";
import { getStripeClient } from "@/lib/stripe/client";

/**
 * @deprecated Memberships used a flat 3% until 2026-11-23; kept only so old
 * records read consistently. New fees use `computeCardProcessingFeeCents`.
 */
export const MEMBERSHIP_TRANSACTION_FEE_PERCENT = 3;

/** Stripe's standard US card pricing: 2.9% + $0.30 per successful charge. */
export const STRIPE_CARD_FEE_PERCENT = 2.9;
export const STRIPE_CARD_FEE_FIXED_CENTS = 30;

/**
 * Processing fee added on top of an invoice paid online. Stripe takes its
 * cut from the whole charge (fee included), so the fee is grossed up:
 * total = (base + 0.30) / (1 - 0.029). That way the business nets exactly
 * `baseCents` after Stripe's fee. Example: $150.00 -> fee $4.79, total $154.79.
 */
export function computeCardProcessingFeeCents(baseCents: number) {
  if (!Number.isFinite(baseCents) || baseCents <= 0) {
    return { baseCents: 0, feeCents: 0, totalCents: 0 };
  }
  const totalCents = Math.ceil(
    (baseCents + STRIPE_CARD_FEE_FIXED_CENTS) / (1 - STRIPE_CARD_FEE_PERCENT / 100)
  );
  return {
    baseCents,
    feeCents: totalCents - baseCents,
    totalCents,
  };
}

/** Human label of the pass-through fee, e.g. "2.9% + $0.30". */
export const CARD_FEE_LABEL = `${STRIPE_CARD_FEE_PERCENT}% + $${(STRIPE_CARD_FEE_FIXED_CENTS / 100).toFixed(2)}`;

/** Monthly memberships pass Stripe's fee through exactly like invoices. */
export function computeMembershipFeeCents(baseCents: number) {
  return computeCardProcessingFeeCents(baseCents);
}

/**
 * Adds the transaction-fee subscription item to a membership that was
 * created before the fee existed. Takes effect at the next billing cycle
 * (proration_behavior: "none") rather than charging a prorated amount
 * mid-cycle.
 */
export async function applyFeeToMembership(membershipId: string): Promise<void> {
  const membership = await prisma.membership.findUnique({ where: { id: membershipId } });
  if (!membership) {
    throw new Error("Membership not found");
  }
  if (membership.feeAmountCents) {
    return;
  }

  const baseAmountCents = membership.baseAmountCents ?? membership.amountCents;
  const { feeCents } = computeMembershipFeeCents(baseAmountCents);

  const stripe = getStripeClient();
  const price = await stripe.prices.create({
    currency: "usd",
    unit_amount: feeCents,
    recurring: { interval: "month" },
    product_data: {
      name: `Payment processing fee (${CARD_FEE_LABEL})`,
    },
  });

  await stripe.subscriptionItems.create({
    subscription: membership.stripeSubscriptionId,
    price: price.id,
    proration_behavior: "none",
  });

  await prisma.membership.update({
    where: { id: membershipId },
    data: {
      baseAmountCents,
      feeAmountCents: feeCents,
      amountCents: baseAmountCents + feeCents,
    },
  });
}
