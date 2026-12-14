import { z } from "zod";

export const SURFACES = ["marketplace", "salon_site", "embed", "app", "backend"] as const;
export const CHANNELS = ["ai", "paid", "email", "sms", "social", "search", "internal", "direct"] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const count = z.number().finite().nonnegative();

export const trackStatsSchema = z.object({
  funnel: z.array(z.object({
    day, surface: z.enum(SURFACES), visitors: count, providerViewed: count,
    slotsChecked: count, checkoutStarted: count, bookingCreated: count,
  })),
  sources: z.array(z.object({ day, channel: z.enum(CHANNELS), source: z.string(), visitors: count, bookings: count })),
  app: z.array(z.object({ day, platform: z.string(), installs: count, activeUsers: count })),
  generatedAt: z.string(),
});

export type TrackStats = z.infer<typeof trackStatsSchema>;
export type FunnelRow = TrackStats["funnel"][number];
export type SourceRow = TrackStats["sources"][number];
export type AppRow = TrackStats["app"][number];

/** Validates an untrusted payload; returns null when it does not match the contract. */
export function parseTrackStats(input: unknown): TrackStats | null {
  const r = trackStatsSchema.safeParse(input);
  return r.success ? r.data : null;
}
