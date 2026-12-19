-- Glaura's own WhatsApp number shares the Instagram inbox tables; existing rows stay Instagram.
ALTER TABLE "InstagramConversation" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'instagram';
ALTER TABLE "InstagramConversation" ADD COLUMN "phone" TEXT;
CREATE INDEX "InstagramConversation_channel_idx" ON "InstagramConversation"("channel");
