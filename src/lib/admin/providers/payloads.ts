// Request-body builders for each gateway / Cloud Function call (pure, unit-tested).
// Shapes come from goglow-firebase: billing/billingRequestSchemas.js,
// accounts/adminSetUserPassword.js, accounts/adminManageEmployeePortalAccess.js,
// providers/duplicateSPProfile.js, accounts/adminDeleteServiceProvider.js.

type StripeMode = { isStripeLive?: boolean | null };

// `isStripeLive` is sent only when the profile records it; omitting it lets the
// backend resolve the mode from settings (same as the Flutter admin).
const mode = (m: StripeMode) => (typeof m.isStripeLive === "boolean" ? { isStripeLive: m.isStripeLive } : {});

export const buildActivateBody = (d: { providerId: string; enable: boolean }) => ({ providerId: d.providerId, enable: d.enable });

export const buildCancelSubscriptionBody = (d: { providerId: string } & StripeMode) =>
  ({ providerId: d.providerId, immediate: false, ...mode(d) });

export const buildSchedulePlanChangeBody = (d: { providerId: string; planCode: string } & StripeMode) =>
  ({ providerId: d.providerId, planCode: d.planCode, ...mode(d) });

export const buildCancelPlanChangeBody = (d: { providerId: string } & StripeMode) => ({ providerId: d.providerId, ...mode(d) });

export const buildSetPasswordBody = (d: { providerId: string; newPassword: string }) => ({ userId: d.providerId, newPassword: d.newPassword });

export type EmployeeAccessInput =
  | { providerId: string; action: "create"; email: string; password: string }
  | { providerId: string; action: "update"; accessId: string; email: string; password: string }
  | { providerId: string; action: "delete"; accessId: string };

export function buildEmployeeAccessBody(d: EmployeeAccessInput): Record<string, unknown> {
  if (d.action === "create") return { providerId: d.providerId, action: "create", email: d.email, password: d.password };
  if (d.action === "update") {
    return { providerId: d.providerId, action: "update", accessId: d.accessId, email: d.email, ...(d.password ? { password: d.password } : {}) };
  }
  return { providerId: d.providerId, action: "delete", accessId: d.accessId };
}

export const buildDuplicateBody = (d: {
  providerId: string; email: string; password: string; name: string; businessName: string;
  phone: string; countryCode: string; address: string; duplicateAgents: boolean;
}) => ({
  sourceUserId: d.providerId,
  email: d.email,
  password: d.password,
  name: d.name,
  businessName: d.businessName,
  phone: d.phone,
  countryCode: d.countryCode,
  address: d.address,
  duplicateAgents: d.duplicateAgents,
});

export const buildDeleteBody = (d: { providerId: string }) => ({ providerId: d.providerId });
