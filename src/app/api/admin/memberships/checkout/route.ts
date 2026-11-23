import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { createMembershipSetupCheckout } from "@/lib/payments/membership-setup";
import { getPublicAppUrl } from "@/lib/app-url";

/**
 * Cobro en persona: el empleado abre el checkout de Stripe en su dispositivo,
 * el cliente guarda la tarjeta y al terminar se vuelve a la ficha del cliente
 * (no al portal del cliente). El primer cobro queda programado en la fecha de
 * la configuración.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const setupId = url.searchParams.get("setupId");
  if (!setupId) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const setup = await prisma.membershipSetup.findUnique({
    where: { id: setupId },
    select: { id: true, customerId: true, propertyId: true, status: true },
  });
  if (!setup) {
    return NextResponse.json({ error: "Setup not found" }, { status: 404 });
  }
  const appUrl = getPublicAppUrl();
  const customerPage = `${appUrl}/admin/customers/${setup.customerId}`;

  const existingMembership = await prisma.membership.findFirst({
    where: { propertyId: setup.propertyId, status: { in: ["ACTIVE", "PAST_DUE"] } },
    select: { id: true },
  });
  if (existingMembership) {
    return NextResponse.redirect(`${customerPage}?feedback=membership-already-active`, { status: 303 });
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  try {
    const checkoutUrl = await createMembershipSetupCheckout(setup.id, {
      via: "IN_PERSON_ADMIN",
      authorizedByUserId: session.sub,
      authorizedIp: forwardedFor ? forwardedFor.split(",")[0].trim() : null,
      authorizedUserAgent: request.headers.get("user-agent"),
      successUrl: `${customerPage}?feedback=membership-card-saved`,
      cancelUrl: `${customerPage}?feedback=membership-checkout-cancelled`,
    });
    return NextResponse.redirect(checkoutUrl, { status: 303 });
  } catch (error) {
    console.error("[admin membership checkout]", error);
    return NextResponse.redirect(`${customerPage}?feedback=membership-checkout-failed`, { status: 303 });
  }
}
