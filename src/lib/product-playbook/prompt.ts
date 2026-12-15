import { DIFFERENTIATORS, NEVER_PROMISE, PRODUCT_MODULES } from "./content";
import { planLabel } from "./plans";

/** Compact product reference injected into the MENTOR system prompt. */
export function productPlaybookPromptContext(): string {
  const modules = PRODUCT_MODULES.map((m) => {
    const sellable = m.features
      .filter((f) => f.status !== "SOON")
      .map((f) => `  - ${f.name}${f.status === "BETA" ? " (bêta, à montrer avec prudence)" : ""} : ${f.what} [${planLabel(f.plans)}]`);
    const notSellable = m.features.filter((f) => f.status === "SOON").map((f) => `  - NE PAS VENDRE : ${f.name}`);
    return [`${m.num}. ${m.title} — ${m.hero}`, ...sellable, ...notSellable].join("\n");
  });
  return [
    "Modules produit Glaura :",
    ...modules,
    "",
    "Différenciateurs :",
    ...DIFFERENTIATORS.map((d) => `- ${d.topic} : Glaura → ${d.glaura} / Concurrents → ${d.competitors}`),
    "",
    "À ne jamais promettre :",
    ...NEVER_PROMISE.map((p) => `- ${p}`),
  ].join("\n");
}
