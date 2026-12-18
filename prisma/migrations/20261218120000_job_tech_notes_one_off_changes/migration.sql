-- Centro de información y cambios puntuales del día.
-- techNoteAt / techNoteReviewedAt: nota interna del técnico y su atención por un admin.
-- oneOffChangeAt: el trabajo se movió solo por ese día (no se propaga al plan recurrente).
-- Columnas aditivas y opcionales: no modifican datos existentes.
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "techNoteAt" TIMESTAMPTZ(3);
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "techNoteReviewedAt" TIMESTAMPTZ(3);
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "oneOffChangeAt" TIMESTAMPTZ(3);
CREATE INDEX IF NOT EXISTS "Job_techNoteAt_idx" ON "Job"("techNoteAt");
