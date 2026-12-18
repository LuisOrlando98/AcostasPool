"use client";

import Link from "next/link";
import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import StatCard from "@/components/ui/StatCard";
import { useI18n } from "@/i18n/client";
import {
  SERVICE_NOTICE_MESSAGE_MAX,
  SERVICE_NOTICE_NAME_TOKEN,
  SERVICE_NOTICE_SUBJECT_MAX,
  personalizeNoticeText,
} from "@/lib/notices/service-notice";
import { formatInBusinessTimeZone } from "@/lib/timezone";

export type InfoCenterTab = "notes" | "coverage" | "notices";

type TechNoteRow = {
  jobId: string;
  customerId: string;
  customerName: string;
  address: string;
  technicianName: string | null;
  note: string;
  notedAtIso: string;
  reviewedAtIso: string | null;
};

type CustomerWithoutPlan = {
  id: string;
  name: string;
  email: string;
  phone: string;
};

type PlanWithoutTechnician = {
  planId: string;
  planName: string;
  frequency: string;
  nextRunIso: string;
  customerId: string;
  customerName: string;
  address: string;
};

type Recipient = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  /** Técnicos de sus planes recurrentes activos. */
  technicianIds: string[];
  /** Días de ruta (0 = domingo) de sus planes recurrentes activos. */
  weekdays: number[];
};

type UpcomingJob = {
  customerId: string;
  dateKey: string;
  technicianId: string | null;
};

type NoticeHistoryEntry = {
  id: string;
  createdAtIso: string;
  actorName: string | null;
  subject: string;
  message: string;
  recipients: number;
  source: string;
};

type InfoCenterClientProps = {
  initialTab: InfoCenterTab;
  notes: TechNoteRow[];
  customersWithoutPlan: CustomerWithoutPlan[];
  plansWithoutTechnician: PlanWithoutTechnician[];
  recipients: Recipient[];
  upcomingJobs: UpcomingJob[];
  technicians: { id: string; name: string }[];
  history: NoticeHistoryEntry[];
  setTechNoteReviewedAction: (jobId: string, reviewed: boolean) => Promise<void>;
  markAllTechNotesReviewedAction: () => Promise<void>;
};

type NoticeResult = { recipients: number; emailQueued: number; withoutEmail: number };

const WEEKDAY_INDEXES = [0, 1, 2, 3, 4, 5, 6] as const;
/** Domingo 4 de enero de 2026 (UTC): base para nombrar los días de la semana. */
const WEEKDAY_BASE_UTC_MS = Date.UTC(2026, 0, 4, 12);
const MS_PER_DAY = 86_400_000;
const FIELD_LABEL_CLASS =
  "text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500";

export default function InfoCenterClient({
  initialTab,
  notes,
  customersWithoutPlan,
  plansWithoutTechnician,
  recipients,
  upcomingJobs,
  technicians,
  history,
  setTechNoteReviewedAction,
  markAllTechNotesReviewedAction,
}: InfoCenterClientProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const fieldIdBase = useId();
  const [tab, setTab] = useState<InfoCenterTab>(initialTab);
  const [isPending, startTransition] = useTransition();
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [showReviewed, setShowReviewed] = useState(false);

  // Avisos: filtros, selección y redacción.
  const [search, setSearch] = useState("");
  const [techFilter, setTechFilter] = useState("ALL");
  const [weekdayFilter, setWeekdayFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<NoticeResult | null>(null);

  const pendingNotes = useMemo(() => notes.filter((note) => !note.reviewedAtIso), [notes]);
  const reviewedNotes = useMemo(() => notes.filter((note) => note.reviewedAtIso), [notes]);
  const coverageCount = customersWithoutPlan.length + plansWithoutTechnician.length;

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
    return WEEKDAY_INDEXES.map((index) =>
      formatter.format(new Date(WEEKDAY_BASE_UTC_MS + index * MS_PER_DAY))
    );
  }, [locale]);

  const filteredRecipients = useMemo(() => {
    const query = search.trim().toLowerCase();
    const jobsOnDate = dateFilter
      ? upcomingJobs.filter((job) => job.dateKey === dateFilter)
      : null;
    const customersOnDate = jobsOnDate
      ? new Set(
          jobsOnDate
            .filter((job) => techFilter === "ALL" || job.technicianId === techFilter)
            .map((job) => job.customerId)
        )
      : null;
    return recipients.filter((recipient) => {
      if (!includeInactive && !recipient.active) {
        return false;
      }
      if (customersOnDate) {
        if (!customersOnDate.has(recipient.id)) {
          return false;
        }
      } else if (techFilter !== "ALL" && !recipient.technicianIds.includes(techFilter)) {
        return false;
      }
      if (weekdayFilter !== "ALL" && !recipient.weekdays.includes(Number(weekdayFilter))) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        recipient.name.toLowerCase().includes(query) ||
        recipient.email.toLowerCase().includes(query)
      );
    });
  }, [dateFilter, includeInactive, recipients, search, techFilter, upcomingJobs, weekdayFilter]);

  const allFilteredSelected =
    filteredRecipients.length > 0 &&
    filteredRecipients.every((recipient) => selectedIds.has(recipient.id));
  const selectedRecipients = useMemo(
    () => recipients.filter((recipient) => selectedIds.has(recipient.id)),
    [recipients, selectedIds]
  );
  const selectedWithoutEmail = selectedRecipients.filter(
    (recipient) => !recipient.email.trim()
  ).length;
  const canSend =
    selectedRecipients.length > 0 && subject.trim().length > 0 && message.trim().length > 0;
  const previewName = selectedRecipients[0]?.name ?? t("admin.info.notices.previewName");

  const formatDateTime = (iso: string) =>
    formatInBusinessTimeZone(new Date(iso), locale, {
      dateStyle: "medium",
      timeStyle: "short",
    });

  const toggleRecipient = (id: string) => {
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

  const toggleAllFiltered = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const recipient of filteredRecipients) {
        if (allFilteredSelected) {
          next.delete(recipient.id);
        } else {
          next.add(recipient.id);
        }
      }
      return next;
    });
  };

  const setNoteReviewed = (jobId: string, reviewed: boolean) => {
    setBusyNoteId(jobId);
    startTransition(async () => {
      await setTechNoteReviewedAction(jobId, reviewed);
      setBusyNoteId(null);
      router.refresh();
    });
  };

  const markAllReviewed = () => {
    startTransition(async () => {
      await markAllTechNotesReviewedAction();
      router.refresh();
    });
  };

  const sendNotice = async () => {
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch("/api/admin/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          customerIds: [...selectedIds],
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (NoticeResult & { ok?: boolean })
        | null;
      if (!res.ok || !data?.ok) {
        setSendError(t("admin.info.notices.sendError"));
        return;
      }
      setSendResult({
        recipients: data.recipients,
        emailQueued: data.emailQueued,
        withoutEmail: data.withoutEmail,
      });
      setConfirmOpen(false);
      setSelectedIds(new Set());
      setSubject("");
      setMessage("");
      router.refresh();
    } catch {
      setSendError(t("admin.info.notices.sendError"));
    } finally {
      setSending(false);
    }
  };

  const tabs: { key: InfoCenterTab; label: string; count: number | null }[] = [
    { key: "notes", label: t("admin.info.tabs.notes"), count: pendingNotes.length },
    { key: "coverage", label: t("admin.info.tabs.coverage"), count: coverageCount },
    { key: "notices", label: t("admin.info.tabs.notices"), count: null },
  ];

  const renderNote = (note: TechNoteRow) => {
    const reviewed = Boolean(note.reviewedAtIso);
    return (
      <article
        key={note.jobId}
        className={`rounded-2xl border px-4 py-3 sm:px-5 ${
          reviewed ? "border-slate-200 bg-white" : "border-amber-300 bg-amber-50"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/admin/customers/${note.customerId}`}
                className="font-semibold text-slate-900 hover:underline"
              >
                {note.customerName}
              </Link>
              <span
                className="app-chip px-2.5 py-1 text-[11px]"
                data-tone={reviewed ? "success" : "warning"}
              >
                {reviewed
                  ? t("admin.info.notes.reviewedChip")
                  : t("admin.info.notes.pendingChip")}
              </span>
            </div>
            <p className="mt-0.5 break-words text-xs text-slate-500">{note.address}</p>
          </div>
          <p className="shrink-0 text-right text-xs text-slate-500">
            <span className="block font-semibold text-slate-700">
              {note.technicianName ?? t("jobs.detail.noTech")}
            </span>
            {formatDateTime(note.notedAtIso)}
          </p>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800">
          {note.note || t("admin.info.notes.emptyNote")}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Link
            href={`/admin/routes/${note.jobId}`}
            className="app-button-ghost px-3 py-1.5 text-xs font-semibold"
          >
            {t("admin.info.notes.viewJob")}
          </Link>
          <button
            type="button"
            disabled={isPending}
            onClick={() => setNoteReviewed(note.jobId, !reviewed)}
            className={`${
              reviewed ? "app-button-secondary" : "app-button-primary"
            } px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {busyNoteId === note.jobId
              ? t("common.feedback.saving")
              : reviewed
                ? t("admin.info.notes.reopen")
                : t("admin.info.notes.markReviewed")}
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={t("admin.info.stats.pendingNotes")}
          value={String(pendingNotes.length)}
          helper={t("admin.info.stats.pendingNotesHelper")}
          tone={pendingNotes.length > 0 ? "warning" : "success"}
        />
        <StatCard
          label={t("admin.info.stats.withoutPlan")}
          value={String(customersWithoutPlan.length)}
          helper={t("admin.info.stats.withoutPlanHelper")}
          tone={customersWithoutPlan.length > 0 ? "warning" : "success"}
        />
        <StatCard
          label={t("admin.info.stats.withoutTechnician")}
          value={String(plansWithoutTechnician.length)}
          helper={t("admin.info.stats.withoutTechnicianHelper")}
          tone={plansWithoutTechnician.length > 0 ? "danger" : "success"}
        />
        <StatCard
          label={t("admin.info.stats.noticesSent")}
          value={String(history.length)}
          helper={t("admin.info.stats.noticesSentHelper")}
          tone="info"
        />
      </section>

      <div
        role="tablist"
        aria-label={t("admin.info.title")}
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`app-chip inline-flex shrink-0 items-center gap-2 px-4 py-2 text-xs font-semibold transition ${
              tab === item.key ? "bg-slate-900 text-white" : ""
            }`}
          >
            {item.label}
            {item.count !== null && item.count > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-slate-900">
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === "notes" ? (
        <section className="app-card p-4 shadow-contrast sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {t("admin.info.notes.title")}
              </h2>
              <p className="text-sm text-slate-500">{t("admin.info.notes.subtitle")}</p>
            </div>
            {pendingNotes.length > 1 ? (
              <button
                type="button"
                disabled={isPending}
                onClick={markAllReviewed}
                className="app-button-secondary px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("admin.info.notes.markAll")}
              </button>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            {pendingNotes.length === 0 ? (
              <p className="app-callout px-4 py-3 text-sm" data-tone="success">
                {t("admin.info.notes.empty")}
              </p>
            ) : (
              pendingNotes.map(renderNote)
            )}
          </div>

          {reviewedNotes.length > 0 ? (
            <div className="mt-6">
              <button
                type="button"
                onClick={() => setShowReviewed((current) => !current)}
                aria-expanded={showReviewed}
                className="app-button-ghost px-3 py-1.5 text-xs font-semibold"
              >
                {showReviewed
                  ? t("admin.info.notes.hideReviewed")
                  : t("admin.info.notes.showReviewed", { count: reviewedNotes.length })}
              </button>
              {showReviewed ? (
                <div className="mt-3 space-y-3">{reviewedNotes.map(renderNote)}</div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "coverage" ? (
        <div className="grid gap-6 xl:grid-cols-2">
          <section className="app-card p-4 shadow-contrast sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              {t("admin.info.coverage.withoutPlanTitle")}
            </h2>
            <p className="text-sm text-slate-500">
              {t("admin.info.coverage.withoutPlanSubtitle")}
            </p>
            <div className="mt-4 space-y-2">
              {customersWithoutPlan.length === 0 ? (
                <p className="app-callout px-4 py-3 text-sm" data-tone="success">
                  {t("admin.info.coverage.withoutPlanEmpty")}
                </p>
              ) : (
                customersWithoutPlan.map((customer) => (
                  <div
                    key={customer.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{customer.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {[customer.email, customer.phone].filter(Boolean).join(" / ") ||
                          t("admin.routes.labels.noContact")}
                      </p>
                    </div>
                    <Link
                      href={`/admin/customers/${customer.id}`}
                      className="app-button-secondary shrink-0 px-3 py-1.5 text-xs font-semibold"
                    >
                      {t("admin.info.coverage.createPlan")}
                    </Link>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="app-card p-4 shadow-contrast sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              {t("admin.info.coverage.withoutTechnicianTitle")}
            </h2>
            <p className="text-sm text-slate-500">
              {t("admin.info.coverage.withoutTechnicianSubtitle")}
            </p>
            <div className="mt-4 space-y-2">
              {plansWithoutTechnician.length === 0 ? (
                <p className="app-callout px-4 py-3 text-sm" data-tone="success">
                  {t("admin.info.coverage.withoutTechnicianEmpty")}
                </p>
              ) : (
                plansWithoutTechnician.map((plan) => (
                  <div
                    key={plan.planId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {plan.customerName}
                      </p>
                      <p className="truncate text-xs text-slate-600">{plan.address}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t("admin.info.coverage.nextVisit", {
                          date: formatInBusinessTimeZone(new Date(plan.nextRunIso), locale, {
                            weekday: "long",
                            month: "short",
                            day: "numeric",
                          }),
                        })}
                      </p>
                    </div>
                    <Link
                      href={`/admin/customers/${plan.customerId}`}
                      className="app-button-secondary shrink-0 px-3 py-1.5 text-xs font-semibold"
                    >
                      {t("admin.info.coverage.assignTechnician")}
                    </Link>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      ) : null}

      {tab === "notices" ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <section className="app-card p-4 shadow-contrast sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              {t("admin.info.notices.recipientsTitle")}
            </h2>
            <p className="text-sm text-slate-500">
              {t("admin.info.notices.recipientsSubtitle")}
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor={`${fieldIdBase}-search`} className={FIELD_LABEL_CLASS}>
                  {t("common.actions.search")}
                </label>
                <input
                  id={`${fieldIdBase}-search`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("admin.info.notices.searchPlaceholder")}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor={`${fieldIdBase}-date`} className={FIELD_LABEL_CLASS}>
                  {t("admin.info.notices.filterDate")}
                </label>
                <input
                  id={`${fieldIdBase}-date`}
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor={`${fieldIdBase}-tech`} className={FIELD_LABEL_CLASS}>
                  {t("admin.info.notices.filterTechnician")}
                </label>
                <select
                  id={`${fieldIdBase}-tech`}
                  value={techFilter}
                  onChange={(event) => setTechFilter(event.target.value)}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                >
                  <option value="ALL">{t("admin.routes.filters.allTechnicians")}</option>
                  {technicians.map((tech) => (
                    <option key={tech.id} value={tech.id}>
                      {tech.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${fieldIdBase}-weekday`} className={FIELD_LABEL_CLASS}>
                  {t("admin.info.notices.filterWeekday")}
                </label>
                <select
                  id={`${fieldIdBase}-weekday`}
                  value={weekdayFilter}
                  onChange={(event) => setWeekdayFilter(event.target.value)}
                  className="app-input mt-1.5 w-full px-3 py-2.5 text-sm capitalize"
                >
                  <option value="ALL">{t("admin.info.notices.allWeekdays")}</option>
                  {WEEKDAY_INDEXES.map((index) => (
                    <option key={index} value={String(index)}>
                      {weekdayLabels[index]}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(event) => setIncludeInactive(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {t("admin.info.notices.includeInactive")}
              </label>
            </div>
            {dateFilter ? (
              <p className="mt-2 text-xs text-slate-500">
                {t("admin.info.notices.filterDateHelper")}
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAllFiltered}
                  disabled={filteredRecipients.length === 0}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {t("admin.info.notices.selectAll", { count: filteredRecipients.length })}
              </label>
              <div className="flex items-center gap-2">
                <span className="app-chip px-3 py-1 text-xs" data-tone="info">
                  {t("admin.info.notices.selectedCount", { count: selectedIds.size })}
                </span>
                {selectedIds.size > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="app-button-ghost px-3 py-1.5 text-xs font-semibold"
                  >
                    {t("admin.info.notices.clearSelection")}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mt-3 max-h-[28rem] overflow-y-auto rounded-2xl border border-slate-200 bg-white">
              {filteredRecipients.length === 0 ? (
                <p className="m-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  {t("admin.info.notices.noRecipients")}
                </p>
              ) : (
                filteredRecipients.map((recipient, index) => (
                  <label
                    key={recipient.id}
                    className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-slate-50 ${
                      index === 0 ? "" : "border-t border-slate-100"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(recipient.id)}
                      onChange={() => toggleRecipient(recipient.id)}
                      className="h-4 w-4 shrink-0 rounded border-slate-300"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">
                        {recipient.name}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {recipient.email.trim() || t("admin.info.notices.noEmail")}
                      </span>
                    </span>
                    {!recipient.active ? (
                      <span className="app-chip shrink-0 px-2 py-0.5 text-[11px]">
                        {t("common.status.inactive")}
                      </span>
                    ) : null}
                  </label>
                ))
              )}
            </div>
          </section>

          <div className="space-y-6">
            <section className="app-card p-4 shadow-contrast sm:p-6">
              <h2 className="text-lg font-semibold text-slate-900">
                {t("admin.info.notices.composeTitle")}
              </h2>
              <p className="text-sm text-slate-500">
                {t("admin.info.notices.composeSubtitle")}
              </p>

              {sendResult ? (
                <p className="app-callout mt-4 px-4 py-3 text-sm" data-tone="success" role="status">
                  {t("admin.info.notices.sent", {
                    count: sendResult.recipients,
                    emails: sendResult.emailQueued,
                  })}
                  {sendResult.withoutEmail > 0
                    ? ` ${t("admin.info.notices.sentWithoutEmail", {
                        count: sendResult.withoutEmail,
                      })}`
                    : ""}
                </p>
              ) : null}

              <div className="mt-4 space-y-3">
                <div>
                  <label htmlFor={`${fieldIdBase}-subject`} className={FIELD_LABEL_CLASS}>
                    {t("admin.info.notices.subject")}
                  </label>
                  <input
                    id={`${fieldIdBase}-subject`}
                    value={subject}
                    maxLength={SERVICE_NOTICE_SUBJECT_MAX}
                    onChange={(event) => {
                      setSubject(event.target.value);
                      setSendResult(null);
                    }}
                    placeholder={t("admin.info.notices.subjectPlaceholder")}
                    className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor={`${fieldIdBase}-message`} className={FIELD_LABEL_CLASS}>
                    {t("admin.info.notices.message")}
                  </label>
                  <textarea
                    id={`${fieldIdBase}-message`}
                    value={message}
                    rows={7}
                    maxLength={SERVICE_NOTICE_MESSAGE_MAX}
                    onChange={(event) => {
                      setMessage(event.target.value);
                      setSendResult(null);
                    }}
                    placeholder={t("admin.info.notices.messagePlaceholder")}
                    className="app-input mt-1.5 w-full px-3 py-2.5 text-sm"
                  />
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setMessage((current) => `${current}${SERVICE_NOTICE_NAME_TOKEN}`)
                      }
                      className="app-button-ghost px-2.5 py-1 text-[11px] font-semibold"
                    >
                      {t("admin.info.notices.insertName")}
                    </button>
                    <span className="text-[11px] text-slate-400">
                      {message.length}/{SERVICE_NOTICE_MESSAGE_MAX}
                    </span>
                  </div>
                </div>
              </div>

              {message.trim() ? (
                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className={FIELD_LABEL_CLASS}>{t("admin.info.notices.preview")}</p>
                  <p className="mt-2 text-sm font-semibold text-slate-900">
                    {personalizeNoticeText(subject, previewName) || "-"}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                    {personalizeNoticeText(message, previewName)}
                  </p>
                </div>
              ) : null}

              <p className="mt-4 text-xs text-slate-500">
                {t("admin.info.notices.deliveryHelper")}
              </p>
              <button
                type="button"
                disabled={!canSend}
                onClick={() => {
                  setSendError(null);
                  setConfirmOpen(true);
                }}
                className="app-button-primary mt-3 w-full px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t("admin.info.notices.send", { count: selectedRecipients.length })}
              </button>
            </section>

            <section className="app-card p-4 shadow-contrast sm:p-6">
              <h2 className="text-lg font-semibold text-slate-900">
                {t("admin.info.notices.historyTitle")}
              </h2>
              <div className="mt-4 space-y-3">
                {history.length === 0 ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                    {t("admin.info.notices.historyEmpty")}
                  </p>
                ) : (
                  history.map((entry) => (
                    <details
                      key={entry.id}
                      className="rounded-2xl border border-slate-200 bg-white px-4 py-3"
                    >
                      <summary className="cursor-pointer list-none">
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0 truncate text-sm font-semibold text-slate-900">
                            {entry.subject || "-"}
                          </span>
                          <span className="app-chip shrink-0 px-2.5 py-0.5 text-[11px]" data-tone="info">
                            {t("admin.info.notices.historyRecipients", {
                              count: entry.recipients,
                            })}
                          </span>
                        </span>
                        <span className="mt-1 block text-xs text-slate-500">
                          {[
                            formatDateTime(entry.createdAtIso),
                            entry.actorName,
                            entry.source === "DAY_CHANGE"
                              ? t("admin.info.notices.sourceDayChange")
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" - ")}
                        </span>
                      </summary>
                      <p className="mt-3 whitespace-pre-wrap break-words border-t border-slate-100 pt-3 text-sm text-slate-700">
                        {entry.message}
                      </p>
                    </details>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title={t("admin.info.notices.confirmTitle")}
        description={t("admin.info.notices.confirmDescription", {
          count: selectedRecipients.length,
        })}
        confirmLabel={t("common.actions.send")}
        busy={sending}
        error={sendError}
        onConfirm={() => void sendNotice()}
        onCancel={() => setConfirmOpen(false)}
      >
        {selectedWithoutEmail > 0 ? (
          <p className="app-callout mt-3 px-3 py-2 text-xs" data-tone="warning">
            {t("admin.info.notices.confirmWithoutEmail", { count: selectedWithoutEmail })}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
