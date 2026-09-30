-- Reporte al cliente: el técnico indica si limpió el filtro en la visita.
-- Columna aditiva con valor por defecto: no modifica ningún dato existente.
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "filterCleaned" BOOLEAN NOT NULL DEFAULT false;
