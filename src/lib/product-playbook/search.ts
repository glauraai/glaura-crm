import { searchDocs, type SearchDoc, type SearchHit } from "@/lib/playbook-search/core";
import type { ProductModule } from "./types";

export { formatSearchFallback } from "@/lib/playbook-search/core";

/** Product playbook entries (features + product questions) as search documents. */
export function productSearchDocs(modules: readonly ProductModule[]): SearchDoc[] {
  return modules.flatMap((m) => [
    ...m.features.map((f) => ({
      key: `f:${f.id}`,
      kind: "Fonctionnalité",
      title: f.name,
      body: [f.what, f.status !== "SOON" ? `Pour elle : ${f.benefit}` : "", f.caveat ? `⚠ ${f.caveat}` : "", f.status !== "SOON" ? `Où le montrer : ${f.where}` : ""].filter(Boolean).join("\n"),
      section: m.title,
      href: `#${m.id}`,
      status: f.status,
    })),
    ...m.objections.map((o, i) => ({
      key: `q:${m.id}:${i}`,
      kind: "Question produit",
      title: `« ${o.q} »`,
      body: o.a,
      section: m.title,
      href: `#${m.id}`,
    })),
  ]);
}

export function searchProductPlaybook(query: string, modules: readonly ProductModule[], limit = 6): SearchHit[] {
  return searchDocs(query, productSearchDocs(modules), limit);
}
