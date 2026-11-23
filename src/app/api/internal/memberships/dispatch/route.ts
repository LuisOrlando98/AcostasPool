import { NextResponse } from "next/server";
import { dispatchMembershipSetups } from "@/lib/payments/membership-setup";

function hasValidCronSecret(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return false;
  }
  const received = request.headers.get("x-cron-secret")?.trim();
  return received === expected;
}

/**
 * Lo llama el worker cada hora: envía los correos de alta programados cuya
 * fecha ya llegó y los recordatorios a quien aún no guardó la tarjeta.
 */
export async function POST(request: Request) {
  if (!hasValidCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const summary = await dispatchMembershipSetups();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[internal membership dispatch]", error);
    return NextResponse.json({ error: "Dispatch failed" }, { status: 500 });
  }
}
