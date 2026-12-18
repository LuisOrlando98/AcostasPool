import Link from "next/link";
import AppShell from "@/components/layout/AppShell";
import AdminDashboardClient from "@/components/dashboard/AdminDashboardClient";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth/guards";
import { formatCustomerName } from "@/lib/customers/format";
import { getTranslations } from "@/i18n/server";
import { cleanJobNote } from "@/lib/jobs/tech-notes";
import { endOfBusinessDay, startOfBusinessDay } from "@/lib/timezone";

/** Notas de técnicos sin atender que se muestran en el inicio. */
const DASHBOARD_TECH_NOTES_LIMIT = 5;

export default async function AdminPage() {
  const session = await requireRole("ADMIN");
  const t = await getTranslations();

  const today = new Date();
  const startOfDay = startOfBusinessDay(today) ?? new Date(today);
  const endOfDay = endOfBusinessDay(today) ?? new Date(today);

  const [
    jobsToday,
    pendingJobs,
    completedJobs,
    completedWithEvidence,
    invoices,
    customers,
    pendingTechNotes,
    pendingTechNotesCount,
  ] =
    await Promise.all([
      prisma.job.findMany({
        where: {
          scheduledDate: { gte: startOfDay, lte: endOfDay },
          NOT: { type: "ON_DEMAND", technicianId: null },
        },
        orderBy: { scheduledDate: "asc" },
        select: {
          id: true,
          scheduledDate: true,
          status: true,
          type: true,
          techNoteAt: true,
          techNoteReviewedAt: true,
          customer: { select: { nombre: true, apellidos: true, email: true } },
          property: { select: { address: true } },
        },
      }),
      prisma.job.count({
        where: {
          scheduledDate: { gte: startOfDay, lte: endOfDay },
          status: { in: ["PENDING", "ON_THE_WAY", "IN_PROGRESS"] },
          NOT: { type: "ON_DEMAND", technicianId: null },
        },
      }),
      prisma.job.count({
        where: {
          scheduledDate: { gte: startOfDay, lte: endOfDay },
          status: "COMPLETED",
        },
      }),
      prisma.job.count({
        where: {
          scheduledDate: { gte: startOfDay, lte: endOfDay },
          status: "COMPLETED",
          photos: { some: {} },
        },
      }),
      prisma.invoice.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          number: true,
          total: true,
          status: true,
          customer: { select: { nombre: true, apellidos: true, email: true } },
        },
      }),
      prisma.customer.count(),
      prisma.job.findMany({
        where: { techNoteAt: { not: null }, techNoteReviewedAt: null },
        orderBy: { techNoteAt: "desc" },
        take: DASHBOARD_TECH_NOTES_LIMIT,
        select: {
          id: true,
          notes: true,
          techNoteAt: true,
          customer: { select: { nombre: true, apellidos: true } },
          technician: { select: { user: { select: { fullName: true } } } },
        },
      }),
      prisma.job.count({
        where: { techNoteAt: { not: null }, techNoteReviewedAt: null },
      }),
    ]);

  const onDemandJobs = jobsToday.filter((job) => job.type === "ON_DEMAND").length;
  const serializedJobs = jobsToday.map((job) => ({
    id: job.id,
    scheduledDateIso: job.scheduledDate.toISOString(),
    status: job.status,
    type: job.type,
    customerName: formatCustomerName(job.customer),
    customerEmail: job.customer.email ?? null,
    address: job.property.address,
    hasPendingTechNote: Boolean(job.techNoteAt) && !job.techNoteReviewedAt,
  }));
  const serializedTechNotes = pendingTechNotes.map((job) => ({
    jobId: job.id,
    customerName: formatCustomerName(job.customer),
    technicianName: job.technician?.user.fullName ?? null,
    note: cleanJobNote(job.notes),
    notedAtIso: (job.techNoteAt ?? today).toISOString(),
  }));
  const serializedInvoices = invoices.map((invoice) => ({
    id: invoice.id,
    number: invoice.number,
    total: Number(invoice.total),
    status: invoice.status,
    customerName: formatCustomerName(invoice.customer),
  }));

  return (
    <AppShell
      title={t("admin.dashboard.title")}
      subtitle={t("admin.dashboard.subtitle")}
      role="ADMIN"
    >
      {session.isDeveloper ? (
        <section className="app-card p-4 shadow-contrast sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                {t("admin.dashboard.developer.kicker")}
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">
                {t("admin.dashboard.developer.title")}
              </h2>
            </div>
            <Link
              href="/admin/developer"
              className="app-button-secondary px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em]"
            >
              {t("admin.dashboard.developer.cta")}
            </Link>
          </div>
        </section>
      ) : null}

      <AdminDashboardClient
        jobs={serializedJobs}
        invoices={serializedInvoices}
        techNotes={serializedTechNotes}
        techNotesCount={pendingTechNotesCount}
        stats={{
          jobsToday: jobsToday.length,
          pendingJobs,
          completedJobs,
          customers,
          onDemandJobs,
          completedWithEvidence,
        }}
      />
    </AppShell>
  );
}
