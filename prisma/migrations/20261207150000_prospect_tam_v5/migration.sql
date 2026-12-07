-- Growth Playbook TAM v5 owner-account grouping & scoring columns on Prospect.
ALTER TABLE "Prospect"
  ADD COLUMN "accountKey" TEXT,
  ADD COLUMN "accountName" TEXT,
  ADD COLUMN "isAccountHead" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "tamTier" TEXT,
  ADD COLUMN "tamRank" INTEGER,
  ADD COLUMN "tamFitScore" DOUBLE PRECISION,
  ADD COLUMN "tamPriority" DOUBLE PRECISION,
  ADD COLUMN "tamMrrEur" INTEGER,
  ADD COLUMN "tamTargetOffer" TEXT,
  ADD COLUMN "practitionerCount" INTEGER,
  ADD COLUMN "closedInSirene" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Prospect_accountKey_idx" ON "Prospect"("accountKey");
CREATE INDEX "Prospect_tamTier_isAccountHead_tamPriority_idx" ON "Prospect"("tamTier", "isAccountHead", "tamPriority");
