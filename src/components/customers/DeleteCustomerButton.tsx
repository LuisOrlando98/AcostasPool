"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useFormStatus } from "react-dom";
import { useI18n } from "@/i18n/client";
import { lockBodyScroll } from "@/lib/ui/body-scroll-lock";

export type DeletionImpact = {
  customerId: string;
  name: string;
  email: string;
  hasPortalUser: boolean;
  properties: number;
  jobs: number;
  photos: number;
  servicePlans: number;
  invoices: number;
  documents: number;
  notifications: number;
  emailLogs: number;
};

type Props = {
  customerId: string;
  impact?: DeletionImpact | null;
  deleteCustomerAction: (formData: FormData) => Promise<void>;
  className: string;
};

function SubmitDeleteButton({
  idleLabel,
  pendingLabel,
  className,
  disabled,
}: {
  idleLabel: string;
  pendingLabel: string;
  className: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending || disabled} className={className}>
      {pending ? pendingLabel : idleLabel}
    </button>
  );
}

export default function DeleteCustomerButton({
  customerId,
  impact,
  deleteCustomerAction,
  className,
}: Props) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [confirmationText, setConfirmationText] = useState("");
  const keyword = locale === "es" ? "eliminar" : "delete";
  const pendingLabel = locale === "es" ? "Eliminando..." : "Deleting...";
  const modalKicker = locale === "es" ? "Accion permanente" : "Permanent action";
  const modalTitle =
    locale === "es" ? "Eliminar este cliente?" : "Delete this customer?";
  const modalDescription =
    locale === "es"
      ? impact
        ? `Estas a punto de eliminar permanentemente a ${impact.name}. Junto con el cliente se borrara todo lo siguiente:`
        : "Estas a punto de eliminar permanentemente este cliente, su portal de usuario, propiedades, trabajos, facturas, planes, documentos y cualquier registro historico relacionado."
      : impact
        ? `You are about to permanently delete ${impact.name}. Along with the customer, all of the following will be erased:`
        : "You are about to permanently delete this customer, their portal user, properties, jobs, invoices, plans, documents, and any related historical records.";
  const impactItems = impact
    ? ([
        impact.hasPortalUser
          ? locale === "es"
            ? "Su cuenta de acceso al portal de clientes"
            : "Their customer portal account"
          : null,
        [
          impact.properties,
          locale === "es" ? "propiedades / piscinas" : "properties / pools",
        ],
        [
          impact.jobs,
          locale === "es"
            ? "trabajos (historial de servicios)"
            : "jobs (service history)",
        ],
        [
          impact.photos,
          locale === "es" ? "fotos de trabajos" : "job photos",
        ],
        [
          impact.servicePlans,
          locale === "es" ? "planes de servicio recurrentes" : "recurring service plans",
        ],
        [
          impact.invoices,
          locale === "es" ? "facturas y sus PDF" : "invoices and their PDFs",
        ],
        [
          impact.documents,
          locale === "es"
            ? "documentos y archivos del repositorio"
            : "documents and repository files",
        ],
        [
          impact.notifications,
          locale === "es" ? "notificaciones" : "notifications",
        ],
        [
          impact.emailLogs,
          locale === "es" ? "correos del historial" : "email history records",
        ],
      ] as (string | [number, string] | null)[])
        .filter((item): item is string | [number, string] => {
          if (item === null) return false;
          return typeof item === "string" || item[0] > 0;
        })
        .map((item) =>
          typeof item === "string" ? item : `${item[0]} ${item[1]}`
        )
    : [];
  const inputLabel =
    locale === "es"
      ? 'Escribe "eliminar" para continuar'
      : 'Type "delete" to continue';
  const cancelLabel = locale === "es" ? "Cancelar" : "Cancel";
  const helperLabel =
    locale === "es"
      ? "Esta accion no se puede deshacer."
      : "This action cannot be undone.";
  const matchesKeyword = useMemo(
    () => confirmationText.trim().toLowerCase() === keyword,
    [confirmationText, keyword]
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const unlock = lockBodyScroll();
    return () => unlock();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setConfirmationText("");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const closeModal = () => {
    setOpen(false);
    setConfirmationText("");
  };

  const modal =
    typeof document !== "undefined" && open
      ? createPortal(
          <div className="app-modal-layer fixed inset-0 z-[2600] flex items-center justify-center overflow-y-auto p-3 sm:p-6">
            <button
              type="button"
              className="app-modal-backdrop absolute inset-0 bg-slate-900/60"
              aria-label={t("common.actions.close")}
              onClick={closeModal}
            />
            <div className="app-modal-card relative z-10 w-full max-w-xl overflow-hidden rounded-3xl border border-rose-200 bg-white shadow-2xl">
              <div className="app-modal-scroll modal-scroll max-h-[90vh] overflow-y-auto p-5 pr-4 sm:p-6 sm:pr-5">
                <div className="app-modal-header flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-rose-400">
                      {modalKicker}
                    </p>
                    <h2 className="mt-2 text-lg font-semibold text-slate-900">
                      {modalTitle}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      {modalDescription}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeModal}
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

                {impactItems.length > 0 ? (
                  <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <ul className="space-y-1.5 text-sm text-slate-700">
                      {impactItems.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-slate-500">
                      {locale === "es"
                        ? "Los archivos asociados (fotos, PDFs de facturas y documentos) tambien se eliminaran del almacenamiento."
                        : "Associated files (photos, invoice PDFs, and documents) will also be removed from storage."}
                    </p>
                  </div>
                ) : null}

                <form action={deleteCustomerAction} className="mt-5 space-y-4">
                  <input type="hidden" name="customerId" value={customerId} />
                  <input type="hidden" name="confirmDelete" value="yes" />
                  <input
                    type="hidden"
                    name="typedConfirmation"
                    value={confirmationText.trim().toLowerCase()}
                  />

                  <div className="rounded-2xl border border-rose-100 bg-rose-50 p-4">
                    <label className="text-xs font-semibold uppercase tracking-[0.16em] text-rose-700">
                      {inputLabel}
                    </label>
                    <input
                      value={confirmationText}
                      onChange={(event) => setConfirmationText(event.target.value)}
                      className="app-input mt-2 w-full border-rose-200 px-4 py-3 text-sm"
                      autoFocus
                    />
                    <p className="mt-2 text-xs text-rose-700">{helperLabel}</p>
                  </div>

                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                    <button
                      type="button"
                      onClick={closeModal}
                      className="inline-flex items-center justify-center rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
                    >
                      {cancelLabel}
                    </button>
                    <SubmitDeleteButton
                      idleLabel={t("admin.customers.detail.actions.deleteCustomer")}
                      pendingLabel={pendingLabel}
                      className={`inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                        matchesKeyword
                          ? "border border-rose-200 bg-rose-600 text-white hover:bg-rose-700"
                          : "border border-slate-200 bg-slate-100 text-slate-400"
                      }`}
                      disabled={!matchesKeyword}
                    />
                  </div>
                </form>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 7.5l.7 10.2A2 2 0 0 0 10.2 19.5h3.6a2 2 0 0 0 2-1.8l.7-10.2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 11v4.5M14 11v4.5" />
        </svg>
        <span>{t("admin.customers.detail.actions.deleteCustomer")}</span>
      </button>
      {modal}
    </>
  );
}
