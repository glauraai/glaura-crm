export const TOUR_OUTCOMES = {
  PAS_DE_REPONSE: "Pas de réponse",
  ECHANGE: "Échange",
  INTERESSE: "Intéressé",
  RDV_PRIS: "RDV pris",
  REFUS: "Refus",
  FERME: "Fermé / n’existe plus",
} as const;

export type TourOutcomeKey = keyof typeof TOUR_OUTCOMES;

export function isTourOutcome(value: string): value is TourOutcomeKey {
  return Object.hasOwn(TOUR_OUTCOMES, value);
}

export type ProgressStop = { status: "A_FAIRE" | "FAIT" | "PASSE"; outcome: string | null };

export function tourProgress(stops: readonly ProgressStop[]) {
  const byOutcome: Record<string, number> = {};
  let done = 0;
  let skipped = 0;
  for (const s of stops) {
    if (s.status === "FAIT") {
      done++;
      if (s.outcome) byOutcome[s.outcome] = (byOutcome[s.outcome] ?? 0) + 1;
    } else if (s.status === "PASSE") skipped++;
  }
  return { total: stops.length, done, skipped, remaining: stops.length - done - skipped, byOutcome };
}
