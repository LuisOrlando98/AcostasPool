import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { logAuditEvent } from "@/lib/audit/log";
import {
  buildDayChangeData,
  isDayChangeAllowed,
  isDayChangeEffective,
  resolveDayChangeDate,
  type DayChangeRequest,
} from "@/lib/jobs/day-change";
import {
  applyJobLifecycleUpdate,
  JOB_LIFECYCLE_SNAPSHOT_SELECT,
} from "@/lib/jobs/lifecycle";
import { sendServiceNotice } from "@/lib/notices/send";
import { validateServiceNotice } from "@/lib/notices/service-notice";
import { endOfBusinessDay } from "@/lib/timezone";

/**
 * POST /api/routes/day-change
 *
 * Cambio puntual del día (p. ej. lluvia): mueve los trabajos indicados a otro
 * técnico y/o a otra fecha SOLO para esa visita. No toca el plan recurrente ni
 * las visitas de otras semanas, y marca cada trabajo con `oneOffChangeAt`.
 *
 * Body: {
 *   jobIds: string[],              // máx. 100
 *   technicianId?: string,         // técnico destino (omitir = conservar)
 *   targetDate?: "yyyy-MM-dd",     // fecha destino (omitir = conservar)
 *   notice?: { subject, message }  // aviso a los clientes afectados (portal + correo)
 * }
 *
 * Las notificaciones automáticas al cliente (ROUTE_UPDATED / SERVICE_RESCHEDULED)
 * se suprimen: quien decide si se avisa, y con qué texto, es el admin mediante
 * `notice`. Los técnicos sí reciben sus avisos y resúmenes habituales.
 *
 * 200 { ok: true, applied, skipped, failed: [], notice? }
 * 500 { ok: false, applied, skipped, failed } si algún trabajo falló (cada
 *     trabajo va en su propia transacción; reintentar es seguro).
 */

const MAX_JOBS_PER_REQUEST = 100;
const AUDIT_ACTION = "JOB_DAY_CHANGE_APPLIED";

const bodySchema = z
  .object({
    jobIds: z.array(z.string().min(1)).min(1).max(MAX_JOBS_PER_REQUEST),
    technicianId: z.string().min(1).optional(),
    targetDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    notice: z.object({ subject: z.string(), message: z.string() }).strict().optional(),
  })
  .strict();

const JOB_SELECT = {
  ...JOB_LIFECYCLE_SNAPSHOT_SELECT,
  customerId: true,
} as const;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const { technicianId, targetDate } = parsed.data;
  if (technicianId === undefined && targetDate === undefined) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }

  const noticeValidation = parsed.data.notice
    ? validateServiceNotice(parsed.data.notice)
    : null;
  if (noticeValidation && !noticeValidation.ok) {
    return NextResponse.json(
      {
        error: noticeValidation.error === "subject" ? "Invalid subject" : "Invalid message",
      },
      { status: 400 }
    );
  }

  if (technicianId !== undefined) {
    const technician = await prisma.technician.findFirst({
      where: { id: technicianId, user: { isActive: true } },
      select: { id: true },
    });
    if (!technician) {
      return NextResponse.json({ error: "Technician not found" }, { status: 400 });
    }
  }

  const jobIds = [...new Set(parsed.data.jobIds)];
  const jobs = await prisma.job.findMany({
    where: { id: { in: jobIds } },
    select: JOB_SELECT,
  });
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const changeRequest: DayChangeRequest = { technicianId, targetDate };
  const now = new Date();
  const endOfToday = endOfBusinessDay(now) ?? now;

  const applied: string[] = [];
  const skipped: string[] = [];
  const failed: { id: string; error: string }[] = [];
  const affectedCustomerIds = new Set<string>();

  for (const jobId of jobIds) {
    const job = jobsById.get(jobId);
    if (!job || !isDayChangeAllowed(job.status)) {
      skipped.push(jobId);
      continue;
    }
    const nextScheduledDate = targetDate
      ? resolveDayChangeDate(job.scheduledDate, targetDate)
      : job.scheduledDate;
    if (!nextScheduledDate) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }
    if (!isDayChangeEffective(job, nextScheduledDate, changeRequest)) {
      skipped.push(jobId);
      continue;
    }
    try {
      const { customerId, ...snapshot } = job;
      const updated = await applyJobLifecycleUpdate({
        jobId,
        actorUserId: session.sub,
        preloaded: snapshot,
        notifyCustomer: false,
        data: buildDayChangeData({
          job,
          nextScheduledDate,
          request: changeRequest,
          endOfToday,
          now,
        }),
      });
      if (!updated) {
        skipped.push(jobId);
        continue;
      }
      applied.push(jobId);
      affectedCustomerIds.add(customerId);
    } catch (error) {
      console.error("day-change: job update failed", {
        jobId,
        actorUserId: session.sub,
        error,
      });
      failed.push({ id: jobId, error: "Update failed" });
    }
  }

  if (applied.length > 0) {
    await logAuditEvent({
      userId: session.sub,
      action: AUDIT_ACTION,
      entity: "Job",
      metadata: {
        jobIds: applied,
        technicianId: technicianId ?? null,
        targetDate: targetDate ?? null,
        noticeSent: Boolean(noticeValidation),
      },
    });
  }

  let notice: { recipients: number; emailQueued: number; withoutEmail: number } | undefined;
  if (noticeValidation?.ok && affectedCustomerIds.size > 0) {
    try {
      const sent = await sendServiceNotice({
        customerIds: [...affectedCustomerIds],
        notice: noticeValidation.notice,
        actorUserId: session.sub,
        source: "DAY_CHANGE",
      });
      notice = {
        recipients: sent.recipients,
        emailQueued: sent.emailQueued,
        withoutEmail: sent.withoutEmail,
      };
    } catch (error) {
      // El cambio ya está aplicado: un fallo del aviso no lo invalida.
      console.error("day-change: customer notice failed", {
        actorUserId: session.sub,
        error,
      });
    }
  }

  const ok = failed.length === 0;
  return NextResponse.json(
    {
      ok,
      applied,
      skipped,
      failed,
      ...(notice ? { notice } : {}),
      noticeRequested: Boolean(noticeValidation),
    },
    { status: ok ? 200 : 500 }
  );
}
