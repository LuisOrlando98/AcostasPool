import { AUTO_GENERATED_JOB_MARKER } from "@/lib/jobs/materialize-marker";

/**
 * Notas internas del técnico.
 *
 * `Job.notes` mezcla tres orígenes: las notas del plan recurrente, la marca
 * automática del worker y lo que el técnico escribe al completar la visita.
 * Estas funciones separan lo que de verdad escribió una persona.
 */

/** Texto de la nota sin la marca automática de los trabajos recurrentes. */
export function cleanJobNote(notes: string | null | undefined): string {
  return (notes ?? "").replaceAll(AUTO_GENERATED_JOB_MARKER, "").trim();
}

/**
 * True cuando el texto enviado por el técnico es una nota nueva: tiene
 * contenido propio (más allá de la marca automática) y difiere de lo que el
 * trabajo ya tenía guardado (el formulario llega precargado con esas notas).
 */
export function isTechAuthoredNote(
  submitted: string,
  previous: string | null | undefined
): boolean {
  const next = submitted.trim();
  return cleanJobNote(next).length > 0 && next !== (previous ?? "").trim();
}
