// zod validation of the /admin/rapports searchParams (one object for all tabs; invalid values fall back to defaults).
import { z } from "zod";
import { isIsoDay } from "./dates";

export const TABS = [
  ["reservations", "Réservations"],
  ["activation", "Activation app"],
  ["prestataires", "Prestataires"],
  ["activite", "Activité salons"],
] as const;
export type TabId = (typeof TABS)[number][0];

const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.preprocess(first, z.enum(values).catch(fallback)) as unknown as z.ZodType<T[number]>;
const optDay = z.preprocess(first, z.string().refine(isIsoDay).optional().catch(undefined));
const optText = (max: number) => z.preprocess(first, z.string().trim().max(max).optional().catch(undefined));

export const PROVIDER_PERIODS = ["yesterday", "last7", "last30", "month", "lastMonth", "year", "all", "custom"] as const;

export const reportParamsSchema = z.object({
  tab: oneOf(["reservations", "activation", "prestataires", "activite"], "reservations"),
  // Réservations
  periode: oneOf(["today", "yesterday", "week", "range"], "yesterday"),
  du: optDay,
  au: optDay,
  // Activation
  preset: oneOf(["1", "7", "30", "custom"], "7"),
  plateforme: oneOf(["all", "ios", "android"], "all"),
  version: z.preprocess(first, z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,39}$/).optional().catch(undefined)),
  // Prestataires
  pp: oneOf(PROVIDER_PERIODS, "last30"),
  tri: optText(20), // sort key, validated per table (PROVIDER_SORTS / SALON_SORTS)
  dir: oneOf(["asc", "desc"], "desc"),
  masquer: z.preprocess((v) => first(v) === "1", z.boolean()),
  q: optText(80),
  // Activité salons
  gran: oneOf(["day", "week", "month"], "day"),
});
export type ReportParams = z.infer<typeof reportParamsSchema>;

export function parseReportParams(raw: Record<string, string | string[] | undefined>): ReportParams {
  return reportParamsSchema.parse(raw);
}
