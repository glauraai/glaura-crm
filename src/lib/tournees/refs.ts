export const MAX_TOUR_STOPS = 60;

export type StopRefs = { prospectIds: string[]; salonIds: string[] };

// Parses form values like "prospect:<id>" / "salon:<id>". Junk is ignored,
// duplicates dropped, and the total is capped at MAX_TOUR_STOPS.
export function parseStopRefs(values: readonly string[]): StopRefs {
  const prospects = new Set<string>();
  const salons = new Set<string>();
  for (const raw of values) {
    if (prospects.size + salons.size >= MAX_TOUR_STOPS) break;
    const idx = raw.indexOf(":");
    if (idx < 0) continue;
    const kind = raw.slice(0, idx);
    const id = raw.slice(idx + 1).trim();
    if (!id) continue;
    if (kind === "prospect") prospects.add(id);
    else if (kind === "salon") salons.add(id);
  }
  return { prospectIds: [...prospects], salonIds: [...salons] };
}
