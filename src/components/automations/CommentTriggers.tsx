import { frenchDate } from "@/lib/crm-format";
import { MATCH_MODE_LABEL, type MatchMode } from "@/lib/comment-triggers/config";
import { PLACEHOLDERS } from "@/lib/outreach/settings";
import { deleteCommentTrigger, saveCommentTrigger, toggleCommentTrigger } from "@/lib/comment-triggers/actions";
import { SubmitButton } from "@/components/SubmitButton";

const card = "rounded-xl border border-slate-200 bg-white p-5";
const input = "mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900";
const primary = "rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700";
const STATUS: Record<string, string> = { PENDING: "En attente", SENT: "Envoyé", SKIPPED: "Ignoré", FAILED: "Échec" };

export type TriggerRow = { id: string; name: string; keywords: string[]; matchMode: string; mediaId: string | null; dmText: string; publicReplyText: string | null; enrolOnReply: boolean; enabled: boolean; sent24h: number };
export type ReplyRow = { id: string; commenterUsername: string | null; matchedKeyword: string; status: string; skipReason: string | null; lastError: string | null; createdAt: Date; triggerName: string | null };

function TriggerForm({ t }: { t?: TriggerRow }) {
  return <form action={saveCommentTrigger} className="grid gap-3 md:grid-cols-2">
    {t && <input type="hidden" name="id" value={t.id} />}
    <label className="text-xs text-slate-600">Nom<input name="name" required maxLength={80} defaultValue={t?.name} className={input} /></label>
    <label className="text-xs text-slate-600">Mots-clés (séparés par des virgules, 20 max)<input name="keywords" required defaultValue={t?.keywords.join(", ")} placeholder="demo, démo" className={input} /></label>
    <label className="text-xs text-slate-600">Correspondance
      <select name="matchMode" defaultValue={t?.matchMode ?? "WORD"} className={input}>{(Object.keys(MATCH_MODE_LABEL) as MatchMode[]).map(k => <option key={k} value={k}>{MATCH_MODE_LABEL[k]}</option>)}</select></label>
    <label className="text-xs text-slate-600">Identifiant du post (vide = tous les posts)<input name="mediaId" inputMode="numeric" defaultValue={t?.mediaId ?? ""} className={input} /></label>
    <label className="text-xs text-slate-600 md:col-span-2">Message privé (1000 caractères max) — variables : {PLACEHOLDERS.link} (lien de démo suivi), {PLACEHOLDERS.name}
      <textarea name="dmText" required maxLength={1000} rows={3} defaultValue={t?.dmText} className={input} /></label>
    <label className="text-xs text-slate-600 md:col-span-2">Réponse publique au commentaire (facultatif)<input name="publicReplyText" maxLength={300} defaultValue={t?.publicReplyText ?? ""} placeholder="Merci ! Regarde tes messages 📩" className={input} /></label>
    <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2"><input type="checkbox" name="enrolOnReply" defaultChecked={t?.enrolOnReply ?? true} />Inscrire dans la séquence de démo quand la personne répond au message</label>
    <div className="md:col-span-2"><SubmitButton className={primary}>{t ? "Enregistrer" : "Créer le déclencheur (désactivé)"}</SubmitButton></div>
  </form>;
}

export function CommentTriggers({ triggers, replies, globalEnabled }: { triggers: TriggerRow[]; replies: ReplyRow[]; globalEnabled: boolean }) {
  return <section className={card}>
    <h2 className="font-semibold text-slate-950">Commentaires → DM</h2>
    <p className="mt-1 text-xs text-slate-500">Quand quelqu’un commente un mot-clé sur un post du compte Instagram connecté, il reçoit un seul message privé (réponse privée Meta). S’il répond, il entre dans la séquence de démo.</p>
    {!globalEnabled && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Désactivé sur le serveur : définissez <code>COMMENT_TRIGGERS_ENABLED=true</code> pour activer la réception et l’envoi. Aucun commentaire n’est enregistré tant que ce n’est pas le cas.</p>}
    <ul className="mt-4 space-y-3">
      {triggers.map(t => <li key={t.id} className="rounded-lg border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm"><strong className="text-slate-900">{t.name}</strong>
            <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${t.enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{t.enabled ? "Actif" : "Désactivé"}</span>
            <p className="mt-1 text-xs text-slate-500">{t.keywords.join(", ")} · {MATCH_MODE_LABEL[t.matchMode as MatchMode] ?? t.matchMode} · {t.mediaId ? `post ${t.mediaId}` : "tous les posts"} · {t.sent24h} envoyé(s) sur 24 h</p></div>
          <div className="flex gap-2">
            <form action={toggleCommentTrigger}><input type="hidden" name="id" value={t.id} /><SubmitButton className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">{t.enabled ? "Désactiver" : "Activer"}</SubmitButton></form>
            <form action={deleteCommentTrigger}><input type="hidden" name="id" value={t.id} /><SubmitButton className="rounded-lg border border-rose-200 px-3 py-1.5 text-sm text-rose-700 hover:bg-rose-50">Supprimer</SubmitButton></form>
          </div>
        </div>
        <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-rose-700">Modifier</summary><div className="mt-3"><TriggerForm t={t} /></div></details>
      </li>)}
      {!triggers.length && <li className="text-sm text-slate-500">Aucun déclencheur pour le moment.</li>}
    </ul>
    <details className="mt-4"><summary className="cursor-pointer text-sm font-medium text-rose-700">Nouveau déclencheur</summary><div className="mt-3"><TriggerForm /></div></details>
    <h3 className="mt-6 text-sm font-semibold text-slate-950">20 derniers commentaires déclencheurs</h3>
    <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-slate-500"><tr>{["Contact", "Mot-clé", "Déclencheur", "Statut", "Détail", "Date"].map(h => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
      {replies.map(r => <tr key={r.id}><td className="py-2 pr-4">{r.commenterUsername ? `@${r.commenterUsername}` : "—"}</td><td className="py-2 pr-4">{r.matchedKeyword}</td><td className="py-2 pr-4">{r.triggerName ?? "—"}</td><td className="py-2 pr-4">{STATUS[r.status] ?? r.status}</td><td className="py-2 pr-4 text-slate-500">{r.skipReason ?? r.lastError ?? "—"}</td><td className="py-2 pr-4 text-slate-500">{frenchDate(r.createdAt, true)}</td></tr>)}
      {!replies.length && <tr><td colSpan={6} className="py-4 text-slate-500">Aucun commentaire reçu pour le moment.</td></tr>}
    </tbody></table></div>
  </section>;
}
