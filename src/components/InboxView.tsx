import { randomUUID } from "node:crypto";
import { AutoRefresh } from "@/components/AutoRefresh";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hasInstagramDesk, requireInboxMember } from "@/lib/access";
import { conversationScope } from "@/lib/instagram-inbox/scope";
import { prisma } from "@/lib/db";
import { inboxConfig } from "@/lib/instagram-inbox/client";
import { instagramReplyAllowed } from "@/lib/instagram-inbox/security";
import { createTaskFromInstagram, linkInstagramSalon, replyInstagram, setInstagramConversationState, syncInstagramInbox } from "@/lib/instagram-inbox/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { frenchDate, parisDateInput } from "@/lib/crm-format";
import { InstagramLeadQualifier, QualificationBadge } from "@/components/InstagramLeadQualifier";
import { latestIncoming } from "@/lib/instagram-inbox/qualification-jobs";
import { currentQualification, qualificationHash, TEMPERATURES, QUALIFICATION_LABEL } from "@/lib/instagram-inbox/qualification";
import { OutreachPanel } from "@/components/OutreachPanel";
import { getOutreachSettings, outreachActive } from "@/lib/outreach/settings";
import { InstagramLeadSummary } from "@/components/InstagramLeadSummary";
import { conversationWhere, inboxHref, leadTrackingInclude } from "@/lib/instagram-inbox/tracking";
import { INSTAGRAM_SYNC_ID } from "@/lib/instagram-inbox/jobs";
import { STATUS_LABEL, STATUS_ORDER } from "@/lib/labels";
import { getAssignableUsers } from "@/lib/salons";
const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
const button = "rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700";
export async function InboxView({ searchParams, channel }: { searchParams: Promise<Record<string, string | undefined>>; channel: "instagram" | "whatsapp" }) {
  const user = await requireInboxMember();
  const manager = hasInstagramDesk(user);
  const whatsapp = channel === "whatsapp";
  if (whatsapp && !manager) redirect("/dashboard");
  const base = whatsapp ? "/whatsapp" : "/instagram";
  const href = (sp: Record<string, string | undefined>, changes: Record<string, string | null> = {}) => inboxHref(sp, changes, base);
  const who = (c: { username: string | null; phone: string | null }) => whatsapp ? c.username ?? c.phone ?? "Contact WhatsApp" : c.username ? `@${c.username}` : "Contact Instagram";
  const sp = await searchParams;
  const config = manager && !whatsapp ? await inboxConfig() : null;
  const myAccount = manager || whatsapp ? null : await prisma.instagramAccount.findUnique({ where: { userId: user.id } });
  const accounts = manager && !whatsapp ? await prisma.instagramAccount.findMany({ orderBy: { username: "asc" }, select: { userId: true, username: true } }) : [];
  const settings = await getOutreachSettings();
  const page = Math.max(1, Math.min(100000, Number.parseInt(sp.page ?? "", 10) || 1));
  const accountFilter = manager && !whatsapp && sp.account ? { ownerUserId: sp.account === "main" ? null : sp.account } : {};
  const where = { AND: [conversationWhere(sp), conversationScope(user, channel), accountFilter] };
  const [conversations, total, users, sync] = await Promise.all([
    prisma.instagramConversation.findMany({ where, orderBy: { lastMessageAt: "desc" }, take: 30, skip: (page - 1) * 30, include: { salon: { include: leadTrackingInclude }, messages: { orderBy: { sentAt: "desc" }, take: 1 } } }),
    prisma.instagramConversation.count({ where }), getAssignableUsers(),
    prisma.instagramSync.findUnique({ where: { id: INSTAGRAM_SYNC_ID } }),
  ]);
  const syncBusy = sync?.status === "QUEUED" || sync?.status === "PROCESSING";
  const selectedId = sp.conversation ?? conversations[0]?.id;
  const selected = selectedId ? await prisma.instagramConversation.findFirst({ where: { id: selectedId, ...conversationScope(user, channel) }, include: { outreach: true, salon: { include: leadTrackingInclude }, messages: { orderBy: { sentAt: "desc" }, take: 100 } } }) : null;
  const canSend = !!selected && (whatsapp || (selected.providerKey ? true : !!config));
  const salon = selected?.salon ?? null;
  const latest = selected ? await latestIncoming(selected.id) : null;
  const qualified = selected && currentQualification(selected, latest);
  const qualifierBusy = conversations.some(c => c.qualificationPending) || selected?.qualificationPending;
  const matchingSalons = await prisma.salon.findMany({ where: { archivedAt: null, ...(sp.q?.trim() ? { OR: [{ name: { contains: sp.q.trim(), mode: "insensitive" } }, { instagram: { contains: sp.q.trim().replace(/^@/, ""), mode: "insensitive" } }] } : !whatsapp && selected?.username ? { instagram: selected.username } : { id: "__no_match__" }) }, select: { id: true, name: true }, take: 30 });
  const hidden = selected && <><input type="hidden" name="conversationId" value={selected.id} /><input type="hidden" name="returnQuery" value={href(sp, { q: null }).split("?")[1] ?? ""} /></>;
  return <div className="mx-auto max-w-screen-2xl space-y-6 p-4 md:p-8"><header className="flex flex-wrap justify-between gap-4"><div><p className="text-sm font-medium text-rose-600">Espace privé</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Messagerie {whatsapp ? "WhatsApp" : "Instagram"}</h1><p className="mt-2 text-sm text-slate-500">Visible uniquement par votre compte. Seul le contexte saisi lors de la création d’une tâche est partagé avec le commercial.</p></div></header>
    {config?.providerId && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Connecté à @{config.username} · Réception automatique des nouveaux messages. La messagerie est actualisée automatiquement ; aucun import manuel n’est nécessaire.</p>}
    {!manager && <p className={`rounded-xl border p-4 text-sm ${myAccount?.status === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{myAccount?.status === "active" ? `Connecté à @${myAccount.username}.` : "Ton Instagram n’est pas connecté."} <Link href="/instagram/compte" className="underline">Mon Instagram</Link></p>}
    {manager && !whatsapp && !config && <div className="rounded-xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold text-amber-950">Connexion à finaliser</h2><p className="mt-2 text-sm text-amber-900">La connexion de profils Instagram ne donne pas automatiquement accès aux messages. Configurez la messagerie Meta pour recevoir les conversations ici.</p></div>}
    {(whatsapp || config?.providerId || myAccount || syncBusy || qualifierBusy) && <AutoRefresh intervalMs={syncBusy || qualifierBusy ? 5000 : 30000} />}
    {config && <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><summary className="cursor-pointer font-medium text-slate-600">Importer l’historique (facultatif)</summary><p className="mt-3 text-slate-500">À utiliser pour récupérer d’anciens échanges manquants. Les nouveaux messages arrivent automatiquement. Cet import peut prendre plusieurs minutes et continue en arrière-plan si vous quittez la page.</p>{syncBusy ? <p className="mt-3 text-slate-600">Un import est déjà en cours.</p> : <form action={syncInstagramInbox} className="mt-3"><input type="hidden" name="returnQuery" value={href(sp).split("?")[1] ?? ""} /><SubmitButton className={button} pendingLabel="Mise en file…">Importer l’historique</SubmitButton></form>}</details>}
    {manager && !whatsapp && sync && sync.status !== "IDLE" && <section role="status" aria-live="polite" className={`rounded-xl border p-4 text-sm ${sync.status === "FAILED" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-700"}`}>
      <p className="font-medium">{sync.status === "QUEUED" ? "Import de l’historique en file d’attente" : sync.status === "PROCESSING" ? `Import de l’historique en cours · ${sync.stage === "FIREBASE" ? "archives Firebase" : "historique Instagram"}` : sync.status === "DONE" ? "Import de l’historique terminé" : "Import de l’historique interrompu"}</p>
      <p className="mt-1">Instagram : {sync.metaConversations} conversations parcourues · {sync.metaMessages} messages vérifiés. Firebase : {sync.firebaseThreads} conversations parcourues · {sync.firebaseMessages} messages vérifiés.</p>
      <p className="mt-1 text-xs text-slate-500">{sync.finishedAt ? "Fin" : "Dernière progression"} : {frenchDate(sync.finishedAt ?? sync.heartbeatAt ?? sync.requestedAt, true)}. Les messages déjà présents ne sont pas dupliqués.</p>
      {sync.status === "FAILED" && <p className="mt-2">{sync.error}</p>}
      {syncBusy && <p className="mt-2">Vous pouvez continuer à lire et à répondre pendant cet import.</p>}
    </section>}
    {sp.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{sp.error}</p>}
    <nav aria-label="Traitement des conversations" className="flex flex-wrap gap-3 text-sm">
      {([["open", "À traiter"], ["waiting", "En attente"], ["done", "Traitées"], ["all", "Toutes"]] as const).map(([value, label]) => <Link key={value} aria-current={(sp.view ?? "open") === value ? "page" : undefined} className={`rounded-lg border px-3 py-2 ${(sp.view ?? "open") === value ? "border-rose-300 bg-rose-50 text-rose-800" : "bg-white"}`} href={href(sp, { view: value, page: null, conversation: null, q: null })}>{label}</Link>)}
      {!whatsapp && <a href="https://www.instagram.com/direct/inbox/" target="_blank" rel="noreferrer" className="px-3 py-2 text-violet-700">Ouvrir Instagram ↗</a>}
    </nav>
    {manager && <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <input type="hidden" name="view" value={sp.view ?? "open"} />
      <label className="text-xs text-slate-600">Suivi du lead<select name="filter" defaultValue={sp.filter ?? ""} className={`${input} mt-1`}>
        <option value="">Tous les leads</option><option value="unlinked">Sans lead</option><option value="unassigned">Sans responsable</option><option value="overdue">Relance en retard</option>
      </select></label>
      <label className="text-xs text-slate-600">Statut commercial<select name="status" defaultValue={sp.status ?? ""} className={`${input} mt-1`}>
        <option value="">Tous les statuts</option>{STATUS_ORDER.map(status => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
      </select></label>
      <label className="text-xs text-slate-600">Qualification<select name="temperature" defaultValue={sp.temperature ?? ""} className={`${input} mt-1`}><option value="">Toutes les qualifications</option>{TEMPERATURES.map(t => <option key={t} value={t}>{QUALIFICATION_LABEL[t]}</option>)}</select></label>
      <label className="text-xs text-slate-600">Responsable<select name="owner" defaultValue={sp.owner ?? ""} className={`${input} mt-1`}>
        <option value="">Tous les commerciaux</option>{users.map(u => <option key={u.id} value={u.id}>{u.name ?? u.email}</option>)}
      </select></label>
      {!whatsapp && <label className="text-xs text-slate-600">Compte Instagram<select name="account" defaultValue={sp.account ?? ""} className={`${input} mt-1`}>
        <option value="">Tous les comptes</option><option value="main">Compte principal</option>{accounts.map(a => <option key={a.userId} value={a.userId}>@{a.username}</option>)}
      </select></label>}
      <button className={button}>Filtrer</button><Link href={href({}, { view: sp.view ?? "open" })} className="px-2 py-2 text-sm text-slate-500">Réinitialiser</Link>
    </form>}
    <div className={`grid items-start gap-4 ${manager ? "xl:grid-cols-[250px_minmax(0,1fr)_300px]" : "xl:grid-cols-[250px_minmax(0,1fr)]"}`}>
      <section aria-label="Conversations" className="overflow-hidden rounded-xl border border-slate-200 bg-white"><h2 className="border-b p-4 text-sm font-semibold">Conversations · {total}</h2>{conversations.map(c => <Link href={href(sp, { conversation: c.id, q: null })} key={c.id} className={`block border-b border-slate-100 p-4 ${selected?.id === c.id ? "bg-rose-50" : "hover:bg-slate-50"}`}><p className="truncate text-sm font-semibold">{who(c)}</p><p className="mt-1 text-xs text-slate-500">{c.resolvedAt ? "Traitée" : c.waitingAt ? "En attente" : "À traiter"}</p><div className="mt-2"><QualificationBadge value={c.qualification} pending={c.qualificationPending} /></div><InstagramLeadSummary salon={c.salon} compact /><p className="mt-1 truncate text-xs text-slate-500">{c.messages[0]?.text ?? "Conversation"}</p><p className="mt-2 text-xs text-slate-400">{frenchDate(c.lastMessageAt, true)}</p></Link>)}{!conversations.length && <p className="p-6 text-sm text-slate-500">Aucune conversation dans cette vue.</p>}<div className="flex justify-between p-4 text-xs">{page > 1 ? <Link href={href(sp, { page: String(page - 1), conversation: null, q: null })}>Précédent</Link> : <span />}{page * 30 < total && <Link href={href(sp, { page: String(page + 1), conversation: null, q: null })}>Suivant</Link>}</div></section>
      <section aria-label="Messages" className="rounded-xl border border-slate-200 bg-white">{selected ? <><header className="flex items-center justify-between border-b p-4"><h2 className="font-semibold">{who(selected)}</h2>{manager && <form key={`${selected.id}:${selected.resolvedAt}:${selected.waitingAt}`} action={setInstagramConversationState} className="flex flex-wrap items-center gap-2">{hidden}<label className="text-xs text-slate-600">Traitement<select name="state" defaultValue={selected.resolvedAt ? "done" : selected.waitingAt ? "waiting" : "open"} className="ml-2 rounded-lg border border-slate-200 px-2 py-1"><option value="open">À traiter</option><option value="waiting">En attente</option><option value="done">Traitée</option></select></label><SubmitButton className="text-xs text-rose-700">Appliquer</SubmitButton></form>}</header><div className="flex max-h-[65vh] min-h-80 flex-col gap-3 overflow-y-auto p-5">{[...selected.messages].reverse().map(m => <article key={m.id} className={`max-w-[90%] rounded-xl p-3 ${m.incoming ? "self-start bg-slate-100" : "self-end bg-rose-50"}`}><p className="whitespace-pre-wrap break-words text-sm text-slate-800">{m.text}</p><p className="mt-1 text-right text-[10px] text-slate-400">{frenchDate(m.sentAt, true)}</p></article>)}</div>{canSend && instagramReplyAllowed(selected.lastInboundAt) ? <form action={replyInstagram} className="space-y-3 border-t p-4">{hidden}<label className="block text-xs text-slate-500">Votre réponse<textarea name="text" required maxLength={1000} rows={3} className={`${input} mt-1`} /></label><SubmitButton className={button} pendingLabel="Envoi…">Envoyer sur {whatsapp ? "WhatsApp" : "Instagram"}</SubmitButton></form> : <p className="border-t p-4 text-sm text-slate-500">{canSend ? "La fenêtre de réponse de 24 heures est fermée." : "Connectez Meta pour répondre depuis le CRM."}</p>}</> : <p className="p-12 text-center text-sm text-slate-500">Les messages apparaîtront ici après la connexion et la synchronisation.</p>}</section>
      {!manager ? null : selected ? <aside className="space-y-4"><InstagramLeadQualifier conversation={selected} latest={latest} hidden={hidden} />{!whatsapp && <OutreachPanel enabled={outreachActive(settings)} autoStart={settings.autoStart} sequence={selected.outreach} qualification={selected.qualification} done={!!selected.resolvedAt} hidden={hidden} />}<section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold">Salon lié</h2><InstagramLeadSummary salon={salon} /><p className="mt-3 text-xs text-slate-500">Le statut commercial se modifie depuis la fiche salon. Le traitement de la conversation reste indépendant.</p><form className="mt-3 flex gap-2">{["view", "filter", "status", "temperature", "owner", "page"].map(key => sp[key] ? <input key={key} type="hidden" name={key} value={sp[key]} /> : null)}<input type="hidden" name="conversation" value={selected.id} /><input name="q" aria-label="Rechercher un salon à lier" defaultValue={sp.q ?? (whatsapp ? "" : selected.username) ?? ""} placeholder="Nom du salon" className={input} /><button className="text-sm">Chercher</button></form>{matchingSalons.length > 0 && <form action={linkInstagramSalon} className="mt-3 space-y-2">{hidden}<select name="salonId" aria-label="Salon à lier" className={input}>{matchingSalons.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><SubmitButton className="text-sm text-rose-700">Lier ce salon</SubmitButton></form>}{!salon && <details className="mt-4"><summary className="cursor-pointer text-xs text-slate-600">Créer un nouveau salon</summary><form action={linkInstagramSalon} className="mt-3 space-y-2">{hidden}<input name="name" required maxLength={200} placeholder="Nom du salon" aria-label="Nom du nouveau salon" className={input} /><SubmitButton className={button}>Créer et lier</SubmitButton></form></details>}</section><section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold">Créer une tâche commerciale</h2><p className="mt-2 text-xs text-slate-500">La tâche sera liée au dernier message entrant. Vérifiez l’action proposée et choisissez son échéance avant de l’attribuer.</p><form key={`${selected.id}:${latest?.id ?? ""}:${salon?.assignedToId ?? ""}`} action={createTaskFromInstagram} className="mt-3 space-y-3"><input type="hidden" name="requestKey" value={randomUUID()} /><input type="hidden" name="sourceMessageId" value={latest?.id ?? ""} /><input type="hidden" name="sourceMessageHash" value={latest ? qualificationHash(latest.text) : ""} />{hidden}<label className="block text-xs text-slate-500">Action<input name="title" required maxLength={200} defaultValue={qualified ? selected.qualificationAction ?? "" : ""} placeholder="Proposer une démonstration" className={`${input} mt-1`} /></label><label className="block text-xs text-slate-500">Responsable<select name="assignedToId" required defaultValue={salon?.assignedToId ?? ""} className={`${input} mt-1`}><option value="">Choisir…</option>{users.map(u => <option key={u.id} value={u.id}>{u.name ?? u.email}</option>)}</select></label><label className="block text-xs text-slate-500">Échéance<input name="dueAt" required type="date" defaultValue={parisDateInput()} className={`${input} mt-1`} /></label><label className="block text-xs text-slate-500">Contexte à partager<textarea name="context" rows={4} maxLength={4000} placeholder="Écrivez uniquement les informations utiles au commercial." className={`${input} mt-1`} /></label><p className="text-xs text-slate-400">La conversation et ses messages restent privés.</p><SubmitButton className={button}>Attribuer la tâche</SubmitButton></form></section></aside> : <aside className="rounded-xl border border-dashed border-slate-200 p-5 text-sm text-slate-500">Sélectionnez une conversation pour la lier à un salon ou créer une tâche.</aside>}
    </div>{!whatsapp && <p className="text-xs text-slate-400">L’import facultatif parcourt jusqu’à 100 conversations Meta et leurs 100 derniers messages, ainsi que les archives Firebase disponibles. Les nouveaux messages sont récupérés automatiquement depuis la connexion Firebase existante. Certaines demandes anciennes et les discussions de groupe ne sont pas accessibles via Meta.</p>}
  </div>;
}
