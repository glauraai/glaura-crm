import { prisma } from "@/lib/db";
import { COMMENT_MAX_AGE_MS, commentTriggersEnabled } from "./config";
import { matchKeywords } from "./keyword-matcher";

export type IncomingComment = {
  commentId: string; mediaId: string; text: string;
  fromId?: string; fromUsername?: string; commentedAt: Date;
};
export type IngestResult = { enqueued: boolean; reason?: "disabled" | "own" | "reply" | "old" | "no_match" };

/**
 * Match a comment against enabled triggers (first match wins, oldest trigger first) and
 * queue a PENDING CommentReply. Idempotent: commentId is unique, repeats are no-ops.
 * `ownerIds` = ids of our own account(s); own comments never trigger anything.
 */
export async function ingestComment(comment: IncomingComment, ownerIds: string[], now = new Date()): Promise<IngestResult> {
  if (!commentTriggersEnabled()) return { enqueued: false, reason: "disabled" };
  if (comment.fromId && ownerIds.includes(comment.fromId)) return { enqueued: false, reason: "own" };
  if (now.getTime() - comment.commentedAt.getTime() > COMMENT_MAX_AGE_MS) return { enqueued: false, reason: "old" };
  const triggers = await prisma.commentTrigger.findMany({
    where: { enabled: true, OR: [{ mediaId: null }, { mediaId: comment.mediaId }] },
    orderBy: { createdAt: "asc" },
  });
  for (const trigger of triggers) {
    // Only comments posted after the trigger was switched on (the poller reads 7 days back).
    if (!trigger.enabledAt || comment.commentedAt < trigger.enabledAt) continue;
    const { matched, matchedKeyword } = matchKeywords(comment.text, trigger.keywords, trigger.matchMode !== "PARTIAL");
    if (!matched || !matchedKeyword) continue;
    await prisma.commentReply.createMany({
      data: [{
        commentId: comment.commentId, triggerId: trigger.id, mediaId: comment.mediaId,
        commenterId: comment.fromId ?? null, commenterUsername: comment.fromUsername ?? null,
        commentText: comment.text.slice(0, 2000), matchedKeyword, commentedAt: comment.commentedAt,
      }],
      skipDuplicates: true,
    });
    return { enqueued: true };
  }
  return { enqueued: false, reason: "no_match" };
}
