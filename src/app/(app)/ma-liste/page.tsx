import Link from "next/link";
import { prisma } from "@/lib/db";
import { isManagerOrAdmin, requireMember } from "@/lib/access";
import { frenchDate } from "@/lib/crm-format";
import { cn } from "@/lib/utils";
import { gtmPriorityBadgeStyle } from "@/lib/gtm/scoring";
import { FIT_PRIORITY_LABEL, isFitPriority } from "@/lib/gtm/fit-priority";
import { DAILY_NEW_CONTACT_QUOTA, FOCUS_LIST_CAP } from "@/lib/focus/config";
import { getClaimablePoolTop, getFocusListForUser, type FocusItem, type FocusSalon } from "@/lib/focus/list";

const card = "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200";
const POOL_LIMIT = 10;

function PriorityBadge({ priority, score }: { priority: string | null; score: number | null }) {
  const label = isFitPriority(priority) ? FIT_PRIORITY_LABEL[priority] : "Non scoré";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", gtmPriorityBadgeStyle(priority))}>
      {label}
      {score != null && <span className="font-bold">· {score}</span>}
    </span>
  );
}

function QuickLinks({ phone, instagram }: { phone: string | null; instagram: string | null }) {
  const handle = instagram?.replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/\/$/, "");
  return (
    <span className="flex gap-2 text-xs">
      {phone && <a href={`tel:${phone}`} className="font-medium text-emerald-700 hover:underline">Appeler</a>}
      {handle && (
        <a href={`https://instagram.com/${handle}`} target="_blank" rel="noreferrer" className="font-medium text-violet-700 hover:underline">
          IG
        </a>
      )}
      {!phone && !handle && <span className="text-slate-400">—</span>}
    </span>
  );
}

function NextAction({ item }: { item: FocusItem }) {
  if (!item.nextActionAt) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">à planifier</span>;
  return (
    <span className="flex flex-col">
      <span className={cn("text-xs font-medium", item.overdue ? "text-red-600" : "text-slate-700")}>
        {item.overdue ? "En retard · " : ""}{frenchDate(item.nextActionAt)}
      </span>
      {item.needsNextStep && !item.overdue && <span className="text-[11px] text-amber-700">trop lointain, à resserrer</span>}
    </span>
  );
}

function Stat({ label, value, tone = "text-slate-950" }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold", tone)}>{value}</p>
    </div>
  );
}

function SalonLine({ salon, rank }: { salon: FocusSalon; rank: number }) {
  return (
    <tr className="border-t border-slate-100">
      <td className="px-3 py-2 text-sm text-slate-400">{rank}</td>
      <td className="px-3 py-2">
        <Link href={`/salons/${salon.id}`} className="text-sm font-medium text-slate-900 hover:text-rose-700">{salon.name}</Link>
        {salon.arrondissement && <p className="text-xs text-slate-500">{salon.arrondissement}</p>}
      </td>
      <td className="px-3 py-2"><PriorityBadge priority={salon.gtmPriority} score={salon.gtmScore} /></td>
      <td className="px-3 py-2 text-xs text-slate-600">{salon.gtmAngle ?? "—"}</td>
      <td className="px-3 py-2"><QuickLinks phone={salon.phone} instagram={salon.instagram} /></td>
    </tr>
  );
}

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";

export default async function MaListePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireMember();
  const manager = isManagerOrAdmin(user);
  const reps = manager
    ? await prisma.user.findMany({
        where: { role: "COMMERCIAL", active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true },
      })
    : [];
  const repId = manager && sp.rep && reps.some((r) => r.id === sp.rep) ? sp.rep : user.id;
  const rep = reps.find((r) => r.id === repId);
  const now = new Date();
  const [list, pool] = await Promise.all([getFocusListForUser(repId, now), getClaimablePoolTop(POOL_LIMIT)]);
  const { active, waiting, coldQueue } = list;
  const overdue = active.filter((a) => a.overdue).length;
  const noNextStep = active.filter((a) => a.needsNextStep && !a.overdue).length;
  const untouched = active.filter((a) => a.untouched).length;

  return (
    <div className="mx-auto max-w-7xl p-6">
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-rose-500">{rep ? `Liste de ${rep.name ?? rep.email}` : "Ton plan de travail"}</p>
          <h1 className="mt-1 text-3xl font-semibold text-slate-900">Ma liste</h1>
        </div>
        {manager && (
          <form className="flex items-center gap-2 text-sm">
            <label htmlFor="rep" className="text-slate-500">Commercial</label>
            <select id="rep" name="rep" defaultValue={repId} className="rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-200">
              <option value={user.id}>Moi</option>
              {reps.filter((r) => r.id !== user.id).map((r) => (
                <option key={r.id} value={r.id}>{r.name ?? r.email}</option>
              ))}
            </select>
            <button className="rounded-lg bg-slate-950 px-3 py-1.5 font-medium text-white">Voir</button>
          </form>
        )}
      </div>

      <p className="mb-5 max-w-3xl text-sm text-slate-600">
        Les comptes chauds passent toujours avant les contacts à froid, puis on trie par score d&apos;adéquation : les meilleurs comptes
        d&apos;abord. Chaque compte chaud doit avoir une prochaine étape datée dans les 7 jours et un premier contact rapide.
      </p>

      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Comptes actifs" value={`${active.length}/${FOCUS_LIST_CAP}`} />
        <Stat label="En retard" value={overdue} tone={overdue ? "text-red-600" : undefined} />
        <Stat label="Sans prochaine étape" value={noNextStep} tone={noNextStep ? "text-amber-700" : undefined} />
        <Stat label="Jamais contactés" value={untouched} tone={untouched ? "text-amber-700" : undefined} />
        <Stat label="En attente (banc)" value={waiting.length} />
      </section>

      <section className={cn(card, "mb-6 overflow-x-auto")}>
        <h2 className="mb-3 text-lg font-semibold text-slate-950">Comptes chauds</h2>
        {active.length === 0 ? (
          <p className="py-6 text-sm text-slate-500">Aucun compte chaud pour le moment. Passe à la prospection du jour ci-dessous.</p>
        ) : (
          <table className="w-full min-w-[800px]">
            <thead><tr><th className={th}>#</th><th className={th}>Salon</th><th className={th}>Adéquation</th><th className={th}>Angle</th><th className={th}>Statut</th><th className={th}>Prochaine action</th><th className={th}>Contact</th></tr></thead>
            <tbody>
              {active.map((item, i) => (
                <tr key={item.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 text-sm text-slate-400">{i + 1}</td>
                  <td className="px-3 py-2">
                    <Link href={`/salons/${item.id}`} className="text-sm font-medium text-slate-900 hover:text-rose-700">{item.name}</Link>
                    {item.untouched && <p className="text-[11px] text-amber-700">jamais contacté</p>}
                  </td>
                  <td className="px-3 py-2"><PriorityBadge priority={item.gtmPriority} score={item.gtmScore} /></td>
                  <td className="px-3 py-2 text-xs text-slate-600">{item.gtmAngle ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {item.status.replaceAll("_", " ").toLowerCase()}
                    {item.opportunities[0] && <span className="block text-slate-400">{item.opportunities.map((o) => o.stage.replaceAll("_", " ").toLowerCase()).join(", ")}</span>}
                  </td>
                  <td className="px-3 py-2"><NextAction item={item} /></td>
                  <td className="px-3 py-2"><QuickLinks phone={item.phone} instagram={item.instagram} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={cn(card, "mb-6 overflow-x-auto")}>
        <h2 className="text-lg font-semibold text-slate-950">Prospection du jour</h2>
        <p className="mb-3 text-xs text-slate-500">{DAILY_NEW_CONTACT_QUOTA} nouveaux contacts aujourd&apos;hui, dans l&apos;ordre.</p>
        {coldQueue.length === 0 ? (
          <p className="py-6 text-sm text-slate-500">Aucun salon à contacter. Prends des comptes dans le pool ci-dessous.</p>
        ) : (
          <table className="w-full min-w-[700px]">
            <thead><tr><th className={th}>#</th><th className={th}>Salon</th><th className={th}>Adéquation</th><th className={th}>Angle</th><th className={th}>Contact</th></tr></thead>
            <tbody>{coldQueue.map((s, i) => <SalonLine key={s.id} salon={s} rank={i + 1} />)}</tbody>
          </table>
        )}
      </section>

      <section className={cn(card, "mb-6")}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-950">À prendre dans le pool</h2>
          <Link href="/prospection" className="text-sm font-medium text-rose-700">Ouvrir la prospection →</Link>
        </div>
        {pool.length === 0 ? (
          <p className="py-4 text-sm text-slate-500">Aucun prospect A/B disponible dans le pool.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pool.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <Link href="/prospection" className="text-sm font-medium text-slate-900 hover:text-rose-700">{p.name}</Link>
                  <p className="text-xs text-slate-500">{[p.postalCode, p.city].filter(Boolean).join(" ")}{p.gtmAngle ? ` · ${p.gtmAngle}` : ""}</p>
                </div>
                <PriorityBadge priority={p.gtmPriority} score={p.gtmScore} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className={card}>
        <summary className="cursor-pointer text-lg font-semibold text-slate-950">En attente ({waiting.length})</summary>
        <p className="mb-3 mt-2 text-xs text-slate-500">
          Ces comptes chauds sont sur le banc : ils entrent dans la liste active dès qu&apos;une place se libère (compte signé ou perdu).
        </p>
        {waiting.length === 0 ? (
          <p className="text-sm text-slate-500">Personne en attente.</p>
        ) : (
          <table className="w-full min-w-[700px]">
            <thead><tr><th className={th}>#</th><th className={th}>Salon</th><th className={th}>Adéquation</th><th className={th}>Angle</th><th className={th}>Contact</th></tr></thead>
            <tbody>{waiting.map((s, i) => <SalonLine key={s.id} salon={s} rank={FOCUS_LIST_CAP + i + 1} />)}</tbody>
          </table>
        )}
      </details>
    </div>
  );
}
