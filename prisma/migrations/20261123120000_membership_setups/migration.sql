-- Alta de membresía configurada por el equipo: existe desde que se configura, antes
-- de que el cliente guarde la tarjeta en Stripe. Aditiva: no toca datos existentes.
CREATE TYPE "MembershipSetupStatus" AS ENUM ('PENDING', 'SENT', 'COMPLETED', 'CANCELED');
CREATE TYPE "MembershipSetupDelivery" AS ENUM ('EMAIL', 'IN_PERSON');

CREATE TABLE IF NOT EXISTS "MembershipSetup" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "membershipId" TEXT,
    "baseAmountCents" INTEGER NOT NULL,
    "feeAmountCents" INTEGER NOT NULL,
    "totalAmountCents" INTEGER NOT NULL,
    "firstChargeOn" TIMESTAMPTZ(3) NOT NULL,
    "delivery" "MembershipSetupDelivery" NOT NULL,
    "scheduledSendAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "reminderCount" INTEGER NOT NULL DEFAULT 0,
    "lastReminderAt" TIMESTAMPTZ(3),
    "token" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "MembershipSetupStatus" NOT NULL DEFAULT 'PENDING',
    "stripeCheckoutSessionId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MembershipSetup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MembershipSetup_membershipId_key" ON "MembershipSetup"("membershipId");
CREATE UNIQUE INDEX IF NOT EXISTS "MembershipSetup_token_key" ON "MembershipSetup"("token");
CREATE INDEX IF NOT EXISTS "MembershipSetup_customerId_idx" ON "MembershipSetup"("customerId");
CREATE INDEX IF NOT EXISTS "MembershipSetup_propertyId_status_idx" ON "MembershipSetup"("propertyId", "status");
CREATE INDEX IF NOT EXISTS "MembershipSetup_status_scheduledSendAt_idx" ON "MembershipSetup"("status", "scheduledSendAt");

ALTER TABLE "MembershipSetup" ADD CONSTRAINT "MembershipSetup_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipSetup" ADD CONSTRAINT "MembershipSetup_propertyId_fkey"
    FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipSetup" ADD CONSTRAINT "MembershipSetup_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
