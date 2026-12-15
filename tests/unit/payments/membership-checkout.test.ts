import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  customerFindUnique: vi.fn(),
  sessionsCreate: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: { customer: { findUnique: mocks.customerFindUnique, update: vi.fn() } },
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripeClient: () => ({
    checkout: { sessions: { create: mocks.sessionsCreate } },
    customers: { create: vi.fn() },
  }),
}));
vi.mock("@/lib/app-url", () => ({ getPublicAppUrl: () => "https://app.test" }));

import {
  buildMembershipCheckoutLineItems,
  createMembershipCheckoutSession,
  resolveMembershipNextCharge,
} from "@/lib/payments/checkout";

type LineItem = {
  price_data: { unit_amount: number; recurring?: { interval: string }; product_data: { name: string } };
  quantity: number;
};

const NOW = new Date("2026-12-05T20:00:00.000Z");
const JAN_1 = new Date("2027-01-01T14:00:00.000Z");

const baseInput = {
  customerId: "customer_1",
  propertyId: "property_1",
  baseAmountCents: 15000,
  authorizedVia: "PORTAL" as const,
};

function sessionArgs() {
  return mocks.sessionsCreate.mock.calls[0][0] as {
    line_items: LineItem[];
    subscription_data: { trial_end?: number };
    custom_text?: { submit: { message: string } };
    metadata: Record<string, string>;
  };
}
const sum = (items: LineItem[]) => items.reduce((total, item) => total + item.price_data.unit_amount, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  mocks.sessionsCreate.mockReset().mockResolvedValue({ url: "https://stripe.test/pay", id: "cs_1" });
  mocks.customerFindUnique.mockReset().mockResolvedValue({
    id: "customer_1",
    email: "ana@example.com",
    nombre: "Ana",
    apellidos: "Perez",
    idiomaPreferencia: "ES",
    stripeCustomerId: "cus_1",
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("buildMembershipCheckoutLineItems", () => {
  const items = [
    { name: "Service", amountCents: 15000 },
    { name: "Fee", amountCents: 479 },
  ];

  it("sin fecha de siguiente cobro solo hay líneas mensuales", () => {
    const lines = buildMembershipCheckoutLineItems(items, false);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => "recurring" in line.price_data)).toBe(true);
  });

  it("con fecha de siguiente cobro añade el primer mes como cargos únicos del mismo importe", () => {
    const lines = buildMembershipCheckoutLineItems(items, true) as LineItem[];
    const recurring = lines.filter((line) => line.price_data.recurring);
    const oneTime = lines.filter((line) => !line.price_data.recurring);
    expect(recurring).toHaveLength(2);
    expect(oneTime).toHaveLength(2);
    expect(sum(oneTime)).toBe(sum(recurring));
    expect(sum(oneTime)).toBe(15479);
  });
});

describe("resolveMembershipNextCharge", () => {
  it("usa la fecha elegida", () => {
    expect(resolveMembershipNextCharge({ firstChargeOn: JAN_1 }, NOW)).toEqual(JAN_1);
  });

  it("sin fecha ni día de pago no hay espera: la suscripción cobra hoy", () => {
    expect(resolveMembershipNextCharge({ firstChargeOn: null, paymentDay: null }, NOW)).toBeNull();
  });
});

describe("createMembershipCheckoutSession", () => {
  it("cobra el primer mes al guardar la tarjeta y deja el siguiente cobro en la fecha elegida", async () => {
    await createMembershipCheckoutSession({ ...baseInput, firstChargeOn: JAN_1 });

    const args = sessionArgs();
    const recurring = args.line_items.filter((line) => line.price_data.recurring);
    const oneTime = args.line_items.filter((line) => !line.price_data.recurring);
    // Hoy: $150.00 + $4.79 = $154.79. Cada mes, desde el 1 de enero: lo mismo.
    expect(sum(oneTime)).toBe(15479);
    expect(sum(recurring)).toBe(15479);
    expect(args.subscription_data.trial_end).toBe(Math.floor(JAN_1.getTime() / 1000));
    expect(args.metadata.firstMonthChargedAtCheckout).toBe("true");
    expect(args.metadata.nextChargeOn).toBe(JAN_1.toISOString());
    expect(args.custom_text?.submit.message).toContain("No es una prueba gratis");
    expect(args.custom_text?.submit.message).toContain("1 de enero de 2027");
  });

  it("incluye el cargo adicional del cliente en el primer mes y en la mensualidad", async () => {
    await createMembershipCheckoutSession({
      ...baseInput,
      firstChargeOn: JAN_1,
      extraAmountCents: 2000,
      extraLabel: "Sistema de sal",
    });

    const args = sessionArgs();
    const recurring = args.line_items.filter((line) => line.price_data.recurring);
    const oneTime = args.line_items.filter((line) => !line.price_data.recurring);
    expect(recurring).toHaveLength(3);
    expect(oneTime).toHaveLength(3);
    expect(sum(oneTime)).toBe(sum(recurring));
    expect(sum(oneTime)).toBe(Number(args.metadata.baseAmountCents) + 2000 + Number(args.metadata.feeAmountCents));
  });

  it("si la fecha elegida ya pasó, no cobra dos veces: el siguiente cobro pasa al mes siguiente", async () => {
    vi.setSystemTime(new Date("2027-01-03T15:00:00.000Z"));

    await createMembershipCheckoutSession({ ...baseInput, firstChargeOn: JAN_1 });

    const args = sessionArgs();
    expect(sum(args.line_items.filter((line) => !line.price_data.recurring))).toBe(15479);
    expect(args.subscription_data.trial_end).toBe(
      Math.floor(new Date("2027-02-01T14:00:00.000Z").getTime() / 1000)
    );
  });

  it("nunca manda a Stripe una fecha a menos de 2 días (Stripe la rechazaría)", async () => {
    vi.setSystemTime(new Date("2026-12-31T10:00:00.000Z"));

    await createMembershipCheckoutSession({ ...baseInput, firstChargeOn: JAN_1 });

    const trialEndMs = (sessionArgs().subscription_data.trial_end ?? 0) * 1000;
    expect(trialEndMs - Date.now()).toBeGreaterThan(48 * 60 * 60 * 1000);
  });

  it("sin fecha ni día de pago cobra hoy una sola vez, sin cargos únicos ni espera", async () => {
    await createMembershipCheckoutSession({ ...baseInput, paymentDay: null });

    const args = sessionArgs();
    expect(args.line_items.every((line) => line.price_data.recurring)).toBe(true);
    expect(sum(args.line_items)).toBe(15479);
    expect(args.subscription_data.trial_end).toBeUndefined();
    expect(args.custom_text).toBeUndefined();
    expect(args.metadata.firstMonthChargedAtCheckout).toBeUndefined();
  });
});
