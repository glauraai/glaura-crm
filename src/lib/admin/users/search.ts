// Search-input parsing for the customers list (pure).
//
// Firestore has no substring search and the customer base is large, so every
// mode maps to ONE indexed query shape. Limits:
//  - name: `userProfile.searchParameter` holds every lowercase PREFIX of the full
//    name (written by createUserProfile / updateUserProfile), so "marie d" matches
//    "Marie Dupont" but "dupont" does not (no last-name-first / middle-word match),
//    and accents must match exactly. Profiles created before the field existed
//    are not searchable by name.
//  - email: prefix range on `email`; only matches emails stored in lowercase.
//  - phone: prefix range on `phone` against digits-only candidates; matches only
//    numbers stored as plain digits without separators.

export type SearchQuery =
  | { kind: "none" }
  | { kind: "name"; value: string }
  | { kind: "email"; value: string }
  | { kind: "phone"; candidates: string[] };

const PHONE_CHARS = /^[+\d\s().-]+$/;

export function parseSearch(raw: string): SearchQuery {
  const q = raw.trim();
  if (!q) return { kind: "none" };
  if (q.includes("@")) return { kind: "email", value: q.toLowerCase() };
  if (PHONE_CHARS.test(q) && /\d{3,}/.test(q.replace(/\D/g, ""))) return { kind: "phone", candidates: phoneCandidates(q) };
  return { kind: "name", value: q.toLowerCase() };
}

/** Digits-only variants of a typed number: as typed, without "+33"/"0033" and without the national leading 0. */
export function phoneCandidates(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  const out = new Set<string>([digits]);
  const national = digits.startsWith("0033") ? digits.slice(4) : raw.trim().startsWith("+33") ? digits.slice(2) : digits;
  out.add(national);
  if (national.startsWith("0")) out.add(national.slice(1));
  return [...out].filter((c) => c.length >= 3);
}

/** Upper bound of a Firestore prefix range: [prefix, prefix + U+F8FF]. */
export const prefixEnd = (prefix: string) => `${prefix}`;
