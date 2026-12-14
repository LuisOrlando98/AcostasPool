import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteCustomerWithRelations,
  type DeleteCustomerDb,
} from "@/lib/customers/delete-customer";

const CUSTOMER_ID = "customer_1";
const USER_ID = "user_1";
const REMOVED_JOBS = 3;
const REMOVED_PLANS = 2;
const REMOVED_CONTRACTS = 1;
const REMOVED_PAYMENTS = 5;
const REMOVED_MEMBERSHIPS = 1;

const customerRecord = {
  id: CUSTOMER_ID,
  userId: USER_ID,
  email: "ana@example.com",
  nombre: "Ana",
  apellidos: "Perez",
};

function buildTx() {
  return {
    customer: {
      findUnique: vi.fn(),
      delete: vi.fn().mockResolvedValue(customerRecord),
    },
    job: { deleteMany: vi.fn().mockResolvedValue({ count: REMOVED_JOBS }) },
    // Registros contables `Restrict`: se borran explícitamente, nunca en cascada.
    serviceContract: {
      deleteMany: vi.fn().mockResolvedValue({ count: REMOVED_CONTRACTS }),
    },
    payment: {
      deleteMany: vi.fn().mockResolvedValue({ count: REMOVED_PAYMENTS }),
    },
    membership: {
      deleteMany: vi.fn().mockResolvedValue({ count: REMOVED_MEMBERSHIPS }),
    },
    servicePlan: { deleteMany: vi.fn().mockResolvedValue({ count: REMOVED_PLANS }) },
    user: { delete: vi.fn().mockResolvedValue({ id: USER_ID }) },
    auditLog: { deleteMany: vi.fn(), updateMany: vi.fn() },
    // Tablas que el esquema borra o desvincula en cascada: no deben tocarse.
    property: { deleteMany: vi.fn() },
    invoice: { deleteMany: vi.fn() },
    notification: { deleteMany: vi.fn(), updateMany: vi.fn() },
    customerDocument: { deleteMany: vi.fn() },
    emailLog: { deleteMany: vi.fn() },
    jobPhoto: { deleteMany: vi.fn() },
    techDigestItem: { deleteMany: vi.fn() },
    passwordResetToken: { deleteMany: vi.fn() },
    notificationPreference: { deleteMany: vi.fn() },
    membershipSetup: { deleteMany: vi.fn() },
  };
}

type Tx = ReturnType<typeof buildTx>;
type TransactionCallback = (tx: Tx) => Promise<unknown>;

function buildDb(tx: Tx) {
  const $transaction = vi.fn(async (callback: TransactionCallback) => callback(tx));
  return { db: { $transaction } as unknown as DeleteCustomerDb, $transaction };
}

function callOrder(tx: Tx) {
  const calls: Array<[string, number]> = [
    ["payment.deleteMany", tx.payment.deleteMany.mock.invocationCallOrder[0]],
    ["membership.deleteMany", tx.membership.deleteMany.mock.invocationCallOrder[0]],
    [
      "serviceContract.deleteMany",
      tx.serviceContract.deleteMany.mock.invocationCallOrder[0],
    ],
    ["job.deleteMany", tx.job.deleteMany.mock.invocationCallOrder[0]],
    ["servicePlan.deleteMany", tx.servicePlan.deleteMany.mock.invocationCallOrder[0]],
    ["customer.delete", tx.customer.delete.mock.invocationCallOrder[0]],
    ["user.delete", tx.user.delete.mock.invocationCallOrder[0]],
  ];
  return calls
    .filter(([, order]) => order !== undefined)
    .sort((left, right) => left[1] - right[1])
    .map(([name]) => name);
}

let tx: Tx;

beforeEach(() => {
  tx = buildTx();
});

describe("deleteCustomerWithRelations", () => {
  it("devuelve null y no borra nada cuando el cliente no existe", async () => {
    // Arrange
    tx.customer.findUnique.mockResolvedValue(null);
    const { db, $transaction } = buildDb(tx);

    // Act
    const outcome = await deleteCustomerWithRelations(db, CUSTOMER_ID);

    // Assert
    expect(outcome).toBeNull();
    expect($transaction).toHaveBeenCalledTimes(1);
    expect(tx.payment.deleteMany).not.toHaveBeenCalled();
    expect(tx.membership.deleteMany).not.toHaveBeenCalled();
    expect(tx.serviceContract.deleteMany).not.toHaveBeenCalled();
    expect(tx.job.deleteMany).not.toHaveBeenCalled();
    expect(tx.servicePlan.deleteMany).not.toHaveBeenCalled();
    expect(tx.customer.delete).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it("borra pagos, membresías, contratos, trabajos y planes antes que el cliente y después el usuario", async () => {
    // Arrange
    tx.customer.findUnique.mockResolvedValue(customerRecord);
    const { db } = buildDb(tx);

    // Act
    const outcome = await deleteCustomerWithRelations(db, CUSTOMER_ID);

    // Assert
    expect(callOrder(tx)).toEqual([
      "payment.deleteMany",
      "membership.deleteMany",
      "serviceContract.deleteMany",
      "job.deleteMany",
      "servicePlan.deleteMany",
      "customer.delete",
      "user.delete",
    ]);
    for (const delegate of [
      tx.payment,
      tx.membership,
      tx.serviceContract,
      tx.job,
      tx.servicePlan,
    ]) {
      expect(delegate.deleteMany).toHaveBeenCalledWith({
        where: { customerId: CUSTOMER_ID },
      });
    }
    expect(tx.customer.delete).toHaveBeenCalledWith({ where: { id: CUSTOMER_ID } });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: USER_ID } });
    expect(outcome).toEqual({
      customer: customerRecord,
      removedJobs: REMOVED_JOBS,
      removedPlans: REMOVED_PLANS,
      removedContracts: REMOVED_CONTRACTS,
      removedPayments: REMOVED_PAYMENTS,
      removedMemberships: REMOVED_MEMBERSHIPS,
      deletedUserId: USER_ID,
    });
  });

  it("no toca la auditoría ni las tablas que el esquema borra o desvincula en cascada", async () => {
    // Arrange
    tx.customer.findUnique.mockResolvedValue(customerRecord);
    const { db } = buildDb(tx);

    // Act
    await deleteCustomerWithRelations(db, CUSTOMER_ID);

    // Assert
    expect(tx.auditLog.deleteMany).not.toHaveBeenCalled();
    expect(tx.auditLog.updateMany).not.toHaveBeenCalled();
    for (const delegate of [
      tx.property,
      tx.invoice,
      tx.customerDocument,
      tx.emailLog,
      tx.jobPhoto,
      tx.techDigestItem,
      tx.passwordResetToken,
      tx.notificationPreference,
      tx.membershipSetup,
    ]) {
      expect(delegate.deleteMany).not.toHaveBeenCalled();
    }
    expect(tx.notification.deleteMany).not.toHaveBeenCalled();
    expect(tx.notification.updateMany).not.toHaveBeenCalled();
  });

  it("omite el borrado de usuario cuando el cliente no tiene portal vinculado", async () => {
    // Arrange
    tx.customer.findUnique.mockResolvedValue({ ...customerRecord, userId: null });
    const { db } = buildDb(tx);

    // Act
    const outcome = await deleteCustomerWithRelations(db, CUSTOMER_ID);

    // Assert
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(outcome?.deletedUserId).toBeNull();
    expect(outcome?.customer.userId).toBeNull();
  });

  it("propaga el error de la transacción sin tragarlo", async () => {
    // Arrange
    tx.customer.findUnique.mockResolvedValue(customerRecord);
    tx.customer.delete.mockRejectedValue(new Error("FK violation"));
    const { db } = buildDb(tx);

    // Act & Assert
    await expect(deleteCustomerWithRelations(db, CUSTOMER_ID)).rejects.toThrow(
      "FK violation"
    );
    expect(tx.user.delete).not.toHaveBeenCalled();
  });
});
