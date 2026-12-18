import type { JobStatus, Prisma } from "@prisma/client";
import { resolveRescheduledStatus } from "@/lib/jobs/reschedule-status";
import { resolveSortOrderForEdit } from "@/lib/jobs/route-order";
import { applyBusinessTime, parseBusinessDateInput } from "@/lib/timezone";

/**
 * Cambio puntual del día: mover trabajos concretos a otro técnico y/o a otra
 * fecha SOLO para esa visita. El plan recurrente y las demás semanas no se
 * tocan; el trabajo queda marcado con `oneOffChangeAt`.
 */

export type DayChangeRequest = {
  /** undefined: conservar el técnico de cada trabajo. */
  readonly technicianId?: string;
  /** yyyy-MM-dd (zona de negocio); undefined: conservar la fecha. */
  readonly targetDate?: string;
};

export type DayChangeJobState = {
  readonly scheduledDate: Date;
  readonly technicianId: string | null;
  readonly status: JobStatus;
};

/** Un trabajo completado no se mueve. */
export function isDayChangeAllowed(status: JobStatus): boolean {
  return status !== "COMPLETED";
}

/**
 * Fecha resultante: el día destino conservando la hora nominal del trabajo
 * (la hora guardada ordena la ruta). null si `targetDate` no es válida.
 */
export function resolveDayChangeDate(scheduledDate: Date, targetDate: string): Date | null {
  const targetDay = parseBusinessDateInput(targetDate);
  if (!targetDay) {
    return null;
  }
  return applyBusinessTime(targetDay, scheduledDate);
}

/** True si el cambio pedido altera de verdad el trabajo. */
export function isDayChangeEffective(
  job: DayChangeJobState,
  nextScheduledDate: Date,
  request: DayChangeRequest
): boolean {
  const technicianChanges =
    request.technicianId !== undefined && request.technicianId !== job.technicianId;
  return technicianChanges || nextScheduledDate.getTime() !== job.scheduledDate.getTime();
}

export function buildDayChangeData(input: {
  job: DayChangeJobState;
  nextScheduledDate: Date;
  request: DayChangeRequest;
  endOfToday: Date;
  now: Date;
}): Prisma.JobUpdateInput {
  const { job, nextScheduledDate, request, endOfToday, now } = input;
  const dateChanged = nextScheduledDate.getTime() !== job.scheduledDate.getTime();
  return {
    scheduledDate: nextScheduledDate,
    sortOrder: resolveSortOrderForEdit({
      requested: undefined,
      previousDate: job.scheduledDate,
      nextDate: dateChanged ? nextScheduledDate : null,
    }),
    technician:
      request.technicianId !== undefined
        ? { connect: { id: request.technicianId } }
        : undefined,
    status: resolveRescheduledStatus({
      currentStatus: job.status,
      currentScheduledDate: job.scheduledDate,
      nextScheduledDate,
      endOfToday,
    }),
    oneOffChangeAt: now,
  };
}
