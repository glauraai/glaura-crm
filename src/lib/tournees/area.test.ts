import { expect, it } from "vitest";
import { sortStopsByArea, stopPostcode } from "./area";

const s = (name: string, o: Record<string, string | null> = {}) => ({ name, address: null, postalCode: null, arrondissement: null, ...o });

it("derives the postcode from postalCode, arrondissement or address", () => {
  expect(stopPostcode(s("a", { postalCode: "75011" }))).toBe("75011");
  expect(stopPostcode(s("a", { arrondissement: "Paris 3e" }))).toBe("75003");
  expect(stopPostcode(s("a", { address: "12 rue X, 75018 Paris" }))).toBe("75018");
  expect(stopPostcode(s("a"))).toBeNull();
});
it("sorts by postcode, address, name with unknown postcodes last, without mutating", () => {
  const input = [
    s("Z", { postalCode: "75011", address: "2 rue B" }),
    s("None"),
    s("B", { postalCode: "75011", address: "1 rue A" }),
    s("A", { postalCode: "75011", address: "1 rue A" }),
    s("First", { arrondissement: "2" }),
  ];
  const copy = [...input];
  expect(sortStopsByArea(input).map((x) => x.name)).toEqual(["First", "A", "B", "Z", "None"]);
  expect(input).toEqual(copy);
});
