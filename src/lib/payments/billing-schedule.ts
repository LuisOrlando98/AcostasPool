import { DateTime } from "luxon";
import { BUSINESS_TIMEZONE } from "@/lib/timezone";

/**
 * Calendario de cobro de una membresía (matemática pura, sin Stripe ni BD).
 *
 * Regla del negocio: el cliente paga el PRIMER MES COMPLETO en el momento en
 * que guarda la tarjeta (tiene `MEMBERSHIP_PAYMENT_DEADLINE_DAYS` días para
 * hacerlo) y el SIGUIENTE cobro sale automático en la fecha que eligió el
 * equipo; después, cada mes ese mismo día. Nunca hay un periodo sin cobrar.
 */

/** Días que tiene el cliente para pagar desde que se le entrega el enlace. */
export const MEMBERSHIP_PAYMENT_DEADLINE_DAYS = 7;

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
/**
 * Stripe Checkout exige que `trial_end` esté al menos 2 días en el futuro. Se
 * deja 1 hora de margen por el tiempo que tarda el cliente en completar el pago.
 */
export const MIN_NEXT_CHARGE_LEAD_MS = 49 * MS_PER_HOUR;
/** Tope de seguridad del bucle: una fecha muy antigua nunca debe colgarlo. */
const MAX_MONTH_ROLLS = 600;

/**
 * Fecha del siguiente cobro automático a partir de la fecha elegida.
 *
 * Si la fecha elegida ya pasó o está demasiado cerca para que Stripe la acepte
 * (menos de ~2 días), se pasa al mismo día del mes siguiente, y así hasta que
 * quede en el futuro: el cliente acaba de pagar un mes completo, así que su
 * próximo cobro es el siguiente "día de pago". Conserva el día del mes elegido
 * (el 31 cae en el último día de los meses más cortos) y la hora, en la zona
 * horaria del negocio.
 */
export function resolveNextAutoChargeDate(chosenDate: Date, now: Date = new Date()): Date {
  const earliest = now.getTime() + MIN_NEXT_CHARGE_LEAD_MS;
  if (chosenDate.getTime() >= earliest) {
    return chosenDate;
  }
  const base = DateTime.fromJSDate(chosenDate).setZone(BUSINESS_TIMEZONE);
  for (let months = 1; months <= MAX_MONTH_ROLLS; months += 1) {
    // `plus({ months })` desde la fecha ORIGINAL conserva el día del mes (31 -> 30/28 y vuelve a 31).
    const candidate = base.plus({ months });
    if (candidate.toMillis() >= earliest) {
      return candidate.toUTC().toJSDate();
    }
  }
  return new Date(earliest);
}

/** Fecha límite de pago: 7 días desde que se entregó el enlace (o se creó la configuración). */
export function membershipPaymentDeadline(deliveredAt: Date): Date {
  return new Date(deliveredAt.getTime() + MEMBERSHIP_PAYMENT_DEADLINE_DAYS * MS_PER_DAY);
}

/** El cliente no pagó dentro del plazo. */
export function isMembershipPaymentOverdue(deliveredAt: Date, now: Date = new Date()): boolean {
  return now.getTime() > membershipPaymentDeadline(deliveredAt).getTime();
}
