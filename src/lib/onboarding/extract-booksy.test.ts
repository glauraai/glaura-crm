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

/** Minimal devalue encoder: every object/array member becomes an index into the flat array. */
function devalue(root: unknown): unknown[] {
  const out: unknown[] = [];
  const put = (value: unknown): number => {
    const index = out.length;
    out.push(null);
    if (Array.isArray(value)) out[index] = value.map(put);
    else if (value && typeof value === "object")
      out[index] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, put(v)]));
    else out[index] = value;
    return index;
  };
  put(root);
  return out;
}

// Mirrors aimee-beaute: business.serviceCategories[].services[].variants[].{duration, stafferId}
const variant = (duration: number, stafferId: number[]) => ({ duration, stafferId });
const categorized = devalue({
  data: {
    "business:62880": {
      name: "Aimée Beauté",
      staff: [
        { id: 1, name: "Kim", type: "S" },
        { id: 2, name: "Anne", type: "S" },
      ],
      serviceCategories: [
        {
          name: "Le Gel",
          services: [
            { name: "Pose gel", variants: [variant(80, [1]), variant(90, [1, 2])] },
            { name: "  ", variants: [] },
          ],
        },
        {
          name: "Beauté des mains",
          services: [
            { name: "Manucure", variants: [variant(30, [2, 99])] },
            { name: "Pose gel", variants: [variant(45, [2])] },
          ],
        },
      ],
    },
  },
});

const categorizedPage = (offers: string[]) =>
  page(categorized).replace(
    /"makesOffer":\[[^\]]*\]/,
    `"makesOffer":${JSON.stringify(offers.map((name) => ({ name, price: 30 })))}`,
  );

describe("extractBooksyServiceDetails", () => {
  it("lists each service with its Booksy section, first-variant duration and staff names", async () => {
    const { extractBooksyServiceDetails } = await import("./extract");
    expect(extractBooksyServiceDetails(page(categorized))).toEqual([
      { key: "pose gel", category: "Le Gel", durationMinutes: 80, staff: ["Kim", "Anne"] },
      { key: "manucure", category: "Beauté des mains", durationMinutes: 30, staff: ["Anne"] },
      { key: "pose gel", category: "Beauté des mains", durationMinutes: 45, staff: ["Anne"] },
    ]);
  });

  it("returns [] when there is no payload", async () => {
    const { extractBooksyServiceDetails } = await import("./extract");
    expect(extractBooksyServiceDetails("<html></html>")).toEqual([]);
  });
});

describe("trimHtmlForExtraction (booksy categories)", () => {
  it("groups the JSON-LD services under their Booksy section, with durations", () => {
    const text = trimHtmlForExtraction(categorizedPage(["Pose gel", "Manucure"]), "booksy");
    expect(text).toContain("## Le Gel\n- Pose gel | duration: 80 min");
    expect(text).toContain("## Beauté des mains\n- Manucure | duration: 30 min");
    expect(text).not.toContain("(uncategorized)");
  });

  it("gives a repeated offer name the next Booksy entry, not the first one again", () => {
    const text = trimHtmlForExtraction(categorizedPage(["Pose gel", "Manucure", "Pose gel"]), "booksy");
    expect(text).toContain("## Beauté des mains\n- Manucure | duration: 30 min | price: 30 €\n- Pose gel | duration: 45 min");
  });
});

describe("mergeBooksyDetails", () => {
  const service = (service_name: string, subcategory_name: string, duration_minutes: number | null) => ({
    service_name,
    subcategory_name,
    category: "Nails" as const,
    service_details: "",
    service_price: 30,
    duration_minutes,
  });

  it("sets the Booksy duration and staff on each service, matched by name and section", async () => {
    const { mergeBooksyDetails } = await import("./extract");
    const extract = {
      services: [service("Pose gel", "Le Gel", null), service("Pose gel", "Beauté des mains", 0), service("Inconnu", "", 20)],
    } as never;
    const merged = mergeBooksyDetails(extract, page(categorized));
    expect(merged.services.map((s) => [s.duration_minutes, s.staff_names])).toEqual([
      [80, ["Kim", "Anne"]],
      [45, ["Anne"]],
      [20, undefined],
    ]);
  });
});
