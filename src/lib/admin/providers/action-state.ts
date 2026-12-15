/** Result of an admin server action, rendered by AdminActionForm. */
export type ActionState = {
  ok: boolean;
  message: string;
  /** One-time sensitive value (reset link, payment link) shown for copying; never stored. */
  secret?: string;
} | null;
