import { describe, expect, it } from "vitest";
import { cardStats } from "./live-account-stats";

describe("cardStats", () => {
  it("shows live counts and hides the stale reels line once videos exist", () => {
    expect(cardStats({ serviceCount: 12, agentCount: 2, videoCount: 3 }, { serviceCount: 12, agentCount: 0 })).toEqual({
      text: "12 services · 2 agents · 3 vidéos",
      showReels: false,
    });
  });

  it("keeps the reels line when the live account has no video", () => {
    expect(cardStats({ serviceCount: 5, agentCount: 1, videoCount: 0 }, null)).toEqual({
      text: "5 services · 1 agents · 0 vidéos",
      showReels: true,
    });
  });

  it("falls back to the job snapshot without live stats", () => {
    expect(cardStats(null, { serviceCount: 7, agentCount: null })).toEqual({
      text: "7 services · 0 agents",
      showReels: true,
    });
  });

  it("has no text when neither source is available", () => {
    expect(cardStats(null, { serviceCount: null, agentCount: null })).toEqual({ text: null, showReels: true });
    expect(cardStats(null, null)).toEqual({ text: null, showReels: true });
  });
});
