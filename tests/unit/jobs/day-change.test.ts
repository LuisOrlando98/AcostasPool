import { afterAll, describe, expect, it, vi } from "vitest";

// El módulo de zona horaria lee el entorno en tiempo de import.
vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_BUSINESS_TIMEZONE", "America/New_York");
});

import {
  buildDayChangeData,
  isDayChangeAllowed,
  isDayChangeEffective,
  resolveDayChangeDate,
} from "@/lib/jobs/day-change";

afterAll(() => {
  vi.unstubAllEnvs();
});

/** Miércoles 16 de diciembre de 2026, 09:00 EST. */
const SCHEDULED = new Date("2026-12-16T14:00:00.000Z");
const NOW = new Date("2026-12-16T12:00:00.000Z");
const END_OF_TODAY = new Date("2026-12-17T04:59:59.999Z");
const JOB = { scheduledDate: SCHEDULED, technicianId: "tech_a", status: "PENDING" } as const;

describe("resolveDayChangeDate", () => {
  it("moves to the target day keeping the nominal time", () => {
    expect(resolveDayChangeDate(SCHEDULED, "2026-12-17")?.toISOString()).toBe(
      "2026-12-17T14:00:00.000Z"
    );
  });

  it("rejects an invalid date", () => {
    expect(resolveDayChangeDate(SCHEDULED, "2026-13-40")).toBeNull();
    expect(resolveDayChangeDate(SCHEDULED, "tomorrow")).toBeNull();
  });
});

describe("isDayChangeAllowed", () => {
  it("never moves a completed job", () => {
    expect(isDayChangeAllowed("COMPLETED")).toBe(false);
    expect(isDayChangeAllowed("PENDING")).toBe(true);
    expect(isDayChangeAllowed("SCHEDULED")).toBe(true);
  });
});

describe("isDayChangeEffective", () => {
  it("is false when nothing would change", () => {
    expect(isDayChangeEffective(JOB, SCHEDULED, { technicianId: "tech_a" })).toBe(false);
    expect(isDayChangeEffective(JOB, SCHEDULED, {})).toBe(false);
  });

  it("is true for another technician or another date", () => {
    expect(isDayChangeEffective(JOB, SCHEDULED, { technicianId: "tech_b" })).toBe(true);
    expect(
      isDayChangeEffective(JOB, new Date("2026-12-17T14:00:00.000Z"), {})
    ).toBe(true);
  });
});

describe("buildDayChangeData", () => {
  it("reassigns for the same day without touching order or status, and marks the one-off", () => {
    const data = buildDayChangeData({
      job: JOB,
      nextScheduledDate: SCHEDULED,
      request: { technicianId: "tech_b" },
      endOfToday: END_OF_TODAY,
      now: NOW,
    });
    expect(data).toEqual({
      scheduledDate: SCHEDULED,
      sortOrder: undefined,
      technician: { connect: { id: "tech_b" } },
      status: "PENDING",
      oneOffChangeAt: NOW,
    });
  });

  it("moving to a future day reschedules and keeps the technician", () => {
    const next = new Date("2026-12-17T14:00:00.000Z");
    const data = buildDayChangeData({
      job: JOB,
      nextScheduledDate: next,
      request: { targetDate: "2026-12-17" },
      endOfToday: END_OF_TODAY,
      now: NOW,
    });
    expect(data.scheduledDate).toBe(next);
    expect(data.technician).toBeUndefined();
    expect(data.status).toBe("SCHEDULED");
    expect(data.sortOrder).toBe(9 * 60);
    expect(data.oneOffChangeAt).toBe(NOW);
  });
});
