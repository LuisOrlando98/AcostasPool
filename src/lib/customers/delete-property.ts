import type { JobStatus, Prisma, PrismaClient } from "@prisma/client";
import { toStorageKey } from "@/lib/storage/asset-keys";

/** Solo se necesita `$transaction`: facilita inyectar un doble en los tests. */
export type DeletePropertyDb = Pick<PrismaClient, "$transaction">;

/** Trabajos en curso ahora mismo: un técnico está en camino o trabajando. */
export const IN_PROGRESS_JOB_STATUSES = ["ON_THE_WAY", "IN_PROGRESS"] as const satisfies readonly JobStatus[];
/** Membresías que siguen cobrando en Stripe. */
export const LIVE_MEMBERSHIP_STATUSES = ["ACTIVE", "PAST_DUE", "INCOMPLETE"] as const;

export type PropertyDeletionBlocker = "membership" | "jobInProgress";

/** Lo que desaparece al eliminar una propiedad; se muestra antes de confirmar. */
export type PropertyDeletionImpact = {
  jobs: number;
  completedJobs: number;
  jobPhotos: number;
  plans: number;
  /** Motivo por el que no se puede eliminar todavía, o null si se puede. */
  blocker: PropertyDeletionBlocker | null;
};

export type DeletePropertyOutcome = {
  propertyId: string;
  customerId: string;
  address: string;
  removedJobs: number;
  removedPlans: number;
  removedPhotos: number;
  /** Archivos de fotos a borrar del almacenamiento DESPUÉS del commit. */
  files: { prefixes: string[]; keys: string[] };
};

/**
 * La propiedad no se puede eliminar todavía:
 * - `membership`: tiene cobro automático activo en Stripe. Borrarla dejaría la
 *   suscripción cobrando cada mes sin propiedad; hay que cancelarla antes.
 * - `jobInProgress`: un técnico está en camino o trabajando en ella.
 */
export class PropertyDeletionBlockedError extends Error {
  readonly blocker: PropertyDeletionBlocker;

  constructor(blocker: PropertyDeletionBlocker) {
    super(`Property deletion blocked: ${blocker}`);
    this.name = "PropertyDeletionBlockedError";
    this.blocker = blocker;
  }
}

/** Tras borrar quedaron filas de la propiedad: se deshace toda la transacción. */
export class PropertyDeletionIncompleteError extends Error {
  readonly leftovers: Record<string, number>;

  constructor(leftovers: Record<string, number>) {
    super(`Property deletion left orphan rows: ${JSON.stringify(leftovers)}`);
    this.name = "PropertyDeletionIncompleteError";
    this.leftovers = leftovers;
  }
}

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PHOTO_KEY_ROOT = "uploads/";
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;

type Tx = Prisma.TransactionClient;

/** Regla única de bloqueo, compartida por el aviso de la ficha y el borrado. */
export function resolvePropertyDeletionBlocker(input: {
  liveMemberships: number;
  jobsInProgress: number;
}): PropertyDeletionBlocker | null {
  if (input.liveMemberships > 0) {
    return "membership";
  }
  if (input.jobsInProgress > 0) {
    return "jobInProgress";
  }
  return null;
}

/** Clave borrable de una foto: solo archivos bajo `uploads/`. */
function toPhotoStorageKey(url: string) {
  const key = toStorageKey(url);
  return key && key.startsWith(PHOTO_KEY_ROOT) ? key : null;
}

async function assertNothingLeftBehind(tx: Tx, propertyId: string) {
  const where = { where: { propertyId } };
  const [jobs, plans, setups, properties] = await Promise.all([
    tx.job.count(where),
    tx.servicePlan.count(where),
    tx.membershipSetup.count(where),
    tx.property.count({ where: { id: propertyId } }),
  ]);
  const leftovers = Object.fromEntries(
    Object.entries({ jobs, plans, setups, properties }).filter(([, count]) => count > 0)
  );
  if (Object.keys(leftovers).length > 0) {
    throw new PropertyDeletionIncompleteError(leftovers);
  }
}

/**
 * Elimina una propiedad con todo lo que cuelga de ella, en una transacción
 * (todo o nada):
 *
 * - Job y ServicePlan son `Restrict` hacia Property, así que se borran antes y
 *   de forma explícita. Con los Job caen JobPhoto y TechDigestItem; las
 *   facturas y correos ligados a esos trabajos se conservan (`jobId` a null):
 *   la factura es del cliente, no de la propiedad.
 * - Al borrar la Property caen sus MembershipSetup pendientes; contratos y
 *   membresías ya canceladas se conservan con `propertyId` a null.
 * - No se borra si hay una membresía cobrando o un trabajo en curso
 *   (`PropertyDeletionBlockedError`): nada se toca.
 * - Verificación final: si queda una fila de la propiedad, se deshace todo.
 *
 * No toca el almacenamiento: devuelve los archivos de fotos para que el
 * llamante los borre tras el commit. Devuelve null si la propiedad no existe o
 * es de otro cliente.
 */
export async function deletePropertyWithRelations(
  db: DeletePropertyDb,
  propertyId: string,
  customerId: string
): Promise<DeletePropertyOutcome | null> {
  return db.$transaction(async (tx) => {
    const property = await tx.property.findUnique({
      where: { id: propertyId },
      select: { id: true, customerId: true, address: true },
    });
    if (!property || property.customerId !== customerId) {
      return null;
    }

    const [liveMemberships, jobsInProgress] = await Promise.all([
      tx.membership.count({
        where: { propertyId, status: { in: [...LIVE_MEMBERSHIP_STATUSES] } },
      }),
      tx.job.count({
        where: { propertyId, status: { in: [...IN_PROGRESS_JOB_STATUSES] } },
      }),
    ]);
    const blocker = resolvePropertyDeletionBlocker({ liveMemberships, jobsInProgress });
    if (blocker) {
      throw new PropertyDeletionBlockedError(blocker);
    }

    const [jobs, photos] = await Promise.all([
      tx.job.findMany({ where: { propertyId }, select: { id: true } }),
      tx.jobPhoto.findMany({ where: { job: { propertyId } }, select: { url: true } }),
    ]);
    const keys = new Set<string>();
    for (const photo of photos) {
      const key = toPhotoStorageKey(photo.url);
      if (key) {
        keys.add(key);
      }
    }
    const prefixes = jobs
      .filter((job) => SAFE_ID_PATTERN.test(job.id))
      .map((job) => `uploads/jobs/${job.id}/`);

    const removedJobs = await tx.job.deleteMany({ where: { propertyId } });
    const removedPlans = await tx.servicePlan.deleteMany({ where: { propertyId } });
    await tx.property.delete({ where: { id: propertyId } });

    await assertNothingLeftBehind(tx, propertyId);

    return {
      propertyId,
      customerId,
      address: property.address,
      removedJobs: removedJobs.count,
      removedPlans: removedPlans.count,
      removedPhotos: photos.length,
      files: { prefixes, keys: [...keys] },
    };
  }, TRANSACTION_OPTIONS);
}
