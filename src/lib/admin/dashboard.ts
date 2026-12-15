import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { adminGatewayFetch } from "./gateway";
import { lastDaysRange } from "./dashboard-format";
import { isProviderActive } from "./providers/list-logic";

export const METRICS_WINDOW_DAYS = 30;

export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };

export type UserCounts = { customers: number; providers: number; activeProviders: number };

/** Subset of `kpis` returned by `/adminProviderMetrics` (goglow-firebase analytics/providerMetricsReport.js). */
export type ProviderKpis = {
  gmvEur: number;
  gmvPrevEur: number | null;
  commissionEur: number;
  commissionPrevEur: number | null;
  bookingsValidated: number;
  bookingsValidatedPrev: number | null;
  activeProviders: number;
  activeProvidersPrev: number | null;
  subscriptionMrrEur: number;
  payingSubscribers: number;
};

async function count(q: FirebaseFirestore.Query): Promise<number> {
  return (await q.count().get()).data().count;
}

export async function loadUserCounts(): Promise<Loaded<UserCounts>> {
  try {
    const users = getDb().collection("userProfile");
    // Same definition as the Flutter admin: provider = userRole 2 && initialUserRole 2, minus isDeleted,
    // active = not (enable == false && isActive == false). Field-masked read keeps it cheap.
    // Customers soft-deleted from /admin/utilisateurs keep userRole 0 and only get isDeleted.
    const [allCustomers, deletedCustomers, providerSnap] = await Promise.all([
      count(users.where("userRole", "==", 0)),
      count(users.where("userRole", "==", 0).where("isDeleted", "==", true)),
      users.where("userRole", "==", 2).where("initialUserRole", "==", 2).select("isDeleted", "enable", "isActive").get(),
    ]);
    const live = providerSnap.docs.map((d) => d.data()).filter((p) => p.isDeleted !== true);
    const activeProviders = live.filter(isProviderActive).length;
    return { ok: true, data: { customers: Math.max(allCustomers - deletedCustomers, 0), providers: live.length, activeProviders } };
  } catch (err) {
    console.error("[admin-dashboard] comptage Firestore impossible", err);
    return { ok: false, error: "Comptages Firestore indisponibles." };
  }
}

export async function loadProviderKpis(): Promise<Loaded<ProviderKpis>> {
  const res = await adminGatewayFetch<{ kpis?: ProviderKpis }>("/adminProviderMetrics", {
    query: lastDaysRange(METRICS_WINDOW_DAYS),
    timeoutMs: 60_000,
  });
  if (!res.ok) return { ok: false, error: res.error };
  if (!res.data?.kpis) return { ok: false, error: "Réponse des indicateurs inattendue." };
  return { ok: true, data: res.data.kpis };
}
