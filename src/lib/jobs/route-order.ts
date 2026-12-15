import { getBusinessTimeParts } from "@/lib/timezone";

/**
 * Orden de una ruta: la organización que deja el admin es la que manda.
 *
 * `Job.sortOrder` guarda la posición de cada parada dentro de su día (en
 * minutos del día: la hora del trabajo o la hora de llegada que fijó el
 * asistente de rutas). Todas las pantallas (calendario del admin, calendario y
 * portada del técnico) ordenan el día con `compareRouteOrder`, de modo que
 * todos ven exactamente el mismo orden.
 *
 * Quién puede cambiar `sortOrder`:
 * - el admin al aplicar de forma explícita una propuesta del asistente;
 * - el admin al cambiar la fecha u hora de un trabajo (la posición sigue a la
 *   hora que él mismo puso).
 * Nada más lo toca: editar notas, estado, prioridad o técnico conserva la
 * posición, y no existe ningún proceso automático que reordene.
 */

const MINUTES_PER_HOUR = 60;

export type RouteOrderItem = {
  readonly id?: string;
  readonly scheduledDate: Date | string;
  readonly sortOrder?: number | null;
};

function toTimestamp(value: Date | string) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Comparador de paradas de un MISMO día: primero la posición guardada, después
 * la hora y, como desempate estable, el id. Las paradas sin posición van al
 * final.
 */
export function compareRouteOrder(left: RouteOrderItem, right: RouteOrderItem): number {
  const leftOrder = left.sortOrder ?? null;
  const rightOrder = right.sortOrder ?? null;
  if (leftOrder !== null && rightOrder !== null && leftOrder !== rightOrder) {
    return leftOrder - rightOrder;
  }
  if ((leftOrder === null) !== (rightOrder === null)) {
    return leftOrder === null ? 1 : -1;
  }
  const byTime = toTimestamp(left.scheduledDate) - toTimestamp(right.scheduledDate);
  if (byTime !== 0) {
    return byTime;
  }
  return (left.id ?? "").localeCompare(right.id ?? "");
}

/** Copia ordenada de las paradas de un mismo día. */
export function sortRouteDay<T extends RouteOrderItem>(items: readonly T[]): T[] {
  return [...items].sort(compareRouteOrder);
}

/** Posición por defecto de un trabajo: el minuto del día de su hora. */
export function minuteOfBusinessDay(date: Date): number {
  const parts = getBusinessTimeParts(date);
  return (parts?.hour ?? 0) * MINUTES_PER_HOUR + (parts?.minute ?? 0);
}

/**
 * Posición que debe guardarse al editar un trabajo:
 * - un número o `null` explícitos se respetan tal cual;
 * - si la fecha/hora cambia de verdad, la posición pasa a ser la de la nueva hora;
 * - si no cambia, devuelve `undefined`: la posición guardada NO se toca.
 */
export function resolveSortOrderForEdit(input: {
  requested: number | null | undefined;
  previousDate: Date | null;
  nextDate: Date | null;
}): number | null | undefined {
  if (typeof input.requested === "number" || input.requested === null) {
    return input.requested;
  }
  if (!input.nextDate) {
    return undefined;
  }
  if (input.previousDate && input.previousDate.getTime() === input.nextDate.getTime()) {
    return undefined;
  }
  return minuteOfBusinessDay(input.nextDate);
}

/**
 * ¿Puede un proceso automático reordenar rutas? No: el orden solo cambia
 * cuando el admin aplica de forma explícita una propuesta del asistente. La
 * revisión automática diaria queda apagada por esta regla, esté como esté su
 * preferencia guardada.
 */
export function isAutomaticRouteReorderAllowed(): boolean {
  return false;
}
