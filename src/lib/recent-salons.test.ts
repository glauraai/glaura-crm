import { describe, expect, it } from "vitest";
import { buildRecentSalonItems, shouldShowRecentStrip, shouldRecordView, RECENT_SALONS_LIMIT } from "./recent-salons";

const row = (id: string, viewedAt: string, archivedAt: Date | null = null) => ({
  viewedAt: new Date(viewedAt),
  salon: { id, name: `Salon ${id}`, status: "A_VISITER" as const, archivedAt, assignedTo: { name: "Léa", email: "lea@x.fr" } },
});

describe("buildRecentSalonItems", () => {
  it("maps rows, drops archived salons and caps at the limit", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((i) => row(String(i), "2026-11-30T10:00:00Z"));
    rows.splice(1, 1, row("a", "2026-11-30T10:00:00Z", new Date()));
    const items = buildRecentSalonItems(rows);
    expect(items).toHaveLength(RECENT_SALONS_LIMIT);
    expect(items.find((i) => i.id === "a")).toBeUndefined();
    expect(items[0]).toMatchObject({ id: "1", name: "Salon 1", status: "A_VISITER", ownerName: "Léa" });
  });
  it("falls back to email then 'Non attribué'", () => {
    const r = row("1", "2026-11-30T10:00:00Z");
    expect(buildRecentSalonItems([{ ...r, salon: { ...r.salon, assignedTo: { name: null, email: "a@b.c" } } }])[0].ownerName).toBe("a@b.c");
    expect(buildRecentSalonItems([{ ...r, salon: { ...r.salon, assignedTo: null } }])[0].ownerName).toBe("Non attribué");
  });
});

describe("shouldShowRecentStrip", () => {
  it("needs items and no active search", () => {
    expect(shouldShowRecentStrip(1, undefined)).toBe(true);
    expect(shouldShowRecentStrip(1, "  ")).toBe(true);
    expect(shouldShowRecentStrip(0, undefined)).toBe(false);
    expect(shouldShowRecentStrip(3, "dupont")).toBe(false);
  });
});

describe("shouldRecordView", () => {
  it("skips impersonated sessions", () => {
    expect(shouldRecordView({ impersonator: undefined })).toBe(true);
    expect(shouldRecordView({ impersonator: { id: "admin" } })).toBe(false);
    expect(shouldRecordView(null)).toBe(false);
  });
});
