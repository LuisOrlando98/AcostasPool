import { prisma } from "@/lib/db";
import { getStripeClient } from "@/lib/stripe/client";
import { CARD_FEE_LABEL, computeCardProcessingFeeCents } from "@/lib/payments/fee-math";

export {
  CARD_FEE_LABEL,
  STRIPE_CARD_FEE_FIXED_CENTS,
  STRIPE_CARD_FEE_PERCENT,
  computeCardProcessingFeeCents,
  computeMembershipPricing,
  parseAmountToCents,
} from "@/lib/payments/fee-math";

/**
 * @deprecated Memberships used a flat 3% until 2026-11-23; kept only so old
 * records read consistently. New fees use `computeCardProcessingFeeCents`.
 */
export const MEMBERSHIP_TRANSACTION_FEE_PERCENT = 3;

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
