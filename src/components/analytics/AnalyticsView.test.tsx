import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { statsFixture } from "@/lib/analytics/fixture";
import { buildAnalyticsView } from "@/lib/analytics/view";
import { AnalyticsPage, type AnalyticsState } from "./AnalyticsView";

const render = (state: AnalyticsState, period = 7) => renderToStaticMarkup(createElement(AnalyticsPage, { state, period }));

it("shows distinct unreachable and empty states", () => {
  const down = render({ kind: "unavailable", reason: "network" });
  const empty = render({ kind: "empty" });
  expect(down).toContain("injoignable");
  expect(down).not.toContain("Pas encore de données");
  expect(empty).toContain("Pas encore de données");
  expect(empty).not.toContain("injoignable");
});
it("renders funnel, AI highlight and app sections from data", () => {
  const view = buildAnalyticsView(statsFixture, "2026-12-14", 7);
  expect(view.hasData).toBe(true);
  const h = render({ kind: "ok", view });
  for (const t of ["Entonnoir de réservation", "Réservations (total)", "Assistants IA", "ChatGPT", "Perplexity", "Installs iOS", "▲"]) expect(h).toContain(t);
  expect(h).toContain("/analytics?period=30");
});
it("view has no data when range is empty", () => {
  expect(buildAnalyticsView({ ...statsFixture, funnel: [], sources: [], app: [] }, "2026-12-14", 7).hasData).toBe(false);
});
