import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductModuleSection } from "./ProductModuleSection";
import { PRODUCT_MODULES } from "@/lib/product-playbook/content";

describe("ProductModuleSection", () => {
  it("renders every module with its pitch and status badges", () => {
    for (const m of PRODUCT_MODULES) {
      const html = renderToStaticMarkup(<ProductModuleSection module={m} />);
      expect(html).toContain(`id="${m.id}"`);
      expect(html).toContain(m.hero.replace(/&/g, "&amp;").replace(/'/g, "&#x27;"));
    }
    const laura = renderToStaticMarkup(<ProductModuleSection module={PRODUCT_MODULES.find((m) => m.id === "laura")!} />);
    expect(laura).toContain("Option Laura IA");
    expect(laura).toContain("Pilote / bêta");
  });
});
