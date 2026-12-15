// Response shapes of the three gateway report endpoints (goglow-firebase functions/analytics/*).
// Assumptions: every payload carries `schemaVersion: 1` (checked loosely); numbers are finite;
// optional/previous-period fields are null when not computable. Parsing is lenient on extras and
// strict on the fields we render, so a backend change shows a French error note instead of a crash.
import { z } from "zod";

const int = z.number().finite();
const nullableInt = int.nullable().optional().transform((v) => v ?? null);
const day = z.string().min(1);

// ---- /adminSalonsPerDay ----
export const salonsPerDaySchema = z.object({
  generatedAt: z.string(),
  range: z.object({ from: day, to: day, timeZone: z.string().default("Europe/Paris") }),
  totals: z.object({ bookings: int, salons: int }),
  days: z.array(z.object({ day, bookings: int, salons: int })),
  weeks: z.array(z.object({ week: day, bookings: int, salons: int, days: int, partial: z.boolean() })),
  months: z.array(z.object({ month: day, bookings: int, salons: int, days: int, partial: z.boolean() })),
  salons: z.array(z.object({
    id: z.string().default(""), name: z.string().nullable().optional().transform((v) => (v && v.trim() ? v : "Salon sans nom")),
    bookings: int, activeDays: int, firstDay: day, lastDay: day,
  })),
});
export type SalonsPerDayReport = z.infer<typeof salonsPerDaySchema>;

// ---- /adminProviderMetrics ----
const ratio = int.nullable().optional().transform((v) => v ?? null);
export const providerMetricsSchema = z.object({
  generatedAt: z.string(),
  cachedAt: z.string().nullable().optional(),
  range: z.object({ from: z.string().nullable().optional(), to: z.string().nullable().optional(), timeZone: z.string().default("Europe/Paris"), allTime: z.boolean().default(false) }),
  kpis: z.object({
    gmvEur: int, gmvPrevEur: nullableInt, commissionEur: int, commissionPrevEur: nullableInt,
    bookingsCreated: int, bookingsValidated: int, bookingsValidatedPrev: nullableInt, bookingsCancelled: int,
    marketplaceShare: ratio, activeProviders: int, activeProvidersPrev: nullableInt, totalProviders: int,
    newProviders: int, newProvidersWithBooking: int, churnedProviders: nullableInt, uniqueCustomers: int,
    repeatCustomerRate: ratio, top10GmvShare: ratio, subscriptionMrrEur: int, payingSubscribers: int, depositsCount: int, depositsEur: int,
  }),
  views: z.object({ status: z.enum(["ready", "not_configured", "unavailable"]), total: nullableInt }),
  providers: z.array(z.object({
    id: z.string(), name: z.string().nullable().optional().transform((v) => (v && v.trim() ? v : "Salon sans nom")),
    email: z.string().nullable().optional().transform((v) => v ?? null),
    signupDate: z.string().nullable().optional().transform((v) => v ?? null),
    isActive: z.boolean(), created: int, validated: int, cancelled: int, gmvEur: int, depositsCount: int, depositsEur: int,
    servicesBooked: int, activeServices: nullableInt, views: nullableInt, uniqueCustomers: int, repeatCustomers: int,
    lastBookingAt: z.string().nullable().optional().transform((v) => v ?? null),
    origins: z.object({ app: int, website: int, laura: int, manual: int }),
  })),
  notes: z.array(z.string()).default([]),
});
export type ProviderMetricsReport = z.infer<typeof providerMetricsSchema>;
export type ProviderMetricsRow = ProviderMetricsReport["providers"][number];

// ---- /adminAppActivationDashboard ----
export const activationSchema = z.object({
  generatedAt: z.string(),
  range: z.object({ from: day, to: day, timeZone: z.string().default("Europe/Paris") }),
  bookings: z.object({
    status: z.literal("ready"),
    created: int, validated: int, cancelled: int, pending: int, uniqueBookers: int,
    firstAppBookers: nullableInt, firstAppBookersReason: z.string().nullable().optional(),
    entryPoints: z.array(z.object({ key: z.string(), count: int })),
    daily: z.array(z.object({ date: day, created: int, validated: int })),
  }),
  analytics: z.object({
    status: z.enum(["ready", "not_configured", "unavailable"]),
    stages: z.array(z.object({ event: z.string(), users: int })).default([]),
    versions: z.array(z.object({ version: z.string(), users: int })).default([]),
    daily: z.array(z.object({ date: day, activeUsers: int })).default([]),
    funnel: z.object({ windowDays: int, steps: z.array(z.object({ event: z.string(), users: int })) }).nullable().optional().transform((v) => v ?? null),
  }),
});
export type ActivationReport = z.infer<typeof activationSchema>;
