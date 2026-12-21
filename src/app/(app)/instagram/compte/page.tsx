import { isAdmin, requireInboxMember } from "@/lib/access";
import { frenchDate } from "@/lib/crm-format";
import { currentInstagramAccount } from "@/lib/instagram-inbox/account-status";
import { disconnectInstagram, startInstagramConnect } from "@/lib/instagram-inbox/account-actions";
import { SubmitButton } from "@/components/SubmitButton";

const button = "rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700";

export default async function InstagramAccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireInboxMember();
  const sp = await searchParams;
  const account = await currentInstagramAccount(user.id);
  const connected = account?.status === "active";
  const invalid = account?.status === "invalid";
  return <div className="mx-auto max-w-2xl space-y-6 p-4 md:p-8">
    <header><p className="text-sm font-medium text-rose-600">Messagerie</p><h1 className="mt-1 text-3xl font-semibold text-slate-950">Mon Instagram</h1>
      <p className="mt-2 text-sm text-slate-500">Connecte ton compte Instagram professionnel pour recevoir et envoyer tes messages directs depuis le CRM. Tes conversations ne sont visibles que par toi et le management.</p></header>
    {sp.connected && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">Ton compte Instagram est connecté. Tes messages apparaissent dans la messagerie dans quelques instants.</p>}
    {sp.disconnected && <p role="status" className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">Ton compte Instagram est déconnecté.</p>}
    {sp.error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{sp.error}</p>}
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      {connected || invalid ? <>
        <p className="text-lg font-semibold">@{account.username}</p>
        {invalid && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Reconnecte ton Instagram : l’accès a expiré ou a été révoqué, tes messages ne se synchronisent plus.</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-slate-600">
          <dt>Autorisations</dt><dd>{account.scopes.map(s => s.replace("instagram_business_", "")).join(", ") || "—"}</dd>
          {account.tokenExpiresAt && <><dt>Expire le</dt><dd>{frenchDate(account.tokenExpiresAt)}</dd></>}
          {account.lastSyncAt && <><dt>Dernière synchro</dt><dd>{frenchDate(account.lastSyncAt, true)}</dd></>}
        </dl>
        {account.lastError && <p className="text-sm text-amber-800">{account.lastError}</p>}
      </> : <p className="text-sm text-slate-600">Aucun compte Instagram connecté.</p>}
      <div className="flex flex-wrap items-end gap-3 pt-2">
        <form action={startInstagramConnect} className="space-y-2">
          {isAdmin(user) && <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="comments" />Inclure les commentaires (comptes testeurs uniquement)</label>}
          <SubmitButton className={button}>{invalid ? "Reconnecter mon Instagram" : connected ? "Reconnecter un autre compte" : "Connecter mon Instagram"}</SubmitButton>
        </form>
        {(connected || invalid) && <form action={disconnectInstagram}><SubmitButton className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Déconnecter</SubmitButton></form>}
      </div>
    </section>
  </div>;
}
