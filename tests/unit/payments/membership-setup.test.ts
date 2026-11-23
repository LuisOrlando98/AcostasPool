import { describe, expect, it } from "vitest";
import {
  MAX_REMINDERS,
  REMINDER_DELAYS_DAYS,
  membershipSetupPayPath,
  resolveTrialEnd,
} from "@/lib/payments/membership-setup";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe("resolveTrialEnd", () => {
  const now = new Date("2026-11-23T15:00:00.000Z");

  it("schedules the first charge when the date is in the future", () => {
    const firstChargeOn = new Date(now.getTime() + 10 * MS_PER_DAY);
    expect(resolveTrialEnd(firstChargeOn, now)).toEqual(firstChargeOn);
  });

  it("charges immediately when the date already passed", () => {
    expect(resolveTrialEnd(new Date(now.getTime() - MS_PER_DAY), now)).toBeNull();
  });

  it("charges immediately when the date is too close for Stripe to accept a trial", () => {
    expect(resolveTrialEnd(new Date(now.getTime() + 60_000), now)).toBeNull();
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
