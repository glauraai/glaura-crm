/**
 * A matched call with neither transcript nor summary cannot be analysed by ECHO.
 * The agents-worker re-polls such rows every 20s; after this grace period (enough
 * for Allo to finish transcribing, or for a rate-limited lookup to retry) the row
 * is closed instead of being retried forever.
 */
export const EMPTY_TRANSCRIPT_GRACE_MS = 60 * 60 * 1000;

export function isEmptyTranscriptFinal(occurredAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - occurredAt.getTime() > EMPTY_TRANSCRIPT_GRACE_MS;
}
