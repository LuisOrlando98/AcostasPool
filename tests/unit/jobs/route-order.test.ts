import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_BUSINESS_TIMEZONE", "America/New_York");
});

import {
  compareRouteOrder,
  isAutomaticRouteReorderAllowed,
  resolveSortOrderForEdit,
  sortRouteDay,
} from "@/lib/jobs/route-order";

const NINE_AM = new Date("2026-12-14T14:00:00.000Z"); // 09:00 en Nueva York
const ELEVEN_AM = new Date("2026-12-14T16:00:00.000Z");

describe("orden de la ruta", () => {
  it("la posición guardada manda sobre la hora del trabajo", () => {
    const sorted = sortRouteDay([
      { id: "a", scheduledDate: NINE_AM, sortOrder: 620 },
      { id: "b", scheduledDate: ELEVEN_AM, sortOrder: 545 },
      { id: "c", scheduledDate: NINE_AM, sortOrder: 580 },
    ]);
    expect(sorted.map((job) => job.id)).toEqual(["b", "c", "a"]);
  });

  it("las paradas sin posición van al final, por hora", () => {
    const sorted = sortRouteDay([
      { id: "sin-2", scheduledDate: ELEVEN_AM, sortOrder: null },
      { id: "con", scheduledDate: ELEVEN_AM, sortOrder: 700 },
      { id: "sin-1", scheduledDate: NINE_AM },
    ]);
    expect(sorted.map((job) => job.id)).toEqual(["con", "sin-1", "sin-2"]);
  });

  it("el empate es estable: hora y después id", () => {
    const left = { id: "a", scheduledDate: NINE_AM.toISOString(), sortOrder: 540 };
    const right = { id: "b", scheduledDate: NINE_AM.toISOString(), sortOrder: 540 };
    expect(compareRouteOrder(left, right)).toBeLessThan(0);
    expect(compareRouteOrder(right, left)).toBeGreaterThan(0);
  });

  it("no modifica la lista original", () => {
    const original = [
      { id: "a", scheduledDate: NINE_AM, sortOrder: 2 },
      { id: "b", scheduledDate: NINE_AM, sortOrder: 1 },
    ];
    sortRouteDay(original);
    expect(original.map((job) => job.id)).toEqual(["a", "b"]);
  });
});

describe("posición al editar un trabajo", () => {
  it("no toca la posición si la fecha y la hora no cambian", () => {
    expect(
      resolveSortOrderForEdit({
        requested: undefined,
        previousDate: NINE_AM,
        nextDate: new Date(NINE_AM.getTime()),
      })
    ).toBeUndefined();
  });

  it("no toca la posición si no se envía fecha", () => {
    expect(
      resolveSortOrderForEdit({ requested: undefined, previousDate: NINE_AM, nextDate: null })
    ).toBeUndefined();
  });

  it("sigue a la nueva hora cuando el admin la cambia", () => {
    expect(
      resolveSortOrderForEdit({
        requested: undefined,
        previousDate: NINE_AM,
        nextDate: ELEVEN_AM,
      })
    ).toBe(660);
  });

  it("respeta una posición explícita, incluido null", () => {
    expect(
      resolveSortOrderForEdit({ requested: 615, previousDate: NINE_AM, nextDate: NINE_AM })
    ).toBe(615);
    expect(
      resolveSortOrderForEdit({ requested: null, previousDate: NINE_AM, nextDate: ELEVEN_AM })
    ).toBeNull();
  });
});

describe("reordenamiento automático", () => {
  it("está prohibido: solo el admin cambia el orden", () => {
    expect(isAutomaticRouteReorderAllowed()).toBe(false);
  });
});
