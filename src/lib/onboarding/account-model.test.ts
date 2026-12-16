import { describe, expect, it } from "vitest";

describe("uniqueServiceNames", () => {
  it("keeps unique names and suffixes repeats with their section, then a number", async () => {
    const { uniqueServiceNames } = await import("./account-model");
    expect(uniqueServiceNames([
      { service_name: "Pose mixte", subcategory_name: "Mains" },
      { service_name: "Pose mixte", subcategory_name: "Pieds" },
      { service_name: "Remplissage", subcategory_name: "Gel" },
      { service_name: "Remplissage", subcategory_name: "Gel" },
      { service_name: "Dépose", subcategory_name: "" },
    ])).toEqual(["Pose mixte – Mains", "Pose mixte – Pieds", "Remplissage – Gel", "Remplissage (2)", "Dépose"]);
  });
});

describe("nationalPhone", () => {
  it("stores the French national number without +33 / 0033 / leading 0 (countryCode holds +33)", async () => {
    const { nationalPhone } = await import("./account-model");
    expect(nationalPhone("+33171757768")).toBe("171757768");
    expect(nationalPhone("+33 1 71 75 77 68")).toBe("171757768");
    expect(nationalPhone("0033 6 12 34 56 78")).toBe("612345678");
    expect(nationalPhone("06.12.34.56.78")).toBe("612345678");
    expect(nationalPhone("761896679")).toBe("761896679");
    expect(nationalPhone(null)).toBe("");
  });
  it("keeps a foreign number as typed", async () => {
    const { nationalPhone } = await import("./account-model");
    expect(nationalPhone("+32 470 12 34 56")).toBe("+32 470 12 34 56");
  });
});

describe("buildServicesPayload", () => {
  const service = (name: string, subcategory: string) => ({
    service_name: name,
    service_details: "",
    service_price: 20,
    duration_minutes: 30,
    subcategory_name: subcategory,
    category: "Nails",
  });

  it("gives uncategorized services a default section so agents can cover them", async () => {
    const { buildServicesPayload, DEFAULT_SUBCATEGORY_NAME } = await import("./account-model");
    const extract = { services: [service("Pose gel", ""), service("Manucure", "Mains")] } as never;
    const { payload } = buildServicesPayload(extract, "owner");
    expect(payload.services.map((s) => s.subcategory_name)).toEqual([DEFAULT_SUBCATEGORY_NAME, "Mains"]);
    expect(DEFAULT_SUBCATEGORY_NAME.trim()).not.toBe("");
  });
});
