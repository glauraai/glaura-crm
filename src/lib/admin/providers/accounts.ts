import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth, getDb } from "@/lib/firebase-admin";
import { getProviderProfile } from "./detail";

export type Outcome<T = void> = { ok: true; data: T } | { ok: false; error: string };

const NOT_FOUND = "Prestataire introuvable.";
const profileRef = (uid: string) => getDb().collection("userProfile").doc(uid);

export type ProfileFields = { name: string; companyName: string; phone: string; countryCode: string; address: string };

/**
 * Writes the same userProfile fields as the Flutter edit dialog, minus `email`
 * (changed through changeProviderEmail so Auth stays in sync) and minus
 * `spLocation`: Flutter re-geocodes with a Google key and stores a Google
 * geocode payload; the CRM has no such key (only the BAN helper, different
 * shape), so the map location is left untouched.
 */
export async function updateProviderProfile(uid: string, f: ProfileFields): Promise<Outcome> {
  if (!(await getProviderProfile(uid))) return { ok: false, error: NOT_FOUND };
  await profileRef(uid).update({ ...f, updated_at: FieldValue.serverTimestamp() });
  return { ok: true, data: undefined };
}

/** Replicates goglow-firebase accounts/updateUserEmail.js (Auth + userProfile.email), without the unauthenticated endpoint. */
export async function changeProviderEmail(uid: string, newEmail: string): Promise<Outcome<{ oldEmail: string | null }>> {
  const profile = await getProviderProfile(uid);
  if (!profile) return { ok: false, error: NOT_FOUND };
  const auth = getAuth();
  let oldEmail: string | null;
  try {
    oldEmail = (await auth.getUser(uid)).email ?? null;
  } catch (err) {
    if ((err as { code?: string }).code === "auth/user-not-found") return { ok: false, error: "Compte d’authentification introuvable." };
    throw err;
  }
  if (oldEmail?.toLowerCase() !== newEmail) {
    try {
      const other = await auth.getUserByEmail(newEmail);
      if (other.uid !== uid) return { ok: false, error: "Cette adresse est déjà utilisée par un autre compte." };
    } catch (err) {
      if ((err as { code?: string }).code !== "auth/user-not-found") throw err;
    }
    await auth.updateUser(uid, { email: newEmail, emailVerified: false });
  }
  if (String(profile.email ?? "").toLowerCase() !== newEmail) await profileRef(uid).update({ email: newEmail });
  return { ok: true, data: { oldEmail } };
}

/** One-time password-reset link for the account's Auth email. Never persisted or logged. */
export async function createPasswordResetLink(uid: string): Promise<Outcome<{ link: string; email: string }>> {
  if (!(await getProviderProfile(uid))) return { ok: false, error: NOT_FOUND };
  const email = (await getAuth().getUser(uid)).email;
  if (!email) return { ok: false, error: "Ce compte n’a pas d’adresse email." };
  return { ok: true, data: { link: await getAuth().generatePasswordResetLink(email), email } };
}

/** Direct write, as the Flutter manage-plan dialog does (billing gate skips trial/lock/dunning). */
export async function setBillingExempt(uid: string, value: boolean): Promise<Outcome> {
  if (!(await getProviderProfile(uid))) return { ok: false, error: NOT_FOUND };
  await profileRef(uid).update({ billingExempt: value });
  return { ok: true, data: undefined };
}
