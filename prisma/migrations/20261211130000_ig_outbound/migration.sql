-- Assisted Instagram outbound queue for TAM tiers B/C/D.
ALTER TABLE "CrmAutomationConfig"
  ADD COLUMN "igOutboundDailyCap" INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN "igOutboundTemplate" TEXT;

CREATE TABLE "OutboundDm" (
  "id" TEXT NOT NULL,
  "prospectId" TEXT NOT NULL,
  "handle" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENT',
  "sentAt" TIMESTAMP(3),
  "sentById" TEXT,
  "skipReason" TEXT,
  "repliedAt" TIMESTAMP(3),
  "conversationId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OutboundDm_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OutboundDm_prospectId_key" ON "OutboundDm"("prospectId");
CREATE INDEX "OutboundDm_status_sentAt_idx" ON "OutboundDm"("status", "sentAt");
CREATE INDEX "OutboundDm_handle_idx" ON "OutboundDm"("handle");

ALTER TABLE "OutboundDm" ADD CONSTRAINT "OutboundDm_prospectId_fkey"
  FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
