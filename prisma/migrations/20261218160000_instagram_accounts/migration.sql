-- Reps connect their own Instagram professional account. Tokens stay in Firestore (instagramCredentials/crm_<userId>).
CREATE TABLE "InstagramAccount" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "providerKey" TEXT NOT NULL,
  "igBusinessId" TEXT NOT NULL,
  "instagramUserId" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "scopes" TEXT[],
  "status" TEXT NOT NULL DEFAULT 'active',
  "tokenExpiresAt" TIMESTAMP(3),
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "lastSyncAt" TIMESTAMP(3),
  "lastError" TEXT,
  CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InstagramAccount_userId_key" ON "InstagramAccount"("userId");
CREATE UNIQUE INDEX "InstagramAccount_providerKey_key" ON "InstagramAccount"("providerKey");
CREATE UNIQUE INDEX "InstagramAccount_igBusinessId_key" ON "InstagramAccount"("igBusinessId");

ALTER TABLE "InstagramAccount" ADD CONSTRAINT "InstagramAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing conversations stay NULL = main Glaura account.
ALTER TABLE "InstagramConversation" ADD COLUMN "ownerUserId" TEXT, ADD COLUMN "providerKey" TEXT;

CREATE INDEX "InstagramConversation_ownerUserId_idx" ON "InstagramConversation"("ownerUserId");
CREATE INDEX "InstagramConversation_providerKey_idx" ON "InstagramConversation"("providerKey");

ALTER TABLE "InstagramConversation" ADD CONSTRAINT "InstagramConversation_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
