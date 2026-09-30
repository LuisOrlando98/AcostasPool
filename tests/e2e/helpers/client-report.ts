import { PrismaClient } from "@prisma/client";
import { getBusinessNow } from "@/lib/timezone";
import { SEED_CREDENTIALS } from "./constants";

/** Marca que identifica el trabajo completado que crea este escenario. */
const SCENARIO_NOTE = "E2E client report scenario";
const CONTRACTED_TIER_NAME = "Premium";
const OTHER_TIER_NAME = "Standard";
const SCHEDULED_HOUR = 9;
const COMPLETED_HOUR = 12;
const COMPLETED_MINUTE = 31;

export type ClientReportScenario = {
  completedJobId: string;
  contractedTierName: string;
};

const caseInsensitive = (email: string) => ({
  equals: email,
  mode: "insensitive" as const,
});

async function ensureTier(prisma: PrismaClient, name: string) {
  return prisma.serviceTier.upsert({
    where: { name },
    update: { isActive: true },
    create: { name, checklist: [{ label: "Skim surface debris", completed: false }] },
    select: { id: true },
  });
}

/**
 * Deja al cliente de semilla con el paquete `Premium` contratado y un trabajo
 * completado hoy a las 12:31 que todavía lleva el paquete `Standard`, con el
 * filtro marcado como limpiado. Es idempotente: reutiliza el mismo trabajo.
 */
export async function ensureClientReportScenario(): Promise<ClientReportScenario> {
  const prisma = new PrismaClient();
  try {
    const customer = await prisma.customer.findFirst({
      where: { user: { email: caseInsensitive(SEED_CREDENTIALS.CUSTOMER.email) } },
      select: { id: true, properties: { select: { id: true }, take: 1 } },
    });
    const propertyId = customer?.properties[0]?.id;
    if (!customer || !propertyId) {
      throw new Error("Seed customer not found: run `npm run db:seed` first");
    }

    const contracted = await ensureTier(prisma, CONTRACTED_TIER_NAME);
    const other = await ensureTier(prisma, OTHER_TIER_NAME);
    await prisma.customer.update({
      where: { id: customer.id },
      data: { contractedServiceTierId: contracted.id },
    });

    const today = getBusinessNow().startOf("day");
    const data = {
      customerId: customer.id,
      propertyId,
      serviceTierId: other.id,
      status: "COMPLETED" as const,
      scheduledDate: today.plus({ hours: SCHEDULED_HOUR }).toJSDate(),
      completedAt: today
        .plus({ hours: COMPLETED_HOUR, minutes: COMPLETED_MINUTE })
        .toJSDate(),
      filterCleaned: true,
      notes: SCENARIO_NOTE,
    };
    const existing = await prisma.job.findFirst({
      where: { customerId: customer.id, notes: SCENARIO_NOTE },
      select: { id: true },
    });
    const job = existing
      ? await prisma.job.update({ where: { id: existing.id }, data, select: { id: true } })
      : await prisma.job.create({ data, select: { id: true } });

    return { completedJobId: job.id, contractedTierName: CONTRACTED_TIER_NAME };
  } finally {
    await prisma.$disconnect();
  }
}
