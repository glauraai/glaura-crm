import { inboxConfig, metaRequest } from "@/lib/instagram-inbox/client";
import { COMMENT_MAX_AGE_MS, commentTriggersEnabled } from "./config";
import { ingestComment } from "./ingest";

type MediaList = { data?: { id: string; timestamp?: string }[] };
type CommentList = { data?: { id: string; text?: string; timestamp?: string; from?: { id?: string; username?: string } }[] };

/**
 * Fallback when the `comments` webhook is delivered to another Meta app: read recent
 * comments of the last 10 posts. Ingestion is idempotent, so overlap with the webhook is
 * harmless. Never throws (a Meta error just skips the cycle). Returns comments examined.
 */
export async function pollRecentComments(now = new Date()): Promise<number> {
  if (!commentTriggersEnabled()) return 0;
  let seen = 0;
  try {
    const config = await inboxConfig();
    if (!config) return 0;
    const cutoff = now.getTime() - COMMENT_MAX_AGE_MS;
    const media = await metaRequest<MediaList>(`${config.accountId}/media?fields=id,timestamp&limit=10`, undefined, config);
    for (const post of media.data ?? []) {
      if (post.timestamp && new Date(post.timestamp).getTime() < cutoff) continue;
      let comments: CommentList;
      try { comments = await metaRequest<CommentList>(`${post.id}/comments?fields=id,text,timestamp,from{id,username}&limit=50`, undefined, config); }
      catch { continue; }
      for (const c of comments.data ?? []) {
        const commentedAt = new Date(c.timestamp ?? "");
        if (!c.text || !Number.isFinite(commentedAt.getTime()) || commentedAt.getTime() < cutoff) continue;
        seen += 1;
        await ingestComment({ commentId: c.id, mediaId: post.id, text: c.text, fromId: c.from?.id, fromUsername: c.from?.username, commentedAt }, config.ownerIds, now);
      }
    }
  } catch { console.error("Lecture des commentaires Instagram indisponible pour le moment."); }
  return seen;
}
