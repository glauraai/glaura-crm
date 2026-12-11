-- GTM tier routing: TAM v5 tier on Salon, founder flag, routing timestamps and config.
ALTER TABLE "User" ADD COLUMN "isFounder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Prospect" ADD COLUMN "routedAt" TIMESTAMP(3);
ALTER TABLE "Salon"
  ADD COLUMN "tamTier" TEXT,
  ADD COLUMN "routedAt" TIMESTAMP(3);
ALTER TABLE "CrmAutomationConfig"
  ADD COLUMN "tierRoutingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "founderDailyCap" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "repDailyCap" INTEGER NOT NULL DEFAULT 15;

CREATE INDEX "Salon_tamTier_idx" ON "Salon"("tamTier");

-- Backfill: mirror the linked prospect's TAM tier on the salon and keep gtmPriority in sync.
UPDATE "Salon" s
SET "tamTier" = p."tamTier"
FROM "Prospect" p
WHERE p."salonId" = s."id" AND p."tamTier" IS NOT NULL;

UPDATE "Salon" SET "gtmPriority" = "tamTier" WHERE "tamTier" IS NOT NULL;
