import Link from "next/link";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { refundBookingAction } from "@/lib/admin/users/actions";
import { formatEuros, type BookingRow } from "@/lib/admin/users/bookings";

const dateTime = (ms: number | null) =>
  ms ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(ms)) : "—";

function RefundForm({ userId, booking }: { userId: string; booking: BookingRow }) {
  if (!booking.refund.refundable) return null;
  const amount = booking.refund.amountCents === null ? "montant calculé par le serveur" : formatEuros(booking.refund.amountCents / 100);
  return (
    <AdminActionForm action={refundBookingAction} submitLabel="Rembourser" pendingLabel="Remboursement…" danger className="mt-2">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="bookingId" value={booking.id} />
      <label className="flex items-center gap-2 text-xs text-slate-700">
        <input type="checkbox" name="confirm" required />Rembourser intégralement via Stripe ({amount}) et prévenir le client
      </label>
    </AdminActionForm>
  );
}

export function BookingsTable({ userId, bookings, truncated }: { userId: string; bookings: BookingRow[]; truncated: boolean }) {
  return (
    <div className="space-y-3">
      {bookings.length === 0 && <p className="text-sm text-slate-500">Aucune réservation.</p>}
      {bookings.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-500"><tr>{["Salon", "Date", "Prestation", "Montant", "Statut", "Paiement", ""].map((t) => <th key={t} className="py-2 pr-4 font-medium">{t}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-3 pr-4">{b.providerId ? <Link href={`/admin/prestataires/${b.providerId}`} className="text-rose-700">{b.providerName || b.providerId}</Link> : (b.providerName || "—")}</td>
                  <td className="py-3 pr-4 whitespace-nowrap text-slate-600">{dateTime(b.bookingTimeMs)}</td>
                  <td className="py-3 pr-4">{b.serviceName}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">{formatEuros(b.amountEuros)}</td>
                  <td className="py-3 pr-4">{b.statusLabel}</td>
                  <td className="py-3 pr-4 text-slate-600">{b.paymentStatus || "—"}</td>
                  <td className="min-w-64 py-3"><RefundForm userId={userId} booking={b} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {truncated && <p className="text-xs text-amber-700">Plus de 500 réservations par champ : la liste est tronquée.</p>}
    </div>
  );
}
