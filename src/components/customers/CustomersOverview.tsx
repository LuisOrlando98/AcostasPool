"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppModal from "@/components/ui/AppModal";
import { useI18n } from "@/i18n/client";
import { formatUsPhone } from "@/lib/phones";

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

type SortKey = "name" | "jobs" | "properties";

type DraftFilters = {
  query: string;
  status: string;
  portal: string;
  sort: SortKey;
};

const FILTERS_MODAL_Z_INDEX_CLASS = "z-[2400]";
const FILTERS_MODAL_LAYER_CLASS = "overflow-y-auto p-3 sm:p-6";
const FILTERS_MODAL_CARD_CLASS =
  "max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl";

export default function CustomersOverview({
  rows,
  summary,
  pagination,
  filters,
  onCreate,
  showInviteAllInactive,
  isBulkInviting,
  onInviteAllInactive,
}: {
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
  onCreate?: () => void;
  showInviteAllInactive?: boolean;
  isBulkInviting?: boolean;
  onInviteAllInactive?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const filtersTitleId = useId();
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const activeQuery = filters.query;
  const activeStatus = filters.status;
  const activePortal = filters.portal;
  const activeSort = filters.sort as SortKey;
  const [draftFilters, setDraftFilters] = useState<DraftFilters>({
    query: activeQuery,
    status: activeStatus,
    portal: activePortal,
    sort: activeSort,
  });
  const clearFiltersLabel = t("admin.customers.overview.filters.clear");

  const pushFilters = (next: {
    query?: string;
    status?: string;
    portal?: string;
    sort?: string;
    page?: number;
  }) => {
    const params = new URLSearchParams();
    const nextQuery = next.query ?? activeQuery;
    const nextStatus = next.status ?? activeStatus;
    const nextPortal = next.portal ?? activePortal;
    const nextSort = next.sort ?? activeSort;
    const nextPage = next.page ?? pagination.page;

    if (nextQuery.trim()) {
      params.set("q", nextQuery.trim());
    }
    if (nextStatus && nextStatus !== "ALL") {
      params.set("status", nextStatus);
    }
    if (nextPortal && nextPortal !== "ALL") {
      params.set("portal", nextPortal);
    }
    if (nextSort && nextSort !== "name") {
      params.set("sort", nextSort);
    }
    if (nextPage && nextPage > 1) {
      params.set("page", String(nextPage));
    }

    const queryString = params.toString();
    router.push(queryString ? `/admin/customers?${queryString}` : "/admin/customers");
  };

  const hasActiveFilters =
    activeQuery.trim().length > 0 ||
    activeStatus !== "ALL" ||
    activePortal !== "ALL" ||
    activeSort !== "name";
  const activeFilterCount =
    (activeQuery.trim() ? 1 : 0) +
    (activeStatus !== "ALL" ? 1 : 0) +
    (activePortal !== "ALL" ? 1 : 0) +
    (activeSort !== "name" ? 1 : 0);

  const openFiltersModal = () => {
    setDraftFilters({
      query: activeQuery,
      status: activeStatus,
      portal: activePortal,
      sort: activeSort,
    });
    setIsFiltersOpen(true);
  };

  const applyFilters = () => {
    const nextQuery = draftFilters.query;
    const nextStatus = draftFilters.status || "ALL";
    const nextPortal = draftFilters.portal || "ALL";
    const nextSort = draftFilters.sort || "name";

    pushFilters({
      query: nextQuery,
      status: nextStatus,
      portal: nextPortal,
      sort: nextSort,
      page: 1,
    });
    setIsFiltersOpen(false);
  };

  const clearAllFilters = () => {
    const reset: DraftFilters = {
      query: "",
      status: "ALL",
      portal: "ALL",
      sort: "name",
    };
    setDraftFilters(reset);
    pushFilters({
      query: reset.query,
      status: reset.status,
      portal: reset.portal,
      sort: reset.sort,
      page: 1,
    });
  };

  const createControl = onCreate ? (
    <button
      type="button"
      onClick={onCreate}
      aria-haspopup="dialog"
      className="app-button-primary w-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] md:w-auto"
    >
      {t("admin.customers.overview.actions.new")}
    </button>
  ) : null;

  const kpiCards = (
    <div className="customers-overview-kpis grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      <div className="app-card customers-kpi p-4 sm:p-5">
        <p className="break-words text-[10px] uppercase tracking-[0.22em] text-slate-400 sm:text-[11px] sm:tracking-[0.3em]">
          {t("admin.customers.overview.cards.customers")}
        </p>
        <p className="mt-2 text-xl font-semibold text-slate-900 sm:text-2xl">
          {summary.total}
        </p>
        <p className="text-xs text-slate-500">
          {t("admin.customers.overview.cards.total")}
        </p>
      </div>
      <div className="customers-kpi rounded-2xl border border-teal-200 bg-teal-50 p-4 sm:p-5">
        <p className="break-words text-[10px] uppercase tracking-[0.22em] text-teal-700 sm:text-[11px] sm:tracking-[0.3em]">
          {t("admin.customers.overview.cards.active")}
        </p>
        <p className="mt-2 text-xl font-semibold text-teal-900 sm:text-2xl">
          {summary.active}
        </p>
        <p className="text-xs text-teal-700">
          {t("admin.customers.overview.cards.activeHint")}
        </p>
      </div>
      <div className="customers-kpi rounded-2xl border border-indigo-200 bg-indigo-50 p-4 sm:p-5">
        <p className="break-words text-[10px] uppercase tracking-[0.22em] text-indigo-700 sm:text-[11px] sm:tracking-[0.3em]">
          {t("admin.customers.overview.cards.inactive")}
        </p>
        <p className="mt-2 text-xl font-semibold text-indigo-900 sm:text-2xl">
          {summary.inactive}
        </p>
        <p className="text-xs text-indigo-700">
          {t("admin.customers.overview.cards.inactiveHint")}
        </p>
      </div>
      <div className="customers-kpi rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:p-5">
        <p className="break-words text-[10px] uppercase tracking-[0.22em] text-sky-700 sm:text-[11px] sm:tracking-[0.3em]">
          {t("admin.customers.overview.cards.properties")}
        </p>
        <p className="mt-2 text-xl font-semibold text-sky-900 sm:text-2xl">
          {summary.properties}
        </p>
        <p className="text-xs text-sky-700">
          {t("admin.customers.overview.cards.propertiesHint")}
        </p>
      </div>
    </div>
  );

  const filtersModal = (
    <AppModal
      open={isFiltersOpen}
      onClose={() => setIsFiltersOpen(false)}
      titleId={filtersTitleId}
      zIndexClass={FILTERS_MODAL_Z_INDEX_CLASS}
      layerClassName={FILTERS_MODAL_LAYER_CLASS}
      cardClassName={FILTERS_MODAL_CARD_CLASS}
    >
      <div className="app-modal-scroll modal-scroll max-h-[90dvh] overflow-y-auto p-5 pr-4 sm:p-6 sm:pr-5">
        <div className="app-modal-header">
          <div>
            <p className="app-modal-kicker">
              {t("admin.customers.overview.filters.open")}
            </p>
            <h3 id={filtersTitleId} className="app-modal-title">
              {t("admin.customers.overview.filters.modalTitle")}
            </h3>
            <p className="app-modal-subtitle">
              {t("admin.customers.overview.filters.modalSubtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsFiltersOpen(false)}
            className="app-modal-close"
            aria-label={t("common.actions.close")}
            title={t("common.actions.close")}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="h-4 w-4"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6l-12 12" />
            </svg>
          </button>
        </div>

        {/* Enter en cualquier campo aplica los filtros y cierra, igual que el boton. */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
          onKeyDown={(event) => {
            // Los <select> no envian el formulario con Enter por si solos.
            if (event.key === "Enter" && event.target instanceof HTMLSelectElement) {
              event.preventDefault();
              applyFilters();
            }
          }}
        >
        <div className="mt-4 space-y-4">
          <section className="app-modal-section">
            <p className="app-modal-section-title">
              {t("admin.customers.overview.filters.open")}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="app-modal-field-label">
                  {t("common.actions.search")}
                </span>
                <input
                  value={draftFilters.query}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      query: event.target.value,
                    }))
                  }
                  placeholder={t("admin.customers.overview.placeholders.search")}
                  className="app-modal-input app-input"
                />
              </label>
              <label>
                <span className="app-modal-field-label">
                  {t("admin.customers.overview.filters.status")}
                </span>
                <select
                  value={draftFilters.status}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      status: event.target.value,
                    }))
                  }
                  className="app-modal-input app-input bg-white"
                >
                  <option value="ALL">{t("admin.customers.overview.filters.status")}</option>
                  <option value="ACTIVE">{t("common.status.active")}</option>
                  <option value="INACTIVE">{t("common.status.inactive")}</option>
                </select>
              </label>
              <label>
                <span className="app-modal-field-label">
                  {t("admin.customers.overview.filters.portal")}
                </span>
                <select
                  value={draftFilters.portal}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      portal: event.target.value,
                    }))
                  }
                  className="app-modal-input app-input bg-white"
                >
                  <option value="ALL">
                    {t("admin.customers.overview.filters.portalAll")}
                  </option>
                  <option value="ACTIVE">
                    {t("admin.customers.overview.filters.portalActive")}
                  </option>
                  <option value="INACTIVE">
                    {t("admin.customers.overview.filters.portalInactive")}
                  </option>
                </select>
              </label>
              <label>
                <span className="app-modal-field-label">
                  {t("admin.customers.overview.filters.sort")}
                </span>
                <select
                  value={draftFilters.sort}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      sort: event.target.value as SortKey,
                    }))
                  }
                  className="app-modal-input app-input bg-white"
                >
                  <option value="name">{t("admin.customers.overview.sort.name")}</option>
                  <option value="jobs">{t("admin.customers.overview.sort.jobs")}</option>
                  <option value="properties">
                    {t("admin.customers.overview.sort.properties")}
                  </option>
                </select>
              </label>
            </div>
          </section>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              setDraftFilters({
                query: "",
                status: "ALL",
                portal: "ALL",
                sort: "name",
              })
            }
            className="ui-button-ghost px-3 py-2 text-xs font-semibold"
          >
            {clearFiltersLabel}
          </button>
          <button
            type="button"
            onClick={() => setIsFiltersOpen(false)}
            className="ui-button-ghost px-3 py-2 text-xs font-semibold"
          >
            {t("common.actions.cancel")}
          </button>
          <button
            type="submit"
            className="app-button-primary px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em]"
          >
            {t("admin.customers.overview.filters.apply")}
          </button>
        </div>
        </form>
      </div>
    </AppModal>
  );

  return (
    <>
      <section className="customers-scope customers-overview space-y-4 sm:space-y-6">
        <div className="customers-overview-shell rounded-3xl border border-[var(--border)] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">
                {t("admin.customers.overview.title")}
              </h2>
              <p className="text-xs text-slate-500">
                {t("admin.customers.overview.results", {
                  count: pagination.total,
                })}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openFiltersModal}
                className="app-button-ghost relative inline-flex h-9 w-9 items-center justify-center rounded-full p-0"
                aria-label={t("admin.customers.overview.filters.open")}
                title={t("admin.customers.overview.filters.open")}
              >
                {activeFilterCount > 0 ? (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-sky-500 sm:hidden" />
                ) : null}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M7 12h10M10 18h4" />
                </svg>
                <span className="sr-only">{t("admin.customers.overview.filters.open")}</span>
              </button>

              {activeFilterCount > 0 ? (
                <span className="app-chip px-3 py-1 text-xs" data-tone="info">
                  {t("admin.customers.overview.filters.activeCount", { count: activeFilterCount })}
                </span>
              ) : null}

              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="ui-button-ghost px-3 py-2 text-xs font-semibold"
                >
                  {clearFiltersLabel}
                </button>
              ) : null}

              {showInviteAllInactive && onInviteAllInactive ? (
                <button
                  type="button"
                  onClick={onInviteAllInactive}
                  disabled={Boolean(isBulkInviting)}
                  className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] ${
                    isBulkInviting
                      ? "cursor-wait border border-amber-200 bg-amber-50 text-amber-700"
                      : "border border-sky-200 bg-sky-50 text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                  }`}
                >
                  {isBulkInviting
                    ? t("admin.customers.overview.actions.invitingAll")
                    : t("admin.customers.overview.actions.inviteAllInactive")}
                </button>
              ) : null}

              {createControl}
            </div>
          </div>

          <div className="mt-4">{kpiCards}</div>

          <div className="mt-4">
            {rows.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                {t("admin.customers.overview.empty")}
              </div>
            ) : (
              <div className="customers-table-shell ui-table-shell overflow-hidden">
                <div className="customers-table-scroll overflow-x-auto">
                  <table className="customers-table customers-overview-table w-full min-w-[1120px] table-fixed text-left text-xs text-slate-600 md:min-w-[1160px]">
                    <thead className="sticky top-0 z-10 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-[10px] uppercase tracking-[0.06em] text-slate-100/85 sm:text-[11px] sm:tracking-[0.12em]">
                      <tr>
                        <th scope="col" className="w-[17%] min-w-[11rem] whitespace-nowrap bg-slate-900 px-3 py-3 sm:px-4">{t("admin.customers.overview.table.customer")}</th>
                        <th scope="col" className="w-[13%] min-w-[7rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.phone")}</th>
                        <th scope="col" className="w-[20%] min-w-[11.5rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.address")}</th>
                        <th scope="col" className="w-[18%] min-w-[11rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.properties")}</th>
                        <th scope="col" className="w-[10%] min-w-[7rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.portal")}</th>
                        <th scope="col" className="w-[7%] min-w-[6rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.jobs")}</th>
                        <th scope="col" className="w-[7%] min-w-[6rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.invoices")}</th>
                        <th scope="col" className="w-[8%] min-w-[7rem] whitespace-nowrap px-3 py-3 sm:px-4">{t("admin.customers.overview.table.status")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {rows.map((customer) => {
                        const propertiesPreview = customer.propertyNames.join(", ");
                        const customerHref = `/admin/customers/${customer.id}`;
                        return (
                          <tr
                            key={customer.id}
                            className="group cursor-pointer transition hover:bg-sky-50/45"
                            onClick={() => router.push(customerHref)}
                          >
                            <td className="min-w-[13.5rem] px-4 py-3.5">
                              <div className="flex max-w-[12rem] items-center gap-1.5">
                                {customer.healthFlag ? (
                                  <span
                                    role="img"
                                    aria-label={
                                      customer.healthFlag === "RED"
                                        ? t("admin.customers.overview.health.RED")
                                        : t("admin.customers.overview.health.YELLOW")
                                    }
                                    title={
                                      customer.healthFlag === "RED"
                                        ? t("admin.customers.overview.health.RED")
                                        : t("admin.customers.overview.health.YELLOW")
                                    }
                                    className={`h-2 w-2 flex-shrink-0 rounded-full ${
                                      customer.healthFlag === "RED" ? "bg-rose-500" : "bg-amber-400"
                                    }`}
                                  />
                                ) : null}
                                <Link
                                  href={customerHref}
                                  onClick={(event) => event.stopPropagation()}
                                  className="block truncate rounded font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                                  title={customer.name}
                                >
                                  {customer.name}
                                </Link>
                              </div>
                              <p
                                className="max-w-[12rem] truncate text-[11px] text-slate-400"
                                title={customer.email || t("common.labels.notAvailable")}
                              >
                                {customer.email || t("common.labels.notAvailable")}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-[11px] text-slate-600">
                              <p
                                className="max-w-[9rem] truncate"
                                title={
                                  formatUsPhone(customer.phone) ??
                                  customer.phone ??
                                  t("common.labels.notAvailable")
                                }
                              >
                                {formatUsPhone(customer.phone) ??
                                  customer.phone ??
                                  t("common.labels.notAvailable")}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <p
                                className="customers-overview-address text-[11px] text-slate-600"
                                title={customer.address || ""}
                              >
                                {customer.address || t("common.labels.notAvailable")}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="text-[11px] font-semibold text-slate-700">
                                {customer.properties}
                              </p>
                              <p
                                className="mt-0.5 max-w-[18rem] truncate text-[11px] text-slate-500"
                                title={propertiesPreview}
                              >
                                {propertiesPreview || t("admin.routes.labels.noProperties")}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <span
                                className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                                  customer.portalStatus === "ACTIVE"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : "border-amber-200 bg-amber-50 text-amber-700"
                                }`}
                              >
                                {customer.portalStatus === "ACTIVE"
                                  ? t("admin.customers.overview.portal.active")
                                  : t("admin.customers.overview.portal.inactive")}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-center text-[11px] font-semibold text-slate-600">
                              {customer.jobs}
                            </td>
                            <td className="px-4 py-3.5 text-center text-[11px] font-semibold text-slate-600">
                              {customer.invoices}
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <span
                                className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
                                  customer.status === "ACTIVE"
                                    ? "border-teal-200 bg-teal-50 text-teal-700"
                                    : "border-indigo-200 bg-indigo-50 text-indigo-700"
                                }`}
                              >
                                {customer.status === "ACTIVE"
                                  ? t("common.status.active")
                                  : t("common.status.inactive")}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {pagination.totalPages > 1 ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>
                {t("admin.customers.overview.page", {
                  page: pagination.page,
                  total: pagination.totalPages,
                })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => pushFilters({ page: Math.max(1, pagination.page - 1) })}
                  className={`rounded-full border px-3 py-1 font-semibold ${
                    pagination.page === 1
                      ? "border-slate-100 text-slate-300"
                      : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                  disabled={pagination.page === 1}
                >
                  {t("admin.customers.overview.prev")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pushFilters({
                      page: Math.min(pagination.totalPages, pagination.page + 1),
                    })
                  }
                  className={`rounded-full border px-3 py-1 font-semibold ${
                    pagination.page === pagination.totalPages
                      ? "border-slate-100 text-slate-300"
                      : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                  disabled={pagination.page === pagination.totalPages}
                >
                  {t("admin.customers.overview.next")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
      {filtersModal}
    </>
  );
}
