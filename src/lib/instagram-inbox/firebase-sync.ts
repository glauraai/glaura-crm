import { reportSyncProgress, type SyncOptions } from "./progress";
import { Timestamp } from "firebase-admin/firestore";
import { getDb } from "@/lib/firebase-admin";
import { prisma } from "@/lib/db";
import { inboxConfig, type InboxConfig } from "./client";
import { storeInstagramMessage, type StoredMessage } from "./store";
import { linkWhatsappSalon, whatsappInboxEnabled, WHATSAPP_KEY } from "./whatsapp";

export function firebaseMessage(id: string, participantId: string, thread: Record<string, unknown>, data: Record<string, unknown>, channel: "instagram" | "whatsapp" = "instagram"): StoredMessage | null {
  if (thread.channel && thread.channel !== channel) return null;
  if (data.channel && data.channel !== channel) return null;
  if (data.direction !== "inbound" && data.direction !== "outbound") return null;
  const raw = data.timestamp;
  const sentAt = raw instanceof Date ? raw : raw && typeof raw === "object" && "toDate" in raw && typeof raw.toDate === "function" ? raw.toDate() : null;
  if (!(sentAt instanceof Date) || !Number.isFinite(sentAt.getTime())) return null;
  if (channel === "whatsapp") {
    const name = typeof thread.participantName === "string" && thread.participantName.trim() ? thread.participantName.trim() : null;
    return { id, participantId, username: name ?? `+${participantId}`, phone: `+${participantId}`, channel, incoming: data.direction === "inbound", sentAt, text: typeof data.text === "string" && data.text ? data.text : "[Message non textuel]" };
  }
  const deleted = data.deletedOnInstagram === true || data.isDeleted === true || data.deleted === true || data.status === "deleted";
  return { id, participantId, username: typeof thread.participantUsername === "string" ? thread.participantUsername : undefined,
    incoming: data.direction === "inbound", sentAt,
    text: deleted ? "[Message supprimé]" : typeof data.text === "string" && data.text ? data.text : "[Pièce jointe — consulter Instagram]",
  };
}

type Since = Date | ReadonlyMap<string, Date> | undefined;
const MAIN = "main";
const sinceFor = (since: Since, key: string) => since instanceof Map ? since.get(key) : since instanceof Date ? since : undefined;

async function syncAccountThreads(config: InboxConfig, since: Date | undefined, options: SyncOptions, channel: "instagram" | "whatsapp" = "instagram") {
  const owner = { providerKey: config.providerKey ?? null, ownerUserId: config.ownerUserId ?? null };
  const collection = getDb().collection("instagram_threads").doc(config.providerId!).collection("threads");
  const query = since ? collection.where("updatedAt", ">=", Timestamp.fromDate(since)) : collection;
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  let count = 0;
  let conversations = 0;
  await reportSyncProgress(options, { stage: "FIREBASE", conversations, messages: count });
  for (let page = 0; page < 10; page++) {
    options.signal?.throwIfAborted();
    const ordered = query.orderBy("updatedAt", "desc").limit(50);
    const threads = await (cursor ? ordered.startAfter(cursor) : ordered).get();
    for (const thread of threads.docs) {
      options.signal?.throwIfAborted();
      const metadata = thread.data();
      if (metadata.channel && metadata.channel !== channel) continue;
      const messages = await thread.ref.collection("messages").orderBy("timestamp", "desc").limit(100).get();
      for (const doc of messages.docs) {
        options.signal?.throwIfAborted();
        const message = firebaseMessage(doc.id, thread.id, metadata, doc.data(), channel);
        if (message) { await storeInstagramMessage(config.accountId, message, owner); count++; }
      }
      if (channel === "whatsapp") await linkWhatsappSalon(`${config.accountId}:${thread.id}`, thread.id);
      conversations++;
      await reportSyncProgress(options, { stage: "FIREBASE", conversations, messages: count });
    }
    cursor = threads.docs.at(-1);
    if (threads.size < 50) break;
  }
  return count;
}

// Main account first, then every active rep account. A failing rep account is recorded on its row and skipped.
export async function syncFirebaseInbox(since?: Since, options: SyncOptions = {}) {
  const mainKey = process.env.CRM_INSTAGRAM_PROVIDER_ID?.trim();
  const reps = (await prisma.instagramAccount.findMany({ where: { status: "active" } })).filter(a => a.providerKey !== mainKey);
  const targets = [...(mainKey ? [{ key: MAIN, providerKey: undefined, accountRowId: undefined }] : []), ...reps.map(a => ({ key: a.providerKey, providerKey: a.providerKey, accountRowId: a.id }))];
  const synced: string[] = [];
  let messages = 0;
  let mainError: unknown;
  for (const target of targets) {
    try {
      const config = await inboxConfig(target.providerKey);
      if (!config?.providerId) {
        if (!target.accountRowId) continue; // main account not configured: nothing to sync
        throw new Error("Connexion Instagram indisponible.");
      }
      messages += await syncAccountThreads(config, sinceFor(since, target.key), options);
      synced.push(target.key);
      if (target.accountRowId) await prisma.instagramAccount.update({ where: { id: target.accountRowId }, data: { lastSyncAt: new Date(), lastError: null } });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (!target.accountRowId) { mainError = error; continue; }
      await prisma.instagramAccount.update({ where: { id: target.accountRowId }, data: { lastError: "Synchronisation impossible. Reconnecte ton Instagram si le problème persiste." } });
    }
  }
  // Glaura's own WhatsApp number (managers only), behind CRM_WHATSAPP_INBOX.
  if (whatsappInboxEnabled()) {
    try {
      messages += await syncAccountThreads({ token: "", accountId: WHATSAPP_KEY, version: "", host: "graph.facebook.com", ownerIds: [], providerId: WHATSAPP_KEY, providerKey: WHATSAPP_KEY, ownerUserId: null }, sinceFor(since, "whatsapp"), options, "whatsapp");
      synced.push("whatsapp");
    } catch (error) {
      if (options.signal?.aborted) throw error;
      mainError ??= error;
    }
  }
  if (mainError) throw mainError;
  return { messages, synced };
}

// Use the existing service process and webhook instead of registering a second
// Meta subscriber. One poll at a time, and failed polls retain the watermark.
export function startFirebaseInboxSync() {
  let running = false;
  let since: ReadonlyMap<string, Date> = new Map();
  const poll = async () => {
    if (running) return;
    running = true;
    const startedAt = new Date(Date.now() - 5000);
    try {
      const { synced } = await syncFirebaseInbox(since);
      since = new Map([...since, ...synced.map(key => [key, startedAt] as const)]); // per-account watermark
    }
    catch { console.error("Synchronisation de la messagerie Firebase temporairement indisponible."); }
    finally { running = false; }
  };
  void poll();
  const timer = setInterval(() => { void poll(); }, 30000);
  timer.unref();
  return () => clearInterval(timer);
}
