import { revalidatePath } from "next/cache";
import AppShell from "@/components/layout/AppShell";
import InfoCenterClient, {
  type InfoCenterTab,
} from "@/components/info/InfoCenterClient";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth/guards";
import { logAuditEvent } from "@/lib/audit/log";
import { formatCustomerName } from "@/lib/customers/format";
import { getTranslations } from "@/i18n/server";
import { cleanJobNote } from "@/lib/jobs/tech-notes";
import { SERVICE_NOTICE_AUDIT_ACTION } from "@/lib/notices/service-notice";
import {
  addBusinessDays,
  endOfBusinessDay,
  formatBusinessDateInput,
  startOfBusinessDay,
} from "@/lib/timezone";
import { DateTime } from "luxon";
import { BUSINESS_TIMEZONE } from "@/lib/timezone";

/** Notas atendidas que se siguen mostrando como historial reciente. */
const REVIEWED_NOTES_LIMIT = 40;
const PENDING_NOTES_LIMIT = 200;
const NOTICE_HISTORY_LIMIT = 15;
/** Días hacia delante cuyos servicios sirven para filtrar destinatarios por fecha. */
const UPCOMING_JOBS_WINDOW_DAYS = 21;
const TABS: readonly InfoCenterTab[] = ["notes", "coverage", "notices"];

const NOTE_JOB_SELECT = {
  id: true,
  notes: true,
  techNoteAt: true,
  techNoteReviewedAt: true,
  customerId: true,
  customer: { select: { nombre: true, apellidos: true } },
  property: { select: { address: true } },
  technician: { select: { user: { select: { fullName: true } } } },
} as const;

function revalidateInfoViews() {
  revalidatePath("/admin/info");
  revalidatePath("/admin");
  revalidatePath("/admin/routes");
}

async function setTechNoteReviewedAction(jobId: string, reviewed: boolean) {
  "use server";
  const session = await requireRole("ADMIN");
  if (typeof jobId !== "string" || !jobId) {
    return;
  }
  const result = await prisma.job.updateMany({
    where: { id: jobId, techNoteAt: { not: null } },
    data: { techNoteReviewedAt: reviewed ? new Date() : null },
  });
  if (result.count > 0) {
    await logAuditEvent({
      userId: session.sub,
      action: reviewed ? "TECH_NOTE_REVIEWED" : "TECH_NOTE_REOPENED",
      entity: "Job",
      entityId: jobId,
    });
  }
  revalidateInfoViews();
}

async function markAllTechNotesReviewedAction() {
  "use server";
  const session = await requireRole("ADMIN");
  const result = await prisma.job.updateMany({
    where: { techNoteAt: { not: null }, techNoteReviewedAt: null },
    data: { techNoteReviewedAt: new Date() },
  });
  if (result.count > 0) {
    await logAuditEvent({
      userId: session.sub,
      action: "TECH_NOTES_REVIEWED_ALL",
      entity: "Job",
      metadata: { count: result.count },
    });
  }
  revalidateInfoViews();
}

function readMetadata(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function businessWeekday(date: Date) {
  // 0 = domingo ... 6 = sábado, en la zona de negocio.
  return DateTime.fromJSDate(date).setZone(BUSINESS_TIMEZONE).weekday % 7;
}

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminInfoPage({ searchParams }: PageProps) {
  await requireRole("ADMIN");
  const t = await getTranslations();
  const params = (await searchParams) ?? {};
  const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const initialTab = TABS.find((tab) => tab === tabParam) ?? "notes";

  const now = new Date();
  const todayStart = startOfBusinessDay(now) ?? now;
  const windowEndDay = addBusinessDays(now, UPCOMING_JOBS_WINDOW_DAYS) ?? now;
  const windowEnd = endOfBusinessDay(windowEndDay) ?? windowEndDay;

  const [
    pendingNotes,
    reviewedNotes,
    customers,
    plansWithoutTechnician,
    upcomingJobs,
    technicians,
    noticeHistory,
  ] = await Promise.all([
    prisma.job.findMany({
      where: { techNoteAt: { not: null }, techNoteReviewedAt: null },
      orderBy: { techNoteAt: "desc" },
      take: PENDING_NOTES_LIMIT,
      select: NOTE_JOB_SELECT,
    }),
    prisma.job.findMany({
      where: { techNoteAt: { not: null }, techNoteReviewedAt: { not: null } },
      orderBy: { techNoteReviewedAt: "desc" },
      take: REVIEWED_NOTES_LIMIT,
      select: NOTE_JOB_SELECT,
    }),
    prisma.customer.findMany({
      orderBy: [{ nombre: "asc" }, { apellidos: "asc" }],
      select: {
        id: true,
        nombre: true,
        apellidos: true,
        email: true,
        telefono: true,
        estadoCuenta: true,
        servicePlans: {
          where: { isActive: true },
          select: { technicianId: true, nextRunAt: true },
        },
      },
    }),
    prisma.servicePlan.findMany({
      where: {
        isActive: true,
        technicianId: null,
        customer: { estadoCuenta: "ACTIVE" },
      },
      orderBy: { nextRunAt: "asc" },
      select: {
        id: true,
        name: true,
        frequency: true,
        nextRunAt: true,
        customerId: true,
        customer: { select: { nombre: true, apellidos: true } },
        property: { select: { address: true } },
      },
    }),
    prisma.job.findMany({
      where: {
        scheduledDate: { gte: todayStart, lte: windowEnd },
        status: { not: "COMPLETED" },
      },
      select: { customerId: true, scheduledDate: true, technicianId: true },
    }),
    prisma.technician.findMany({
      where: { user: { isActive: true } },
      orderBy: { user: { fullName: "asc" } },
      select: { id: true, user: { select: { fullName: true } } },
    }),
    prisma.auditLog.findMany({
      where: { action: SERVICE_NOTICE_AUDIT_ACTION },
      orderBy: { createdAt: "desc" },
      take: NOTICE_HISTORY_LIMIT,
      select: { id: true, createdAt: true, actorName: true, metadata: true },
    }),
  ]);

  const notes = [...pendingNotes, ...reviewedNotes].map((job) => ({
    jobId: job.id,
    customerId: job.customerId,
    customerName: formatCustomerName(job.customer),
    address: job.property.address,
    technicianName: job.technician?.user.fullName ?? null,
    note: cleanJobNote(job.notes),
    notedAtIso: (job.techNoteAt ?? now).toISOString(),
    reviewedAtIso: job.techNoteReviewedAt?.toISOString() ?? null,
  }));

  const customersWithoutPlan = customers
    .filter(
      (customer) =>
        customer.estadoCuenta === "ACTIVE" && customer.servicePlans.length === 0
    )
    .map((customer) => ({
      id: customer.id,
      name: formatCustomerName(customer),
      email: customer.email,
      phone: customer.telefono,
    }));

  const recipients = customers.map((customer) => ({
    id: customer.id,
    name: formatCustomerName(customer),
    email: customer.email,
    active: customer.estadoCuenta === "ACTIVE",
    technicianIds: [
      ...new Set(
        customer.servicePlans
          .map((plan) => plan.technicianId)
          .filter((value): value is string => Boolean(value))
      ),
    ],
    weekdays: [
      ...new Set(customer.servicePlans.map((plan) => businessWeekday(plan.nextRunAt))),
    ],
  }));

  return (
    <AppShell
      title={t("admin.info.title")}
      subtitle={t("admin.info.subtitle")}
      role="ADMIN"
    >
      <InfoCenterClient
        initialTab={initialTab}
        notes={notes}
        customersWithoutPlan={customersWithoutPlan}
        plansWithoutTechnician={plansWithoutTechnician.map((plan) => ({
          planId: plan.id,
          planName: plan.name,
          frequency: plan.frequency,
          nextRunIso: plan.nextRunAt.toISOString(),
          customerId: plan.customerId,
          customerName: formatCustomerName(plan.customer),
          address: plan.property.address,
        }))}
        recipients={recipients}
        upcomingJobs={upcomingJobs.map((job) => ({
          customerId: job.customerId,
          dateKey: formatBusinessDateInput(job.scheduledDate),
          technicianId: job.technicianId,
        }))}
        technicians={technicians.map((tech) => ({
          id: tech.id,
          name: tech.user.fullName,
        }))}
        history={noticeHistory.map((entry) => {
          const metadata = readMetadata(entry.metadata);
          return {
            id: entry.id,
            createdAtIso: entry.createdAt.toISOString(),
            actorName: entry.actorName,
            subject: typeof metadata.subject === "string" ? metadata.subject : "",
            message: typeof metadata.message === "string" ? metadata.message : "",
            recipients: typeof metadata.recipients === "number" ? metadata.recipients : 0,
            source: metadata.source === "DAY_CHANGE" ? "DAY_CHANGE" : "INFO_CENTER",
          };
        })}
        setTechNoteReviewedAction={setTechNoteReviewedAction}
        markAllTechNotesReviewedAction={markAllTechNotesReviewedAction}
      />
    </AppShell>
  );
}
