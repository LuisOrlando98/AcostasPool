import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * El primer cobro de una membresía (primer mes, al guardar la tarjeta) llega
 * por dos eventos de Stripe sin orden garantizado. Estas pruebas comprueban
 * que el pago queda registrado exactamente una vez en cualquier orden.
 */
const mocks = vi.hoisted(() => {
  const payments: Array<Record<string, unknown>> = [];
  const state = { membership: null as Record<string, unknown> | null };
  const tx = {
    $executeRaw: vi.fn(async () => 1),
    payment: {
      findFirst: vi.fn(async ({ where }: { where: { stripeInvoiceId: string } }) =>
        payments.find((payment) => payment.stripeInvoiceId === where.stripeInvoiceId) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        payments.push(data);
        return data;
      }),
    },
  };
  return {
    payments,
    state,
    tx,
    constructEvent: vi.fn(),
    subscriptionsRetrieve: vi.fn(),
    createNotification: vi.fn(),
    completeMembershipSetup: vi.fn(),
    membershipCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      state.membership = { id: "mem_1", ...data };
      return state.membership;
    }),
    membershipUpdate: vi.fn(async () => state.membership),
  };
});

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: async (callback: (tx: typeof mocks.tx) => Promise<unknown>) => callback(mocks.tx),
    stripeWebhookEvent: {
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
    membership: {
      findUnique: vi.fn(async () => mocks.state.membership),
      create: mocks.membershipCreate,
      update: mocks.membershipUpdate,
    },
    payment: mocks.tx.payment,
  },
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripeClient: () => ({
    webhooks: { constructEvent: mocks.constructEvent },
    subscriptions: { retrieve: mocks.subscriptionsRetrieve },
  }),
}));
vi.mock("@/lib/notifications/create", () => ({ createNotification: mocks.createNotification }));
vi.mock("@/lib/payments/membership-setup", () => ({
  completeMembershipSetup: mocks.completeMembershipSetup,
}));
vi.mock("@/lib/reports/revalidate", () => ({ revalidateAttentionPaths: vi.fn() }));

import { POST } from "@/app/api/webhooks/stripe/route";

const TRIAL_END = Math.floor(new Date("2027-01-01T14:00:00.000Z").getTime() / 1000);
const NOW_S = Math.floor(new Date("2026-12-05T20:00:00.000Z").getTime() / 1000);

const checkoutCompleted = (overrides: Record<string, unknown> = {}) => ({
  id: "evt_checkout",
  type: "checkout.session.completed",
  data: {
    object: {
      mode: "subscription",
      subscription: "sub_1",
      invoice: "in_first",
      payment_status: "paid",
      amount_total: 15479,
      metadata: {
        customerId: "customer_1",
        propertyId: "property_1",
        baseAmountCents: "15000",
        feeAmountCents: "479",
        extraAmountCents: "0",
        membershipSetupId: "setup_1",
      },
      ...overrides,
    },
  },
});

const invoicePaid = (id: string, amountPaid: number, lines: unknown[]) => ({
  id: `evt_${id}`,
  type: "invoice.payment_succeeded",
  data: {
    object: {
      id,
      amount_paid: amountPaid,
      parent: { subscription_details: { subscription: "sub_1" } },
      lines: { data: lines },
    },
  },
});

const oneTimeLine = { parent: { type: "invoice_item_details" }, period: { start: NOW_S, end: NOW_S } };
const trialLine = {
  parent: { type: "subscription_item_details" },
  period: { start: NOW_S, end: TRIAL_END },
};

async function send(event: unknown) {
  mocks.constructEvent.mockReturnValueOnce(event);
  const response = await POST(
    new Request("https://app.test/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": "sig" },
      body: "{}",
    })
  );
  return response.status;
}

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  mocks.payments.length = 0;
  mocks.state.membership = null;
  mocks.createNotification.mockClear();
  mocks.membershipUpdate.mockClear();
  mocks.subscriptionsRetrieve.mockResolvedValue({
    id: "sub_1",
    status: "trialing",
    cancel_at_period_end: false,
    items: {
      data: [
        {
          price: { id: "price_1", unit_amount: 15000 },
          current_period_start: NOW_S,
          current_period_end: TRIAL_END,
        },
      ],
    },
  });
});

describe("webhook de Stripe: primer cobro de la membresía", () => {
  it("registra el primer mes aunque la factura llegue ANTES de existir la membresía", async () => {
    // La factura llega primero: aún no hay membresía, así que no puede registrarse.
    expect(await send(invoicePaid("in_first", 15479, [oneTimeLine, trialLine]))).toBe(200);
    expect(mocks.payments).toHaveLength(0);

    // El checkout crea la membresía y registra el pago que se había quedado fuera.
    expect(await send(checkoutCompleted())).toBe(200);

    expect(mocks.payments).toHaveLength(1);
    expect(mocks.payments[0]).toMatchObject({
      customerId: "customer_1",
      membershipId: "mem_1",
      amountCents: 15479,
      status: "SUCCEEDED",
      stripeInvoiceId: "in_first",
    });
    expect(mocks.completeMembershipSetup).toHaveBeenCalledWith("setup_1", "mem_1");
  });

  it("no duplica el pago cuando el checkout llega primero y la factura después", async () => {
    await send(checkoutCompleted());
    await send(invoicePaid("in_first", 15479, [oneTimeLine, trialLine]));

    expect(mocks.payments).toHaveLength(1);
    expect(mocks.createNotification).toHaveBeenCalledTimes(1);
  });

  it("no duplica el pago si Stripe reenvía el checkout", async () => {
    await send(checkoutCompleted());
    await send({ ...checkoutCompleted(), id: "evt_checkout_retry" });

    expect(mocks.payments).toHaveLength(1);
  });

  it("toma un candado por factura antes de comprobar y guardar el pago", async () => {
    mocks.tx.$executeRaw.mockClear();
    await send(checkoutCompleted());

    expect(mocks.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mocks.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.tx.payment.create.mock.invocationCallOrder.at(-1) ?? 0
    );
  });

  it("el periodo sale de la línea de suscripción, no del cargo único del primer mes", async () => {
    await send(checkoutCompleted());
    mocks.membershipUpdate.mockClear();

    await send(invoicePaid("in_first", 15479, [oneTimeLine, trialLine]));

    expect(mocks.membershipUpdate).toHaveBeenCalledWith({
      where: { id: "mem_1" },
      data: {
        status: "ACTIVE",
        currentPeriodStart: new Date(NOW_S * 1000),
        currentPeriodEnd: new Date(TRIAL_END * 1000),
      },
    });
  });

  it("no registra como pago una factura de $0 (periodo de espera sin cobro)", async () => {
    await send(checkoutCompleted({ amount_total: 0, payment_status: "no_payment_required" }));
    await send(invoicePaid("in_zero", 0, [trialLine]));

    expect(mocks.payments).toHaveLength(0);
    expect(mocks.createNotification).not.toHaveBeenCalled();
  });

  it("registra los cobros mensuales siguientes una vez cada uno", async () => {
    await send(checkoutCompleted());
    await send(invoicePaid("in_january", 15479, [trialLine]));
    await send({ ...invoicePaid("in_january", 15479, [trialLine]), id: "evt_january_retry" });

    expect(mocks.payments.map((payment) => payment.stripeInvoiceId)).toEqual([
      "in_first",
      "in_january",
    ]);
  });
});
