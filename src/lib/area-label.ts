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

type AreaQuery = { postals: string[] } | { department: string };

// "75006", "6", "6e", "Paris 6e" name a postcode (both for the 16th);
// "92" names a whole department. Anything else is not an area.
function parseAreaQuery(query: string): AreaQuery | null {
  const q = query.trim();
  const postal = postalFromArrondissement(q);
  if (postal) return { postals: SIXTEENTH.includes(postal) ? SIXTEENTH : [postal] };
  return DEPARTMENT.test(q) ? { department: q } : null;
}

// Extra OR clauses for the salon search when the query names an area.
// Salon.arrondissement holds the postcode for most salons.
export function areaSearchClauses(query: string): Prisma.SalonWhereInput[] {
  const area = parseAreaQuery(query);
  if (!area) return [];
  if ("department" in area) return [{ arrondissement: { startsWith: area.department } }];
  return [{ arrondissement: { in: area.postals } }, { address: { contains: area.postals[0] } }];
}

// Same for the prospect pool, which stores the postcode in its own column.
export function prospectAreaSearchClauses(query: string): Prisma.ProspectWhereInput[] {
  const area = parseAreaQuery(query);
  if (!area) return [];
  if ("department" in area) return [{ postalCode: { startsWith: area.department } }];
  return [{ postalCode: { in: area.postals } }, { address: { contains: area.postals[0] } }];
}
