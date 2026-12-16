/**
 * Firestore/Auth WRITE layer for headless salon onboarding (Step P3b).
 *
 * This module performs LIVE writes against the `beauty-984c8` prod Firebase
 * project (via src/lib/firebase-admin.ts's lazy singleton). It is import-safe
 * — no write happens until `createDisabledSalonAccount()` is actually called
 * — but calling it for real requires valid ADC credentials
 * (`GOOGLE_APPLICATION_CREDENTIALS`), which are NOT available in local dev.
 * Integration testing happens on the VPS.
 *
 * All the deterministic transforms (slugify, password generation,
 * searchNameList, spLocation shape, userProfile shape, hours→timing,
 * services payload shape) are P3a's pure helpers from ./account-model and
 * ./hours — this file only adds the Firestore/Auth I/O around them, per
 * onboard-headless.md §2/§3/§7/§8.
 *
 * --- Services upload path (step g) -----------------------------------------
 * `goglow-firebase/functions/uploadServicesFromJSON` is an OPEN Cloud Function
 * (functions.https.onRequest wrapped only in `cors({origin:true})` — it never
 * calls `verifyIdToken`/`verifySessionCookie`, unlike `createServiceProvider`).
 * So the cleanest correct path is a plain unauthenticated POST to the deployed
 * HTTPS endpoint — no custom-token minting / Identity Toolkit exchange needed.
 * The endpoint's own `processServiceRows` (serviceUploadHelpers.js) already
 * owns the `subcategory_name` → `subcategory_id` resolution (case-insensitive
 * match against the `subcategories` collection scoped by
 * `service_provider_id`==ownerId (+ `category_id` when known), auto-creating
 * a new subcategory doc when no match is found) — reusing the HTTP endpoint
 * means we don't have to reimplement that logic here.
 *
 * Category classification: `processServiceRows` requires a per-row
 * `category_id` (one of Glaura's 7 fixed taxonomy categories). Haiku classifies
 * each service into one of those categories during extraction (extract.ts's
 * `category` enum); `buildServicesPayload` maps that name → the Firestore id via
 * `categoryIdForName` (categories.ts), falling back to the app's "uncategorized"
 * bucket only when a service can't be classified. The subcategory (the page's
 * own heading) is still auto-created per-owner.
 */

import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAuth, getDb } from "@/lib/firebase-admin";
import {
  buildAgentDocs,
  agentNamesToCreate,
  buildNamedAgentDocs,
  buildReviewDocs,
  buildSearchNameList,
  buildServicesPayload,
  buildUserProfile,
  generatePassword,
  slugify,
  variantKeyForServiceName,
  GLAURA_EMAIL_DOMAIN,
  type AgentDoc,
  type CreatedServiceRef,
  type ServiceVariantPatch,
} from "./account-model";
import type { SalonExtract } from "./extract";
import { geocode } from "./geocode";
import { hoursToTiming, type Timing } from "./hours";
import { rehostSalonImages } from "./images";
import { maybeSendWelcomeEmail } from "./welcome-email";
import { maybeSendMagicLinkEmail, maybeSendReadyNotifications } from "./magic-link";
import { isPlaceholderProfile, REPAIRED_ACCOUNT_WARNING, usableSalonName } from "./placeholder";
import type { OnboardingHints, OnboardingOverrides, OnboardingResult } from "@/lib/onboarding";

const EMAIL_DOMAIN = GLAURA_EMAIL_DOMAIN;
const FUNCTIONS_BASE_URL =
  process.env.GLAURA_FUNCTIONS_BASE_URL?.trim() || "https://api.glaura.ai";
const SERVICES_UPLOAD_URL = FUNCTIONS_BASE_URL;
const MAX_SUFFIX_ATTEMPTS = 500;

/** Context the caller already has from earlier pipeline steps (P1/P2) that isn't part of `extract` or `hints`. */
export interface AccountSourceContext {
  /** The salon booking-page URL that was scraped. */
  url: string;
  /** Detected booking-platform source, e.g. "planity" | "treatwell" | "acuity" | "generic". */
  sourceType: string;
}

/**
 * Richer, required-field version of `OnboardingResult` (src/lib/onboarding.ts)
 * that this function always returns fully populated. Structurally compatible
 * with `OnboardingResult` (all shared fields are subtypes) plus `url`, which
 * `OnboardingResult` also declares (optionally) for exactly this purpose.
 */
export interface CreateAccountResult extends OnboardingResult {
  status: "success" | "already_onboarded" | "failed";
  ownerId: string | null;
  email: string | null;
  password: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  serviceCount: number;
  agentCount: number;
  reviewCount: number;
  /** Whether the onboarding welcome email was sent (only for real, non-@glaura.fr logins). */
  welcomeEmailSent: boolean;
  sourceType: string;
  url: string;
  warnings: string[];
  error: string | null;
}

type UploadServicesResponse = {
  success?: boolean;
  message?: string;
  results?: {
    totalCreatedServices?: number;
    totalCreatedSubcategories?: number;
    totalSkipped?: number;
    errors?: Array<{ row: number; service_name: string; error: string }>;
  };
};

function failure(
  partial: Omit<CreateAccountResult, "status" | "agentCount" | "reviewCount" | "welcomeEmailSent">,
): CreateAccountResult {
  return { status: "failed", agentCount: 0, reviewCount: 0, welcomeEmailSent: false, ...partial };
}

/** Detects the Firebase Auth "email already registered" condition from a thrown error. */
function isEmailCollisionError(error: unknown): boolean {
  if ((error as { code?: string } | undefined)?.code === "auth/email-already-exists") return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : "";
  return msg.includes("already in use") || msg.includes("already exists");
}

/**
 * Clear, support-actionable failure reason for a create-mode email collision.
 * The `DUPLICATE_EMAIL:` prefix lets the CRM categorize the failed job and route
 * the salon to sign in, rather than treating it as a generic onboarding error.
 */
export function duplicateEmailReason(email: string): string {
  return `DUPLICATE_EMAIL: ${email} already has a Glaura account — the salon should sign in at pro.glaura.ai instead of onboarding again.`;
}

/**
 * True when a Firebase Auth user already exists for `email`. Used to fast-fail a
 * create-mode collision BEFORE the expensive scrape/extract. Re-throws unknown
 * lookup errors so a transient failure is never mistaken for "available".
 */
export async function emailAlreadyRegistered(email: string): Promise<boolean> {
  try {
    await getAuth().getUserByEmail(email);
    return true;
  } catch (error) {
    if ((error as { code?: string } | undefined)?.code === "auth/user-not-found") return false;
    throw error;
  }
}

/**
 * Checks whether a headless-onboarded (disabled) staging profile already
 * exists for this CRM salon, per onboard-headless.md §3. Never throws — a
 * lookup failure just means "not found", so the caller falls through to
 * normal creation instead of hard-failing on a query error.
 */
async function findExistingHeadlessProfile(crmSalonId: string) {
  const db = getDb();
  const snapshot = await db
    .collection("userProfile")
    .where("crmSalonId", "==", crmSalonId)
    .where("crmOnboardingMode", "==", "headless")
    .where("enable", "==", false)
    .limit(1)
    .get();
  return snapshot.empty ? null : snapshot.docs[0];
}

/**
 * Reserves the first free `{slug, email}` pair starting at `base`, trying
 * `base`, `base-1`, `base-2`, … A candidate is "free" only when BOTH no
 * `userProfile.companyUserName` matches it AND no Auth user owns the derived
 * `<candidate>@glaura.fr` email (per onboard-headless.md §3 — existing
 * active/non-CRM profiles are not blockers, they just consume a slug/email).
 */
async function reserveSlugAndEmail(base: string): Promise<{ slug: string; email: string }> {
  const auth = getAuth();
  const db = getDb();

  for (let attempt = 0; attempt <= MAX_SUFFIX_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    const email = `${candidate}@${EMAIL_DOMAIN}`;

    const [profileSnapshot, emailTaken] = await Promise.all([
      db.collection("userProfile").where("companyUserName", "==", candidate).limit(1).get(),
      auth
        .getUserByEmail(email)
        .then(() => true)
        .catch((error: unknown) => {
          const code = (error as { code?: string } | undefined)?.code;
          if (code === "auth/user-not-found") return false;
          throw error;
        }),
    ]);

    if (profileSnapshot.empty && !emailTaken) {
      return { slug: candidate, email };
    }
  }

  throw new Error(`Unable to reserve a unique companyUserName/email after ${MAX_SUFFIX_ATTEMPTS} attempts (base "${base}")`);
}

/** Resolves the salon address + coordinates from the extract, falling back to CRM hints, then geocoding. */
async function resolveLocation(
  extract: SalonExtract,
  hints: OnboardingHints | undefined,
  warnings: string[],
): Promise<{ address: string | null; lat: number | null; lng: number | null }> {
  const address = extract.salon.address?.trim() || hints?.address?.trim() || null;

  const hintLat = typeof hints?.lat === "number" ? hints.lat : typeof hints?.latitude === "number" ? hints.latitude : null;
  const hintLng = typeof hints?.lng === "number" ? hints.lng : typeof hints?.longitude === "number" ? hints.longitude : null;

  if (hintLat != null && hintLng != null) {
    return { address, lat: hintLat, lng: hintLng };
  }

  if (!address) {
    warnings.push("No address found on the extract or CRM hints; spLocation will be null.");
    return { address: null, lat: null, lng: null };
  }

  // geocode() never throws (see geocode.ts) — a failed/empty lookup just
  // resolves to null, which we record as a non-fatal warning.
  const geocoded = await geocode(address);
  if (!geocoded) {
    warnings.push(`Geocoding returned no result for address: ${address}`);
    return { address, lat: null, lng: null };
  }
  return { address, lat: geocoded.lat, lng: geocoded.lng };
}

/** Uploads a prebuilt services payload via the (open, unauthenticated) `uploadServicesFromJSON` Cloud Function. */
async function uploadServices(
  payload: { ownerId: string; services: unknown[] },
  warnings: string[],
): Promise<number> {
  if (payload.services.length === 0) return 0;

  try {
    const response = await fetch(`${SERVICES_UPLOAD_URL}/uploadServicesFromJSON`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => null)) as UploadServicesResponse | null;

    if (!response.ok || !body?.success) {
      warnings.push(`Service upload failed (HTTP ${response.status}): ${body?.message ?? response.statusText}`);
      return 0;
    }

    const created = body.results?.totalCreatedServices ?? 0;
    const skipped = body.results?.totalSkipped ?? 0;
    if (skipped > 0) {
      warnings.push(`${skipped} service row(s) skipped by uploadServicesFromJSON: ${JSON.stringify(body.results?.errors ?? [])}`);
    }
    return created;
  } catch (error) {
    warnings.push(`Service upload request failed: ${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Enrichment writes (P6 full onboarding) — all non-fatal (push warnings).
// ---------------------------------------------------------------------------

type CreatedService = CreatedServiceRef & { service_name: string };

/** Reads back the salon's just-created service docs (id + category/subcategory + name). */
async function readBackServices(ownerId: string): Promise<CreatedService[]> {
  const snap = await getDb().collection("services").where("ownerId", "==", ownerId).get();
  return snap.docs.map((d) => {
    const data = d.data() as { category_id?: string; subcategory_id?: string; service_name?: string };
    return {
      id: d.id,
      category_id: data.category_id ?? "",
      subcategory_id: data.subcategory_id ?? "",
      service_name: data.service_name ?? "",
    };
  });
}

const VARIANT_PATCH_CONCURRENCY = 20;

/** Patches `variants` + `base_option_label` onto the created service docs that carry options. */
async function patchServiceVariants(
  services: readonly CreatedService[],
  variantsByServiceName: Record<string, ServiceVariantPatch>,
  warnings: string[],
): Promise<number> {
  const db = getDb();
  let patched = 0;
  const targets = services.filter((svc) => variantsByServiceName[variantKeyForServiceName(svc.service_name)]);
  // Bounded parallelism: one sequential round trip per service is the slow part on big catalogs.
  for (let i = 0; i < targets.length; i += VARIANT_PATCH_CONCURRENCY) {
    await Promise.all(
      targets.slice(i, i + VARIANT_PATCH_CONCURRENCY).map(async (svc) => {
        const patch = variantsByServiceName[variantKeyForServiceName(svc.service_name)];
        try {
          await db.collection("services").doc(svc.id).update({
            variants: patch.variants,
            base_option_label: patch.base_option_label,
            updated_at: FieldValue.serverTimestamp(),
          });
          patched += 1;
        } catch (error) {
          warnings.push(`Variant patch failed for service ${svc.id} (${svc.service_name}): ${error instanceof Error ? error.message : String(error)}`);
        }
      }),
    );
  }
  return patched;
}

/** Sets each subcategory doc's `order` to its page index (the public site reads this). */
async function applySubcategoryOrder(
  ownerId: string,
  orderBySubcategoryName: Map<string, number>,
  warnings: string[],
): Promise<void> {
  try {
    const db = getDb();
    const snap = await db.collection("subcategories").where("service_provider_id", "==", ownerId).get();
    const batch = db.batch();
    let updates = 0;
    for (const doc of snap.docs) {
      const name = normalizeName((doc.data() as { name?: string }).name ?? "");
      const order = orderBySubcategoryName.get(name);
      if (order == null) continue;
      batch.update(doc.ref, { order });
      updates += 1;
    }
    if (updates > 0) await batch.commit();
  } catch (error) {
    warnings.push(`Subcategory ordering failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Names of the account's live agents, so a re-run doesn't recreate them. Null when unreadable. */
async function readAgentNames(ownerId: string, warnings: string[]): Promise<string[] | null> {
  try {
    const snap = await getDb().collection("agents").where("ownerId", "==", ownerId).get();
    return snap.docs
      .filter((d) => d.get("isDeleted") !== true)
      .map((d) => d.get("name"))
      .filter((n): n is string => typeof n === "string");
  } catch (error) {
    warnings.push(`Agents skipped — existing agents lookup failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** POSTs each synthesized agent to the open `createAgent` Cloud Function. Returns the count created. */
// Written with the admin SDK: the createAgent endpoint requires the owner's ID
// token since 2026-10-04, which this headless pipeline does not have. Mirrors
// the document that endpoint writes (functions/providers/createAgent.js).
async function createAgents(agents: readonly AgentDoc[], warnings: string[]): Promise<number> {
  const db = getDb();
  let created = 0;
  for (const [order, agent] of agents.entries()) {
    try {
      const profileRef = db.collection("userProfile").doc(agent.ownerId);
      const agentRef = db.collection("agents").doc();
      await db.runTransaction(async (tx) => {
        if (!(await tx.get(profileRef)).exists) throw new Error("provider_not_found");
        tx.set(agentRef, {
          ...agent,
          id: agentRef.id,
          email: "",
          password: "",
          phoneNumber: "",
          imageUrl: "",
          isActive: true,
          isDeleted: false,
          breakTime: [],
          createdAt: Timestamp.now(),
          acuityBookingUrl: "",
          planityBookingUrl: "",
          serviceId: "",
          loginStatus: false,
          loginType: "email",
          order,
        });
        tx.update(profileRef, { agentCapacityRevision: FieldValue.increment(1) });
      });
      created += 1;
    } catch (error) {
      warnings.push(`Agent "${agent.name}" not created: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return created;
}

/** Writes the review subcollection and denormalizes the aggregate onto the profile. */
async function writeReviews(
  ownerId: string,
  reviews: ReturnType<typeof buildReviewDocs>,
  warnings: string[],
): Promise<number> {
  if (reviews.reviews.length === 0) return 0;
  try {
    const db = getDb();
    const col = db.collection("userProfile").doc(ownerId).collection("reviews");
    // A re-run must not duplicate reviews already imported (or left by clients).
    if (!(await col.limit(1).get()).empty) {
      warnings.push("Reviews skipped — the account already has reviews");
      return 0;
    }
    let batch = db.batch();
    let inBatch = 0;
    let written = 0;
    for (const r of reviews.reviews) {
      const ref = col.doc();
      batch.set(ref, {
        id: ref.id,
        userName: r.userName,
        userImage: r.userImage,
        userid: r.userid,
        ratting: r.ratting,
        review: r.review,
        serviceId: r.serviceId,
        serviceName: r.serviceName,
        jobId: r.jobId,
        createdAt: Timestamp.fromDate(r.createdAt),
      });
      inBatch += 1;
      written += 1;
      if (inBatch >= 400) {
        await batch.commit();
        batch = db.batch();
        inBatch = 0;
      }
    }
    if (inBatch > 0) await batch.commit();

    await db.collection("userProfile").doc(ownerId).update({
      avg_ratting: reviews.avg_ratting,
      total_review: reviews.total_review,
    });
    return written;
  } catch (error) {
    warnings.push(`Review write failed: ${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
}

/** Shared name normalizer for matching created docs back to extract rows. */
function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Catalog enrichment shared by the create and enrich paths: uploads services,
 * patches variants, applies subcategory page order, creates agents, and writes
 * reviews onto an already-existing `userProfile/{uid}`. Every step is non-fatal
 * — the base account is assumed to exist, so partial failures accumulate as
 * warnings rather than aborting.
 */
async function applyCatalogEnrichment(
  uid: string,
  extract: SalonExtract,
  overrides: OnboardingOverrides | undefined,
  timing: Timing,
  days: number[],
  warnings: string[],
): Promise<{ serviceCount: number; agentCount: number; reviewCount: number }> {
  // Services.
  const { payload, variantsByServiceName, staffByServiceName } = buildServicesPayload(extract, uid);
  const serviceCount = await uploadServices(payload, warnings);
  // All the account's services, not just this run's: a re-run (enrich after an
  // extractor fix) skips existing services, and agents still need them all.
  const allServices = await readBackServices(uid);
  const created = serviceCount > 0 ? allServices : [];

  if (Object.keys(variantsByServiceName).length > 0) {
    await patchServiceVariants(created, variantsByServiceName, warnings);
  }

  // Subcategory page order: subcategory_name → its 0-based order from the extract.
  const orderBySubcategoryName = new Map<string, number>();
  for (const svc of extract.services) {
    if (svc.subcategory_order == null) continue;
    const key = normalizeName(svc.subcategory_name);
    if (!orderBySubcategoryName.has(key)) orderBySubcategoryName.set(key, svc.subcategory_order);
  }
  if (orderBySubcategoryName.size > 0) {
    await applySubcategoryOrder(uid, orderBySubcategoryName, warnings);
  }

  // Agents — real collaborateurs from the source page when the extractor found
  // them (minus those already on the account), else synthesized to the target.
  // Each agent does all services, unless the source says who does what (Booksy).
  let agentCount = 0;
  const existingAgentNames = allServices.length > 0 ? await readAgentNames(uid, warnings) : null;
  if (existingAgentNames) {
    const names = agentNamesToCreate(extract.staff ?? [], overrides?.agentCount ?? 0, existingAgentNames);
    const agents = names === null
      ? buildAgentDocs(overrides?.agentCount ?? 0, uid, timing, days, allServices)
      : buildNamedAgentDocs(names, uid, timing, days, allServices, staffByServiceName);
    if (agents.length > 0) agentCount = await createAgents(agents, warnings);
  }

  // Reviews — only those published on the source page, capped at the target.
  let reviewCount = 0;
  const reviewTarget = overrides?.reviewTarget ?? 0;
  if (reviewTarget > 0) {
    const reviewDocs = buildReviewDocs(extract.reviews ?? [], reviewTarget, new Date());
    reviewCount = await writeReviews(uid, reviewDocs, warnings);
  }

  return { serviceCount, agentCount, reviewCount };
}

/**
 * Self-serve ENRICH path (mode === "enrich"): the portal already created the
 * Firebase Auth user and a minimal `userProfile/{targetUid}` (name, slug,
 * address chosen by the salon). This attaches the scraped catalog onto that
 * existing account — opening hours, gallery images, services, agents, reviews —
 * WITHOUT touching the salon-chosen identity fields (companyName,
 * companyUserName, address, spLocation) or ever creating a second account.
 * See docs/product/32-self-serve-onboarding-implementation.md §3b.
 */
async function enrichExistingAccount(
  uid: string,
  extract: SalonExtract,
  hints: OnboardingHints | undefined,
  source: AccountSourceContext,
  overrides: OnboardingOverrides,
): Promise<CreateAccountResult> {
  const warnings: string[] = [];

  // The account the portal created must exist; bail loudly if it doesn't rather
  // than silently falling through to create-mode (which would duplicate it).
  const profileRef = getDb().collection("userProfile").doc(uid);
  let existing: Awaited<ReturnType<typeof profileRef.get>>;
  try {
    existing = await profileRef.get();
  } catch (error) {
    return failure({
      ownerId: uid,
      email: null,
      password: null,
      address: null,
      lat: null,
      lng: null,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: `Enrich target lookup failed for uid ${uid}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  if (!existing.exists) {
    return failure({
      ownerId: uid,
      email: null,
      password: null,
      address: null,
      lat: null,
      lng: null,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: `Enrich target userProfile/${uid} does not exist; portal must create the account before enqueuing.`,
    });
  }
  const existingData = existing.data() as
    | { email?: string; address?: string; phone?: string; countryCode?: string; companyName?: string }
    | undefined;

  // Opening hours from the scrape; images re-hosted into the EU media bucket.
  const { timing, days } = hoursToTiming(extract.salon.hours);
  const { profileImg, salonImages } = await rehostSalonImages(uid, extract.salon.images, Date.now(), warnings);

  // Merge-patch only the enrichment fields. `merge: true` leaves the salon's
  // own name/slug/address/spLocation intact. The public /pro flow is the one
  // exception for display names: its compact form starts with @instagram, so
  // the verified booking-page extraction supplies the real salon name.
  // Bio, gallery and hours only overwrite when the scrape actually produced a
  // value, so a re-run can't blank out fields the salon has since edited.
  const patch: Record<string, unknown> = {
    timing,
    days,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (typeof extract.salon.bio === "string" && extract.salon.bio.trim()) {
    patch.salonBio = extract.salon.bio.trim();
  }
  const extractedSalonName = extract.salon.name?.trim();
  if (overrides.activationPreview && extractedSalonName) {
    const existingCompanyUserName = typeof existing.get("companyUserName") === "string" ?
      existing.get("companyUserName") as string : "";
    patch.name = extractedSalonName;
    patch.companyName = extractedSalonName;
    patch.storeName = extractedSalonName;
    patch.searchNameList = buildSearchNameList(extractedSalonName, existingCompanyUserName);
  }
  if (profileImg) patch.profileImg = profileImg;
  if (salonImages.length > 0) patch.salon_images = salonImages;
  if (overrides.deposit != null) {
    patch.spdeposit = overrides.deposit;
    patch.depositPercentage = overrides.deposit;
  }
  // CRM trace so this self-serve account is recognizable/idempotent later.
  patch.crmSalonId = hints?.crmSalonId ?? null;
  patch.crmOnboardingMode = "self_serve";
  patch.crmSourceUrl = source.url;

  try {
    await profileRef.set(patch, { merge: true });
  } catch (error) {
    return failure({
      ownerId: uid,
      email: existingData?.email ?? null,
      password: null,
      address: existingData?.address ?? null,
      lat: null,
      lng: null,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: `Enrich profile patch failed for uid ${uid}: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  const { serviceCount, agentCount, reviewCount } = await applyCatalogEnrichment(
    uid,
    extract,
    overrides,
    timing,
    days,
    warnings,
  );

  // For `/pro/creer-ma-page` self-serve signups (sendReadyNotification), mark
  // the profile ready and deliver the passwordless magic link by email + SMS.
  let welcomeEmailSent = false;
  const resolvedEmail = (existingData?.email ?? overrides.loginEmail ?? "").trim();
  const resolvedPhone = (
    hints?.phone ??
    (typeof existingData?.phone === "string" && existingData.phone
      ? `${typeof existingData?.countryCode === "string" ? existingData.countryCode : "+33"}${existingData.phone}`
      : "")
  ).trim();
  if (overrides.sendReadyNotification) {
    await profileRef
      .set({ proOnboardingStatus: "onboarding_ready", updatedAt: FieldValue.serverTimestamp() }, { merge: true })
      .catch(() => undefined);
    const ready = await maybeSendReadyNotifications({
      uid,
      email: resolvedEmail,
      phone: resolvedPhone || undefined,
      salonName: (existingData?.companyName as string | undefined) ?? extract.salon.name ?? null,
    });
    welcomeEmailSent = ready.emailSent;
    if (ready.emailError) warnings.push(`Ready email failed for ${resolvedEmail}: ${ready.emailError}`);
    if (ready.smsError) warnings.push(`Ready SMS failed for ${resolvedPhone}: ${ready.smsError}`);
  }

  return {
    status: "success",
    ownerId: uid,
    email: resolvedEmail || null,
    password: null,
    address: existingData?.address ?? null,
    lat: null,
    lng: null,
    serviceCount,
    agentCount,
    reviewCount,
    welcomeEmailSent,
    sourceType: source.sourceType,
    url: source.url,
    warnings,
    error: null,
  };
}

/**
 * Repairs, in place, a headless account that an earlier onboarding created
 * from an empty page (0 services or an "(unknown)" name). Returns null when
 * the account is a real one (leave it alone) or this extract has nothing
 * better to offer. Keeps the uid, login email and password; never enables.
 */
async function repairPlaceholderAccount(
  existing: FirebaseFirestore.QueryDocumentSnapshot,
  extract: SalonExtract,
  hints: OnboardingHints | undefined,
  source: AccountSourceContext,
  overrides: OnboardingOverrides | undefined,
): Promise<CreateAccountResult | null> {
  const name = usableSalonName(extract.salon.name, hints?.salonName);
  if (!name || extract.services.length === 0) return null;
  const uid = existing.id;
  const data = existing.data() as { email?: string; companyName?: unknown; companyUserName?: unknown };
  const services = await getDb().collection("services").where("ownerId", "==", uid).get();
  const activeServices = services.docs.filter((doc) => doc.get("isDeleted") !== true).length;
  if (!isPlaceholderProfile(data, activeServices)) return null;

  const warnings = [REPAIRED_ACCOUNT_WARNING];
  const salonExtract = { ...extract, salon: { ...extract.salon, name } };
  const keepSlug = !isPlaceholderProfile({ companyName: "x", companyUserName: data.companyUserName }, 1);
  const base = slugify(name);
  const slug = keepSlug ? String(data.companyUserName) : (await reserveSlugAndEmail(base)).slug;
  const { address, lat, lng } = await resolveLocation(salonExtract, hints, warnings);
  const { timing, days } = hoursToTiming(extract.salon.hours);
  const { profileImg, salonImages } = await rehostSalonImages(uid, extract.salon.images, Date.now(), warnings);
  const profile = buildUserProfile(salonExtract, {
    uid,
    email: data.email ?? "",
    companyUserName: slug,
    timing,
    days,
    searchNameList: buildSearchNameList(name, slug, base),
    lat,
    lng,
    hints: { crmSalonId: hints?.crmSalonId ?? null },
    crmSourceUrl: source.url,
    profileImg,
    salonImages,
  });
  const repairKeys = ["name", "companyName", "companyUserName", "phone", "address", "spLocation", "salonBio",
    "profileImg", "salon_images", "timing", "days", "searchNameList", "crmSourceUrl"] as const;
  const patch = Object.fromEntries(repairKeys.map((key) => [key, (profile as unknown as Record<string, unknown>)[key]]));
  await getDb().collection("userProfile").doc(uid).set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

  // Services already added by hand (or an earlier repair) are kept as they are.
  const catalog = activeServices === 0
    ? await applyCatalogEnrichment(uid, salonExtract, overrides, timing, days, warnings)
    : { serviceCount: activeServices, agentCount: 0, reviewCount: 0 };

  return {
    status: "success",
    ownerId: uid,
    email: data.email ?? null,
    password: null,
    address,
    lat,
    lng,
    ...catalog,
    welcomeEmailSent: false,
    sourceType: source.sourceType,
    url: source.url,
    warnings,
    error: null,
  };
}

/**
 * Creates a DISABLED Glaura salon account (Auth user + `userProfile` +
 * services) from a validated `SalonExtract`, or returns the existing
 * headless-staging profile if one was already created for this CRM salon.
 * NEVER enables the account (unless `overrides.enable`). See onboard-headless.md
 * §2/§3 for the invariants this must uphold.
 *
 * When `overrides.mode === "enrich"` with a `targetUid`, this instead attaches
 * the extracted catalog onto that existing (portal-created) account and never
 * provisions a new one — the self-serve path.
 */
export async function createDisabledSalonAccount(
  extract: SalonExtract,
  hints: OnboardingHints | undefined,
  source: AccountSourceContext,
  overrides?: OnboardingOverrides,
): Promise<CreateAccountResult> {
  // Self-serve enrich path — the portal already provisioned the account.
  if (overrides?.mode === "enrich") {
    const targetUid = overrides.targetUid?.trim();
    if (!targetUid) {
      return failure({
        ownerId: null,
        email: null,
        password: null,
        address: null,
        lat: null,
        lng: null,
        serviceCount: 0,
        sourceType: source.sourceType,
        url: source.url,
        warnings: [],
        error: 'Enrich mode requires a targetUid, but none was provided.',
      });
    }
    return enrichExistingAccount(targetUid, extract, hints, source, overrides);
  }

  const warnings: string[] = [];

  // (a) Idempotency — never double-create for the same CRM salon.
  if (hints?.crmSalonId) {
    try {
      const existing = await findExistingHeadlessProfile(hints.crmSalonId);
      if (existing) {
        // A retry after a dead booking link: fill the empty account in place.
        const repaired = await repairPlaceholderAccount(existing, extract, hints, source, overrides).catch((error: unknown) =>
          failure({
            ownerId: existing.id,
            email: null,
            password: null,
            address: null,
            lat: null,
            lng: null,
            serviceCount: 0,
            sourceType: source.sourceType,
            url: source.url,
            warnings: [],
            error: `Réparation du compte existant échouée : ${error instanceof Error ? error.message : String(error)}`,
          }));
        if (repaired) return repaired;
        const data = existing.data() as { email?: string; address?: string; spLocation?: { latitude?: number; longitude?: number } };
        return {
          status: "already_onboarded",
          ownerId: existing.id,
          email: data.email ?? null,
          password: null,
          address: data.address ?? null,
          lat: data.spLocation?.latitude ?? null,
          lng: data.spLocation?.longitude ?? null,
          serviceCount: 0,
          agentCount: 0,
          reviewCount: 0,
          welcomeEmailSent: false,
          sourceType: source.sourceType,
          url: source.url,
          warnings: [],
          error: null,
        };
      }
    } catch (error) {
      // A failed idempotency check must not silently create a duplicate
      // account without a trace — abort with a clear error instead.
      return failure({
        ownerId: null,
        email: null,
        password: null,
        address: null,
        lat: null,
        lng: null,
        serviceCount: 0,
        sourceType: source.sourceType,
        url: source.url,
        warnings,
        error: `Idempotency check failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  // Acuity pages carry no salon name (the extractor returns "(unknown)") — fall back to the CRM hint.
  const name = usableSalonName(extract.salon.name, hints?.salonName);
  if (!name) {
    return failure({
      ownerId: null,
      email: null,
      password: null,
      address: null,
      lat: null,
      lng: null,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: "No usable salon name on the extract; cannot create an account.",
    });
  }

  // (b) Suffix reservation.
  const base = slugify(name);
  let slug: string;
  let email: string;
  try {
    ({ slug, email } = await reserveSlugAndEmail(base));
  } catch (error) {
    return failure({
      ownerId: null,
      email: null,
      password: null,
      address: null,
      lat: null,
      lng: null,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: `Slug/email reservation failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  // (b.1) Credential overrides (P6): use the job's external login when provided,
  // otherwise fall back to the reserved `<slug>@glaura.fr` + a generated password.
  // The reserved slug is still the `companyUserName`; only the Auth email changes.
  const overrideEmail = overrides?.loginEmail?.trim();
  if (overrideEmail) email = overrideEmail;

  // (c) Location.
  const { address, lat, lng } = await resolveLocation(extract, hints, warnings);

  // (d) Opening hours.
  const { timing, days } = hoursToTiming(extract.salon.hours);

  // (e) Auth user.
  const password = overrides?.loginPassword?.trim() || generatePassword();
  let uid: string;
  try {
    const userRecord = await getAuth().createUser({
      email,
      password,
      displayName: name,
      disabled: false,
      emailVerified: true,
    });
    uid = userRecord.uid;
  } catch (error) {
    return failure({
      ownerId: null,
      email,
      password: null,
      address,
      lat,
      lng,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      // A duplicate login email is the common, actionable failure: give it a
      // clear reason support can route on instead of a raw Firebase message.
      error: isEmailCollisionError(error)
        ? duplicateEmailReason(email)
        : `Auth user creation failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  // (e.1) Re-host salon images into the EU media bucket (external Planity CDN
  // URLs don't render in the apps). Non-fatal — a failure just leaves the
  // gallery empty with a warning.
  const { profileImg, salonImages } = await rehostSalonImages(uid, extract.salon.images, Date.now(), warnings);

  // (f) userProfile write.
  try {
    const searchNameList = buildSearchNameList(name, slug, base);
    const profile = buildUserProfile({ ...extract, salon: { ...extract.salon, name } }, {
      uid,
      email,
      companyUserName: slug,
      timing,
      days,
      searchNameList,
      lat,
      lng,
      hints: { crmSalonId: hints?.crmSalonId ?? null },
      crmSourceUrl: source.url,
      enable: overrides?.enable ?? false,
      deposit: overrides?.deposit ?? null,
      profileImg,
      salonImages,
    });

    // P3a's `now` stand-in must be replaced with the real server timestamp
    // at write time (see account-model.ts's BuildUserProfileContext doc).
    const serverNow = FieldValue.serverTimestamp();
    await getDb()
      .collection("userProfile")
      .doc(uid)
      .set({ ...profile, createdAt: serverNow, updatedAt: serverNow });
  } catch (error) {
    // Hard failure — the account exists in Auth but has no profile. Report
    // it as failed; a teammate can clean up or retry idempotently (the next
    // attempt will find no headless profile yet and reserve a new slug,
    // since the crmSalonId check only matches existing *profiles*, not
    // orphaned Auth users). This is a known edge case worth a warning.
    warnings.push(`Auth user ${uid} (${email}) was created but the userProfile write failed; may be orphaned.`);
    return failure({
      ownerId: uid,
      email,
      password: null,
      address,
      lat,
      lng,
      serviceCount: 0,
      sourceType: source.sourceType,
      url: source.url,
      warnings,
      error: `userProfile write failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  // (g)/(h) Catalog enrichment — services, variants, subcategory order, agents,
  // reviews. Shared verbatim with the enrich path. All non-fatal.
  const { serviceCount, agentCount, reviewCount } = await applyCatalogEnrichment(
    uid,
    extract,
    overrides,
    timing,
    days,
    warnings,
  );

  // (i) Onboarding email — only for real (non-@glaura.fr) logins. Self-serve
  // jobs (magicLinkSignIn) get the passwordless magic-link email; everyone else
  // gets the credentials email. Non-fatal: a send failure is a warning, never
  // aborts the (already complete) onboarding.
  const welcome = overrides?.magicLinkSignIn
    ? await maybeSendMagicLinkEmail({ uid, email, salonName: name })
    : overrides?.sendWelcomeEmail === false
      ? { sent: false }
      : await maybeSendWelcomeEmail({ email, password, companyUserName: slug, salonName: name });
  if (welcome.error) {
    warnings.push(`Welcome email failed for ${email}: ${welcome.error}`);
  }

  // (j) Success.
  return {
    status: "success",
    ownerId: uid,
    email,
    password,
    address,
    lat,
    lng,
    serviceCount,
    agentCount,
    reviewCount,
    welcomeEmailSent: welcome.sent,
    sourceType: source.sourceType,
    url: source.url,
    warnings,
    error: null,
  };
}
