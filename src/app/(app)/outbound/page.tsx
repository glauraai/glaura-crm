import Link from "next/link";
import { canAccessInstagram, requireOutboundAccess } from "@/lib/access";
import { prisma } from "@/lib/db";
import { frenchDate } from "@/lib/crm-format";
import { countSentToday, getConfig, getOutboundQueue, getRecentReplies } from "@/lib/gtm/ig-outbound";
import { markDmSent, skipDm } from "@/lib/gtm/ig-outbound-actions";
import { CopyTextButton } from "@/components/CopyTextButton";
import { SubmitButton } from "@/components/SubmitButton";

const card = "rounded-xl border border-slate-200 bg-white p-5";
const input = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const REASONS: [string, string][] = [["MAUVAIS_COMPTE", "Mauvais compte"], ["DEJA_CLIENT", "Déjà client"], ["FERME", "Salon fermé"], ["AUTRE", "Autre"]];
const MAX_QUEUE = 30;

export default async function OutboundPage() {
  const me = await requireOutboundAccess();
  const [{ cap }, sentToday] = await Promise.all([getConfig(), countSentToday()]);
  const remaining = Math.max(0, cap - sentToday);
  const [queue, sent, replied, recent] = await Promise.all([
    getOutboundQueue({ limit: Math.min(remaining, MAX_QUEUE) }),
    prisma.outboundDm.count({ where: { status: { in: ["SENT", "REPLIED"] } } }),
    prisma.outboundDm.count({ where: { status: "REPLIED" } }),
    getRecentReplies(14),
  ]);
  const rate = sent > 0 ? Math.round((replied / sent) * 100) : 0;
  return <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
    <header>
      <p className="text-sm font-medium text-rose-600">Espace privé</p>
      <h1 className="mt-1 text-3xl font-semibold text-slate-950">Outbound Instagram</h1>
      <p className="mt-2 text-sm text-slate-500"><strong>{sentToday} / {cap}</strong> envoyés aujourd’hui · {sent} envoyés au total · {replied} réponses · taux de réponse {rate} %</p>
    </header>

    <section className="space-y-3">
      <h2 className="font-semibold text-slate-950">À envoyer</h2>
      {remaining === 0 && <p className={`${card} text-sm text-slate-600`}>Quota du jour atteint — reviens demain.</p>}
      {remaining > 0 && queue.length === 0 && <p className={`${card} text-sm text-slate-600`}>Aucun salon éligible pour le moment.</p>}
      {queue.map(c => <article key={c.id} className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-slate-950">{c.name}</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">Tier {c.tamTier}</span>
          <span className="text-sm text-slate-500">{c.city ?? "Ville inconnue"} · @{c.handle}{c.instagramFollowers != null && ` · ${c.instagramFollowers.toLocaleString("fr-FR")} abonnés`}</span>
        </div>
        <textarea readOnly aria-label={`Message pour ${c.name}`} value={c.text} rows={4} className={`${input} w-full resize-none bg-slate-50`} />
        <div className="flex flex-wrap items-center gap-2">
          <CopyTextButton text={c.text} />
          <a href={`https://ig.me/m/${c.handle}`} target="_blank" rel="noopener noreferrer" className={`${input} font-medium text-slate-700 hover:bg-slate-50`}>Ouvrir sur Instagram</a>
          <form action={markDmSent}><input type="hidden" name="prospectId" value={c.id} /><SubmitButton className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-medium text-white">Marquer envoyé</SubmitButton></form>
          <form action={skipDm} className="ml-auto flex items-center gap-2"><input type="hidden" name="prospectId" value={c.id} /><select name="reason" aria-label="Raison" defaultValue="MAUVAIS_COMPTE" className={input}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><SubmitButton className={input}>Passer</SubmitButton></form>
        </div>
      </article>)}
    </section>

    <section className={card}>
      <h2 className="font-semibold text-slate-950">Réponses récentes</h2>
      {recent.length === 0 ? <p className="mt-2 text-sm text-slate-500">Aucune réponse sur les 14 derniers jours.</p> :
        <ul className="mt-3 divide-y divide-slate-100 text-sm">{recent.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="font-medium text-slate-900">{r.prospect.name}</span>
          <span className="text-slate-500">{r.repliedAt ? frenchDate(r.repliedAt, true) : ""} · {r.prospect.assignedTo?.name ?? r.prospect.assignedTo?.email ?? "Non attribué"}</span>
          {r.conversationId && canAccessInstagram(me) && <Link href={`/instagram?conversation=${encodeURIComponent(r.conversationId)}`} className="font-medium text-rose-700">Ouvrir la conversation</Link>}
        </li>)}</ul>}
    </section>
  </div>;
}
