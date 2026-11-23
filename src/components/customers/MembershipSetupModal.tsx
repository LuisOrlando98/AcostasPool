"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";

type PlanOption = { id: string; name: string };

type FeeBreakdown = { baseCents: number; feeCents: number; totalCents: number };

export type MembershipSetupDeliveryChoice = "EMAIL_NOW" | "EMAIL_SCHEDULED" | "IN_PERSON";

export type MembershipSetupActionResult =
  | { error: string; checkoutUrl?: undefined }
  | { error?: undefined; checkoutUrl?: string }
  | undefined;

type MembershipSetupModalProps = {
  customerId: string;
  customerName: string;
  propertyId: string;
  propertyLabel: string;
  currentPlanId: string | null;
  currentPlanName: string | null;
  planOptions: PlanOption[];
  feeBreakdown: FeeBreakdown | null;
  /** yyyy-MM-dd del día de pago guardado en la ficha (o mañana si no hay). */
  defaultFirstChargeDate: string;
  todayDate: string;
  customerHasEmail: boolean;
  hasPendingContract: boolean;
  triggerLabel: string;
  triggerClassName: string;
  updatePlanAction: (formData: FormData) => Promise<{ error?: string } | undefined>;
  createAction: (formData: FormData) => Promise<MembershipSetupActionResult>;
};

/**
 * Un solo paso para dejar configurado el autopago de un cliente: plan, importe,
 * fecha del primer cobro (prellenada con el día de pago de la ficha, editable) y
 * cómo se recoge la tarjeta: correo ahora, correo en una fecha o en persona.
 */
export default function MembershipSetupModal({
  customerId,
  customerName,
  propertyId,
  propertyLabel,
  currentPlanId,
  currentPlanName,
  planOptions,
  feeBreakdown,
  defaultFirstChargeDate,
  todayDate,
  customerHasEmail,
  hasPendingContract,
  triggerLabel,
  triggerClassName,
  updatePlanAction,
  createAction,
}: MembershipSetupModalProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(currentPlanId ?? "");
  const [planName, setPlanName] = useState(currentPlanName);
  const [planError, setPlanError] = useState<string | null>(null);
  const [firstChargeOn, setFirstChargeOn] = useState(defaultFirstChargeDate);
  const [delivery, setDelivery] = useState<MembershipSetupDeliveryChoice>(
    customerHasEmail ? "EMAIL_NOW" : "IN_PERSON"
  );
  const [sendDate, setSendDate] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSavingPlan, startSavePlan] = useTransition();
  const [isSubmitting, startSubmit] = useTransition();

  const currencyFormatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
  });

  const handlePlanChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextPlanId = event.target.value;
    setPlanId(nextPlanId);
    setPlanError(null);
    if (!nextPlanId) {
      return;
    }
    const formData = new FormData();
    formData.set("customerId", customerId);
    formData.set("contractedServiceTierId", nextPlanId);
    startSavePlan(async () => {
      const result = await updatePlanAction(formData);
      if (result?.error) {
        setPlanError(result.error);
        return;
      }
      setPlanName(planOptions.find((option) => option.id === nextPlanId)?.name ?? null);
    });
  };

  const handleSubmit = () => {
    setSubmitError(null);
    const formData = new FormData();
    formData.set("customerId", customerId);
    formData.set("propertyId", propertyId);
    formData.set("firstChargeOn", firstChargeOn);
    formData.set("delivery", delivery);
    formData.set("sendDate", delivery === "EMAIL_SCHEDULED" ? sendDate : "");
    startSubmit(async () => {
      const result = await createAction(formData);
      if (result?.error) {
        setSubmitError(result.error);
        return;
      }
      if (result?.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  };

  const hasPlan = Boolean(planId);
  const needsSendDate = delivery === "EMAIL_SCHEDULED" && !sendDate;
  const canSubmit =
    hasPlan && Boolean(feeBreakdown) && Boolean(firstChargeOn) && !needsSendDate && !isSubmitting && !isSavingPlan;

  const submitLabel =
    delivery === "IN_PERSON"
      ? t("admin.customers.detail.membership.setup.submitInPerson")
      : delivery === "EMAIL_SCHEDULED"
        ? t("admin.customers.detail.membership.setup.submitSchedule")
        : t("admin.customers.detail.membership.setup.submitEmail");

  const deliveryOptions: Array<{
    value: MembershipSetupDeliveryChoice;
    label: string;
    hint: string;
    disabled: boolean;
  }> = [
    {
      value: "EMAIL_NOW",
      label: t("admin.customers.detail.membership.setup.emailNow"),
      hint: t("admin.customers.detail.membership.setup.emailNowHint"),
      disabled: !customerHasEmail,
    },
    {
      value: "EMAIL_SCHEDULED",
      label: t("admin.customers.detail.membership.setup.emailScheduled"),
      hint: t("admin.customers.detail.membership.setup.emailScheduledHint"),
      disabled: !customerHasEmail,
    },
    {
      value: "IN_PERSON",
      label: t("admin.customers.detail.membership.setup.inPerson"),
      hint: t("admin.customers.detail.membership.setup.inPersonHint"),
      disabled: false,
    },
  ];

  const modal =
    typeof document !== "undefined" && open
      ? createPortal(
          <div className="app-modal-layer fixed inset-0 z-[2500] flex items-center justify-center overflow-y-auto p-3 sm:p-6">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="app-modal-backdrop absolute inset-0 bg-slate-900/60"
              aria-label={t("common.actions.close")}
            />
            <div className="app-modal-card relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
              <div className="app-modal-scroll modal-scroll max-h-[90vh] overflow-y-auto p-5 pr-4 sm:p-6 sm:pr-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
                      {t("admin.customers.detail.membership.setup.kicker")}
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900">
                      {t("admin.customers.detail.membership.setup.title")}
                    </h2>
                    <p className="truncate text-sm text-slate-500">{customerName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:border-slate-300"
                    aria-label={t("common.actions.close")}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6l-12 12" />
                    </svg>
                  </button>
                </div>

                <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                    {t("admin.customers.detail.sendStart.planLabel")}
                  </p>
                  <select
                    value={planId}
                    onChange={handlePlanChange}
                    disabled={isSavingPlan}
                    className="app-input mt-2 w-full bg-white px-4 py-2.5 text-sm"
                  >
                    <option value="">{t("admin.customers.detail.sendStart.planPlaceholder")}</option>
                    {planOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                  {!hasPlan ? (
                    <p className="mt-2 text-xs font-semibold text-amber-700">
                      {t("admin.customers.detail.sendStart.errors.planRequired")}
                    </p>
                  ) : planName ? (
                    <p className="mt-2 text-xs text-emerald-700">
                      {t("admin.customers.detail.sendStart.planSaved", { plan: planName })}
                    </p>
                  ) : null}
                  {planError ? (
                    <p className="mt-2 text-xs font-semibold text-rose-600">{planError}</p>
                  ) : null}
                </div>

                <div className="mt-4 rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                    {t("admin.customers.detail.sendStart.financialsLabel")}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{propertyLabel}</p>
                  {feeBreakdown ? (
                    <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                      <div className="flex items-center justify-between">
                        <span>{t("admin.customers.detail.sendStart.baseService")}</span>
                        <span>{currencyFormatter.format(feeBreakdown.baseCents / 100)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>{t("admin.customers.detail.sendStart.fee")}</span>
                        <span>{currencyFormatter.format(feeBreakdown.feeCents / 100)}</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
                        <span>{t("admin.customers.detail.sendStart.total")}</span>
                        <span>{currencyFormatter.format(feeBreakdown.totalCents / 100)}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-amber-700">
                      {t("admin.customers.detail.sendStart.noPrice")}
                    </p>
                  )}

                  <label className="mt-4 block">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                      {t("admin.customers.detail.membership.setup.firstChargeLabel")}
                    </span>
                    <input
                      type="date"
                      value={firstChargeOn}
                      min={todayDate}
                      onChange={(event) => setFirstChargeOn(event.target.value)}
                      className="app-input mt-2 w-full bg-white px-4 py-2.5 text-sm"
                    />
                  </label>
                  <p className="mt-2 text-xs text-slate-500">
                    {t("admin.customers.detail.membership.setup.firstChargeHint")}
                  </p>
                </div>

                <div className="mt-4 rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                    {t("admin.customers.detail.membership.setup.deliveryLabel")}
                  </p>
                  <div className="mt-3 space-y-2">
                    {deliveryOptions.map((option) => (
                      <label
                        key={option.value}
                        className={`flex cursor-pointer gap-3 rounded-xl border px-3 py-2.5 transition ${
                          delivery === option.value
                            ? "border-sky-300 bg-sky-50"
                            : "border-slate-200 hover:border-slate-300"
                        } ${option.disabled ? "cursor-not-allowed opacity-50" : ""}`}
                      >
                        <input
                          type="radio"
                          name="delivery"
                          value={option.value}
                          checked={delivery === option.value}
                          disabled={option.disabled}
                          onChange={() => setDelivery(option.value)}
                          className="mt-1"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
                          <span className="block text-xs text-slate-500">{option.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {!customerHasEmail ? (
                    <p className="mt-2 text-xs font-semibold text-amber-700">
                      {t("admin.customers.detail.membership.setup.noEmail")}
                    </p>
                  ) : null}
                  {delivery === "EMAIL_SCHEDULED" ? (
                    <label className="mt-3 block">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                        {t("admin.customers.detail.membership.setup.sendDateLabel")}
                      </span>
                      <input
                        type="date"
                        value={sendDate}
                        min={todayDate}
                        max={firstChargeOn || undefined}
                        onChange={(event) => setSendDate(event.target.value)}
                        className="app-input mt-2 w-full bg-white px-4 py-2.5 text-sm"
                      />
                    </label>
                  ) : null}
                </div>

                {hasPendingContract ? (
                  <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {t("admin.customers.detail.membership.setup.contractPendingNote")}
                  </div>
                ) : null}

                {submitError ? (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {submitError}
                  </div>
                ) : null}

                <div className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    disabled={isSubmitting}
                    className="app-button-ghost px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em]"
                  >
                    {t("common.actions.cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!canSubmit}
                    className="app-button-primary px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSubmitting ? t("admin.customers.detail.membership.setup.submitting") : submitLabel}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        {triggerLabel}
      </button>
      {modal}
    </>
  );
}
