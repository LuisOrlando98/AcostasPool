import CollapsibleSection from "@/components/ui/CollapsibleSection";
import FormSubmitButton from "@/components/ui/FormSubmitButton";
import InlineActionButton from "@/components/customers/InlineActionButton";
import MembershipSetupModal, {
  type MembershipSetupActionResult,
} from "@/components/customers/MembershipSetupModal";
import type { ServiceTierOption, Translator } from "./types";

export type MembershipFeeBreakdown = {
  baseCents: number;
  feeCents: number;
  totalCents: number;
};

export type MembershipSummary = {
  id: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  amountCents: number;
  baseAmountCents: number | null;
  extraAmountCents?: number | null;
  extraLabel?: string | null;
  feeAmountCents: number | null;
};

export type MembershipPropertySummary = {
  id: string;
  label: string;
  paymentDay: number | null;
  servicePrice: number | null;
};

/** Alta configurada pero aún sin tarjeta guardada (PENDING o SENT). */
export type MembershipSetupSummary = {
  id: string;
  status: "PENDING" | "SENT";
  delivery: "EMAIL" | "IN_PERSON";
  serviceCents: number;
  extraCents: number;
  extraLabel: string | null;
  feeCents: number;
  totalCents: number;
  /** Siguiente cobro automático (el primer mes se cobra al guardar la tarjeta). */
  nextChargeLabel: string;
  /** Fecha límite para pagar (7 días); null si el correo programado aún no salió. */
  paymentDeadlineLabel: string | null;
  paymentOverdue: boolean;
  scheduledSendLabel: string | null;
  sentLabel: string | null;
  reminderCount: number;
  payLink: string;
};

/** Acción invocada desde el cliente: devuelve el mensaje ya traducido. */
type InlineAction = (formData: FormData) => Promise<{ error?: string } | undefined>;

type CustomerMembershipSectionProps = {
  t: Translator;
  customerId: string;
  customerName: string;
  property: MembershipPropertySummary | null;
  membership: MembershipSummary | null;
  pendingSetup: MembershipSetupSummary | null;
  hasPendingContract: boolean;
  customerHasEmail: boolean;
  currentPlanId: string | null;
  planOptions: ServiceTierOption[];
  feeBreakdown: MembershipFeeBreakdown | null;
  defaultServicePriceCents: number | null;
  defaultFirstChargeDate: string;
  todayDate: string;
  formatCurrency: (value: number) => string;
  cancelAction: (formData: FormData) => Promise<void>;
  applyFeeAction: InlineAction;
  createSetupAction: (formData: FormData) => Promise<MembershipSetupActionResult>;
  resendSetupAction: InlineAction;
  cancelSetupAction: InlineAction;
};

const CENTS_PER_UNIT = 100;

export default function CustomerMembershipSection({
  t,
  customerId,
  customerName,
  property,
  membership,
  pendingSetup,
  hasPendingContract,
  customerHasEmail,
  currentPlanId,
  planOptions,
  defaultServicePriceCents,
  defaultFirstChargeDate,
  todayDate,
  formatCurrency,
  cancelAction,
  applyFeeAction,
  createSetupAction,
  resendSetupAction,
  cancelSetupAction,
}: CustomerMembershipSectionProps) {
  // Con el modal nuevo el precio se puede escribir alli, asi que basta con tener propiedad.
  const hasBillableProperty = Boolean(property);

  const setupModal = (triggerLabel: string, triggerClassName: string) =>
    property ? (
      <MembershipSetupModal
        customerId={customerId}
        customerName={customerName}
        propertyId={property.id}
        propertyLabel={property.label}
        currentPlanId={currentPlanId}
        planOptions={planOptions}
        defaultServicePriceCents={defaultServicePriceCents}
        defaultFirstChargeDate={defaultFirstChargeDate}
        todayDate={todayDate}
        customerHasEmail={customerHasEmail}
        hasPendingContract={hasPendingContract}
        triggerLabel={triggerLabel}
        triggerClassName={triggerClassName}
        createAction={createSetupAction}
      />
    ) : null;

  const pendingStatusLabel = (setup: MembershipSetupSummary) => {
    if (setup.status === "SENT") {
      return t("admin.customers.detail.membership.pending.statusSent", {
        date: setup.sentLabel ?? "",
      });
    }
    if (setup.scheduledSendLabel) {
      return t("admin.customers.detail.membership.pending.statusScheduled", {
        date: setup.scheduledSendLabel,
      });
    }
    return t(
      setup.delivery === "IN_PERSON"
        ? "admin.customers.detail.membership.pending.statusInPerson"
        : "admin.customers.detail.membership.pending.statusPending"
    );
  };

  return (
    <div className="min-w-0">
      <CollapsibleSection
        className="h-full"
        title={t("admin.customers.detail.sections.membershipTitle")}
        subtitle={t("admin.customers.detail.sections.membershipSubtitle")}
      >
        {!property || !hasBillableProperty ? (
          <p className="text-sm text-slate-500">
            {t("admin.customers.detail.membership.noServicePrice")}
          </p>
        ) : membership ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span
                className="app-chip px-2.5 py-0.5 text-[11px] font-semibold"
                data-tone={membership.status === "ACTIVE" ? "success" : "warning"}
              >
                {membership.cancelAtPeriodEnd
                  ? t("admin.customers.detail.membership.statusCanceling")
                  : membership.status}
              </span>
              <p className="text-sm font-semibold text-slate-900">
                {formatCurrency(membership.amountCents / CENTS_PER_UNIT)}
                /{t("client.invoices.membership.perMonth")}
              </p>
            </div>
            {membership.baseAmountCents != null && membership.feeAmountCents != null ? (
              <p className="mt-1.5 text-xs text-slate-500">
                {membership.extraAmountCents
                  ? t("admin.customers.detail.membership.breakdownExtra", {
                      service: formatCurrency(membership.baseAmountCents / CENTS_PER_UNIT),
                      label:
                        membership.extraLabel ??
                        t("admin.customers.detail.membership.setup.extraDefaultLabel"),
                      extra: formatCurrency(membership.extraAmountCents / CENTS_PER_UNIT),
                      fee: formatCurrency(membership.feeAmountCents / CENTS_PER_UNIT),
                    })
                  : t("admin.customers.detail.membership.breakdown", {
                      service: formatCurrency(membership.baseAmountCents / CENTS_PER_UNIT),
                      fee: formatCurrency(membership.feeAmountCents / CENTS_PER_UNIT),
                    })}
              </p>
            ) : (
              <div className="mt-3">
                <InlineActionButton
                  action={applyFeeAction}
                  fields={{ membershipId: membership.id, customerId }}
                  label={t("admin.customers.detail.membership.addFee")}
                  pendingLabel={t("common.feedback.saving")}
                  className="rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-700 transition hover:border-amber-400"
                />
              </div>
            )}
            {!membership.cancelAtPeriodEnd ? (
              <div className="mt-4 flex flex-wrap gap-3">
                <form action={cancelAction}>
                  <input type="hidden" name="membershipId" value={membership.id} />
                  <input type="hidden" name="customerId" value={customerId} />
                  <input type="hidden" name="mode" value="period_end" />
                  <FormSubmitButton
                    idleLabel={t("admin.customers.detail.membership.cancelPeriodEnd")}
                    pendingLabel={t("common.feedback.saving")}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300"
                  />
                </form>
                <form action={cancelAction}>
                  <input type="hidden" name="membershipId" value={membership.id} />
                  <input type="hidden" name="customerId" value={customerId} />
                  <input type="hidden" name="mode" value="immediate" />
                  <FormSubmitButton
                    idleLabel={t("admin.customers.detail.membership.cancelImmediate")}
                    pendingLabel={t("common.feedback.saving")}
                    className="rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:border-rose-300"
                  />
                </form>
              </div>
            ) : null}
          </div>
        ) : pendingSetup ? (
          <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span
                className="app-chip px-2.5 py-0.5 text-[11px] font-semibold"
                data-tone={
                  pendingSetup.paymentOverdue
                    ? "danger"
                    : pendingSetup.status === "SENT"
                      ? "info"
                      : "warning"
                }
              >
                {t(
                  pendingSetup.paymentOverdue
                    ? "admin.customers.detail.membership.pending.titleOverdue"
                    : "admin.customers.detail.membership.pending.title"
                )}
              </span>
              <p className="text-sm font-semibold text-slate-900">
                {formatCurrency(pendingSetup.totalCents / CENTS_PER_UNIT)}
                /{t("client.invoices.membership.perMonth")}
              </p>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {pendingSetup.extraCents > 0
                ? t("admin.customers.detail.membership.breakdownExtra", {
                    service: formatCurrency(pendingSetup.serviceCents / CENTS_PER_UNIT),
                    label:
                      pendingSetup.extraLabel ??
                      t("admin.customers.detail.membership.setup.extraDefaultLabel"),
                    extra: formatCurrency(pendingSetup.extraCents / CENTS_PER_UNIT),
                    fee: formatCurrency(pendingSetup.feeCents / CENTS_PER_UNIT),
                  })
                : t("admin.customers.detail.membership.breakdown", {
                    service: formatCurrency(pendingSetup.serviceCents / CENTS_PER_UNIT),
                    fee: formatCurrency(pendingSetup.feeCents / CENTS_PER_UNIT),
                  })}
            </p>
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              <li>{pendingStatusLabel(pendingSetup)}</li>
              {pendingSetup.status === "SENT" && pendingSetup.reminderCount > 0 ? (
                <li>
                  {t("admin.customers.detail.membership.pending.reminders", {
                    count: String(pendingSetup.reminderCount),
                  })}
                </li>
              ) : null}
              <li>{t("admin.customers.detail.membership.pending.firstMonthNow")}</li>
              <li>
                {t("admin.customers.detail.membership.pending.nextCharge", {
                  date: pendingSetup.nextChargeLabel,
                })}
              </li>
              {pendingSetup.paymentDeadlineLabel ? (
                <li
                  className={
                    pendingSetup.paymentOverdue ? "font-semibold text-rose-700" : undefined
                  }
                >
                  {t(
                    pendingSetup.paymentOverdue
                      ? "admin.customers.detail.membership.pending.overdue"
                      : "admin.customers.detail.membership.pending.deadline",
                    { date: pendingSetup.paymentDeadlineLabel }
                  )}
                </li>
              ) : null}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a
                href={`/api/admin/memberships/checkout?setupId=${pendingSetup.id}`}
                className="app-button-primary px-3 py-1.5 text-xs font-semibold"
              >
                {t("admin.customers.detail.membership.pending.chargeInPerson")}
              </a>
              {customerHasEmail ? (
                <InlineActionButton
                  action={resendSetupAction}
                  fields={{ setupId: pendingSetup.id, customerId }}
                  label={t(
                    pendingSetup.status === "SENT"
                      ? "admin.customers.detail.membership.pending.resend"
                      : "admin.customers.detail.membership.pending.sendNow"
                  )}
                  pendingLabel={t("admin.customers.detail.membership.pending.resending")}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300"
                />
              ) : null}
              <a
                href={pendingSetup.payLink}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-slate-600 underline"
              >
                {t("admin.customers.detail.membership.pending.openLink")}
              </a>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {setupModal(
                t("admin.customers.detail.membership.pending.reconfigure"),
                "text-xs font-semibold text-slate-600 underline"
              )}
              <InlineActionButton
                action={cancelSetupAction}
                fields={{ setupId: pendingSetup.id, customerId }}
                label={t("admin.customers.detail.membership.pending.cancel")}
                pendingLabel={t("admin.customers.detail.membership.pending.canceling")}
                className="text-xs font-semibold text-rose-600 underline"
              />
            </div>
          </div>
        ) : (
          <div>
            <p className="text-sm text-slate-600">
              {t("admin.customers.detail.membership.notActive")}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {setupModal(
                t("admin.customers.detail.membership.configure"),
                "app-button-primary px-4 py-2 text-xs font-semibold"
              )}
            </div>
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
