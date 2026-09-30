import { describe, expect, it } from "vitest";
import {
  buildCustomerReportText,
  getCustomerMomentFormat,
  getCustomerReportItems,
  getCustomerServiceMoment,
} from "@/lib/jobs/customer-report";

const SCHEDULED = new Date("2026-09-29T13:00:00.000Z");
const COMPLETED = new Date("2026-09-29T16:31:00.000Z");

describe("getCustomerReportItems", () => {
  it("shows the three fixed points of a completed service", () => {
    const items = getCustomerReportItems({ status: "COMPLETED", filterCleaned: false });

    expect(items).toEqual(["poolCleaning", "chemicalBalance", "equipmentCheck"]);
  });

  it("adds the filter cleaning only when the technician marked it", () => {
    const items = getCustomerReportItems({ status: "COMPLETED", filterCleaned: true });

    expect(items).toEqual([
      "poolCleaning",
      "chemicalBalance",
      "equipmentCheck",
      "filterCleaning",
    ]);
  });

  it.each(["SCHEDULED", "PENDING", "ON_THE_WAY", "IN_PROGRESS"])(
    "shows nothing while the service is %s",
    (status) => {
      expect(getCustomerReportItems({ status, filterCleaned: true })).toEqual([]);
    }
  );
});

describe("getCustomerServiceMoment", () => {
  it("shows only the date of a service that is still scheduled", () => {
    const moment = getCustomerServiceMoment({
      status: "SCHEDULED",
      scheduledDate: SCHEDULED,
      completedAt: null,
    });

    expect(moment).toEqual({ date: SCHEDULED, showTime: false });
    expect(getCustomerMomentFormat(moment)).toEqual({ dateStyle: "short" });
  });

  it("shows the real completion time of a completed service", () => {
    const moment = getCustomerServiceMoment({
      status: "COMPLETED",
      scheduledDate: SCHEDULED,
      completedAt: COMPLETED,
    });

    expect(moment).toEqual({ date: COMPLETED, showTime: true });
    expect(getCustomerMomentFormat(moment)).toEqual({
      dateStyle: "short",
      timeStyle: "short",
    });
  });

  it("falls back to the date alone when a completed service has no completion time", () => {
    const moment = getCustomerServiceMoment({
      status: "COMPLETED",
      scheduledDate: SCHEDULED,
      completedAt: null,
    });

    expect(moment).toEqual({ date: SCHEDULED, showTime: false });
  });

  it("ignores a completion time left on a service that was reopened", () => {
    const moment = getCustomerServiceMoment({
      status: "PENDING",
      scheduledDate: SCHEDULED,
      completedAt: COMPLETED,
    });

    expect(moment.showTime).toBe(false);
  });
});

describe("buildCustomerReportText", () => {
  it("joins the points in one line, in the customer's language", () => {
    const items = getCustomerReportItems({ status: "COMPLETED", filterCleaned: true });

    expect(buildCustomerReportText(items, "ES")).toBe(
      "Limpieza de la piscina · Nivelación química del agua · Revisión y mantenimiento de equipos de la piscina · Limpieza del filtro"
    );
    expect(buildCustomerReportText(items, "EN")).toBe(
      "Pool cleaning · Water chemistry balancing · Pool equipment inspection and maintenance · Filter cleaning"
    );
  });

  it("is empty when there is nothing to report", () => {
    expect(buildCustomerReportText([], "ES")).toBe("");
  });
});
