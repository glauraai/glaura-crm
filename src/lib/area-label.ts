import { postalFromArrondissement } from "@/lib/prospection/match";

const MAX_FREE_TEXT = 20;

function labelFromPostal(postal: string): string {
  if (postal.startsWith("75")) {
    // 75116 is the second postcode of the 16th arrondissement.
    const n = postal === "75116" ? 16 : Number(postal.slice(3));
    if (n >= 1 && n <= 20) return n === 1 ? "1er" : `${n}e`;
  }
  return postal.slice(0, 2);
}

// Short location tag for salon cards: "17e" for Paris 75017, "92" for a
// 92xxx postcode. Uses Salon.arrondissement (free text) first, then any
// 5-digit postcode in the address.
export function areaShortLabel(
  arrondissement: string | null | undefined,
  address?: string | null,
): string | null {
  const postal =
    postalFromArrondissement(arrondissement) ?? address?.match(/\b\d{5}\b/)?.[0] ?? null;
  if (postal) return labelFromPostal(postal);
  const raw = arrondissement?.trim();
  return raw && raw.length <= MAX_FREE_TEXT ? raw : null;
}
