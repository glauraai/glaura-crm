import { prisma } from "@/lib/db";
import { getDb } from "@/lib/firebase-admin";

// The backend flips the registry entry to "invalid" when Meta rejects the token; mirror it here so the page can say so.
export async function currentInstagramAccount(userId: string) {
  const account = await prisma.instagramAccount.findUnique({ where: { userId } });
  if (!account || account.status === "disconnected") return account;
  try {
    const entry = (await getDb().collection("crmInstagramAccounts").doc(account.igBusinessId).get()).data();
    const status = entry?.status === "invalid" || entry?.status === "active" ? entry.status : account.status;
    const expiry = entry?.tokenExpiresAt?.toDate?.() as Date | undefined;
    if (status === account.status && (!expiry || expiry.getTime() === account.tokenExpiresAt?.getTime())) return account;
    return await prisma.instagramAccount.update({ where: { id: account.id }, data: { status, ...(expiry ? { tokenExpiresAt: expiry } : {}) } });
  } catch {
    return account; // Firestore unavailable: show the last known state
  }
}
