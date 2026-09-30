import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getDefaultServiceTierId, normalizeChecklist } from "@/lib/service-tiers";

/**
 * Paquete de servicio de un cliente.
 *
 * La fuente de verdad es el paquete contratado de la información financiera
 * (`Customer.contractedServiceTierId`). Los trabajos y planes guardan su propia
 * copia para poder cambiarla a mano en un caso concreto, pero nacen con el
 * contratado y se actualizan cuando este cambia. Antes cada formulario
 * preseleccionaba el primer paquete de la lista y casi todos los trabajos
 * quedaban con un paquete distinto al contratado.
 */

type TierDb = PrismaClient | Prisma.TransactionClient;

/** Estados en los que el técnico aún no ha empezado: su checklist se puede renovar. */
const NOT_STARTED_STATUSES = ["SCHEDULED", "PENDING"] as const;

export type ServiceTierSyncResult = {
  customers: number;
  plans: number;
  jobs: number;
};

const EMPTY_SYNC_RESULT: ServiceTierSyncResult = { customers: 0, plans: 0, jobs: 0 };

/** Registros cuyo paquete no es `tierId` (incluye los que no tienen ninguno). */
function differsFromTier(tierId: string) {
  return { OR: [{ serviceTierId: null }, { serviceTierId: { not: tierId } }] };
}

function addResults(
  left: ServiceTierSyncResult,
  right: ServiceTierSyncResult
): ServiceTierSyncResult {
  return {
    customers: left.customers + right.customers,
    plans: left.plans + right.plans,
    jobs: left.jobs + right.jobs,
  };
}

/**
 * Paquete con el que nace un trabajo o plan: el elegido a mano, si no el
 * contratado por el cliente y, en último término, el paquete por defecto.
 */
export async function resolveCustomerServiceTierId(
  customerId: string,
  explicitTierId?: string | null
): Promise<string | null> {
  const explicit = explicitTierId?.trim();
  if (explicit) {
    return explicit;
  }
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { contractedServiceTierId: true },
  });
  return customer?.contractedServiceTierId ?? (await getDefaultServiceTierId());
}

/**
 * Lleva el paquete `tierId` a los planes y trabajos de los clientes indicados.
 * Los trabajos sin empezar reciben además el checklist del paquete; los que
 * están en curso o completados conservan el suyo, que ya tiene marcas.
 */
async function applyTierToCustomers(
  db: TierDb,
  tierId: string,
  customerIds: readonly string[]
): Promise<ServiceTierSyncResult> {
  if (customerIds.length === 0) {
    return EMPTY_SYNC_RESULT;
  }
  const tier = await db.serviceTier.findUnique({
    where: { id: tierId },
    select: { checklist: true },
  });
  if (!tier) {
    return EMPTY_SYNC_RESULT;
  }
  const checklist = normalizeChecklist(tier.checklist);
  const scope = { customerId: { in: [...customerIds] }, ...differsFromTier(tierId) };

  const plans = await db.servicePlan.updateMany({
    where: scope,
    data: { serviceTierId: tierId, checklist },
  });
  const notStarted = await db.job.updateMany({
    where: { ...scope, status: { in: [...NOT_STARTED_STATUSES] } },
    data: { serviceTierId: tierId, checklist },
  });
  // Los sin empezar ya coinciden: aquí solo quedan los empezados o completados.
  const started = await db.job.updateMany({
    where: scope,
    data: { serviceTierId: tierId },
  });

  return {
    customers: customerIds.length,
    plans: plans.count,
    jobs: notStarted.count + started.count,
  };
}

/** Paquete contratado hoy por el cliente, o `null` si no tiene. */
export async function getContractedServiceTierId(
  customerId: string
): Promise<string | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { contractedServiceTierId: true },
  });
  return customer?.contractedServiceTierId ?? null;
}

/**
 * Propaga el paquete contratado solo si acaba de cambiar respecto a
 * `previousTierId`. Guardar otro dato de la ficha no debe pisar un paquete
 * puesto a mano en un trabajo o plan concreto.
 */
export async function syncCustomerServiceTierOnChange(
  customerId: string,
  previousTierId: string | null
): Promise<ServiceTierSyncResult> {
  const currentTierId = await getContractedServiceTierId(customerId);
  if (!currentTierId || currentTierId === previousTierId) {
    return EMPTY_SYNC_RESULT;
  }
  return applyTierToCustomers(prisma, currentTierId, [customerId]);
}

async function groupCustomersByContractedTier(
  db: TierDb
): Promise<ReadonlyMap<string, readonly string[]>> {
  const customers = await db.customer.findMany({
    where: { contractedServiceTierId: { not: null } },
    select: { id: true, contractedServiceTierId: true },
  });
  return customers.reduce((groups, customer) => {
    const tierId = customer.contractedServiceTierId;
    if (!tierId) {
      return groups;
    }
    return new Map(groups).set(tierId, [...(groups.get(tierId) ?? []), customer.id]);
  }, new Map<string, readonly string[]>());
}

async function countTierMismatches(
  db: TierDb,
  tierId: string,
  customerIds: readonly string[]
): Promise<ServiceTierSyncResult> {
  const differs = differsFromTier(tierId);
  const scope = { customerId: { in: [...customerIds] }, ...differs };
  const [plans, jobs, customers] = await Promise.all([
    db.servicePlan.count({ where: scope }),
    db.job.count({ where: scope }),
    db.customer.count({
      where: {
        id: { in: [...customerIds] },
        OR: [{ jobs: { some: differs } }, { servicePlans: { some: differs } }],
      },
    }),
  ]);
  return { customers, plans, jobs };
}

/** Cuántos planes y trabajos tienen hoy un paquete distinto al contratado. */
export async function countServiceTierMismatches(
  db: TierDb = prisma
): Promise<ServiceTierSyncResult> {
  const groups = await groupCustomersByContractedTier(db);
  const counts = await Promise.all(
    [...groups.entries()].map(([tierId, customerIds]) =>
      countTierMismatches(db, tierId, customerIds)
    )
  );
  return counts.reduce(addResults, EMPTY_SYNC_RESULT);
}

/**
 * Corrige de una vez los planes y trabajos de todos los clientes con paquete
 * contratado. Los clientes sin paquete contratado no se tocan. Devuelve lo que
 * había por corregir, que es lo que se ha corregido.
 */
export async function syncAllContractedServiceTiers(): Promise<ServiceTierSyncResult> {
  return prisma.$transaction(async (tx) => {
    const pending = await countServiceTierMismatches(tx);
    const groups = await groupCustomersByContractedTier(tx);
    for (const [tierId, customerIds] of groups) {
      await applyTierToCustomers(tx, tierId, customerIds);
    }
    return pending;
  });
}
