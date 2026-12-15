import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_PAYMENT_DEADLINE_DAYS,
  MIN_NEXT_CHARGE_LEAD_MS,
  isMembershipPaymentOverdue,
  membershipPaymentDeadline,
  resolveNextAutoChargeDate,
} from "@/lib/payments/billing-schedule";

// 9:00 en America/New_York = 14:00 UTC en invierno (EST) y 13:00 UTC en verano (EDT).
const at = (iso: string) => new Date(iso);

describe("resolveNextAutoChargeDate", () => {
  it("respeta la fecha elegida cuando está a más de 2 días", () => {
    const chosen = at("2027-01-01T14:00:00.000Z");
    expect(resolveNextAutoChargeDate(chosen, at("2026-12-05T20:00:00.000Z"))).toEqual(chosen);
  });

  it("pasa al mes siguiente si la fecha elegida ya pasó (el cliente pagó tarde)", () => {
    const next = resolveNextAutoChargeDate(at("2027-01-01T14:00:00.000Z"), at("2027-01-03T15:00:00.000Z"));
    expect(next.toISOString()).toBe("2027-02-01T14:00:00.000Z");
  });

  it("pasa al mes siguiente si faltan menos de 2 días: Stripe no aceptaría la fecha", () => {
    const next = resolveNextAutoChargeDate(at("2027-01-01T14:00:00.000Z"), at("2026-12-31T10:00:00.000Z"));
    expect(next.toISOString()).toBe("2027-02-01T14:00:00.000Z");
  });

  it("el resultado siempre deja el margen mínimo que exige Stripe", () => {
    const now = at("2027-06-10T12:00:00.000Z");
    const next = resolveNextAutoChargeDate(at("2026-01-15T14:00:00.000Z"), now);
    expect(next.getTime() - now.getTime()).toBeGreaterThanOrEqual(MIN_NEXT_CHARGE_LEAD_MS);
    expect(next.toISOString()).toBe("2027-06-15T13:00:00.000Z");
  });

  it("conserva el día 31 aunque pase por meses más cortos", () => {
    const chosen = at("2027-01-31T14:00:00.000Z");
    expect(resolveNextAutoChargeDate(chosen, at("2027-02-01T12:00:00.000Z")).toISOString()).toBe(
      "2027-02-28T14:00:00.000Z"
    );
    expect(resolveNextAutoChargeDate(chosen, at("2027-03-01T12:00:00.000Z")).toISOString()).toBe(
      "2027-03-31T13:00:00.000Z"
    );
  });

  it("mantiene las 9:00 del negocio al cruzar el cambio de hora", () => {
    const next = resolveNextAutoChargeDate(at("2027-03-01T14:00:00.000Z"), at("2027-03-20T12:00:00.000Z"));
    expect(next.toISOString()).toBe("2027-04-01T13:00:00.000Z");
  });
});

describe("plazo de pago", () => {
  const delivered = at("2026-12-05T20:00:00.000Z");

  it("son 7 días desde la entrega del enlace", () => {
    expect(MEMBERSHIP_PAYMENT_DEADLINE_DAYS).toBe(7);
    expect(membershipPaymentDeadline(delivered).toISOString()).toBe("2026-12-12T20:00:00.000Z");
  });

  it("no está vencido dentro del plazo ni justo en el límite", () => {
    expect(isMembershipPaymentOverdue(delivered, at("2026-12-10T00:00:00.000Z"))).toBe(false);
    expect(isMembershipPaymentOverdue(delivered, at("2026-12-12T20:00:00.000Z"))).toBe(false);
  });

  it("está vencido al pasar el plazo", () => {
    expect(isMembershipPaymentOverdue(delivered, at("2026-12-12T20:00:01.000Z"))).toBe(true);
  });
});
