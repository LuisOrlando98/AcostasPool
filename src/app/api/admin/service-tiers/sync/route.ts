import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { logAuditEvent } from "@/lib/audit/log";
import {
  countServiceTierMismatches,
  syncAllContractedServiceTiers,
} from "@/lib/customers/service-tier";

/**
 * Alinea el paquete de planes y trabajos con el contratado por cada cliente.
 *
 * `GET` solo cuenta lo que está desalineado, para enseñarlo antes de tocar
 * nada. `POST` lo corrige en una transacción y deja constancia en auditoría.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

async function requireAdmin() {
  const session = await getSession();
  return session?.role === "ADMIN" ? session : null;
}

function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
}

export async function GET() {
  if (!(await requireAdmin())) {
    return unauthorized();
  }
  const pending = await countServiceTierMismatches();
  return NextResponse.json({ pending }, { headers: NO_STORE });
}

export async function POST() {
  const session = await requireAdmin();
  if (!session) {
    return unauthorized();
  }

  try {
    const updated = await syncAllContractedServiceTiers();
    await logAuditEvent({
      userId: session.sub,
      action: "SERVICE_TIERS_SYNCED",
      entity: "ServiceTier",
      entityId: "all",
      metadata: updated,
    });
    return NextResponse.json({ updated }, { headers: NO_STORE });
  } catch (error) {
    console.error("Service tier sync failed", error);
    return NextResponse.json(
      { error: "Unable to sync service tiers" },
      { status: 500, headers: NO_STORE }
    );
  }
}
