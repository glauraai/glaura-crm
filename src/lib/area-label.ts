import type { Prisma } from "@/generated/prisma/client";
import { postalFromArrondissement } from "@/lib/prospection/match";

const MAX_FREE_TEXT = 20;
const DEPARTMENT = /^\d{2}$/;
// The 16th arrondissement has two postcodes.
const SIXTEENTH = ["75016", "75116"];

// Location tag for salon cards: the full postcode ("75006", "92320").
// Uses Salon.arrondissement (free text, "6e" becomes "75006") first, then any
// 5-digit postcode in the address, then short free text such as "94".
export function areaLabel(
  arrondissement: string | null | undefined,
  address?: string | null,
): string | null {
  const postal =
    postalFromArrondissement(arrondissement) ?? address?.match(/\b\d{5}\b/)?.[0] ?? null;
  if (postal) return postal;
  const raw = arrondissement?.trim();
  return raw && raw.length <= MAX_FREE_TEXT ? raw : null;
}

// Extra OR clauses for the salon search when the query names an area:
// "75006", "6", "6e", "Paris 6e" match that postcode; "92" matches the
// whole department. Returns [] for any other query.
export function areaSearchClauses(query: string): Prisma.SalonWhereInput[] {
  const q = query.trim();
  const postal = postalFromArrondissement(q);
  if (postal) {
    const postals = SIXTEENTH.includes(postal) ? SIXTEENTH : [postal];
    return [{ arrondissement: { in: postals } }, { address: { contains: postal } }];
  }
  if (DEPARTMENT.test(q)) return [{ arrondissement: { startsWith: q } }];
  return [];
}
