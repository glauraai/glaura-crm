import { expect, it } from "vitest";
import { MAX_TOUR_STOPS, parseStopRefs } from "./refs";

it("splits prospect and salon refs", () => {
  expect(parseStopRefs(["prospect:a", "salon:b", "prospect:c"])).toEqual({ prospectIds: ["a", "c"], salonIds: ["b"] });
});
it("ignores junk and dedupes", () => {
  expect(parseStopRefs(["prospect:a", "prospect:a", "x", "salon:", "foo:bar", "", "salon: b "])).toEqual({ prospectIds: ["a"], salonIds: ["b"] });
});
it("caps the total at 60 stops", () => {
  const values = Array.from({ length: 80 }, (_, i) => `prospect:p${i}`);
  const out = parseStopRefs(values);
  expect(MAX_TOUR_STOPS).toBe(60);
  expect(out.prospectIds).toHaveLength(60);
  expect(out.prospectIds[59]).toBe("p59");
});
