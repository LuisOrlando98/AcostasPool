import Link from "next/link";
import AppShell from "@/components/layout/AppShell";
import AccountingSectionTabs from "@/components/accounting/AccountingSectionTabs";
import { requireRole } from "@/lib/auth/guards";
import {
  listStripeTransactions,
  type StripeTransactionRow,
} from "@/lib/payments/stripe-transactions";
import { getRequestLocale, getTranslations } from "@/i18n/server";
import { formatInBusinessTimeZone } from "@/lib/timezone";

export const dynamic = "force-dynamic";

/** Tono visual por estado del PaymentIntent en Stripe. */
const STATUS_TONES: Record<string, string> = {
  succeeded: "border-emerald-200 bg-emerald-50 text-emerald-700",
  processing: "border-sky-200 bg-sky-50 text-sky-700",
  requires_payment_method: "border-rose-200 bg-rose-50 text-rose-700",
  requires_action: "border-amber-200 bg-amber-50 text-amber-700",
  requires_confirmation: "border-amber-200 bg-amber-50 text-amber-700",
  requires_capture: "border-amber-200 bg-amber-50 text-amber-700",
  canceled: "border-slate-200 bg-slate-100 text-slate-600",
};
const DEFAULT_TONE = "border-slate-200 bg-slate-100 text-slate-600";
const REFUNDED_TONE = "border-indigo-200 bg-indigo-50 text-indigo-700";

function money(cents: number, currency: string, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

function StatusBadge({
  row,
  label,
  refundedLabel,
}: {
  row: StripeTransactionRow;
  label: string;
  refundedLabel: string;
}) {
  const tone = row.refunded ? REFUNDED_TONE : STATUS_TONES[row.status] ?? DEFAULT_TONE;
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tone}`}
    >
      {row.refunded ? refundedLabel : label}
    </span>
  );
}

type StripeTransactionsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function StripeTransactionsPage({
  searchParams,
}: StripeTransactionsPageProps) {
  await requireRole("ADMIN");
  const t = await getTranslations();
  const locale = await getRequestLocale();

  const resolvedSearchParams = await Promise.resolve(searchParams);
  const afterParam = resolvedSearchParams?.after;
  const after = Array.isArray(afterParam) ? afterParam[0] : afterParam;

  const page = await listStripeTransactions({ startingAfter: after }).catch(
    (error: unknown) => {
      console.error("[accounting] Stripe transactions fetch failed", error);
      return null;
    }
  );

  const statusLabel = (status: string) =>
    status in STATUS_TONES
      ? t(`admin.accounting.stripe.statuses.${status}`)
      : status;

  return (
    <AppShell
      title={t("admin.accounting.stripe.title")}
      subtitle={t("admin.accounting.stripe.subtitle")}
      role="ADMIN"
    >
      <div className="mb-4 flex justify-end">
        <AccountingSectionTabs />
      </div>

      {page === null ? (
        <div className="app-card p-6 text-sm text-rose-700 shadow-contrast">
          {t("admin.accounting.stripe.fetchFailed")}
        </div>
      ) : !page.configured ? (
        <div className="app-card p-6 text-sm text-slate-600 shadow-contrast">
          {t("admin.accounting.stripe.notConfigured")}
        </div>
      ) : (
        <section className="app-card overflow-hidden p-0 shadow-contrast">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              {t("admin.accounting.stripe.tableTitle")}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {t("admin.accounting.stripe.tableSubtitle")}
            </p>
          </div>
          {page.items.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-slate-500">
              {t("admin.accounting.stripe.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm text-slate-600">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-[0.12em] text-slate-500">
                  <tr>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.date")}</th>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.customer")}</th>
                    <th className="px-4 py-3 text-right">
                      {t("admin.accounting.stripe.table.amount")}
                    </th>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.status")}</th>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.method")}</th>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.recorded")}</th>
                    <th className="px-4 py-3">{t("admin.accounting.stripe.table.receipt")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {page.items.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {formatInBusinessTimeZone(row.createdAt, locale, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="px-4 py-3">
                        {row.customerId ? (
                          <Link
                            href={`/admin/customers/${row.customerId}`}
                            className="font-medium text-slate-900 hover:text-sky-700"
                          >
                            {row.customerName}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-900">
                            {row.customerName ??
                              row.email ??
                              t("admin.accounting.stripe.unknownCustomer")}
                          </span>
                        )}
                        {row.email ? (
                          <p className="text-xs text-slate-400">{row.email}</p>
                        ) : null}
                        {row.description ? (
                          <p className="mt-0.5 max-w-[22rem] truncate text-xs text-slate-500">
                            {row.description}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900">
                        {money(row.amountCents, row.currency, locale)}
                        {row.amountRefundedCents > 0 ? (
                          <p className="text-xs font-medium text-indigo-600">
                            -{money(row.amountRefundedCents, row.currency, locale)}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusBadge
                          row={row}
                          label={statusLabel(row.status)}
                          refundedLabel={t("admin.accounting.stripe.statuses.refunded")}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {row.methodType ?? "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            row.recordedLocally
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-amber-200 bg-amber-50 text-amber-700"
                          }`}
                        >
                          {row.recordedLocally
                            ? t("admin.accounting.stripe.recordedYes")
                            : t("admin.accounting.stripe.recordedNo")}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {row.receiptUrl ? (
                          <a
                            href={row.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-sky-700 hover:underline"
                          >
                            {t("admin.accounting.stripe.table.receiptLink")}
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {page.hasMore && page.nextCursor ? (
            <div className="border-t border-slate-200 px-6 py-4 text-center">
              <Link
                href={`/admin/accounting/stripe?after=${encodeURIComponent(page.nextCursor)}`}
                className="inline-flex items-center justify-center rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-sky-300 hover:text-sky-700"
              >
                {t("admin.accounting.stripe.loadMore")}
              </Link>
            </div>
          ) : null}
        </section>
      )}
    </AppShell>
  );
}
