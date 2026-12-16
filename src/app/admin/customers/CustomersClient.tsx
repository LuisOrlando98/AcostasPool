"use client";

import { useActionState, useId, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import CustomersOverview from "@/components/customers/CustomersOverview";
import AppModal from "@/components/ui/AppModal";
import FormSubmitButton from "@/components/ui/FormSubmitButton";
import AddressAutocomplete from "@/components/ui/AddressAutocomplete";
import { useI18n } from "@/i18n/client";

type CustomerRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  propertyNames: string[];
  portalStatus: "ACTIVE" | "INACTIVE";
  status: string;
  properties: number;
  jobs: number;
  invoices: number;
  healthFlag: "RED" | "YELLOW" | null;
};

type BulkInviteTarget = {
  id: string;
  name: string;
  email: string;
};

type BulkInviteState =
  | {
      phase: "loading";
      total: number;
      completed: number;
      successCount: number;
      failedCount: number;
      skippedCount: number;
      currentCustomerName: string;
      message: string;
    }
  | {
      phase: "sending" | "finished" | "error";
      total: number;
      completed: number;
      successCount: number;
      failedCount: number;
      skippedCount: number;
      currentCustomerName: string;
      message: string;
    };

type CustomersClientProps = {
  rows: CustomerRow[];
  summary: {
    total: number;
    active: number;
    inactive: number;
    properties: number;
    jobs: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filters: {
    query: string;
    status: string;
    portal: string;
    sort: string;
  };
  createCustomer: (
    prevState: { error: string | null },
    formData: FormData
  ) => Promise<{ error: string | null }>;
};

/** Datos del formulario tal como se muestran en el resumen de confirmacion. */
type CustomerReview = {
  name: string;
  email: string;
  phone: string;
  phoneSecondary: string;
  language: string;
  accountStatus: string;
  customerType: string;
  address: string;
  hasFullAddress: boolean;
  createsProperty: boolean;
  sendInvite: boolean;
  allowWeekendBooking: boolean;
  notes: string;
};

const readField = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "").trim();

const buildCustomerReview = (formData: FormData): CustomerReview => {
  const line1 = readField(formData, "direccionLinea1");
  const line2 = readField(formData, "direccionLinea2");
  const city = readField(formData, "ciudad");
  const state = readField(formData, "estadoProvincia");
  const postalCode = readField(formData, "codigoPostal");
  const hasFullAddress = Boolean(line1 && city && state && postalCode);
  const address = [line1, line2, city, [state, postalCode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return {
    name: [readField(formData, "nombre"), readField(formData, "apellidos")]
      .filter(Boolean)
      .join(" "),
    email: readField(formData, "email"),
    phone: readField(formData, "telefono"),
    phoneSecondary: readField(formData, "telefonoSecundario"),
    language: readField(formData, "idiomaPreferencia") || "EN",
    accountStatus: readField(formData, "estadoCuenta") || "ACTIVE",
    customerType: readField(formData, "tipoCliente") || "RESIDENTIAL",
    address,
    hasFullAddress,
    createsProperty:
      formData.get("propiedadMismaDireccion") === "on" && hasFullAddress,
    sendInvite: Boolean(formData.get("enviarInvitacion")),
    allowWeekendBooking: formData.get("allowWeekendBooking") === "on",
    notes: readField(formData, "notas"),
  };
};

const MODAL_LAYER_CLASS = "overflow-y-auto p-3 sm:p-6";
const CREATE_MODAL_Z_INDEX_CLASS = "z-[1300]";
const CREATE_MODAL_CARD_CLASS = "max-w-6xl border border-slate-200 bg-white shadow-2xl";
const BULK_INVITE_MODAL_Z_INDEX_CLASS = "z-[1400]";
const BULK_INVITE_MODAL_CARD_CLASS =
  "max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl";

export default function CustomersClient({
  rows,
  summary,
  pagination,
  filters,
  createCustomer,
}: CustomersClientProps) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  // Resumen de confirmacion: null mientras se edita el formulario.
  const [review, setReview] = useState<CustomerReview | null>(null);
  const [createCustomerState, createCustomerAction] = useActionState(
    async (prevState: { error: string | null }, formData: FormData) => {
      try {
        return await createCustomer(prevState, formData);
      } finally {
        // Con error o al terminar, se vuelve al formulario.
        setReview(null);
      }
    },
    { error: null }
  );
  const [bulkInviteState, setBulkInviteState] = useState<BulkInviteState | null>(
    null
  );
  const createTitleId = useId();
  const bulkInviteTitleId = useId();
  const returnTo = searchParams?.toString()
    ? `${pathname}?${searchParams.toString()}`
    : pathname;
  const isBulkInviteOpen = Boolean(bulkInviteState);
  const isBulkInviting =
    bulkInviteState?.phase === "loading" || bulkInviteState?.phase === "sending";
  const showInviteAllInactive = filters.portal === "INACTIVE";

  const openCreateModal = () => {
    setReview(null);
    setOpen(true);
  };

  const closeCreateModal = () => {
    setReview(null);
    setOpen(false);
  };

  // Primer envio: en vez de crear, muestra el resumen. El segundo envio
  // (ya confirmando) sigue su curso normal hacia el servidor.
  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (review) {
      return;
    }
    event.preventDefault();
    setReview(buildCustomerReview(new FormData(event.currentTarget)));
  };

  const closeBulkInviteModal = () => {
    if (isBulkInviting) {
      return;
    }
    setBulkInviteState(null);
  };

  const sendBulkInvites = async () => {
    setBulkInviteState({
      phase: "loading",
      total: 0,
      completed: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 0,
      currentCustomerName: "",
      message: t("admin.customers.overview.bulkInvite.loadingTargets"),
    });

    try {
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      const targetsResponse = await fetch(
        `/api/admin/customers/portal-invite-targets?${params.toString()}`,
        {
          cache: "no-store",
        }
      );

      const targetsPayload = (await targetsResponse.json().catch(() => null)) as
        | {
            targets?: BulkInviteTarget[];
            eligibleCount?: number;
            skippedCount?: number;
            error?: string;
          }
        | null;

      if (!targetsResponse.ok) {
        throw new Error(
          targetsPayload?.error ??
            t("admin.customers.overview.bulkInvite.prepareError")
        );
      }

      const targets = Array.isArray(targetsPayload?.targets)
        ? targetsPayload.targets
        : [];
      const skippedCount =
        typeof targetsPayload?.skippedCount === "number"
          ? targetsPayload.skippedCount
          : 0;

      if (targets.length === 0) {
        setBulkInviteState({
          phase: "finished",
          total: 0,
          completed: 0,
          successCount: 0,
          failedCount: 0,
          skippedCount,
          currentCustomerName: "",
          message: t("admin.customers.overview.bulkInvite.noEligible"),
        });
        router.refresh();
        return;
      }

      let successCount = 0;
      let failedCount = 0;

      setBulkInviteState({
        phase: "sending",
        total: targets.length,
        completed: 0,
        successCount,
        failedCount,
        skippedCount,
        currentCustomerName: targets[0]?.name ?? "",
        message: t("admin.customers.overview.bulkInvite.sending"),
      });

      for (let index = 0; index < targets.length; index += 1) {
        const target = targets[index];

        setBulkInviteState({
          phase: "sending",
          total: targets.length,
          completed: index,
          successCount,
          failedCount,
          skippedCount,
          currentCustomerName: target.name,
          message: t("admin.customers.overview.bulkInvite.sending"),
        });

        const inviteResponse = await fetch(
          `/api/admin/customers/${target.id}/invite`,
          {
            method: "POST",
          }
        );

        if (inviteResponse.ok) {
          successCount += 1;
        } else {
          failedCount += 1;
        }

        setBulkInviteState({
          phase: "sending",
          total: targets.length,
          completed: index + 1,
          successCount,
          failedCount,
          skippedCount,
          currentCustomerName: index + 1 < targets.length ? targets[index + 1].name : "",
          message: t("admin.customers.overview.bulkInvite.sending"),
        });
      }

      router.refresh();

      setBulkInviteState({
        phase: "finished",
        total: targets.length,
        completed: targets.length,
        successCount,
        failedCount,
        skippedCount,
        currentCustomerName: "",
        message:
          failedCount > 0
            ? t("admin.customers.overview.bulkInvite.finishedWithFailures")
            : t("admin.customers.overview.bulkInvite.finished"),
      });
    } catch (error) {
      setBulkInviteState({
        phase: "error",
        total: 0,
        completed: 0,
        successCount: 0,
        failedCount: 0,
        skippedCount: 0,
        currentCustomerName: "",
        message:
          error instanceof Error
            ? error.message
            : t("admin.customers.overview.bulkInvite.prepareError"),
      });
    }
  };

  const reviewRows: { label: string; value: string; wide?: boolean }[] = review
    ? [
        { label: t("admin.customers.new.review.name"), value: review.name },
        { label: t("common.labels.email"), value: review.email },
        { label: t("common.labels.phone"), value: review.phone },
        { label: t("common.labels.phoneSecondary"), value: review.phoneSecondary },
        { label: t("common.labels.language"), value: review.language },
        {
          label: t("admin.customers.new.fields.status"),
          value:
            review.accountStatus === "INACTIVE"
              ? t("common.status.inactive")
              : t("common.status.active"),
        },
        {
          label: t("admin.customers.new.fields.type"),
          value:
            review.customerType === "COMMERCIAL"
              ? t("admin.customers.types.commercial")
              : t("admin.customers.types.residential"),
        },
        {
          label: t("admin.customers.new.review.weekend"),
          value: review.allowWeekendBooking
            ? t("admin.customers.new.review.yes")
            : t("admin.customers.new.review.no"),
        },
        {
          label: t("admin.customers.new.review.address"),
          value: review.address,
          wide: true,
        },
        {
          label: t("admin.customers.new.review.property"),
          value: review.createsProperty
            ? t("admin.customers.new.review.propertyYes")
            : t("admin.customers.new.review.propertyNo"),
        },
        {
          label: t("admin.customers.new.review.invite"),
          value:
            review.sendInvite && review.email
              ? t("admin.customers.new.review.inviteYes")
              : t("admin.customers.new.review.inviteNo"),
        },
        { label: t("common.labels.notes"), value: review.notes, wide: true },
      ]
    : [];
  const reviewWarnings: string[] = review
    ? [
        !review.email ? t("admin.customers.new.review.warnings.noEmail") : "",
        review.sendInvite && !review.email
          ? t("admin.customers.new.review.warnings.inviteWithoutEmail")
          : "",
        !review.address ? t("admin.customers.new.review.warnings.noAddress") : "",
        review.address && !review.hasFullAddress
          ? t("admin.customers.new.review.warnings.partialAddress")
          : "",
        !review.phone ? t("admin.customers.new.review.warnings.noPhone") : "",
      ].filter(Boolean)
    : [];

  const modal = (
    <AppModal
      open={open}
      onClose={closeCreateModal}
      titleId={createTitleId}
      zIndexClass={CREATE_MODAL_Z_INDEX_CLASS}
      layerClassName={MODAL_LAYER_CLASS}
      cardClassName={CREATE_MODAL_CARD_CLASS}
    >
      <div className="app-modal-scroll modal-scroll max-h-[90dvh] overflow-y-auto p-5 pr-4 sm:p-6 sm:pr-5">
        <div className="app-modal-header">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
              {t("admin.customers.new.kicker")}
            </p>
            <h2 id={createTitleId} className="text-lg font-semibold">
              {t("admin.customers.new.title")}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeCreateModal}
            className="app-modal-close"
            aria-label={t("common.actions.close")}
            title={t("common.actions.close")}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 6l12 12M18 6l-12 12"
              />
            </svg>
          </button>
        </div>
        <form
          action={createCustomerAction}
          onSubmit={handleCreateSubmit}
          className="mt-5 grid gap-5 lg:grid-cols-[1.1fr_0.9fr]"
        >
          <input type="hidden" name="returnTo" value={returnTo} />
          <p
            className={`text-xs text-slate-500 lg:col-span-2 ${review ? "hidden" : ""}`}
          >
            {t("admin.customers.new.requiredHint")}
          </p>
          {createCustomerState.error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 lg:col-span-2"
            >
              {createCustomerState.error}
            </div>
          ) : null}
          {review ? (
            <div className="space-y-4 lg:col-span-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t("admin.customers.new.review.title")}
                </h3>
                <p className="text-sm text-slate-500">
                  {t("admin.customers.new.review.subtitle")}
                </p>
              </div>
              {reviewWarnings.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <p className="font-semibold">
                    {t("admin.customers.new.review.warningsTitle")}
                  </p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {reviewWarnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <dl className="grid gap-x-6 gap-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
                {reviewRows.map((row) => (
                  <div key={row.label} className={row.wide ? "sm:col-span-2" : ""}>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {row.label}
                    </dt>
                    <dd
                      className={`mt-1 break-words text-sm ${
                        row.value
                          ? "font-medium text-slate-900"
                          : "italic text-amber-700"
                      }`}
                    >
                      {row.value || t("admin.customers.new.review.empty")}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setReview(null)}
                  className="rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
                >
                  {t("admin.customers.new.review.back")}
                </button>
                <FormSubmitButton
                  idleLabel={t("admin.customers.new.review.confirm")}
                  pendingLabel={t("admin.customers.new.actions.creating")}
                  successLabel={t("common.feedback.created")}
                />
              </div>
            </div>
          ) : null}
          <div className={review ? "hidden" : "space-y-6"}>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <h3 className="text-sm font-semibold text-slate-800">
                {t("admin.customers.new.sections.personal.title")}
              </h3>
              <p className="text-xs text-slate-500">
                {t("admin.customers.new.sections.personal.subtitle")}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.firstName")}
                  </label>
                  <input
                    name="nombre"
                    className="app-input mt-2 w-full px-4 py-3 text-sm"
                    placeholder={t("admin.customers.new.placeholders.firstName")}
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.lastName")}
                  </label>
                  <input
                    name="apellidos"
                    className="app-input mt-2 w-full px-4 py-3 text-sm"
                    placeholder={t("admin.customers.new.placeholders.lastName")}
                  />
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.email")}
                  </label>
                  <input
                    name="email"
                    type="email"
                    className="app-input mt-2 w-full px-4 py-3 text-sm"
                    placeholder={t("admin.customers.new.placeholders.email")}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.language")}
                  </label>
                  <select
                    name="idiomaPreferencia"
                    defaultValue="EN"
                    className="app-input mt-2 w-full bg-white px-4 py-3 text-sm"
                  >
                    <option value="EN">EN</option>
                    <option value="ES">ES</option>
                  </select>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.phone")}
                  </label>
                  <input
                    name="telefono"
                    className="app-input mt-2 w-full px-4 py-3 text-sm"
                    placeholder={t("admin.customers.new.placeholders.phone")}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("common.labels.phoneSecondary")}
                  </label>
                  <input
                    name="telefonoSecundario"
                    className="app-input mt-2 w-full px-4 py-3 text-sm"
                    placeholder={t("admin.customers.new.placeholders.phone")}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <h3 className="text-sm font-semibold text-slate-800">
                {t("admin.customers.new.sections.account.title")}
              </h3>
              <p className="text-xs text-slate-500">
                {t("admin.customers.new.sections.account.subtitle")}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("admin.customers.new.fields.status")}
                  </label>
                  <select
                    name="estadoCuenta"
                    defaultValue="ACTIVE"
                    className="app-input mt-2 w-full bg-white px-4 py-3 text-sm"
                  >
                    <option value="ACTIVE">{t("common.status.active")}</option>
                    <option value="INACTIVE">{t("common.status.inactive")}</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("admin.customers.new.fields.type")}
                  </label>
                  <select
                    name="tipoCliente"
                    defaultValue="RESIDENTIAL"
                    className="app-input mt-2 w-full bg-white px-4 py-3 text-sm"
                  >
                    <option value="RESIDENTIAL">
                      {t("admin.customers.types.residential")}
                    </option>
                    <option value="COMMERCIAL">
                      {t("admin.customers.types.commercial")}
                    </option>
                  </select>
                </div>
              </div>
              <label className="mt-3 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-xs text-sky-800">
                <input
                  type="checkbox"
                  name="allowWeekendBooking"
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  {t("admin.customers.new.fields.allowWeekendBooking")}
                </span>
              </label>
            </div>
          </div>

          <div className={review ? "hidden" : "space-y-6"}>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <h3 className="text-sm font-semibold text-slate-800">
                {t("address.sectionTitle")}
              </h3>
              <p className="text-xs text-slate-500">
                {t("address.sectionSubtitle")}
              </p>
              <div className="mt-4">
                <AddressAutocomplete />
              </div>
              <label className="mt-3 flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-xs text-sky-800">
                <input
                  type="checkbox"
                  name="propiedadMismaDireccion"
                  className="mt-0.5 h-4 w-4"
                  defaultChecked
                />
                <span>
                  {t("admin.customers.new.fields.sameAddressProperty")}
                </span>
              </label>
              <p className="mt-2 text-[11px] text-slate-500">
                {t("admin.customers.new.fields.sameAddressPropertyHint")}
              </p>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t("common.labels.notes")}
              </label>
              <textarea
                name="notas"
                className="app-input mt-2 min-h-[90px] w-full px-4 py-3 text-sm"
                placeholder={t("admin.customers.new.placeholders.notes")}
              />
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
              <input
                type="checkbox"
                name="enviarInvitacion"
                className="h-4 w-4"
              />
              <span>
                {t("admin.customers.new.fields.sendInvite")}
              </span>
            </label>
            <p className="text-[11px] text-slate-500">
              {t("admin.customers.new.fields.inviteHint")}
            </p>
          </div>

          {review ? null : (
            <button
              type="submit"
              className="app-button-primary inline-flex w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold lg:col-span-2"
            >
              {t("admin.customers.new.actions.review")}
            </button>
          )}
        </form>
      </div>
    </AppModal>
  );

  const bulkInviteModal = (
    <AppModal
      open={isBulkInviteOpen}
      onClose={closeBulkInviteModal}
      titleId={bulkInviteTitleId}
      zIndexClass={BULK_INVITE_MODAL_Z_INDEX_CLASS}
      layerClassName={MODAL_LAYER_CLASS}
      cardClassName={BULK_INVITE_MODAL_CARD_CLASS}
      closeOnBackdrop={!isBulkInviting}
      closeOnEscape={!isBulkInviting}
    >
      {bulkInviteState ? (
        <div className="app-modal-scroll modal-scroll max-h-[90dvh] overflow-y-auto p-5 pr-4 sm:p-6 sm:pr-5">
          <div className="app-modal-header">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
                {t("admin.customers.overview.bulkInvite.kicker")}
              </p>
              <h2 id={bulkInviteTitleId} className="text-lg font-semibold">
                {t("admin.customers.overview.bulkInvite.title")}
              </h2>
              <p className="text-sm text-slate-500">
                {t("admin.customers.overview.bulkInvite.subtitle")}
              </p>
            </div>
            <button
              type="button"
              onClick={closeBulkInviteModal}
              className="app-modal-close"
              aria-label={t("common.actions.close")}
              title={t("common.actions.close")}
              disabled={isBulkInviting}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="h-4 w-4"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 6l12 12M18 6l-12 12"
                />
              </svg>
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div
              aria-live="polite"
              className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p className="font-semibold text-slate-800">
                  {bulkInviteState.message}
                </p>
                <p className="text-slate-500">
                  {bulkInviteState.total > 0
                    ? t("admin.customers.overview.bulkInvite.progressCount", {
                        completed: bulkInviteState.completed,
                        total: bulkInviteState.total,
                      })
                    : t("admin.customers.overview.bulkInvite.preparingCount")}
                </p>
              </div>

              <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    bulkInviteState.phase === "error"
                      ? "bg-rose-500"
                      : bulkInviteState.phase === "finished"
                        ? "bg-emerald-500"
                        : "bg-sky-500"
                  }`}
                  style={{
                    width:
                      bulkInviteState.total > 0
                        ? `${Math.max(
                            6,
                            Math.round(
                              (bulkInviteState.completed / bulkInviteState.total) * 100
                            )
                          )}%`
                        : bulkInviteState.phase === "loading"
                          ? "20%"
                          : "100%",
                  }}
                />
              </div>

              {bulkInviteState.currentCustomerName ? (
                <p className="mt-3 text-sm text-slate-600">
                  {t("admin.customers.overview.bulkInvite.currentCustomer", {
                    name: bulkInviteState.currentCustomerName,
                  })}
                </p>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-700">
                  {t("admin.customers.overview.bulkInvite.sent")}
                </p>
                <p className="mt-2 text-2xl font-semibold text-emerald-900">
                  {bulkInviteState.successCount}
                </p>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-rose-700">
                  {t("admin.customers.overview.bulkInvite.failed")}
                </p>
                <p className="mt-2 text-2xl font-semibold text-rose-900">
                  {bulkInviteState.failedCount}
                </p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-700">
                  {t("admin.customers.overview.bulkInvite.skipped")}
                </p>
                <p className="mt-2 text-2xl font-semibold text-amber-900">
                  {bulkInviteState.skippedCount}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={closeBulkInviteModal}
              disabled={isBulkInviting}
              className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] ${
                isBulkInviting
                  ? "cursor-wait border border-slate-200 bg-slate-100 text-slate-400"
                  : "border border-slate-200 bg-white text-slate-700 transition hover:border-slate-300"
              }`}
            >
              {t("common.actions.close")}
            </button>
          </div>
        </div>
      ) : null}
    </AppModal>
  );

  return (
    <>
      <CustomersOverview
        rows={rows}
        summary={summary}
        pagination={pagination}
        filters={filters}
        onCreate={openCreateModal}
        showInviteAllInactive={showInviteAllInactive}
        isBulkInviting={isBulkInviting}
        onInviteAllInactive={sendBulkInvites}
      />
      {modal}
      {bulkInviteModal}
    </>
  );
}


