import type { OnboardingOverrides } from "../onboarding";

/** Max published booking-page reviews imported by the CRM "Préparer le compte" button. */
export const CRM_REVIEW_TARGET = 100;

/**
 * Defaults for jobs queued by the CRM button (no per-job config). Jobs that
 * carry their own config (self-serve, scripts, demos) are returned untouched.
 */
export function withCrmDefaults(
  isCrmJob: boolean,
  overrides: OnboardingOverrides | undefined,
): OnboardingOverrides | undefined {
  if (!isCrmJob) return overrides;
  return { ...overrides, reviewTarget: CRM_REVIEW_TARGET };
}
