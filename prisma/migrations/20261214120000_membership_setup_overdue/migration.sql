-- Plazo de pago de la membresía (7 días): marca cuándo se avisó al equipo de que
-- el cliente no pagó a tiempo, para avisar una sola vez. Columna aditiva y
-- opcional: no modifica datos existentes.
ALTER TABLE "MembershipSetup" ADD COLUMN IF NOT EXISTS "overdueNotifiedAt" TIMESTAMPTZ(3);
