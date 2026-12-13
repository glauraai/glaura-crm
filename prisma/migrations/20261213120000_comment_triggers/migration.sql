-- Instagram comment-to-DM triggers (ships OFF: enabled defaults to false).
CREATE TABLE "CommentTrigger" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "keywords" TEXT[],
  "matchMode" TEXT NOT NULL DEFAULT 'WORD',
  "mediaId" TEXT,
  "dmText" TEXT NOT NULL,
  "publicReplyText" TEXT,
  "enrolOnReply" BOOLEAN NOT NULL DEFAULT true,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "enabledAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommentTrigger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CommentReply" (
  "id" TEXT NOT NULL,
  "commentId" TEXT NOT NULL,
  "triggerId" TEXT,
  "mediaId" TEXT NOT NULL,
  "commenterId" TEXT,
  "commenterUsername" TEXT,
  "commentText" TEXT NOT NULL,
  "matchedKeyword" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "skipReason" TEXT,
  "lastError" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseAt" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3),
  "conversationId" TEXT,
  "linkToken" TEXT NOT NULL,
  "linkClicks" INTEGER NOT NULL DEFAULT 0,
  "commentedAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommentReply_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CommentReply_commentId_key" ON "CommentReply"("commentId");
CREATE UNIQUE INDEX "CommentReply_linkToken_key" ON "CommentReply"("linkToken");
CREATE INDEX "CommentReply_status_createdAt_idx" ON "CommentReply"("status", "createdAt");
CREATE INDEX "CommentReply_triggerId_idx" ON "CommentReply"("triggerId");

ALTER TABLE "CommentReply" ADD CONSTRAINT "CommentReply_triggerId_fkey" FOREIGN KEY ("triggerId") REFERENCES "CommentTrigger"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommentReply" ADD CONSTRAINT "CommentReply_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "InstagramConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
