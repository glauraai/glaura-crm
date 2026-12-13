export const COMMENT_MAX_AGE_MS = 7 * 24 * 3600000; // Meta: private replies only within 7 days of the comment.
export const MAX_ATTEMPTS = 3;
export const HOURLY_SEND_CAP = 700; // Meta private-reply ceiling is 750/h; keep a margin.
export const LEASE_MS = 5 * 60000;
export const BATCH = 10;
export const RETRY_MS = 5 * 60000;

/** Global kill switch: nothing is enqueued or sent unless COMMENT_TRIGGERS_ENABLED=true. */
export function commentTriggersEnabled(env: Record<string, string | undefined> = process.env) {
  return env.COMMENT_TRIGGERS_ENABLED === "true";
}

export const MATCH_MODES = ["WORD", "PARTIAL"] as const;
export type MatchMode = (typeof MATCH_MODES)[number];
export const MATCH_MODE_LABEL: Record<MatchMode, string> = { WORD: "Mot entier", PARTIAL: "Partiel" };

/** Start of the "last 24 h" window for the dashboard counters. */
export const since24h = (now = new Date()) => new Date(now.getTime() - 86400000);
