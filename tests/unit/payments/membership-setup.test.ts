import { describe, expect, it } from "vitest";
import {
  MAX_REMINDERS,
  REMINDER_DELAYS_DAYS,
  membershipSetupPayPath,
  membershipSetupDeliveredAt,
  membershipSetupTimeline,
} from "@/lib/payments/membership-setup";

describe("membershipSetupDeliveredAt", () => {
  const createdAt = new Date("2026-12-01T15:00:00.000Z");
  const sentAt = new Date("2026-12-03T15:00:00.000Z");

  it("cuenta el plazo desde que se envió el correo", () => {
    expect(
      membershipSetupDeliveredAt({ delivery: "EMAIL", sentAt, scheduledSendAt: null, createdAt })
    ).toEqual(sentAt);
  });

  it("en persona cuenta desde que se creó", () => {
    expect(
      membershipSetupDeliveredAt({ delivery: "IN_PERSON", sentAt: null, scheduledSendAt: null, createdAt })
    ).toEqual(createdAt);
  });

  it("un correo programado que aún no salió no tiene plazo", () => {
    expect(
      membershipSetupDeliveredAt({
        delivery: "EMAIL",
        sentAt: null,
        scheduledSendAt: new Date("2026-12-20T14:00:00.000Z"),
        createdAt,
      })
    ).toBeNull();
  });
});

describe("membershipSetupTimeline", () => {
  const base = {
    delivery: "EMAIL" as const,
    sentAt: new Date("2026-12-05T20:00:00.000Z"),
    scheduledSendAt: null,
    createdAt: new Date("2026-12-05T20:00:00.000Z"),
    firstChargeOn: new Date("2027-01-01T14:00:00.000Z"),
  };

  it("dentro del plazo: 7 días para pagar y siguiente cobro en la fecha elegida", () => {
    const timeline = membershipSetupTimeline(base, new Date("2026-12-08T12:00:00.000Z"));
    expect(timeline.paymentDeadline?.toISOString()).toBe("2026-12-12T20:00:00.000Z");
    expect(timeline.overdue).toBe(false);
    expect(timeline.nextChargeOn).toEqual(base.firstChargeOn);
  });

  it("pasados los 7 días queda vencido", () => {
    expect(membershipSetupTimeline(base, new Date("2026-12-14T12:00:00.000Z")).overdue).toBe(true);
  });

  it("si paga después de la fecha elegida, el siguiente cobro pasa al mes siguiente", () => {
    const timeline = membershipSetupTimeline(base, new Date("2027-01-02T12:00:00.000Z"));
    expect(timeline.nextChargeOn.toISOString()).toBe("2027-02-01T14:00:00.000Z");
  });

  it("un correo programado sin enviar no tiene plazo ni vence", () => {
    const timeline = membershipSetupTimeline(
      { ...base, sentAt: null, scheduledSendAt: new Date("2026-12-20T14:00:00.000Z") },
      new Date("2026-12-19T12:00:00.000Z")
    );
    expect(timeline.paymentDeadline).toBeNull();
    expect(timeline.overdue).toBe(false);
  });
});

describe("membership setup constants", () => {
  it("builds the public pay path from the token", () => {
    expect(membershipSetupPayPath("abc123")).toBe("/pay/membership/abc123");
  });

  it("sends at most one reminder per configured delay", () => {
    expect(MAX_REMINDERS).toBe(REMINDER_DELAYS_DAYS.length);
  });
});
