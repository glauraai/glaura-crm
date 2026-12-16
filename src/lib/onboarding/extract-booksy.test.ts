import { describe, expect, it } from "vitest";
import { extractBooksyStaff, trimHtmlForExtraction } from "./extract";

// Booksy ships its Nuxt state as a devalue payload: one flat JSON array where
// every object/array member is an index into that array. This mirrors the real
// shape of booksy.com/fr-fr/62880_aimee-beaute… (trimmed to the staff path).
const payload = [
  ["ShallowReactive", 1], // 0
  { data: 2, state: 99 }, // 1
  ["ShallowReactive", 3], // 2
  { "business:62880": 4 }, // 3
  { id: 5, name: 6, staff: 7, reviews: 8 }, // 4
  62880, // 5
  "Aimée Beauté", // 6
  [9, 13, 16, 19, 22], // 7
  [25], // 8
  { id: 10, name: 11, type: 12 }, // 9
  94489, // 10
  "Kim", // 11
  "S", // 12
  { id: 14, name: 15, type: 12 }, // 13
  94490, // 14
  "Anne", // 15
  { id: 17, name: 18, type: 12 }, // 16
  94491, // 17
  " ", // 18 — blank name, dropped
  { id: 20, name: 21, type: 12 }, // 19
  94492, // 20
  "kim", // 21 — duplicate (case-insensitive), dropped
  { id: 23, name: 24, type: 27 }, // 22
  94493, // 23
  "Cabine 1", // 24 — a resource, not a person
  { staff: 26 }, // 25 — review staff must not be picked up
  [], // 26
  "R", // 27
];

const page = (data: unknown) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    "@type": "NailSalon",
    name: "Aimée Beauté",
    makesOffer: [{ name: "Pose gel", price: 35 }],
    openingHoursSpecification: [
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday"], opens: "10:00", closes: "19:30" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: "Saturday", opens: "09:00", closes: "18:00" },
    ],
  })}</script><script type="application/json" id="__NUXT_DATA__" data-nuxt-data="nuxt-app">${JSON.stringify(
    data,
  )}</script></head><body></body></html>`;

describe("extractBooksyStaff", () => {
  it("reads the business staffers from the Nuxt devalue payload", () => {
    expect(extractBooksyStaff(page(payload))).toEqual(["Kim", "Anne"]);
  });

  it("returns [] when the payload is missing or malformed", () => {
    expect(extractBooksyStaff("<html></html>")).toEqual([]);
    expect(extractBooksyStaff(page({ not: "an array" }))).toEqual([]);
    expect(extractBooksyStaff(page([["ShallowReactive", 1], { data: 999 }]))).toEqual([]);
  });

  it("survives self-referencing payloads without looping", () => {
    const cyclic = [["ShallowReactive", 1], { data: 2 }, { "business:1": 3 }, { staff: 4, self: 3 }, [5], { name: 6, type: 7 }, "Lin", "S"];
    expect(extractBooksyStaff(page(cyclic))).toEqual(["Lin"]);
  });
});

describe("trimHtmlForExtraction (booksy)", () => {
  it("lists the Booksy staff alongside the JSON-LD services", () => {
    const text = trimHtmlForExtraction(page(payload), "booksy");
    expect(text).toContain("Pose gel");
    const staff = text.split("STAFF:")[1];
    expect(staff).toContain("- Kim");
    expect(staff).toContain("- Anne");
    expect(staff).not.toContain("(none found)");
  });
});

describe("trimHtmlForExtraction (booksy hours)", () => {
  it("lists the opening hours from the JSON-LD openingHoursSpecification", () => {
    const hours = trimHtmlForExtraction(page(payload), "booksy").split("HOURS:")[1].split("\n\n")[0];
    expect(hours).toContain("- Monday: 10:00 - 19:30");
    expect(hours).toContain("- Tuesday: 10:00 - 19:30");
    expect(hours).toContain("- Saturday: 09:00 - 18:00");
    expect(hours).not.toContain("(not found)");
  });
});

// serviceCategories path (mirrors aimee-beaute): business.serviceCategories[].{name, services[].name}
const categorized = [
  ["ShallowReactive", 1], // 0
  { data: 2 }, // 1
  { "business:62880": 3 }, // 2
  { name: 4, serviceCategories: 5, staff: 18 }, // 3
  "Aimée Beauté", // 4
  [6, 12], // 5
  { name: 7, services: 8 }, // 6
  "Le Gel", // 7
  [9, 11], // 8
  { name: 10 }, // 9
  "Pose gel", // 10
  { name: 17 }, // 11
  { name: 13, services: 14 }, // 12
  "Beauté des mains", // 13
  [15], // 14
  { name: 16 }, // 15
  "Manucure", // 16
  "  ", // 17 — blank service name, skipped
  [], // 18
];

describe("extractBooksyServiceCategories", () => {
  it("maps each service name to its Booksy category", async () => {
    const { extractBooksyServiceCategories } = await import("./extract");
    const map = extractBooksyServiceCategories(page(categorized));
    expect(map.get("pose gel")).toBe("Le Gel");
    expect(map.get("manucure")).toBe("Beauté des mains");
    expect(map.size).toBe(2);
  });

  it("returns an empty map when there is no payload", async () => {
    const { extractBooksyServiceCategories } = await import("./extract");
    expect(extractBooksyServiceCategories("<html></html>").size).toBe(0);
  });
});

describe("trimHtmlForExtraction (booksy categories)", () => {
  it("groups the JSON-LD services under their Booksy category heading", () => {
    const text = trimHtmlForExtraction(page(categorized), "booksy");
    expect(text).toContain("## Le Gel\n- Pose gel");
    expect(text).not.toContain("(uncategorized)");
  });
});
