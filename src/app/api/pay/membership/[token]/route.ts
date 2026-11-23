import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  LIVE_SETUP_STATUSES,
  createMembershipSetupCheckout,
  membershipSetupPayPath,
} from "@/lib/payments/membership-setup";
import { resolveParams } from "@/lib/utils/params";
import { getPublicAppUrl } from "@/lib/app-url";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

/**
 * Enlace del correo de alta: sin login. Comprueba el token y manda al cliente al
 * checkout de Stripe; al volver, la página pública muestra el resultado.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const appUrl = getPublicAppUrl();

  const ip = getClientIp(request);
  const rate = await checkRateLimit({
    key: `pay-membership-token:ip:${ip}`,
    limit: 30,
    windowMs: 60 * 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const params = await resolveParams(context.params);
  const token = params?.token;
  if (!token) {
    return NextResponse.redirect(`${appUrl}/login`, { status: 303 });
  }
  const payPage = `${appUrl}${membershipSetupPayPath(token)}`;

  const setup = await prisma.membershipSetup.findUnique({
    where: { token },
    select: { id: true, status: true, tokenExpiresAt: true },
  });
  if (
    !setup ||
    setup.tokenExpiresAt < new Date() ||
    !LIVE_SETUP_STATUSES.includes(setup.status as (typeof LIVE_SETUP_STATUSES)[number])
  ) {
    return NextResponse.redirect(payPage, { status: 303 });
  }

  try {
    const url = await createMembershipSetupCheckout(setup.id, {
      via: "PORTAL",
      authorizedIp: ip,
      authorizedUserAgent: request.headers.get("user-agent"),
      successUrl: `${payPage}?membership=success`,
      cancelUrl: `${payPage}?membership=cancelled`,
    });
    return NextResponse.redirect(url, { status: 303 });
  } catch (error) {
    console.error("[pay membership token] checkout failed", error);
    return NextResponse.redirect(`${payPage}?membership=error`, { status: 303 });
  }
}
