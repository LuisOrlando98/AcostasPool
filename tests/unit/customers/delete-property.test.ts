import { describe, expect, it, vi } from "vitest";
import {
  PropertyDeletionBlockedError,
  PropertyDeletionIncompleteError,
  deletePropertyWithRelations,
  resolvePropertyDeletionBlocker,
  type DeletePropertyDb,
} from "@/lib/customers/delete-property";

const PROPERTY_ID = "prop_1";
const CUSTOMER_ID = "cust_1";

type Options = {
  property?: { id: string; customerId: string; address: string } | null;
  liveMemberships?: number;
  jobsInProgress?: number;
  jobs?: { id: string }[];
  photos?: { url: string }[];
  leftoverJobs?: number;
};

function buildDb(options: Options = {}) {
  const jobs = options.jobs ?? [{ id: "job_1" }, { id: "job_2" }];
  let deleted = false;
  const tx = {
    property: {
      findUnique: vi.fn(async () =>
        options.property === undefined
          ? { id: PROPERTY_ID, customerId: CUSTOMER_ID, address: "1 Park Place" }
          : options.property
      ),
      delete: vi.fn(async () => {
        deleted = true;
      }),
      count: vi.fn(async () => (deleted ? 0 : 1)),
    },
    membership: { count: vi.fn(async () => options.liveMemberships ?? 0) },
    membershipSetup: { count: vi.fn(async () => 0) },
    job: {
      // Con filtro de estado = trabajos en curso; sin él = verificación final.
      count: vi.fn(async (args: { where: { status?: unknown } }) =>
        args.where.status ? (options.jobsInProgress ?? 0) : (options.leftoverJobs ?? 0)
      ),
      findMany: vi.fn(async () => jobs),
      deleteMany: vi.fn(async () => ({ count: jobs.length })),
    },
    jobPhoto: { findMany: vi.fn(async () => options.photos ?? []) },
    servicePlan: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
      count: vi.fn(async () => 0),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  } as unknown as DeletePropertyDb;
  return { db, tx };
}

describe("resolvePropertyDeletionBlocker", () => {
  it("la membresia cobrando manda sobre el trabajo en curso", () => {
    expect(resolvePropertyDeletionBlocker({ liveMemberships: 1, jobsInProgress: 1 })).toBe(
      "membership"
    );
    expect(resolvePropertyDeletionBlocker({ liveMemberships: 0, jobsInProgress: 2 })).toBe(
      "jobInProgress"
    );
    expect(resolvePropertyDeletionBlocker({ liveMemberships: 0, jobsInProgress: 0 })).toBeNull();
  });
});

describe("deletePropertyWithRelations", () => {
  it("borra trabajos, planes y la propiedad, y devuelve las fotos a limpiar", async () => {
    // Arrange
    const { db, tx } = buildDb({
      photos: [
        { url: "/uploads/jobs/job_1/a.jpg" },
        { url: "/uploads/jobs/job_1/a.jpg" },
        { url: "https://example.com/externa.jpg" },
      ],
    });

    // Act
    const outcome = await deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID);

    // Assert
    expect(tx.job.deleteMany).toHaveBeenCalledWith({ where: { propertyId: PROPERTY_ID } });
    expect(tx.servicePlan.deleteMany).toHaveBeenCalledWith({ where: { propertyId: PROPERTY_ID } });
    expect(tx.property.delete).toHaveBeenCalledWith({ where: { id: PROPERTY_ID } });
    expect(outcome).toMatchObject({
      propertyId: PROPERTY_ID,
      removedJobs: 2,
      removedPlans: 1,
      removedPhotos: 3,
    });
    expect(outcome?.files.prefixes).toEqual(["uploads/jobs/job_1/", "uploads/jobs/job_2/"]);
    expect(outcome?.files.keys.every((key) => key.startsWith("uploads/"))).toBe(true);
  });

  it("devuelve null y no borra nada si la propiedad es de otro cliente", async () => {
    // Arrange
    const { db, tx } = buildDb({
      property: { id: PROPERTY_ID, customerId: "otro", address: "x" },
    });

    // Act
    const outcome = await deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID);

    // Assert
    expect(outcome).toBeNull();
    expect(tx.job.deleteMany).not.toHaveBeenCalled();
    expect(tx.property.delete).not.toHaveBeenCalled();
  });

  it("devuelve null si la propiedad no existe", async () => {
    const { db } = buildDb({ property: null });
    expect(await deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID)).toBeNull();
  });

  it("bloquea sin tocar nada si hay una membresia cobrando", async () => {
    // Arrange
    const { db, tx } = buildDb({ liveMemberships: 1 });

    // Act + Assert
    await expect(deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID)).rejects.toMatchObject({
      name: "PropertyDeletionBlockedError",
      blocker: "membership",
    });
    expect(tx.job.deleteMany).not.toHaveBeenCalled();
    expect(tx.property.delete).not.toHaveBeenCalled();
  });

  it("bloquea sin tocar nada si hay un trabajo en curso", async () => {
    // Arrange
    const { db, tx } = buildDb({ jobsInProgress: 1 });

    // Act + Assert
    await expect(
      deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID)
    ).rejects.toBeInstanceOf(PropertyDeletionBlockedError);
    expect(tx.job.deleteMany).not.toHaveBeenCalled();
  });

  it("lanza (y asi deshace la transaccion) si queda algo sin borrar", async () => {
    // Arrange
    const { db } = buildDb({ leftoverJobs: 1 });

    // Act + Assert
    await expect(
      deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID)
    ).rejects.toBeInstanceOf(PropertyDeletionIncompleteError);
  });

  it("no genera prefijos de almacenamiento con ids no seguros", async () => {
    // Arrange
    const { db } = buildDb({ jobs: [{ id: "../etc" }, { id: "job_ok" }] });

    // Act
    const outcome = await deletePropertyWithRelations(db, PROPERTY_ID, CUSTOMER_ID);

    // Assert
    expect(outcome?.files.prefixes).toEqual(["uploads/jobs/job_ok/"]);
  });
});
