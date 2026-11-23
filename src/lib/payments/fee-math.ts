/**
 * Pure fee math shared by server code and client components (no Prisma/Stripe
 * imports here). Stripe's standard US card pricing: 2.9% + $0.30 per charge.
 */
export const STRIPE_CARD_FEE_PERCENT = 2.9;
export const STRIPE_CARD_FEE_FIXED_CENTS = 30;

/** Human label of the pass-through fee, e.g. "2.9% + $0.30". */
export const CARD_FEE_LABEL = `${STRIPE_CARD_FEE_PERCENT}% + $${(
  STRIPE_CARD_FEE_FIXED_CENTS / 100
).toFixed(2)}`;

export type FeeBreakdown = {
  baseCents: number;
  feeCents: number;
  totalCents: number;
};

/**
 * Processing fee added on top of an amount paid by card. Stripe takes its cut
 * from the whole charge (fee included), so the fee is grossed up:
 * total = (base + 0.30) / (1 - 0.029). The business then nets exactly
 * `baseCents`. Example: $150.00 -> fee $4.79, total $154.79.
 */
export function computeCardProcessingFeeCents(baseCents: number): FeeBreakdown {
  if (!Number.isFinite(baseCents) || baseCents <= 0) {
    return { baseCents: 0, feeCents: 0, totalCents: 0 };
  }
  const totalCents = Math.ceil(
    (baseCents + STRIPE_CARD_FEE_FIXED_CENTS) / (1 - STRIPE_CARD_FEE_PERCENT / 100)
  );
  return { baseCents, feeCents: totalCents - baseCents, totalCents };
}

export type MembershipPricing = {
  serviceCents: number;
  extraCents: number;
  /** service + extra: what the business nets each month. */
  baseCents: number;
  feeCents: number;
  totalCents: number;
};

/** Monthly membership: service price + optional customer-specific extra, fee on the sum. */
export function computeMembershipPricing(serviceCents: number, extraCents = 0): MembershipPricing {
  const service = Number.isFinite(serviceCents) && serviceCents > 0 ? Math.round(serviceCents) : 0;
  const extra = Number.isFinite(extraCents) && extraCents > 0 ? Math.round(extraCents) : 0;
  const { baseCents, feeCents, totalCents } = computeCardProcessingFeeCents(service + extra);
  return { serviceCents: service, extraCents: extra, baseCents, feeCents, totalCents };
}

/** "150", "150.5", "$1,250.00" -> cents; null when not a valid non-negative amount. */
export function parseAmountToCents(value: string): number | null {
  const cleaned = value.replace(/[$,\s]/g, "");
  if (cleaned === "") {
    return 0;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  return Math.round(Number(cleaned) * 100);
}
