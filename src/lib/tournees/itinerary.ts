import { stopPostcode, type AreaStop } from "./area";

const MAPS_DIR = "https://www.google.com/maps/dir/?api=1";
const MAPS_SEARCH = "https://www.google.com/maps/search/?api=1";

function stopLabel(stop: AreaStop): string | null {
  const address = stop.address?.trim();
  if (address) return `${stop.name}, ${address}`;
  const postcode = stopPostcode(stop);
  return postcode ? `${stop.name}, ${postcode} Paris` : null;
}

export function stopMapsUrl(stop: AreaStop): string {
  return `${MAPS_SEARCH}&query=${encodeURIComponent(stopLabel(stop) ?? stop.name)}`;
}

export type ItineraryLeg = { url: string; startIndex: number; endIndex: number };

// Walking legs of up to `chunkSize` stops; consecutive legs share their
// boundary stop. Indices point into the original `stops` array.
export function itineraryLegs<T extends AreaStop>(stops: readonly T[], chunkSize = 10): ItineraryLeg[] {
  const size = Math.max(2, Math.floor(chunkSize));
  const usable = stops
    .map((stop, index) => ({ index, label: stopLabel(stop) }))
    .filter((s): s is { index: number; label: string } => s.label !== null);
  const legs: ItineraryLeg[] = [];
  for (let start = 0; start < usable.length - 1; start = Math.min(start + size, usable.length) - 1) {
    const chunk = usable.slice(start, start + size);
    const waypoints = chunk.slice(1, -1).map((s) => encodeURIComponent(s.label)).join("|");
    const url = `${MAPS_DIR}&origin=${encodeURIComponent(chunk[0].label)}&destination=${encodeURIComponent(chunk[chunk.length - 1].label)}${waypoints ? `&waypoints=${waypoints}` : ""}&travelmode=walking`;
    legs.push({ url, startIndex: chunk[0].index, endIndex: chunk[chunk.length - 1].index });
  }
  return legs;
}

export function itineraryUrls<T extends AreaStop>(stops: readonly T[], chunkSize = 10): string[] {
  return itineraryLegs(stops, chunkSize).map((leg) => leg.url);
}
