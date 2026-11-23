import { describe, expect, it } from "vitest";
import {
  computeCardProcessingFeeCents,
  computeMembershipFeeCents,
  STRIPE_CARD_FEE_FIXED_CENTS,
  STRIPE_CARD_FEE_PERCENT,
} from "@/lib/payments/fees";

/** What Stripe keeps from a charge of `totalCents` (2.9% + $0.30, rounded). */
function stripeFeeOn(totalCents: number) {
  return Math.round((totalCents * STRIPE_CARD_FEE_PERCENT) / 100) + STRIPE_CARD_FEE_FIXED_CENTS;
}

describe("computeCardProcessingFeeCents", () => {
  it("grosses up $150.00 to $154.79", () => {
    expect(computeCardProcessingFeeCents(15000)).toEqual({
      baseCents: 15000,
      feeCents: 479,
      totalCents: 15479,
    });
  });

  it("always nets at least the invoice amount after Stripe's fee", () => {
    for (const base of [50, 99, 100, 1234, 5000, 15000, 25075, 99999, 250000]) {
      const { totalCents } = computeCardProcessingFeeCents(base);
      const net = totalCents - stripeFeeOn(totalCents);
      expect(net).toBeGreaterThanOrEqual(base);
      expect(net - base).toBeLessThanOrEqual(1);
    }
  });

  it("returns zero for no outstanding balance", () => {
    expect(computeCardProcessingFeeCents(0).totalCents).toBe(0);
    expect(computeCardProcessingFeeCents(-500).totalCents).toBe(0);
  });
});

describe("computeMembershipFeeCents", () => {
  it("uses the same gross-up as invoices ($150 -> $154.79)", () => {
    expect(computeMembershipFeeCents(15000)).toEqual(computeCardProcessingFeeCents(15000));
    expect(computeMembershipFeeCents(15000).totalCents).toBe(15479);
  });
});
