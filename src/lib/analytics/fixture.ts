import type { TrackStats } from "./schema";

/** Test fixture matching the Glaura Track stats contract. Today = 2026-12-14, 7-day period => 12-08..12-14, previous 12-01..12-07. */
export const statsFixture: TrackStats = {
  funnel: [
    { day: "2026-12-14", surface: "marketplace", visitors: 100, providerViewed: 50, slotsChecked: 20, checkoutStarted: 10, bookingCreated: 0 },
    { day: "2026-12-14", surface: "salon_site", visitors: 40, providerViewed: 30, slotsChecked: 10, checkoutStarted: 5, bookingCreated: 0 },
    { day: "2026-12-13", surface: "embed", visitors: 10, providerViewed: 5, slotsChecked: 5, checkoutStarted: 2, bookingCreated: 0 },
    { day: "2026-12-14", surface: "app", visitors: 30, providerViewed: 15, slotsChecked: 6, checkoutStarted: 3, bookingCreated: 0 },
    { day: "2026-12-14", surface: "backend", visitors: 0, providerViewed: 0, slotsChecked: 0, checkoutStarted: 0, bookingCreated: 12 },
    { day: "2026-12-05", surface: "marketplace", visitors: 100, providerViewed: 40, slotsChecked: 10, checkoutStarted: 5, bookingCreated: 0 },
    { day: "2026-12-05", surface: "backend", visitors: 0, providerViewed: 0, slotsChecked: 0, checkoutStarted: 0, bookingCreated: 5 },
  ],
  sources: [
    { day: "2026-12-14", channel: "ai", source: "chatgpt", visitors: 20, bookings: 2 },
    { day: "2026-12-13", channel: "ai", source: "perplexity", visitors: 5, bookings: 0 },
    { day: "2026-12-14", channel: "search", source: "google", visitors: 80, bookings: 4 },
    { day: "2026-12-05", channel: "ai", source: "chatgpt", visitors: 10, bookings: 1 },
  ],
  app: [
    { day: "2026-12-14", platform: "ios", installs: 7, activeUsers: 40 },
    { day: "2026-12-14", platform: "android", installs: 3, activeUsers: 15 },
    { day: "2026-12-13", platform: "ios", installs: 2, activeUsers: 38 },
  ],
  generatedAt: "2026-12-14T10:00:00Z",
};
