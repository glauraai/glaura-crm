import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  salonFindMany: vi.fn(),
  prospectFindMany: vi.fn(),
  salonUpdate: vi.fn(),
  snapshotUpsert: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    salon: { findMany: db.salonFindMany, update: db.salonUpdate },
    prospect: { findMany: db.prospectFindMany, update: vi.fn() },
    socialSnapshot: { upsert: db.snapshotUpsert },
  },
}));

import { runGtmRescoreAndSnapshots } from "./routing";

const baseSalon = {
  name: "Salon Test",
  metiers: [],
  bookingTool: "NONE",
  notes: null,
  rating: null,
  instagram: null,
  address: null,
  priorityLabel: null,
  gtmScoreBreakdown: null,
  prospect: null,
  socialSnapshots: [],
};

describe("GTM rescore keeps the TAM tier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.prospectFindMany.mockResolvedValue([]);
  });

  it("writes the salon tamTier into gtmPriority instead of the fit-score priority", async () => {
    db.salonFindMany.mockResolvedValue([
      { ...baseSalon, id: "s1", tamTier: "S" },
      { ...baseSalon, id: "s2", tamTier: null },
    ]);
    await runGtmRescoreAndSnapshots(new Date("2026-12-11T10:00:00Z"));
    const calls = db.salonUpdate.mock.calls.map(([a]) => a);
    const withTier = calls.find((c) => c.where.id === "s1");
    const without = calls.find((c) => c.where.id === "s2");
    expect(withTier.data.gtmPriority).toBe("S");
    expect(without.data.gtmPriority).not.toBe("S");
    expect(typeof without.data.gtmScore).toBe("number");
  });
});
