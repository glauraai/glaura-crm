import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { prisma } from "@/lib/db";
import { cached, TAGS, TTL } from "../cache";
import { filterProviders, paginate, parseListParams, sortByCreatedDesc, summarize, toProviderRow, type ProviderRow } from "./list-logic";

const LIST_FIELDS = [
  "companyName", "name", "email", "phone", "countryCode", "address", "companyUserName", "enable", "isActive", "isDeleted",
  "createdAt", "created_at", "subscriptionPlanCode", "subscriptionPlanName", "stripeSubscriptionStatus",
  "profileImg", "billingExempt", "pendingPlanChange",
] as const;

/**
 * Data source: server-side Firestore, not the gateway's /getAllProviders +
 * /searchProvidersV2. Those are cursor-paginated (no total, no exact counts) and
 * search is backed by Typesense, which can lag behind writes (the Flutter admin
 * works around it). Reading the provider set once with a field mask needs no
 * composite index, gives exact Total/Actifs/Inactifs that match the dashboard
 * (same query + same active definition as loadUserCounts), and makes name search
 * and pagination a few pure functions. The set is a few thousand small docs.
 */
export async function loadAllProviders(): Promise<ProviderRow[]> {
  const snap = await getDb().collection("userProfile")
    .where("userRole", "==", 2).where("initialUserRole", "==", 2)
    .select(...LIST_FIELDS).get();
  return sortByCreatedDesc(snap.docs.filter((d) => d.get("isDeleted") !== true).map((d) => toProviderRow(d.id, d.data())));
}

export async function loadProviderList(sp: { statut?: string; q?: string; page?: string }) {
  const params = parseListParams(sp);
  // The snapshot (the Firestore read) is cached for 6 h; filtering, paging and the CRM link lookup stay live.
  const { data: all, fetchedAt } = await cached(loadAllProviders, ["providers-snapshot"], { ttl: TTL.providers, tags: [TAGS.providers] });
  const page = paginate(filterProviders(all, params), params.page);
  const salons = page.items.length
    ? await prisma.salon.findMany({ where: { providerId: { in: page.items.map((r) => r.uid) } }, select: { id: true, providerId: true } })
    : [];
  const salonByProvider = new Map(salons.map((s) => [s.providerId, s.id]));
  return { params, kpis: summarize(all), page, salonByProvider, fetchedAt };
}
