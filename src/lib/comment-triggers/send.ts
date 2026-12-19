import { prisma } from "@/lib/db";
import { inboxConfig, metaRequest, type InboxConfig } from "@/lib/instagram-inbox/client";
import { storeInstagramMessage } from "@/lib/instagram-inbox/store";
import { trackedLink } from "@/lib/outreach/booking";
import { renderOutreachText } from "@/lib/outreach/settings";
import { MAX_ATTEMPTS, RETRY_MS } from "./config";
import { linkConversationSalon } from "./salon";
import type { CommentReply, CommentTrigger } from "@/generated/prisma/client";

type Row = CommentReply & { trigger: CommentTrigger | null };

/** Same `{lien_demo}` / `{nom}` placeholders as the outreach sequence. */
export function renderDm(row: Row, text: string) {
  return renderOutreachText(text, { link: trackedLink(row.linkToken), name: row.commenterUsername ? `@${row.commenterUsername}` : "toi" });
}

/** Sends the private reply (+ optional public reply) for one claimed row. Updates its status. */
export async function sendOne(row: Row, now: Date, config?: InboxConfig | null) {
  const release = { leaseAt: null };
  const finish = (data: Record<string, unknown>) => prisma.commentReply.update({ where: { id: row.id }, data: { ...release, ...data } });
  const trigger = row.trigger;
  if (!trigger || !trigger.enabled) return void await finish({ status: "SKIPPED", skipReason: "Déclencheur supprimé ou désactivé." });
  const cfg = config ?? await inboxConfig();
  if (!cfg) return void await finish({ lastError: "Connexion Instagram non configurée.", nextAttemptAt: new Date(now.getTime() + RETRY_MS) });
  const text = renderDm(row, trigger.dmText);
  let sent: { recipient_id: string; message_id: string };
  try {
    sent = await metaRequest<{ recipient_id: string; message_id: string }>(`${cfg.accountId}/messages`, { method: "POST", body: { recipient: { comment_id: row.commentId }, message: { text } } }, cfg);
  } catch (e) {
    const attempts = row.attempts + 1;
    const lastError = e instanceof Error ? e.message.slice(0, 200) : "Envoi impossible.";
    return void await finish(attempts >= MAX_ATTEMPTS ? { status: "FAILED", attempts, lastError } : { attempts, lastError, nextAttemptAt: new Date(now.getTime() + RETRY_MS) });
  }
  // The DM is out: from here on the row is SENT even if storing it locally fails, because Meta
  // accepts only one private reply per comment and a retry would be rejected.
  let conversationId: string | null = `${cfg.accountId}:${sent.recipient_id}`;
  try {
    await storeInstagramMessage(cfg.accountId, { id: sent.message_id, participantId: sent.recipient_id, username: row.commenterUsername ?? undefined, incoming: false, text, sentAt: now });
  } catch {
    console.error("Réponse privée envoyée mais non enregistrée dans la messagerie du CRM.");
    conversationId = null;
  }
  await finish({ status: "SENT", sentAt: now, attempts: row.attempts + 1, lastError: conversationId ? null : "Envoyé, mais non enregistré dans la messagerie.", conversationId });
  if (conversationId) {
    try { await linkConversationSalon(conversationId, row.commenterUsername, trigger.createdById); }
    catch { console.error("Conversation envoyée mais non liée au salon du commentaire."); }
  }
  if (trigger.publicReplyText) {
    // Best effort: a failed public reply must never undo or fail the DM.
    try { await metaRequest(`${row.commentId}/replies`, { method: "POST", body: { message: renderDm(row, trigger.publicReplyText) } }, cfg); }
    catch { console.error("Réponse publique à un commentaire impossible."); }
  }
}
