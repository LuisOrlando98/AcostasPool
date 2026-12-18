/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Rescata las notas internas que los técnicos dejaron ANTES de que existiera la
 * sección "Información": marca `techNoteAt` en los trabajos completados cuya
 * nota tiene texto propio (más allá de la marca automática y de las notas del
 * plan recurrente), para que aparezcan como pendientes de revisar.
 *
 * Uso (con DATABASE_URL apuntando a la base de datos):
 *   node scripts/backfill-tech-notes.cjs              -> simulación, no escribe nada
 *   node scripts/backfill-tech-notes.cjs --apply      -> aplica los cambios
 *   node scripts/backfill-tech-notes.cjs --days=60    -> ventana en días (30 por defecto)
 */
const { PrismaClient } = require("@prisma/client");

const AUTO_MARKER = "[Auto generated recurring job]";
const DEFAULT_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const PREVIEW_LENGTH = 80;

const prisma = new PrismaClient();

function clean(notes) {
  return (notes || "").replaceAll(AUTO_MARKER, "").trim();
}

function readDays() {
  const arg = process.argv.find((value) => value.startsWith("--days="));
  const days = arg ? Number(arg.slice("--days=".length)) : DEFAULT_DAYS;
  return Number.isInteger(days) && days > 0 ? days : DEFAULT_DAYS;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const days = readDays();
  const since = new Date(Date.now() - days * MS_PER_DAY);

  const jobs = await prisma.job.findMany({
    where: {
      status: "COMPLETED",
      completedAt: { gte: since },
      techNoteAt: null,
      notes: { not: null },
    },
    select: {
      id: true,
      notes: true,
      completedAt: true,
      customer: { select: { nombre: true, apellidos: true } },
      plan: { select: { notes: true } },
    },
    orderBy: { completedAt: "desc" },
  });

  const candidates = jobs.filter((job) => {
    const note = clean(job.notes);
    return note.length > 0 && note !== clean(job.plan ? job.plan.notes : null);
  });

  console.log(
    `Trabajos completados revisados (ultimos ${days} dias): ${jobs.length}. Con nota del tecnico: ${candidates.length}.`
  );
  for (const job of candidates) {
    const name = `${job.customer.nombre} ${job.customer.apellidos}`.trim();
    const preview = clean(job.notes).replace(/\s+/g, " ").slice(0, PREVIEW_LENGTH);
    console.log(`- ${job.completedAt.toISOString().slice(0, 10)} | ${name} | ${preview}`);
  }

  if (!apply) {
    console.log("\nSimulacion: no se escribio nada. Anade --apply para aplicar.");
    return;
  }
  for (const job of candidates) {
    await prisma.job.updateMany({
      where: { id: job.id, techNoteAt: null },
      data: { techNoteAt: job.completedAt },
    });
  }
  console.log(`\nListo: ${candidates.length} notas marcadas como pendientes de revisar.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
