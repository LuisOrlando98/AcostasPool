import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { getStripeClient, isStripeConfigured } from "@/lib/stripe/client";

export async function cancelMembership(
  membershipId: string,
  mode: "immediate" | "period_end"
) {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
  });
  if (!membership) {
    throw new Error("Membership not found");
  }

  const stripe = getStripeClient();
  if (mode === "immediate") {
    await stripe.subscriptions.cancel(membership.stripeSubscriptionId);
    await prisma.membership.update({
      where: { id: membershipId },
      data: { status: "CANCELED", canceledAt: new Date(), cancelAtPeriodEnd: false },
    });
    return;
  }

  await stripe.subscriptions.update(membership.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });
  await prisma.membership.update({
    where: { id: membershipId },
    data: { cancelAtPeriodEnd: true },
  });
}

/** La suscripción ya no existe o ya está cancelada en Stripe: nada que parar. */
async function subscriptionAlreadyStopped(
  stripe: Stripe,
  subscriptionId: string,
  cancelError: unknown
) {
  const code = (cancelError as { code?: string } | null)?.code;
  if (code === "resource_missing") {
    return true;
  }
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    return subscription.status === "canceled";
  } catch (retrieveError) {
    return (retrieveError as { code?: string } | null)?.code === "resource_missing";
  }
}

export type CancelCustomerMembershipsResult =
  | { ok: true; canceled: number }
  | { ok: false };

/**
 * Cancela en Stripe todas las membresías no canceladas del cliente, como paso
 * previo a su eliminación definitiva. Si alguna cancelación falla y la
 * suscripción sigue viva en Stripe devuelve `{ ok: false }` y el borrado debe
 * abortarse: nunca hay que dejar un cobro automático activo sin registro
 * local. Las membresías ya canceladas (aquí o en Stripe) no cuentan como
 * fallo.
 */
export async function cancelAllCustomerMembershipsForDeletion(
  customerId: string
): Promise<CancelCustomerMembershipsResult> {
  const memberships = await prisma.membership.findMany({
    where: { customerId, status: { not: "CANCELED" } },
    select: { id: true, stripeSubscriptionId: true },
  });
  if (memberships.length === 0) {
    return { ok: true, canceled: 0 };
  }
  if (!isStripeConfigured()) {
    console.error(
      "Customer delete blocked: Stripe is not configured but customer",
      customerId,
      "has non-canceled memberships"
    );
    return { ok: false };
  }

  const stripe = getStripeClient();
  let canceled = 0;
  for (const membership of memberships) {
    try {
      await stripe.subscriptions.cancel(membership.stripeSubscriptionId);
    } catch (error) {
      const stopped = await subscriptionAlreadyStopped(
        stripe,
        membership.stripeSubscriptionId,
        error
      );
      if (!stopped) {
        console.error(
          "Stripe cancellation failed for membership",
          membership.id,
          error
        );
        return { ok: false };
      }
    }
    await prisma.membership.update({
      where: { id: membership.id },
      data: { status: "CANCELED", canceledAt: new Date(), cancelAtPeriodEnd: false },
    });
    canceled += 1;
  }
  return { ok: true, canceled };
}
