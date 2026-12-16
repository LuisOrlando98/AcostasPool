import { NextResponse } from "next/server";
import type { ServiceContract } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCompanySignatureUrl } from "@/lib/site-settings";
import {
  buildSnapshotFields,
  customerLocale,
  loadCustomerForContract,
  pickReusableClientSignature,
  renderAndStoreContractPdf,
  startOfCurrentPeriodMonth,
} from "@/lib/contracts/service";
import { revalidateAttentionPaths } from "@/lib/reports/revalidate";

function hasValidCronSecret(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return false;
  }
  const received = request.headers.get("x-cron-secret")?.trim();
  return received === expected;
}

export async function POST(request: Request) {
  if (!hasValidCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const currentPeriod = startOfCurrentPeriodMonth();

  const allContracts = await prisma.serviceContract.findMany({
    orderBy: [{ customerId: "asc" }, { periodMonth: "desc" }],
  });

  const latestByCustomer = new Map<string, ServiceContract>();
  const contractsByCustomer = new Map<string, ServiceContract[]>();
  for (const contract of allContracts) {
    if (!latestByCustomer.has(contract.customerId)) {
      latestByCustomer.set(contract.customerId, contract);
    }
    const list = contractsByCustomer.get(contract.customerId) ?? [];
    list.push(contract);
    contractsByCustomer.set(contract.customerId, list);
  }

  let regeneratedCount = 0;
  let skippedCount = 0;

  for (const [customerId, latest] of latestByCustomer) {
    // El cliente firma una sola vez: vale su firma mas reciente aunque el
    // ultimo contrato sea un borrador o uno enviado que quedo sin firmar.
    const signature = pickReusableClientSignature(
      contractsByCustomer.get(customerId) ?? []
    );
    if (!signature || latest.periodMonth.getTime() >= currentPeriod.getTime()) {
      skippedCount += 1;
      continue;
    }

    const customer = await loadCustomerForContract(customerId);
    if (!customer) {
      skippedCount += 1;
      continue;
    }

    const snapshot = buildSnapshotFields(customer);
    const locale = customerLocale(customer.idiomaPreferencia);
    const companySignatureUrl = await getCompanySignatureUrl();

    const created = await prisma.serviceContract.create({
      data: {
        customerId,
        locale,
        status: "SIGNED",
        periodMonth: currentPeriod,
        companySignatureUrl,
        ...signature,
        ...snapshot,
      },
    });

    await renderAndStoreContractPdf(created);
    regeneratedCount += 1;
  }

  if (regeneratedCount > 0) {
    revalidateAttentionPaths();
  }

  return NextResponse.json({
    ok: true,
    regeneratedCount,
    skippedCount,
    period: currentPeriod.toISOString(),
  });
}
