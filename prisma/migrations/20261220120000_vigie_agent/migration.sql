-- VIGIE agent: payment + inbound-lead watch (suggest mode).
ALTER TYPE "AgentName" ADD VALUE 'VIGIE';
ALTER TYPE "SuggestionKind" ADD VALUE 'LEAD_REASSIGN';

ALTER TABLE "CrmAutomationConfig"
  ADD COLUMN "vigieEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "vigieLeadSlaMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "vigieDmSlaMinutes" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN "vigieEscalateHours" INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN "vigieBillingAssigneeId" TEXT;

-- Per-submission clock for website callback leads (the route updates a salon in place on repeat
-- submissions, so createdAt/updatedAt can't tell when the salon last asked to be called).
ALTER TABLE "Salon" ADD COLUMN "lastInboundLeadAt" TIMESTAMP(3);
UPDATE "Salon" SET "lastInboundLeadAt" = "createdAt" WHERE "externalRef" LIKE 'laura_lead%';
CREATE INDEX "Salon_lastInboundLeadAt_idx" ON "Salon"("lastInboundLeadAt");
