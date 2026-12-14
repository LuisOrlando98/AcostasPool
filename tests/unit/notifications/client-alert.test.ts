import { describe, expect, it } from "vitest";
import {
  APP_ENTER_GRACE_MS,
  isWithinEnterGrace,
  shouldAnnounceNewUnread,
} from "@/lib/notifications/client-alert";

describe("shouldAnnounceNewUnread", () => {
  it("nunca anuncia valores sembrados desde la caché", () => {
    expect(
      shouldAnnounceNewUnread({
        previous: 0,
        next: 5,
        source: "cache",
        hasServerValue: false,
      })
    ).toBe(false);
  });

  it("no anuncia la primera respuesta del servidor de un montaje", () => {
    expect(
      shouldAnnounceNewUnread({
        previous: 0,
        next: 3,
        source: "network",
        hasServerValue: false,
      })
    ).toBe(false);
  });

  it("anuncia solo cuando un valor de red supera la referencia", () => {
    expect(
      shouldAnnounceNewUnread({
        previous: 2,
        next: 3,
        source: "network",
        hasServerValue: true,
      })
    ).toBe(true);
    expect(
      shouldAnnounceNewUnread({
        previous: 3,
        next: 3,
        source: "network",
        hasServerValue: true,
      })
    ).toBe(false);
    expect(
      shouldAnnounceNewUnread({
        previous: 3,
        next: 1,
        source: "network",
        hasServerValue: true,
      })
    ).toBe(false);
  });
});

describe("isWithinEnterGrace", () => {
  const NOW = 1_700_000_000_000;

  it("está en gracia justo después de entrar (montaje o regreso)", () => {
    expect(isWithinEnterGrace(NOW, NOW)).toBe(true);
    expect(isWithinEnterGrace(NOW - APP_ENTER_GRACE_MS + 1, NOW)).toBe(true);
  });

  it("sale de gracia cuando la app lleva un rato a la vista", () => {
    expect(isWithinEnterGrace(NOW - APP_ENTER_GRACE_MS, NOW)).toBe(false);
    expect(isWithinEnterGrace(NOW - APP_ENTER_GRACE_MS * 10, NOW)).toBe(false);
  });
});
