/**
 * Live numbers for the salon page's « Dernier job » card. The job row freezes
 * what onboarding created; reps then add agents and videos on the real account,
 * so the card reads the account itself when there is one.
 */

import { getDb } from "@/lib/firebase-admin";

export type LiveAccountStats = { serviceCount: number; agentCount: number; videoCount: number };
export type JobSnapshot = { serviceCount: number | null; agentCount: number | null };
export type CardStats = { text: string | null; showReels: boolean };

/** Live counts win; the job snapshot is the fallback. Reels line only matters while no video exists. */
export function cardStats(live: LiveAccountStats | null, job: JobSnapshot | null): CardStats {
  if (live) {
    return {
      text: `${live.serviceCount} services · ${live.agentCount} agents · ${live.videoCount} vidéos`,
      showReels: live.videoCount === 0,
    };
  }
  return {
    text: job?.serviceCount != null ? `${job.serviceCount} services · ${job.agentCount ?? 0} agents` : null,
    showReels: true,
  };
}

/** Best-effort: null when there is no account or Firestore fails, so the page keeps rendering. */
export async function fetchLiveAccountStats(uid: string | null | undefined): Promise<LiveAccountStats | null> {
  if (!uid) return null;
  try {
    const db = getDb();
    const count = async (query: FirebaseFirestore.Query) => (await query.count().get()).data().count;
    const services = db.collection("services").where("ownerId", "==", uid);
    // `isDeleted != true` would drop docs that never had the field, so subtract instead.
    const videos = db.collection("videos").where("uid", "==", uid);
    // Published = what the public page shows (`isLive !== false`): subtract the hidden ones.
    const [serviceTotal, serviceDeleted, agentCount, videoTotal, videoHidden] = await Promise.all([
      count(services),
      count(services.where("isDeleted", "==", true)),
      count(db.collection("agents").where("ownerId", "==", uid)),
      count(videos),
      count(videos.where("isLive", "==", false)),
    ]);
    return { serviceCount: serviceTotal - serviceDeleted, agentCount, videoCount: videoTotal - videoHidden };
  } catch (error) {
    console.error("fetchLiveAccountStats failed", error);
    return null;
  }
}
