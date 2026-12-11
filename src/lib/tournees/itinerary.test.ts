import { expect, it } from "vitest";
import { itineraryLegs, itineraryUrls, stopMapsUrl } from "./itinerary";

const stop = (i: number) => ({ name: `S${i}`, address: `${i} rue Test`, postalCode: "75011", arrondissement: null });
const many = (n: number) => Array.from({ length: n }, (_, i) => stop(i + 1));

it("returns [] for fewer than 2 usable stops", () => {
  expect(itineraryUrls([])).toEqual([]);
  expect(itineraryUrls([stop(1)])).toEqual([]);
  expect(itineraryUrls([stop(1), { name: "x", address: null, postalCode: null, arrondissement: null }])).toEqual([]);
});
it("builds a walking url with origin, waypoints and destination", () => {
  const [url] = itineraryUrls(many(3));
  expect(url).toContain("https://www.google.com/maps/dir/?api=1");
  expect(url).toContain(`origin=${encodeURIComponent("S1, 1 rue Test")}`);
  expect(url).toContain(`destination=${encodeURIComponent("S3, 3 rue Test")}`);
  expect(url).toContain(`waypoints=${encodeURIComponent("S2, 2 rue Test")}`);
  expect(url).toContain("travelmode=walking");
});
it("falls back to postcode Paris and omits waypoints for 2 stops", () => {
  const [url] = itineraryUrls([{ name: "A", address: null, postalCode: "75011", arrondissement: null }, stop(2)]);
  expect(url).toContain(`origin=${encodeURIComponent("A, 75011 Paris")}`);
  expect(url).not.toContain("waypoints");
});
it("chunks 19 stops into 2 legs sharing the boundary stop", () => {
  const legs = itineraryLegs(many(19));
  expect(legs.map((l) => [l.startIndex, l.endIndex])).toEqual([[0, 9], [9, 18]]);
  expect(itineraryUrls(many(19))).toHaveLength(2);
  expect(itineraryLegs(many(10))).toHaveLength(1);
  expect(itineraryLegs(many(11)).map((l) => [l.startIndex, l.endIndex])).toEqual([[0, 9], [9, 10]]);
});
it("builds a single-stop search url", () => {
  expect(stopMapsUrl(stop(1))).toBe(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("S1, 1 rue Test")}`);
});
