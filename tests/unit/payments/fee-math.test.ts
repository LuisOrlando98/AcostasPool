import { describe, expect, it } from "vitest";
import { computeMembershipPricing, parseAmountToCents } from "@/lib/payments/fee-math";

describe("computeMembershipPricing", () => {
  it("adds the customer-specific extra before grossing up the fee", () => {
    const pricing = computeMembershipPricing(15000, 2000);
    expect(pricing.serviceCents).toBe(15000);
    expect(pricing.extraCents).toBe(2000);
    expect(pricing.baseCents).toBe(17000);
    expect(pricing.totalCents).toBe(17000 + pricing.feeCents);
    // Stripe keeps 2.9% + $0.30 of the total; the business nets at least base.
    const stripeFee = Math.round(pricing.totalCents * 0.029) + 30;
    expect(pricing.totalCents - stripeFee).toBeGreaterThanOrEqual(17000);
  });

  it("ignores a missing or negative extra", () => {
    expect(computeMembershipPricing(15000).extraCents).toBe(0);
    expect(computeMembershipPricing(15000, -500).extraCents).toBe(0);
  });
});

describe("parseAmountToCents", () => {
  it("accepts plain, decimal and formatted amounts", () => {
    expect(parseAmountToCents("150")).toBe(15000);
    expect(parseAmountToCents("150.5")).toBe(15050);
    expect(parseAmountToCents("$1,250.00")).toBe(125000);
    expect(parseAmountToCents("")).toBe(0);
  });

  it("rejects anything that is not a non-negative amount", () => {
    expect(parseAmountToCents("abc")).toBeNull();
    expect(parseAmountToCents("-20")).toBeNull();
    expect(parseAmountToCents("20.999")).toBeNull();
  });
});
