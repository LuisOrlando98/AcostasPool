"use client";

import { useId, useMemo, useState } from "react";
import AppModal from "@/components/ui/AppModal";
import { useI18n } from "@/i18n/client";
import {
  SERVICE_NOTICE_MESSAGE_MAX,
  SERVICE_NOTICE_SUBJECT_MAX,
} from "@/lib/notices/service-notice";

/**
 * Cambio puntual del día: selección múltiple de visitas de un día para pasarlas
 * a otro técnico y/o a otra fecha solo por esa vez, con aviso opcional a los
 * clientes afectados. Guarda con POST /api/routes/day-change.
 */

export type DayChangeJob = {
  id: string;
  /** yyyy-MM-dd en la zona de negocio. */
  dateKey: string;
  customerName: string;
  address: string;
  technicianId: string | null;
  technicianName: string | null;
  status: string;
};

type DayChangeModalProps = {
  open: boolean;
  onClose: () => void;
  /** Día preseleccionado (yyyy-MM-dd). */
  initialDate: string;
  /** Trabajos reales cargados en el calendario (el modal filtra por día). */
  jobs: DayChangeJob[];
  technicians: { id: string; name: string }[];
  /** Se llama tras aplicar el cambio para recargar los datos. */
  onApplied: () => void;
};

type DayChangeResponse = {
  ok?: boolean;
  applied?: string[];
  failed?: { id: string }[];
};

const KEEP_TECHNICIAN = "";
const FIELD_LABEL_CLASS =
  "text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500";

export default function DayChangeModal({
  open,
  onClose,
  initialDate,
  jobs,
  technicians,
  onApplied,
}: DayChangeModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const fieldIdBase = useId();
  const [dateKey, setDateKey] = useState(initialDate);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [technicianId, setTechnicianId] = useState(KEEP_TECHNICIAN);
  const [targetDate, setTargetDate] = useState("");
  const [notify, setNotify] = useState(true);
  const [subject, setSubject] = useState(() => t("admin.routes.dayChange.defaultSubject"));
  const [message, setMessage] = useState(() => t("admin.routes.dayChange.defaultMessage"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayJobs = useMemo(
    () => jobs.filter((job) => job.dateKey === dateKey && job.status !== "COMPLETED"),
    [dateKey, jobs]
  );
  const selectedJobs = dayJobs.filter((job) => selectedIds.has(job.id));
  const allSelected = dayJobs.length > 0 && selectedJobs.length === dayJobs.length;
  const effectiveTargetDate = targetDate && targetDate !== dateKey ? targetDate : "";
  const hasChange = technicianId !== KEEP_TECHNICIAN || effectiveTargetDate !== "";
  const noticeReady = !notify || (subject.trim().length > 0 && message.trim().length > 0);
  const canApply = selectedJobs.length > 0 && hasChange && noticeReady && !saving;

  const changeDate = (value: string) => {
    setDateKey(value);
    setSelectedIds(new Set());
    setError(null);
  };

  const toggleJob = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(dayJobs.map((job) => job.id)));
  };

  const apply = async () => {
    if (!canApply) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/routes/day-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          jobIds: selectedJobs.map((job) => job.id),
          ...(technicianId !== KEEP_TECHNICIAN ? { technicianId } : {}),
          ...(effectiveTargetDate ? { targetDate: effectiveTargetDate } : {}),
          ...(notify
            ? { notice: { subject: subject.trim(), message: message.trim() } }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as DayChangeResponse | null;
      const appliedCount = data?.applied?.length ?? 0;
      if (!res.ok && appliedCount === 0) {
        setError(t("admin.routes.dayChange.error"));
        return;
      }
      if (data?.failed && data.failed.length > 0) {
        // Parte se aplicó: se recargan los datos y se deja el aviso a la vista.
        setError(t("admin.routes.dayChange.partialError", { count: data.failed.length }));
        setSelectedIds(new Set());
        onApplied();
        return;
      }
      onApplied();
      onClose();
    } catch {
      setError(t("admin.routes.dayChange.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      titleId={titleId}
      layerClassName="overflow-y-auto p-3 sm:p-6"
      cardClassName="max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
    >
      <div className="border-b border-slate-200 px-4 py-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-lg font-semibold text-slate-900">
              {t("admin.routes.dayChange.title")}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {t("admin.routes.dayChange.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:border-slate-300 hover:text-slate-800"
            aria-label={t("common.actions.close")}
            title={t("common.actions.close")}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6l-12 12" />
            </svg>
          </button>
        </div>
      </div>

      <div className="max-h-[70dvh] space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
        <section>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <label htmlFor={`${fieldIdBase}-day`} className={FIELD_LABEL_CLASS}>
                {t("admin.routes.dayChange.date")}
              </label>
              <input
                id={`${fieldIdBase}-day`}
                type="date"
                value={dateKey}
                onChange={(event) => changeDate(event.target.value)}
                className="app-input mt-1.5 block px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                disabled={dayJobs.length === 0}
                className="h-4 w-4 rounded border-slate-300"
              />
              {t("admin.routes.dayChange.selectAll")}
              <span className="app-chip px-2.5 py-0.5 text-[11px]" data-tone="info">
                {t("admin.routes.dayChange.summary", { count: selectedJobs.length })}
              </span>
            </label>
          </div>

          <p className={`${FIELD_LABEL_CLASS} mt-4`}>{t("admin.routes.dayChange.jobsTitle")}</p>
          <div className="mt-2 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
            {dayJobs.length === 0 ? (
              <p className="m-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                {t("admin.routes.dayChange.noJobs")}
              </p>
            ) : (
              dayJobs.map((job, index) => (
                <label
                  key={job.id}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-slate-50 ${
                    index === 0 ? "" : "border-t border-slate-100"
                  } ${selectedIds.has(job.id) ? "bg-sky-50/70" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(job.id)}
                    onChange={() => toggleJob(job.id)}
                    className="h-4 w-4 shrink-0 rounded border-slate-300"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">
                      {job.customerName}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{job.address}</span>
                  </span>
                  <span
                    className="app-chip shrink-0 px-2.5 py-0.5 text-[11px]"
                    data-tone={job.technicianId ? undefined : "danger"}
                  >
                    {job.technicianName ?? t("admin.routes.dayChange.unassigned")}
                  </span>
                </label>
              ))
            )}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${fieldIdBase}-tech`} className={FIELD_LABEL_CLASS}>
              {t("admin.routes.dayChange.technician")}
            </label>
            <select
              id={`${fieldIdBase}-tech`}
              value={technicianId}
              onChange={(event) => setTechnicianId(event.target.value)}
              className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
            >
              <option value={KEEP_TECHNICIAN}>
                {t("admin.routes.dayChange.keepTechnician")}
              </option>
              {technicians.map((tech) => (
                <option key={tech.id} value={tech.id}>
                  {tech.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${fieldIdBase}-target`} className={FIELD_LABEL_CLASS}>
              {t("admin.routes.dayChange.targetDate")}
            </label>
            <input
              id={`${fieldIdBase}-target`}
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
              className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              {t("admin.routes.dayChange.keepDate")}
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={notify}
              onChange={(event) => setNotify(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900">
                {t("admin.routes.dayChange.notifyTitle")}
              </span>
              <span className="block text-xs text-slate-500">
                {t("admin.routes.dayChange.notifyHelper")}
              </span>
            </span>
          </label>
          {notify ? (
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor={`${fieldIdBase}-subject`} className={FIELD_LABEL_CLASS}>
                  {t("admin.routes.dayChange.subject")}
                </label>
                <input
                  id={`${fieldIdBase}-subject`}
                  value={subject}
                  maxLength={SERVICE_NOTICE_SUBJECT_MAX}
                  onChange={(event) => setSubject(event.target.value)}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor={`${fieldIdBase}-message`} className={FIELD_LABEL_CLASS}>
                  {t("admin.routes.dayChange.message")}
                </label>
                <textarea
                  id={`${fieldIdBase}-message`}
                  value={message}
                  rows={6}
                  maxLength={SERVICE_NOTICE_MESSAGE_MAX}
                  onChange={(event) => setMessage(event.target.value)}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                />
              </div>
            </div>
          ) : null}
        </section>

        {error ? (
          <p className="app-callout px-4 py-3 text-sm" data-tone="danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="app-button-ghost w-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] sm:w-auto"
        >
          {t("common.actions.cancel")}
        </button>
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          {selectedJobs.length > 0 && !hasChange ? (
            <p className="text-[11px] text-slate-500">
              {t("admin.routes.dayChange.needChange")}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => void apply()}
            disabled={!canApply}
            className="app-button-primary w-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {saving
              ? t("admin.routes.dayChange.applying")
              : t("admin.routes.dayChange.apply", { count: selectedJobs.length })}
          </button>
        </div>
      </div>
    </AppModal>
  );
}
