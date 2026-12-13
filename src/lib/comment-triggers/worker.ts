import { prisma } from "@/lib/db";
import { inboxConfig } from "@/lib/instagram-inbox/client";
import { BATCH, COMMENT_MAX_AGE_MS, HOURLY_SEND_CAP, LEASE_MS, commentTriggersEnabled } from "./config";
import { pollRecentComments } from "./poller";
import { sendOne } from "./send";

/**
 * Claims PENDING rows with a lease (same pattern as the outreach engine) and sends them.
 * Over the hourly cap, rows simply stay PENDING. Failed sends back off via nextAttemptAt.
 */
export async function processCommentReplies(now = new Date()) {
  if (!commentTriggersEnabled()) return;
  const sentLastHour = await prisma.commentReply.count({ where: { status: "SENT", sentAt: { gt: new Date(now.getTime() - 3600000) } } });
  let budget = HOURLY_SEND_CAP - sentLastHour;
  if (budget <= 0) return;
  const stale = new Date(now.getTime() - LEASE_MS);
  const lease = [{ leaseAt: null }, { leaseAt: { lt: stale } }];
  const due = await prisma.commentReply.findMany({ where: { status: "PENDING", AND: [{ OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }, { OR: lease }] }, orderBy: { createdAt: "asc" }, take: Math.min(BATCH, budget), select: { id: true } });
  if (!due.length) return;
  const config = await inboxConfig();
  for (const { id } of due) {
    if (budget <= 0) break;
    const claimed = await prisma.commentReply.updateMany({ where: { id, status: "PENDING", OR: lease }, data: { leaseAt: now } });
    if (!claimed.count) continue;
    const row = await prisma.commentReply.findUnique({ where: { id }, include: { trigger: true } });
    if (!row) continue;
    try {
      if (now.getTime() - row.commentedAt.getTime() > COMMENT_MAX_AGE_MS) {
        await prisma.commentReply.update({ where: { id }, data: { status: "SKIPPED", skipReason: "Commentaire de plus de 7 jours.", leaseAt: null } });
        continue;
      }
      await sendOne(row, now, config);
      budget -= 1;
    } catch { await prisma.commentReply.updateMany({ where: { id }, data: { leaseAt: null } }); }
  }
}

/**
 * Once a commenter answers our private reply they can be messaged again, so they enter the
 * demo-booking OutreachSequence (reusing the CommentReply linkToken so the link already sent
 * keeps resolving). Rows are harmless when the outreach engine is off: it only runs ACTIVE
 * sequences when outreach is switched on, and autoEnrol skips conversations that have one.
 */
export async function enrolRepliedCommenters(now = new Date()) {
  if (!commentTriggersEnabled()) return;
  const candidates = await prisma.commentReply.findMany({
    where: { status: "SENT", conversationId: { not: null }, sentAt: { gt: new Date(now.getTime() - 14 * 86400000) }, trigger: { is: { enrolOnReply: true } }, conversation: { is: { lastInboundAt: { not: null }, outreach: { is: null } } } },
    include: { conversation: { select: { lastInboundAt: true } } }, orderBy: { sentAt: "asc" }, take: 50,
  });
  const ready = candidates.filter(r => r.sentAt && r.conversationId && r.conversation?.lastInboundAt && r.conversation.lastInboundAt > r.sentAt);
  for (const r of ready) {
    // Starts at step 1: the private reply already was the step-0 invite (same demo link), so the
    // commenter gets the reminder + phone ask next, never the invite a second time.
    await prisma.outreachSequence.createMany({ data: [{ conversationId: r.conversationId!, linkToken: r.linkToken, step: 1, nextRunAt: now }], skipDuplicates: true });
  }
}

export function startCommentTriggerWorker() {
  let sending = false;
  let polling = false;
  const guard = (flag: () => boolean, set: (v: boolean) => void, job: () => Promise<unknown>) => async () => {
    if (flag()) return;
    set(true);
    try { await job(); }
    catch { console.error("Le service de réponses aux commentaires Instagram est temporairement indisponible."); }
    finally { set(false); }
  };
  const send = guard(() => sending, v => { sending = v; }, async () => { await processCommentReplies(); await enrolRepliedCommenters(); });
  const poll = guard(() => polling, v => { polling = v; }, () => pollRecentComments());
  void send(); void poll();
  const t1 = setInterval(() => { void send(); }, 15000); t1.unref();
  const t2 = setInterval(() => { void poll(); }, 120000); t2.unref();
  return () => { clearInterval(t1); clearInterval(t2); };
}
