import { prisma } from "@/lib/db";

/**
 * Lo que se perderá al eliminar un cliente, para que el modal de confirmación
 * se lo muestre al admin con cifras exactas antes de teclear la palabra clave.
 */
export type CustomerDeletionImpact = {
  hasPortalUser: boolean;
  properties: number;
  jobs: number;
  photos: number;
  servicePlans: number;
  invoices: number;
  documents: number;
  contracts: number;
  payments: number;
  memberships: number;
  /** Membresías con cobro automático aún no cancelado: se cancelarán en Stripe. */
  activeMemberships: number;
  notifications: number;
  emailLogs: number;
};

export async function getCustomerDeletionImpact(
  customerId: string
): Promise<CustomerDeletionImpact | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      userId: true,
      _count: {
        select: {
          properties: true,
          jobs: true,
          servicePlans: true,
          invoices: true,
          documents: true,
          notifications: true,
          emailLogs: true,
          serviceContracts: true,
          payments: true,
          memberships: true,
        },
      },
    },
  });
  if (!customer) {
    return null;
  }

  const [photos, activeMemberships] = await Promise.all([
    prisma.jobPhoto.count({ where: { job: { customerId } } }),
    prisma.membership.count({
      where: { customerId, status: { not: "CANCELED" } },
    }),
  ]);

  return {
    hasPortalUser: Boolean(customer.userId),
    properties: customer._count.properties,
    jobs: customer._count.jobs,
    photos,
    servicePlans: customer._count.servicePlans,
    invoices: customer._count.invoices,
    documents: customer._count.documents,
    contracts: customer._count.serviceContracts,
    payments: customer._count.payments,
    memberships: customer._count.memberships,
    activeMemberships,
    notifications: customer._count.notifications,
    emailLogs: customer._count.emailLogs,
  };
}
