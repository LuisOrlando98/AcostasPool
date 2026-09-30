/**
 * Lo que el cliente ve de un servicio.
 *
 * - Resumen de cuatro puntos en lugar del checklist interno del técnico, que
 *   es largo y cambia con el paquete. Tres puntos forman parte de toda visita;
 *   la limpieza del filtro solo aparece cuando el técnico la marcó.
 * - La hora: los servicios se programan por día, así que de un servicio
 *   pendiente solo se enseña la fecha. La hora aparece cuando ya se completó, y
 *   es la hora real de finalización.
 *
 * Módulo puro: lo comparten el portal, las notificaciones y los correos.
 */

export const CUSTOMER_REPORT_ITEMS = [
  "poolCleaning",
  "chemicalBalance",
  "equipmentCheck",
  "filterCleaning",
] as const;

export type CustomerReportItem = (typeof CUSTOMER_REPORT_ITEMS)[number];

const COMPLETED_STATUS = "COMPLETED";
const FILTER_ITEM: CustomerReportItem = "filterCleaning";

type ReportJob = {
  status: string;
  filterCleaned: boolean;
};

type MomentJob = {
  status: string;
  scheduledDate: Date;
  completedAt: Date | null;
};

export type CustomerServiceMoment = {
  date: Date;
  /** true solo cuando `date` es la hora real a la que se completó el servicio. */
  showTime: boolean;
};

export function isServiceCompleted(job: { status: string }): boolean {
  return job.status === COMPLETED_STATUS;
}

/** Puntos del reporte al cliente; vacío mientras el servicio no esté completado. */
export function getCustomerReportItems(job: ReportJob): CustomerReportItem[] {
  if (!isServiceCompleted(job)) {
    return [];
  }
  return CUSTOMER_REPORT_ITEMS.filter(
    (item) => item !== FILTER_ITEM || job.filterCleaned
  );
}

type ReportLocale = "EN" | "ES";

/**
 * Textos del resumen para los correos, que tienen su propio sistema de
 * plantillas y no pasan por los diccionarios de la interfaz.
 */
const REPORT_ITEM_LABELS: Record<ReportLocale, Record<CustomerReportItem, string>> = {
  EN: {
    poolCleaning: "Pool cleaning",
    chemicalBalance: "Water chemistry balancing",
    equipmentCheck: "Pool equipment inspection and maintenance",
    filterCleaning: "Filter cleaning",
  },
  ES: {
    poolCleaning: "Limpieza de la piscina",
    chemicalBalance: "Nivelación química del agua",
    equipmentCheck: "Revisión y mantenimiento de equipos de la piscina",
    filterCleaning: "Limpieza del filtro",
  },
};

const REPORT_ITEM_SEPARATOR = " · ";

/**
 * Resumen del servicio en una sola línea: el cuerpo HTML de los correos se
 * construye línea a línea a partir del texto, y un valor con saltos de línea
 * se pegaría en un mismo párrafo.
 */
export function buildCustomerReportText(
  items: readonly CustomerReportItem[],
  locale: ReportLocale
): string {
  return items.map((item) => REPORT_ITEM_LABELS[locale][item]).join(REPORT_ITEM_SEPARATOR);
}

/** Fecha que se enseña al cliente y si debe llevar hora. */
export function getCustomerServiceMoment(job: MomentJob): CustomerServiceMoment {
  if (isServiceCompleted(job) && job.completedAt) {
    return { date: job.completedAt, showTime: true };
  }
  return { date: job.scheduledDate, showTime: false };
}

/** Opciones de formato para `getCustomerServiceMoment`. */
export function getCustomerMomentFormat(
  moment: CustomerServiceMoment
): Intl.DateTimeFormatOptions {
  return moment.showTime
    ? { dateStyle: "short", timeStyle: "short" }
    : { dateStyle: "short" };
}
