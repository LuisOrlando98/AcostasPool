/**
 * Tests de src/lib/customers/service-tier.ts: el paquete contratado por el
 * cliente manda sobre el de sus planes y trabajos.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const client = {
    customer: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    serviceTier: { findUnique: vi.fn() },
    servicePlan: { updateMany: vi.fn(), count: vi.fn() },
    job: { updateMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn(),
  };
  return client;
});

const tiersMock = vi.hoisted(() => ({
  getDefaultServiceTierId: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: dbMock }));
vi.mock("@/lib/service-tiers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/service-tiers")>();
  return { ...actual, getDefaultServiceTierId: tiersMock.getDefaultServiceTierId };
});

import {
  countServiceTierMismatches,
  resolveCustomerServiceTierId,
  syncAllContractedServiceTiers,
  syncCustomerServiceTierOnChange,
} from "@/lib/customers/service-tier";

const STANDARD = "tier-standard";
const PREMIUM = "tier-premium";
const CUSTOMER = "customer-1";
const STANDARD_CHECKLIST = [{ label: "Skim surface", completed: false }];
const DIFFERS_FROM_STANDARD = {
  OR: [{ serviceTierId: null }, { serviceTierId: { not: STANDARD } }],
};

beforeEach(() => {
  vi.resetAllMocks();
  tiersMock.getDefaultServiceTierId.mockResolvedValue(PREMIUM);
  dbMock.serviceTier.findUnique.mockResolvedValue({ checklist: STANDARD_CHECKLIST });
  dbMock.servicePlan.updateMany.mockResolvedValue({ count: 0 });
  dbMock.job.updateMany.mockResolvedValue({ count: 0 });
  dbMock.$transaction.mockImplementation(
    async (run: (tx: typeof dbMock) => Promise<unknown>) => run(dbMock)
  );
});

describe("resolveCustomerServiceTierId", () => {
  it("keeps the package chosen by hand", async () => {
    const tierId = await resolveCustomerServiceTierId(CUSTOMER, PREMIUM);

    expect(tierId).toBe(PREMIUM);
    expect(dbMock.customer.findUnique).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "", "   "])(
    "uses the contracted package when none is chosen (%p)",
    async (explicit) => {
      dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: STANDARD });

      const tierId = await resolveCustomerServiceTierId(CUSTOMER, explicit);

      expect(tierId).toBe(STANDARD);
      expect(tiersMock.getDefaultServiceTierId).not.toHaveBeenCalled();
    }
  );

  it("falls back to the default package when the customer has none contracted", async () => {
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: null });

    expect(await resolveCustomerServiceTierId(CUSTOMER)).toBe(PREMIUM);
  });

  it("falls back to the default package when the customer does not exist", async () => {
    dbMock.customer.findUnique.mockResolvedValue(null);

    expect(await resolveCustomerServiceTierId(CUSTOMER)).toBe(PREMIUM);
  });
});

describe("syncCustomerServiceTierOnChange", () => {
  it("writes nothing when the customer has no contracted package", async () => {
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: null });

    const result = await syncCustomerServiceTierOnChange(CUSTOMER, PREMIUM);

    expect(result).toEqual({ customers: 0, plans: 0, jobs: 0 });
    expect(dbMock.servicePlan.updateMany).not.toHaveBeenCalled();
    expect(dbMock.job.updateMany).not.toHaveBeenCalled();
  });

  it("writes nothing when the contracted package did not change", async () => {
    // Guardar otro dato de la ficha no debe pisar un paquete puesto a mano.
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: STANDARD });

    const result = await syncCustomerServiceTierOnChange(CUSTOMER, STANDARD);

    expect(result).toEqual({ customers: 0, plans: 0, jobs: 0 });
    expect(dbMock.servicePlan.updateMany).not.toHaveBeenCalled();
    expect(dbMock.job.updateMany).not.toHaveBeenCalled();
  });

  it("moves plans and jobs to the contracted package when it changes", async () => {
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: STANDARD });
    dbMock.servicePlan.updateMany.mockResolvedValue({ count: 2 });
    dbMock.job.updateMany
      .mockResolvedValueOnce({ count: 5 })
      .mockResolvedValueOnce({ count: 40 });

    const result = await syncCustomerServiceTierOnChange(CUSTOMER, PREMIUM);

    expect(result).toEqual({ customers: 1, plans: 2, jobs: 45 });
    const scope = { customerId: { in: [CUSTOMER] }, ...DIFFERS_FROM_STANDARD };
    expect(dbMock.servicePlan.updateMany).toHaveBeenCalledWith({
      where: scope,
      data: { serviceTierId: STANDARD, checklist: STANDARD_CHECKLIST },
    });
  });

  it("renews the checklist only of jobs that have not started", async () => {
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: STANDARD });

    await syncCustomerServiceTierOnChange(CUSTOMER, null);

    const [notStarted, started] = dbMock.job.updateMany.mock.calls.map(([args]) => args);
    expect(notStarted.where.status).toEqual({ in: ["SCHEDULED", "PENDING"] });
    expect(notStarted.data).toEqual({
      serviceTierId: STANDARD,
      checklist: STANDARD_CHECKLIST,
    });
    // En curso o completados: conservan su checklist, que ya tiene marcas.
    expect(started.where.status).toBeUndefined();
    expect(started.data).toEqual({ serviceTierId: STANDARD });
  });

  it("writes nothing when the contracted package no longer exists", async () => {
    dbMock.customer.findUnique.mockResolvedValue({ contractedServiceTierId: STANDARD });
    dbMock.serviceTier.findUnique.mockResolvedValue(null);

    const result = await syncCustomerServiceTierOnChange(CUSTOMER, PREMIUM);

    expect(result).toEqual({ customers: 0, plans: 0, jobs: 0 });
    expect(dbMock.job.updateMany).not.toHaveBeenCalled();
  });
});

describe("countServiceTierMismatches", () => {
  it("adds up the mismatches of every contracted package", async () => {
    dbMock.customer.findMany.mockResolvedValue([
      { id: "c1", contractedServiceTierId: STANDARD },
      { id: "c2", contractedServiceTierId: STANDARD },
      { id: "c3", contractedServiceTierId: PREMIUM },
    ]);
    dbMock.servicePlan.count.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    dbMock.job.count.mockResolvedValueOnce(30).mockResolvedValueOnce(1);
    dbMock.customer.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);

    const result = await countServiceTierMismatches();

    expect(result).toEqual({ customers: 3, plans: 2, jobs: 31 });
    expect(dbMock.job.count).toHaveBeenCalledWith({
      where: { customerId: { in: ["c1", "c2"] }, ...DIFFERS_FROM_STANDARD },
    });
  });

  it("reports nothing when no customer has a contracted package", async () => {
    dbMock.customer.findMany.mockResolvedValue([]);

    expect(await countServiceTierMismatches()).toEqual({ customers: 0, plans: 0, jobs: 0 });
  });
});

describe("syncAllContractedServiceTiers", () => {
  it("fixes every group in one transaction and returns what was pending", async () => {
    dbMock.customer.findMany.mockResolvedValue([
      { id: "c1", contractedServiceTierId: STANDARD },
      { id: "c3", contractedServiceTierId: PREMIUM },
    ]);
    dbMock.servicePlan.count.mockResolvedValue(1);
    dbMock.job.count.mockResolvedValue(10);
    dbMock.customer.count.mockResolvedValue(1);

    const result = await syncAllContractedServiceTiers();

    expect(result).toEqual({ customers: 2, plans: 2, jobs: 20 });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    expect(dbMock.servicePlan.updateMany).toHaveBeenCalledTimes(2);
    expect(
      dbMock.servicePlan.updateMany.mock.calls.map(([args]) => args.data.serviceTierId)
    ).toEqual([STANDARD, PREMIUM]);
  });
});
