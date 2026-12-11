import { postalFromArrondissement } from "@/lib/prospection/match";

export type AreaStop = {
  name: string;
  address?: string | null;
  postalCode?: string | null;
  arrondissement?: string | null;
};

const POSTCODE = /\b(\d{5})\b/;

export function stopPostcode(stop: AreaStop): string | null {
  const direct = stop.postalCode?.match(POSTCODE)?.[1];
  if (direct) return direct;
  return postalFromArrondissement(stop.arrondissement) ?? stop.address?.match(POSTCODE)?.[1] ?? null;
}

// New array ordered by postcode, then address, then name; unknown postcodes last.
export function sortStopsByArea<T extends AreaStop>(stops: readonly T[]): T[] {
  const cmp = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base", numeric: true });
  return [...stops].sort((a, b) => {
    const pa = stopPostcode(a);
    const pb = stopPostcode(b);
    if (pa !== pb) {
      if (!pa) return 1;
      if (!pb) return -1;
      return pa < pb ? -1 : 1;
    }
    return cmp(a.address ?? "", b.address ?? "") || cmp(a.name, b.name);
  });
}
