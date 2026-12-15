import "server-only";
import { getDb } from "@/lib/firebase-admin";
import { prisma } from "@/lib/db";
import { adminGatewayFetch } from "../gateway";
import { isProviderActive, toMillis } from "./list-logic";
import { pickBillingFields, toPlain } from "./serialize";

export type EmployeeAccess = { id: string; email: string; enabled: boolean };

const s = (v: unknown) => (typeof v === "string" ? v : "");

/** Raw profile, or null when the doc is missing or is not a provider (userRole 2 / initialUserRole 2). */
export async function getProviderProfile(uid: string): Promise<Record<string, unknown> | null> {
  const snap = await getDb().collection("userProfile").doc(uid).get();
  const d = snap.data();
  if (!d) return null;
  return Number(d.userRole) === 2 || Number(d.initialUserRole) === 2 ? d : null;
}

export async function loadProviderDetail(uid: string) {
  const d = await getProviderProfile(uid);
  if (!d) return null;
  const [salon, access] = await Promise.all([
    prisma.salon.findUnique({ where: { providerId: uid }, select: { id: true, name: true } }),
    loadEmployeeAccesses(uid),
  ]);
  return {
    uid,
    deleted: d.isDeleted === true,
    active: isProviderActive(d),
    enable: d.enable !== false,
    isActive: d.isActive !== false,
    name: s(d.name),
    companyName: s(d.companyName),
    email: s(d.email),
    phone: s(d.phone),
    countryCode: s(d.countryCode),
    address: s(d.address),
    slug: s(d.companyUserName),
    createdAtMs: toMillis(d.createdAt) ?? toMillis(d.created_at),
    billingExempt: d.billingExempt === true,
    stripeIsLive: typeof d.stripeSubscriptionIsLive === "boolean" ? d.stripeSubscriptionIsLive : null,
    pendingPlanChange: d.pendingPlanChange ? toPlain(d.pendingPlanChange) : null,
    billing: pickBillingFields(d),
    salon,
    access,
  };
}

export type EmployeeAccessResult = { ok: true; items: EmployeeAccess[] } | { ok: false; error: string };

export async function loadEmployeeAccesses(uid: string): Promise<EmployeeAccessResult> {
  const res = await adminGatewayFetch<{ accesses?: EmployeeAccess[] }>("/adminManageEmployeePortalAccess", { query: { providerId: uid } });
  return res.ok ? { ok: true, items: res.data.accesses ?? [] } : { ok: false, error: res.error };
}
