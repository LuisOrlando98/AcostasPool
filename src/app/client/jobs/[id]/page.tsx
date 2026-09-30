import AppShell from "@/components/layout/AppShell";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth/guards";
import { resolveParams } from "@/lib/utils/params";
import { getJobStatusLabel } from "@/lib/constants";
import { getRequestLocale, getTranslations } from "@/i18n/server";
import ClientJobEvidenceGallery from "@/components/client/ClientJobEvidenceGallery";
import { formatInBusinessTimeZone } from "@/lib/timezone";
import {
  getCustomerMomentFormat,
  getCustomerReportItems,
  getCustomerServiceMoment,
} from "@/lib/jobs/customer-report";

export default async function ClientJobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireRole("CUSTOMER");
  const t = await getTranslations();
  const locale = await getRequestLocale();

  const resolvedParams = await resolveParams(params);
  const jobId = resolvedParams?.id;
  if (!jobId) {
    return (
      <AppShell
        title={t("jobs.detail.notFound")}
        subtitle={t("jobs.detail.invalidId")}
        role="CUSTOMER"
      >
        <section className="app-card p-6 shadow-contrast">
          <p className="text-sm text-slate-500">
            {t("jobs.detail.notFoundMessage")}
          </p>
        </section>
      </AppShell>
    );
  }

  const job = await prisma.job.findFirst({
    where: { id: jobId, customer: { userId: session.sub } },
    include: {
      property: true,
      photos: {
        where: { visibleToCustomer: true },
        orderBy: { takenAt: "desc" },
      },
      serviceTier: true,
      customer: {
        select: { contractedServiceTier: { select: { name: true } } },
      },
    },
  });

  if (!job) {
    return (
      <AppShell
        title={t("jobs.detail.notFound")}
        subtitle={t("jobs.detail.subtitle")}
        role="CUSTOMER"
      >
        <section className="app-card p-6 shadow-contrast">
          <p className="text-sm text-slate-500">
            {t("jobs.detail.noAccess")}
          </p>
        </section>
      </AppShell>
    );
  }

  const serviceTypeLabelMap: Record<string, string> = {
    WEEKLY_CLEANING: t("jobs.service.weeklyCleaning"),
    FILTER_CHECK: t("jobs.service.filterCheck"),
    CHEM_BALANCE: t("jobs.service.chemBalance"),
    EQUIPMENT_CHECK: t("jobs.service.equipmentCheck"),
  };
  const serviceTypeLabel = serviceTypeLabelMap[job.serviceType] ?? job.serviceType;
  // Programado: solo la fecha. Completado: la hora real de finalización.
  const serviceMoment = getCustomerServiceMoment(job);
  const serviceMomentLabel = formatInBusinessTimeZone(
    serviceMoment.date,
    locale,
    getCustomerMomentFormat(serviceMoment)
  );
  // El cliente ve el paquete que contrató; el del trabajo es solo el respaldo.
  const packageName =
    job.customer.contractedServiceTier?.name ?? job.serviceTier?.name ?? null;
  const reportItems = getCustomerReportItems(job);

  return (
    <AppShell
      title={t("jobs.detail.title")}
      subtitle={`${job.property.address}`}
      role="CUSTOMER"
    >
      <section className="app-card p-5 shadow-contrast">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">
              {t("jobs.detail.serviceTitle")}
            </h2>
            <p className="text-sm text-slate-500">
              {serviceMomentLabel} - {getJobStatusLabel(job.status, t)}
            </p>
            {packageName ? (
              <p className="mt-1 text-xs text-slate-500">
                {t("jobs.detail.fields.serviceTier")}: {packageName}
              </p>
            ) : null}
          </div>
          <span className="app-chip px-3 py-1 text-xs text-slate-500">
            {job.type === "ON_DEMAND"
              ? t("jobs.type.onDemand")
              : t("jobs.type.routine")}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {t("client.home.recent.columns.date")}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {serviceMomentLabel}
            </p>
          </article>
          <article className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {t("client.home.recent.columns.property")}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{job.property.address}</p>
          </article>
          <article className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {t("jobs.detail.fields.serviceType")}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{serviceTypeLabel}</p>
          </article>
          <article className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {t("jobs.detail.fields.evidence")}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {t.plural("jobs.detail.evidenceCountPlural", job.photos.length)}
            </p>
          </article>
        </div>

        {reportItems.length > 0 ? (
          <div
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3"
            data-testid="client-service-report"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-800">
              {t("jobs.detail.report.title")}
            </p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {reportItems.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-slate-800">
                  <span aria-hidden="true" className="font-bold text-emerald-700">
                    ✓
                  </span>
                  <span>{t(`jobs.detail.report.items.${item}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {job.customerNotes ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              {t("jobs.detail.fields.customerNotes")}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{job.customerNotes}</p>
          </div>
        ) : null}

        <div className="mt-5">
          <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-slate-500">
            {t("jobs.detail.evidenceTitle")}
          </h3>
          {job.photos.length === 0 ? (
            <p className="text-sm text-slate-500">
              {t("jobs.detail.noEvidence")}
            </p>
          ) : (
            <ClientJobEvidenceGallery
              photos={job.photos.map((photo) => ({
                id: photo.id,
                url: photo.url,
                takenAt: photo.takenAt.toISOString(),
              }))}
              locale={locale}
              evidenceAlt={t("jobs.detail.evidenceAlt")}
              viewLabel={t("common.actions.view")}
              closeLabel={t("common.actions.close")}
            />
          )}
        </div>
      </section>
    </AppShell>
  );
}
