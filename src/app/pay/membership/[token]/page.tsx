import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { getTranslations } from "@/i18n/server";
import { normalizeLocale } from "@/i18n/config";
import { formatInBusinessTimeZone } from "@/lib/timezone";
import {
  LIVE_SETUP_STATUSES,
  MEMBERSHIP_SETUP_TOKEN_TTL_DAYS,
  membershipSetupTimeline,
} from "@/lib/payments/membership-setup";
import { CARD_FEE_LABEL } from "@/lib/payments/fees";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AcostasPool",
  robots: { index: false, follow: false },
};

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const PENDING_CONTRACT_STATUSES = ["DRAFT", "SENT"];

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Página pública del enlace de alta (sin login): resumen del cobro mensual,
 * plazo de pago, aviso de que el primer mes se cobra al guardar la tarjeta,
 * fecha del siguiente cobro automático, aviso de contrato pendiente (no
 * bloquea) y botón al checkout seguro de Stripe. También muestra el resultado al volver.
 */
export default async function MembershipPayPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const resolvedSearchParams = await Promise.resolve(searchParams);
  const feedback = firstParam(resolvedSearchParams?.membership);

  const setup = await prisma.membershipSetup.findUnique({
    where: { token },
    include: {
      customer: {
        select: {
          id: true,
          nombre: true,
          idiomaPreferencia: true,
          serviceContracts: {
            orderBy: [{ periodMonth: "desc" }, { createdAt: "desc" }],
            take: 1,
            select: { id: true, status: true },
          },
        },
      },
      property: { select: { name: true, address: true } },
    },
  });

  const locale = normalizeLocale(setup?.customer.idiomaPreferencia ?? null);
  const t = await getTranslations(locale);
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" });

  const now = new Date();
  const isLive =
    Boolean(setup) &&
    setup!.tokenExpiresAt > now &&
    LIVE_SETUP_STATUSES.includes(setup!.status as (typeof LIVE_SETUP_STATUSES)[number]);
  const activeMembership = setup
    ? await prisma.membership.findFirst({
        where: { propertyId: setup.propertyId, status: { in: ["ACTIVE", "PAST_DUE"] } },
        select: { id: true },
      })
    : null;

  const timeline = setup ? membershipSetupTimeline(setup, now) : null;
  const nextChargeLabel = timeline
    ? formatInBusinessTimeZone(timeline.nextChargeOn, locale, { dateStyle: "long" })
    : "";
  const deadlineLabel = timeline?.paymentDeadline
    ? formatInBusinessTimeZone(timeline.paymentDeadline, locale, { dateStyle: "long" })
    : null;
  const pendingContract =
    setup?.customer.serviceContracts.find((contract) =>
      PENDING_CONTRACT_STATUSES.includes(contract.status)
    ) ?? null;
  const propertyLabel = setup?.property.name?.trim() || setup?.property.address || "";

  let body: React.ReactNode;
  if (!setup || (!isLive && setup.status !== "COMPLETED" && !activeMembership)) {
    body = (
      <>
        <h1 className="text-xl font-semibold text-slate-900">{t("pay.membership.invalid.title")}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {t("pay.membership.invalid.body", { days: String(MEMBERSHIP_SETUP_TOKEN_TTL_DAYS) })}
        </p>
      </>
    );
  } else if (feedback === "success" || setup.status === "COMPLETED" || activeMembership) {
    body = (
      <>
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-600">
          {t("pay.membership.success.kicker")}
        </p>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">{t("pay.membership.success.title")}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {t("pay.membership.success.bodyActive", {
            amount: currency.format(setup.totalAmountCents / 100),
          })}
        </p>
        {pendingContract ? (
          <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t("pay.membership.contractPending")}{" "}
            <Link href="/login?next=%2Fclient%2Fcontract" className="font-semibold underline">
              {t("pay.membership.contractPendingLink")}
            </Link>
          </p>
        ) : null}
        <Link
          href="/login?next=%2Fclient%2Finvoices"
          className="app-button-primary mt-5 inline-flex px-4 py-2 text-xs font-semibold"
        >
          {t("pay.membership.success.portal")}
        </Link>
      </>
    );
  } else {
    body = (
      <>
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">AcostasPool</p>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">
          {t("pay.membership.title", { name: setup.customer.nombre })}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{t("pay.membership.subtitle", { address: propertyLabel })}</p>

        {feedback === "cancelled" ? (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t("pay.membership.feedback.cancelled")}
          </div>
        ) : feedback === "error" ? (
          <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {t("pay.membership.feedback.error")}
          </div>
        ) : null}

        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>{t("pay.membership.service")}</span>
            <span>{currency.format(setup.baseAmountCents / 100)}</span>
          </div>
          {setup.extraAmountCents > 0 ? (
            <div className="mt-1.5 flex items-center justify-between text-sm text-slate-600">
              <span>{setup.extraLabel ?? t("pay.membership.extraDefault")}</span>
              <span>{currency.format(setup.extraAmountCents / 100)}</span>
            </div>
          ) : null}
          <div className="mt-1.5 flex items-center justify-between text-sm text-slate-600">
            <span>{t("pay.membership.fee", { percent: CARD_FEE_LABEL })}</span>
            <span>{currency.format(setup.feeAmountCents / 100)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
            <span>{t("pay.membership.total")}</span>
            <span>
              {currency.format(setup.totalAmountCents / 100)}/{t("pay.membership.perMonth")}
            </span>
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {t("pay.membership.dueToday", {
              amount: currency.format(setup.totalAmountCents / 100),
            })}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {t("pay.membership.nextCharge", {
              amount: currency.format(setup.totalAmountCents / 100),
              date: nextChargeLabel,
            })}
          </p>
        </div>

        {deadlineLabel ? (
          <div
            className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
              timeline?.overdue
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            {t(timeline?.overdue ? "pay.membership.overdue" : "pay.membership.deadline", {
              date: deadlineLabel,
            })}
          </div>
        ) : null}

        {pendingContract ? (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t("pay.membership.contractPending")}{" "}
            <Link href="/login?next=%2Fclient%2Fcontract" className="font-semibold underline">
              {t("pay.membership.contractPendingLink")}
            </Link>
          </div>
        ) : null}

        <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {t("pay.membership.consent")}
        </div>

        <a
          href={`/api/pay/membership/${token}`}
          className="app-button-primary mt-5 inline-flex w-full items-center justify-center px-5 py-3 text-sm font-semibold sm:w-auto"
        >
          {t("pay.membership.continue")}
        </a>
        <p className="mt-3 text-xs text-slate-500">{t("pay.membership.secureNote")}</p>
      </>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:py-16">
      <div className="mx-auto w-full max-w-lg">
        <section className="app-card rounded-3xl border border-slate-200 bg-white p-6 shadow-contrast sm:p-8">
          {body}
        </section>
        <p className="mt-6 text-center text-xs text-slate-400">{t("pay.membership.footer")}</p>
      </div>
    </main>
  );
}
