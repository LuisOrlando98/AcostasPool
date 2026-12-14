import { prisma } from "@/lib/db";
import { logAuditEvent } from "@/lib/audit/log";
import { formatCustomerName } from "@/lib/customers/format";
import {
  deleteStoredAsset,
  deleteStoredPrefix,
} from "@/lib/storage/object-store";

export type CustomerDeletionImpact = {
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

export async function getCustomerDeletionImpact(
  customerId: string
): Promise<CustomerDeletionImpact | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      userId: true,
      nombre: true,
      apellidos: true,
      email: true,
      _count: {
        select: {
          properties: true,
          jobs: true,
          servicePlans: true,
          invoices: true,
          documents: true,
          notifications: true,
          emailLogs: true,
        },
      },
    },
  });

  if (!customer) {
    return null;
  }

  const photos = await prisma.jobPhoto.count({
    where: { job: { customerId } },
  });

  return {
    customerId: customer.id,
    name: formatCustomerName(customer),
    email: customer.email,
    hasPortalUser: Boolean(customer.userId),
    properties: customer._count.properties,
    jobs: customer._count.jobs,
    photos,
    servicePlans: customer._count.servicePlans,
    invoices: customer._count.invoices,
    documents: customer._count.documents,
    notifications: customer._count.notifications,
    emailLogs: customer._count.emailLogs,
  };
}

type DeleteCustomerResult =
  | {
      ok: true;
      removed: {
        jobs: number;
        properties: number;
        invoices: number;
        servicePlans: number;
        documents: number;
        notifications: number;
        photos: number;
      };
      storageCleanup: "ok" | "partial";
    }
  | { ok: false; error: "NOT_FOUND" };

export async function deleteCustomerCompletely({
  customerId,
  actorUserId,
}: {
  customerId: string;
  actorUserId: string;
}): Promise<DeleteCustomerResult> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      userId: true,
      email: true,
      nombre: true,
      apellidos: true,
      user: { select: { avatarUrl: true } },
    },
  });

  if (!customer) {
    return { ok: false, error: "NOT_FOUND" };
  }

  const [jobs, photoRows, invoiceRows, documentRows] = await Promise.all([
    prisma.job.findMany({
      where: { customerId },
      select: { id: true },
    }),
    prisma.jobPhoto.findMany({
      where: { job: { customerId } },
      select: { url: true },
    }),
    prisma.invoice.findMany({
      where: { customerId },
      select: { pdfUrl: true },
    }),
    prisma.customerDocument.findMany({
      where: { customerId },
      select: { fileUrl: true },
    }),
  ]);
  const jobIds = jobs.map((job) => job.id);

  const removed = await prisma.$transaction(
    async (tx) => {
      if (jobIds.length > 0) {
        // Facturas de otros clientes que apunten a estos trabajos quedarían
        // con una FK rota; se desvinculan antes de borrar los trabajos.
        await tx.invoice.updateMany({
          where: { jobId: { in: jobIds }, customerId: { not: customerId } },
          data: { jobId: null },
        });
        await tx.jobPhoto.deleteMany({ where: { jobId: { in: jobIds } } });
        await tx.techDigestItem.deleteMany({
          where: { jobId: { in: jobIds } },
        });
      }

      await tx.emailLog.deleteMany({
        where: {
          OR: [
            { customerId },
            ...(jobIds.length > 0 ? [{ jobId: { in: jobIds } }] : []),
          ],
        },
      });
      const invoices = await tx.invoice.deleteMany({ where: { customerId } });
      const notifications = await tx.notification.deleteMany({
        where: { customerId },
      });
      const documents = await tx.customerDocument.deleteMany({
        where: { customerId },
      });
      const deletedJobs = await tx.job.deleteMany({ where: { customerId } });
      const servicePlans = await tx.servicePlan.deleteMany({
        where: { customerId },
      });
      const properties = await tx.property.deleteMany({
        where: { customerId },
      });
      await tx.customer.delete({ where: { id: customerId } });

      if (customer.userId) {
        // Referencias del usuario del portal en registros que no se borran.
        await tx.notification.updateMany({
          where: { actorUserId: customer.userId },
          data: { actorUserId: null },
        });
        await tx.job.updateMany({
          where: { requestedByUserId: customer.userId },
          data: { requestedByUserId: null },
        });
        await tx.customerDocument.updateMany({
          where: { uploadedByUserId: customer.userId },
          data: { uploadedByUserId: null },
        });
        await tx.passwordResetToken.deleteMany({
          where: { userId: customer.userId },
        });
        await tx.notificationPreference.deleteMany({
          where: { userId: customer.userId },
        });
        await tx.auditLog.deleteMany({ where: { userId: customer.userId } });
        await tx.user.delete({ where: { id: customer.userId } });
      }

      return {
        jobs: deletedJobs.count,
        properties: properties.count,
        invoices: invoices.count,
        servicePlans: servicePlans.count,
        documents: documents.count,
        notifications: notifications.count,
        photos: photoRows.length,
      };
    },
    { timeout: 120_000, maxWait: 15_000 }
  );

  // Limpieza de archivos (fotos, PDFs, repositorio). La base de datos ya está
  // consistente; un fallo aquí no debe revertir el borrado.
  let storageCleanup: "ok" | "partial" = "ok";
  const cleanupTasks: Promise<void>[] = [
    deleteStoredPrefix(`uploads/customers/${customerId}/`),
    ...jobIds.map((jobId) => deleteStoredPrefix(`uploads/jobs/${jobId}/`)),
    ...photoRows
      .map((photo) => photo.url)
      .filter(Boolean)
      .map((url) => deleteStoredAsset(url)),
    ...invoiceRows
      .map((invoice) => invoice.pdfUrl)
      .filter((url): url is string => Boolean(url))
      .map((url) => deleteStoredAsset(url)),
    ...documentRows
      .map((doc) => doc.fileUrl)
      .filter(Boolean)
      .map((url) => deleteStoredAsset(url)),
    ...(customer.user?.avatarUrl
      ? [deleteStoredAsset(customer.user.avatarUrl)]
      : []),
  ];
  const settled = await Promise.allSettled(cleanupTasks);
  const failures = settled.filter((result) => result.status === "rejected");
  if (failures.length > 0) {
    storageCleanup = "partial";
    console.error(
      `Customer ${customerId} deleted, but ${failures.length} storage cleanup task(s) failed`,
      failures[0]
    );
  }

  await logAuditEvent({
    userId: actorUserId,
    action: "CUSTOMER_DELETED",
    entity: "Customer",
    entityId: customer.id,
    metadata: {
      email: customer.email,
      linkedUserId: customer.userId,
      fullName: formatCustomerName(customer),
      removed,
      storageCleanup,
    },
  });

  return { ok: true, removed, storageCleanup };
}
