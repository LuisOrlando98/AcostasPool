"use client";

import { useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { CARD_FEE_LABEL, computeMembershipPricing, parseAmountToCents } from "@/lib/payments/fee-math";

type PlanOption = { id: string; name: string };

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
  planOptions: PlanOption[];
  /** Precio de servicio guardado en la propiedad (centavos), o null si no tiene. */
  defaultServicePriceCents: number | null;
  /** yyyy-MM-dd del día de pago guardado en la ficha (o mañana si no hay). */
  defaultFirstChargeDate: string;
  todayDate: string;
  customerHasEmail: boolean;
  hasPendingContract: boolean;
  triggerLabel: string;
  triggerClassName: string;
  createAction: (formData: FormData) => Promise<MembershipSetupActionResult>;
};

const CENTS_PER_UNIT = 100;

function centsToInput(cents: number | null) {
  return cents == null ? "" : (cents / CENTS_PER_UNIT).toFixed(2);
}

/**
 * Un solo paso para dejar configurado el autopago de un cliente: plan, precio
 * mensual (prellenado con el de la ficha, editable), cargo adicional propio del
 * cliente, fecha del primer cobro y cómo se recoge la tarjeta. Nada se guarda
 * hasta pulsar el botón final, así se puede cambiar de plan sin consecuencias.
 */
export default function MembershipSetupModal({
  customerId,
  customerName,
  propertyId,
  propertyLabel,
  currentPlanId,
  planOptions,
  defaultServicePriceCents,
  defaultFirstChargeDate,
  todayDate,
  customerHasEmail,
  hasPendingContract,
  triggerLabel,
  triggerClassName,
  createAction,
}: MembershipSetupModalProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(currentPlanId ?? planOptions[0]?.id ?? "");
  const [servicePrice, setServicePrice] = useState(centsToInput(defaultServicePriceCents));
  const [extraLabel, setExtraLabel] = useState("");
  const [extraAmount, setExtraAmount] = useState("");
  const [firstChargeOn, setFirstChargeOn] = useState(defaultFirstChargeDate);
  const [delivery, setDelivery] = useState<MembershipSetupDeliveryChoice>(
    customerHasEmail ? "EMAIL_NOW" : "IN_PERSON"
  );
  const [sendDate, setSendDate] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, startSubmit] = useTransition();

  const currencyFormatter = useMemo(
    () => new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }),
    [locale]
  );
  const money = (cents: number) => currencyFormatter.format(cents / CENTS_PER_UNIT);

  const serviceCents = parseAmountToCents(servicePrice);
  const extraCents = parseAmountToCents(extraAmount);
  const priceInvalid = serviceCents === null || serviceCents <= 0;
  const extraInvalid = extraCents === null;
  const pricing = computeMembershipPricing(serviceCents ?? 0, extraCents ?? 0);

  const handleSubmit = () => {
    setSubmitError(null);
    const formData = new FormData();
    formData.set("customerId", customerId);
    formData.set("propertyId", propertyId);
    formData.set("contractedServiceTierId", planId);
    formData.set("servicePrice", servicePrice);
    formData.set("extraLabel", extraLabel.trim());
    formData.set("extraAmount", extraAmount);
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
    hasPlan && !priceInvalid && !extraInvalid && Boolean(firstChargeOn) && !needsSendDate && !isSubmitting;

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

  const sectionTitle = "text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400";
  const inputClass = "app-input mt-2 w-full bg-white px-4 py-2.5 text-sm";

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
                    <p className="truncate text-sm text-slate-500">
                      {customerName} · {propertyLabel}
                    </p>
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

                {/* Plan */}
                <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <label className="block">
                    <span className={sectionTitle}>{t("admin.customers.detail.sendStart.planLabel")}</span>
                    <select
                      value={planId}
                      onChange={(event) => setPlanId(event.target.value)}
                      className={inputClass}
                    >
                      <option value="">{t("admin.customers.detail.sendStart.planPlaceholder")}</option>
                      {planOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="mt-2 text-xs text-slate-500">
                    {t("admin.customers.detail.membership.setup.planHint")}
                  </p>
                  {!hasPlan ? (
                    <p className="mt-1 text-xs font-semibold text-amber-700">
                      {t("admin.customers.detail.sendStart.errors.planRequired")}
                    </p>
                  ) : null}
                </div>

                {/* Importes */}
                <div className="mt-4 rounded-2xl border border-slate-200 p-4">
                  <p className={sectionTitle}>{t("admin.customers.detail.sendStart.financialsLabel")}</p>

                  <label className="mt-3 block">
                    <span className="text-xs font-semibold text-slate-700">
                      {t("admin.customers.detail.membership.setup.priceLabel")}
                    </span>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={servicePrice}
                        onChange={(event) => setServicePrice(event.target.value)}
                        placeholder="150.00"
                        className="app-input w-full bg-white py-2.5 pl-7 pr-4 text-sm"
                      />
                    </div>
                  </label>
                  <p className="mt-1 text-xs text-slate-500">
                    {t("admin.customers.detail.membership.setup.priceHint")}
                  </p>
                  {priceInvalid && servicePrice !== "" ? (
                    <p className="mt-1 text-xs font-semibold text-rose-600">
                      {t("admin.customers.detail.membership.setup.errors.priceInvalid")}
                    </p>
                  ) : null}

                  <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px]">
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-700">
                        {t("admin.customers.detail.membership.setup.extraLabelLabel")}
                      </span>
                      <input
                        type="text"
                        value={extraLabel}
                        onChange={(event) => setExtraLabel(event.target.value)}
                        maxLength={80}
                        placeholder={t("admin.customers.detail.membership.setup.extraLabelPlaceholder")}
                        className="app-input mt-1 w-full bg-white px-4 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-700">
                        {t("admin.customers.detail.membership.setup.extraAmountLabel")}
                      </span>
                      <div className="relative mt-1">
                        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">
                          $
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={extraAmount}
                          onChange={(event) => setExtraAmount(event.target.value)}
                          placeholder="0.00"
                          className="app-input w-full bg-white py-2.5 pl-7 pr-4 text-sm"
                        />
                      </div>
                    </label>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {t("admin.customers.detail.membership.setup.extraHint")}
                  </p>
                  {extraInvalid ? (
                    <p className="mt-1 text-xs font-semibold text-rose-600">
                      {t("admin.customers.detail.membership.setup.errors.extraInvalid")}
                    </p>
                  ) : null}

                  <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                    <div className="flex items-center justify-between">
                      <span>{t("admin.customers.detail.sendStart.baseService")}</span>
                      <span>{money(pricing.serviceCents)}</span>
                    </div>
                    {pricing.extraCents > 0 ? (
                      <div className="flex items-center justify-between">
                        <span className="truncate pr-3">
                          {extraLabel.trim() || t("admin.customers.detail.membership.setup.extraDefaultLabel")}
                        </span>
                        <span>{money(pricing.extraCents)}</span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between">
                      <span>
                        {t("admin.customers.detail.membership.setup.feeLine", { label: CARD_FEE_LABEL })}
                      </span>
                      <span>{money(pricing.feeCents)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
                      <span>{t("admin.customers.detail.sendStart.total")}</span>
                      <span>
                        {money(pricing.totalCents)}/{t("client.invoices.membership.perMonth")}
                      </span>
                    </div>
                  </div>

                  <label className="mt-4 block">
                    <span className={sectionTitle}>
                      {t("admin.customers.detail.membership.setup.firstChargeLabel")}
                    </span>
                    <input
                      type="date"
                      value={firstChargeOn}
                      min={todayDate}
                      onChange={(event) => setFirstChargeOn(event.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <p className="mt-2 text-xs text-slate-500">
                    {t("admin.customers.detail.membership.setup.firstChargeHint")}
                  </p>
                </div>

                {/* Entrega */}
                <div className="mt-4 rounded-2xl border border-slate-200 p-4">
                  <p className={sectionTitle}>{t("admin.customers.detail.membership.setup.deliveryLabel")}</p>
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
                          name="membership-setup-delivery"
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
                      <span className={sectionTitle}>
                        {t("admin.customers.detail.membership.setup.sendDateLabel")}
                      </span>
                      <input
                        type="date"
                        value={sendDate}
                        min={todayDate}
                        max={firstChargeOn || undefined}
                        onChange={(event) => setSendDate(event.target.value)}
                        className={inputClass}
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
