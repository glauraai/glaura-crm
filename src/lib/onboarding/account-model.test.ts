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

describe("buildServicesPayload staff", () => {
  it("keys each service's Booksy staff by its final (de-duplicated) name", async () => {
    const { buildServicesPayload } = await import("./account-model");
    const svc = (name: string, sub: string, staff?: string[]) => ({
      service_name: name, service_details: "", service_price: 20, duration_minutes: 30,
      subcategory_name: sub, category: "Nails", ...(staff ? { staff_names: staff } : {}),
    });
    const extract = { services: [svc("Pose", "Mains", ["Kim"]), svc("Pose", "Pieds", ["Anne"]), svc("Gommage", "Pieds")] } as never;
    const { staffByServiceName } = buildServicesPayload(extract, "owner");
    expect(staffByServiceName).toEqual({ "pose – mains": ["Kim"], "pose – pieds": ["Anne"] });
  });
});

describe("buildNamedAgentDocs staff coverage", () => {
  const services = [
    { id: "s1", category_id: "c1", subcategory_id: "sub1", service_name: "Pose gel" },
    { id: "s2", category_id: "c1", subcategory_id: "sub1", service_name: "Manucure" },
    { id: "s3", category_id: "c2", subcategory_id: "sub2", service_name: "Maquillage" },
  ];
  const timing = {} as never;

  it("gives each agent only the services the source lists them on; unlisted services go to everyone", async () => {
    const { buildNamedAgentDocs } = await import("./account-model");
    const staff = { "pose gel": ["Kim", "Anne"], maquillage: ["kim"] };
    const [kim, anne] = buildNamedAgentDocs(["Kim", "Anne"], "o", timing, [1], services, staff);
    expect(kim.subcategoryServices).toEqual({ sub1: ["s1", "s2"], sub2: ["s3"] });
    expect(kim.categorySubcategories).toEqual({ c1: ["sub1"], c2: ["sub2"] });
    expect(anne.subcategoryServices).toEqual({ sub1: ["s1", "s2"] });
    expect(anne.categorySubcategories).toEqual({ c1: ["sub1"] });
  });

  it("gives an agent listed on no service every service, so nobody ends up empty", async () => {
    const { buildNamedAgentDocs } = await import("./account-model");
    const [lin] = buildNamedAgentDocs(["Lin"], "o", timing, [1], services, { "pose gel": ["Kim"] });
    expect(lin.subcategoryServices).toEqual({ sub1: ["s1", "s2"], sub2: ["s3"] });
  });

  it("keeps all-services coverage when no staff map is given", async () => {
    const { buildNamedAgentDocs } = await import("./account-model");
    const [kim] = buildNamedAgentDocs(["Kim"], "o", timing, [1], services);
    expect(kim.subcategoryServices).toEqual({ sub1: ["s1", "s2"], sub2: ["s3"] });
  });
});
