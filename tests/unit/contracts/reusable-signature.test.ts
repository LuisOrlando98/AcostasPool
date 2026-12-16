import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_BUSINESS_TIMEZONE", "America/New_York");
});

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T,>(fn: T) => fn,
}));

import { pickReusableClientSignature } from "@/lib/contracts/service";

const contract = (overrides: Record<string, unknown>) => ({
  status: "SIGNED",
  clientSignatureUrl: "/uploads/sign.png",
  clientSignedAt: new Date("2026-08-10T15:00:00.000Z"),
  clientSignedVia: "PORTAL",
  clientSignedByUserId: "user_1",
  clientSignedIp: "10.0.0.1",
  clientSignedUserAgent: "agent",
  ...overrides,
});

describe("pickReusableClientSignature", () => {
  it("devuelve null si el cliente nunca ha firmado", () => {
    expect(pickReusableClientSignature([])).toBeNull();
    expect(
      pickReusableClientSignature([
        contract({ status: "DRAFT", clientSignatureUrl: null, clientSignedAt: null }),
        contract({ status: "SENT", clientSignatureUrl: null, clientSignedAt: null }),
      ])
    ).toBeNull();
  });

  it("ignora un contrato sin firmar aunque sea el mas reciente", () => {
    const result = pickReusableClientSignature([
      contract({ status: "SENT", clientSignatureUrl: null, clientSignedAt: null }),
      contract({ clientSignatureUrl: "/uploads/first.png" }),
    ]);

    expect(result?.clientSignatureUrl).toBe("/uploads/first.png");
    expect(result?.clientSignedVia).toBe("PORTAL");
    expect(result?.clientSignedIp).toBe("10.0.0.1");
  });

  it("entre varias firmas elige la mas reciente", () => {
    const result = pickReusableClientSignature([
      contract({ clientSignatureUrl: "/uploads/old.png" }),
      contract({
        clientSignatureUrl: "/uploads/new.png",
        clientSignedAt: new Date("2026-11-02T15:00:00.000Z"),
      }),
    ]);

    expect(result?.clientSignatureUrl).toBe("/uploads/new.png");
  });

  it("no cuenta un contrato marcado firmado pero sin imagen de firma", () => {
    expect(
      pickReusableClientSignature([contract({ clientSignatureUrl: null })])
    ).toBeNull();
  });
});
