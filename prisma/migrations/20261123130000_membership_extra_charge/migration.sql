-- Cargo mensual adicional propio del cliente (concepto + importe) en la membresía
-- y en su configuración. Columnas aditivas: no modifican datos existentes.
ALTER TABLE "Membership" ADD COLUMN IF NOT EXISTS "extraAmountCents" INTEGER;
ALTER TABLE "Membership" ADD COLUMN IF NOT EXISTS "extraLabel" TEXT;
ALTER TABLE "MembershipSetup" ADD COLUMN IF NOT EXISTS "extraAmountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MembershipSetup" ADD COLUMN IF NOT EXISTS "extraLabel" TEXT;
