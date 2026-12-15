// Request-body builders for the gateway calls (pure). Shapes come from goglow-firebase:
// credits/adminGrantCredits.js and bookings/adminRefundBooking.js.

export const buildGrantCreditsBody = (d: { userId: string; amountEuros: number; reason: string; idempotencyKey: string }) =>
  ({ userId: d.userId, amountEuros: d.amountEuros, reason: d.reason, idempotencyKey: d.idempotencyKey });

export const buildRefundBody = (d: { bookingId: string }) => ({ bookingId: d.bookingId });
