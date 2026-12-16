import { LEAD_TEMPERATURE_LABEL } from "@/lib/labels";
import Link from "next/link";
import { LeadProvenance } from "@/components/LeadProvenance";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { shouldRecordView } from "@/lib/recent-salons";
import { isAdmin, isManagerOrAdmin, requireMember } from "@/lib/access";
import { frenchDate } from "@/lib/crm-format";
import { AutoRefresh } from "@/components/AutoRefresh";
import { ActivityLogForm } from "@/components/ActivityLogForm";
import { ActivityEditForm } from "@/components/ActivityEditForm";
import { isCalendarMeetingType } from "@/lib/calendar-sync";
import { ArchiveSalonButton } from "@/components/ArchiveSalonButton";
import { EmailFollowUpForm } from "@/components/EmailFollowUpForm";
import { parisDay, parisTimeInput } from "@/lib/availability";
import { OnboardingPasswordReveal } from "@/components/OnboardingPasswordReveal";
import { SalonEditModal } from "@/components/SalonEditModal";
import { canEditSalon, getSalon, getAssignableUsers } from "@/lib/salons";
import { safeSalonsBackHref } from "@/lib/salons-filter";
import { prisma } from "@/lib/db";
import { addReminder, approveProIdentityAndRetry, changeStatus, completeReminder, logActivity, queueFollowUpEmail, setDailyPriority, triggerOnboarding, updateActivity, updateSalon } from "@/lib/actions";
import { addContact, createOpportunity, moveOpportunityStage, releaseSalonToPool } from "@/lib/pipeline/actions";
import { triggerCraftProposal, triggerScoutBrief } from "@/lib/agents/actions";
import { computeThreeMonthAudienceGrowth, gtmPriorityBadgeStyle } from "@/lib/gtm/scoring";
import { SubmitButton } from "@/components/SubmitButton";
import { isDailyPriorityActive } from "@/lib/dailyPriority";
import { wasRepaired } from "@/lib/onboarding/placeholder";
import { canRevealOnboardingPassword, prepareAccountBlocker } from "@/lib/onboarding-access";
import { fetchCompanyUserName, fetchProviderActive, onboardingPreviewValues } from "@/lib/onboarding/salon-credentials";
import { GoLiveButton } from "@/components/admin/providers/GoLiveButton";
import { salonPageUrl } from "@/lib/onboarding/welcome-email";
import { cardStats, fetchLiveAccountStats } from "@/lib/onboarding/live-account-stats";
import { REELS_EVENT_TYPES, reelsStatus } from "@/lib/onboarding/reels/status";
import {
  ACTIVITY_LABEL,
  BOOKING_LABEL,
  METIER_LABEL,
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  TYPE_STYLE,
} from "@/lib/labels";
import { cn, timeAgo } from "@/lib/utils";
import { repSender } from "@/lib/email";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { SalonInstagramPanel } from "@/components/SalonInstagramPanel";
import { PricingCalculator } from "@/components/PricingCalculator";
import { OPPORTUNITY_STAGES, STAGE_META_MAP } from "@/lib/pipeline/stages";
import { formatEurCents } from "@/lib/pricing/catalog";
import { canAccessSalonInstagram } from "@/lib/access";

const card = "rounded-xl border border-slate-300 bg-white p-5 shadow-sm";
const field = "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-950 shadow-sm outline-none placeholder:text-slate-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100";
const onboardingStatusLabel = {
  QUEUED: "En attente",
  PROCESSING: "En cours",
  DONE: "Compte préparé",
  FAILED: "Échec",
  ALREADY_ONBOARDED: "Déjà préparé",
  REVIEW_REQUIRED: "À vérifier",
} as const;
const onboardingStatusStyle = {
  QUEUED: "bg-amber-50 text-amber-800 ring-amber-200",
  PROCESSING: "bg-sky-50 text-sky-800 ring-sky-200",
  DONE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  FAILED: "bg-rose-50 text-rose-800 ring-rose-200",
  ALREADY_ONBOARDED: "bg-violet-50 text-violet-800 ring-violet-200",
  REVIEW_REQUIRED: "bg-amber-50 text-amber-800 ring-amber-200",
} as const;
const emailStatusLabel = {
  QUEUED: "En file",
  SENDING: "Envoi",
  SENT: "Envoyé",
  FAILED: "Échec",
} as const;
const emailStatusStyle = {
  QUEUED: "bg-amber-50 text-amber-800 ring-amber-200",
  SENDING: "bg-sky-50 text-sky-800 ring-sky-200",
  SENT: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  FAILED: "bg-rose-50 text-rose-800 ring-rose-200",
} as const;

export default async function SalonDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const authSession = await auth();
  const session = { user: await requireMember() };
  const me = session?.user;
  const canManage = isManagerOrAdmin(me);
  const isAdminOnly = isAdmin(me);
  const [salon, assignableUsers, emailTemplates, myAccount] = await Promise.all([
    getSalon(id, me ? { id: me.id, role: me.role } : undefined),
    canManage ? getAssignableUsers() : Promise.resolve([]),
    // Archived templates stay out of the dropdown but remain joinable from the
    // jobs they already produced.
    prisma.emailTemplate.findMany({
      where: { archivedAt: null },
      orderBy: { sortOrder: "asc" },
      select: { id: true, label: true, subject: true, body: true, format: true },
    }),
    prisma.user.findUnique({ where: { id: me.id }, select: { bookingUrl: true, email: true, name: true } }),
  ]);
  const mySender = repSender(myAccount);
  if (!salon) notFound();
  if (shouldRecordView(authSession)) {
    prisma.salonView
      .upsert({ where: { userId_salonId: { userId: me.id, salonId: salon.id } }, update: { viewedAt: new Date() }, create: { userId: me.id, salonId: salon.id } })
      .catch((err) => console.error("salonView upsert failed", err));
  }
  const backHref = safeSalonsBackHref(sp.back);
  const canEdit = canEditSalon(me, salon);
  const growth = computeThreeMonthAudienceGrowth(salon.socialSnapshots);
  const prepBrief = (salon.prepBriefJson ?? null) as {
    salonSummary?: string;
    historyRecap?: string;
    recommendedAngle?: string;
    probableObjections?: string[];
    discoveryQuestions?: string[];
    demoAccountReady?: boolean;
    demoReminder?: string;
    growthTalkingPoint?: string | null;
  } | null;
  const gtmBreakdown = (salon.gtmScoreBreakdown ?? null) as {
    igUnverified?: boolean;
    sharedIgHandle?: boolean;
    filterReason?: string | null;
    revenueEur?: number | null;
    netResultEur?: number | null;
    revenueYear?: number | null;
    revenueStatus?: string | null;
    legalEntity?: string | null;
    siren?: string | null;
    filingUrl?: string | null;
    compositeScore?: number | null;
    criteria?: Array<{ key: string; label: string; points: number; maxPoints: number; detail: string }>;
  } | null;

  const priorityActive = isDailyPriorityActive(salon.priorityDate);
  const hasBookingUrl = !!salon.bookingUrl;
  const latestJob = salon.onboardingJobs[0];
  // The credential lives on whichever job actually created the account, which is
  // not always the newest one: re-running onboarding logs an ALREADY_ONBOARDED
  // job with a null password. Same Firebase account either way, so show the most
  // recent password there is rather than hiding it behind a later no-op run.
  const credentialJob = salon.onboardingJobs.find((job) => job.loginPassword);
  // Only resolved when an HTML template could actually be picked — it costs a
  // Firestore read for the public page slug, which no other section needs.
  const onboardingValues = emailTemplates.some((template) => template.format === "HTML")
    ? await onboardingPreviewValues(id, salon.name)
    : null;
  // The public page renders even while the account is disabled — the team
  // previews it before the demo.
  const accountUid = salon.providerId ?? credentialJob?.accountUid ?? latestJob?.accountUid;
  const [salonSlug, liveStats, accountActive] = await Promise.all([
    fetchCompanyUserName(accountUid),
    fetchLiveAccountStats(accountUid),
    isAdminOnly ? fetchProviderActive(accountUid) : Promise.resolve(null),
  ]);
  const stats = cardStats(liveStats, latestJob ?? null);
  const reels = latestJob
    ? reelsStatus(await prisma.onboardingJobEvent.findFirst({
        where: { jobId: latestJob.id, type: { in: [...REELS_EVENT_TYPES] } },
        orderBy: { sequence: "desc" },
        select: { type: true, text: true, data: true },
      }))
    : null;
  const onboardingBusy = latestJob?.status === "QUEUED" || latestJob?.status === "PROCESSING";
  const canTrigger = !!me && hasBookingUrl && !onboardingBusy && !prepareAccountBlocker(me, salon);
  const canRevealPassword = canRevealOnboardingPassword(me);
  const visibleActivities = salon.activities.filter((activity) => activity.type !== "EMAIL");
  const editSalon = {
    name: salon.name,
    metier: salon.metier,
    type: salon.type,
    status: salon.status,
    arrondissement: salon.arrondissement,
    phone: salon.phone,
    contactName: salon.contactName,
    contactEmail: salon.contactEmail,
    address: salon.address,
    lat: salon.lat,
    lng: salon.lng,
    instagram: salon.instagram,
    bookingTool: salon.bookingTool,
    bookingUrl: salon.bookingUrl,
    notes: salon.notes,
    assignedToId: salon.assignedToId,
  };

  return (
    <div className="mx-auto max-w-5xl p-6">
      {onboardingBusy && <AutoRefresh intervalMs={5000} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={backHref} className="text-sm text-slate-500 hover:text-slate-700">← Salons</Link>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {accountUid && accountActive === false && <GoLiveButton providerId={accountUid} />}
            {accountUid && accountActive === true && (
              <Link href={`/admin/prestataires/${accountUid}`} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
                ● En ligne
              </Link>
            )}
            <form action={triggerScoutBrief}>
              <input type="hidden" name="salonId" value={id} />
              <SubmitButton className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100">
                Brief SCOUT
              </SubmitButton>
            </form>
            <form action={triggerCraftProposal}>
              <input type="hidden" name="salonId" value={id} />
              <SubmitButton className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-100">
                Proposition CRAFT
              </SubmitButton>
            </form>
            {salon.assignedToId && salon.status !== "SIGNE" && (
              <form action={releaseSalonToPool}>
                <input type="hidden" name="salonId" value={id} />
                <input type="hidden" name="returnTo" value={backHref} />
                <SubmitButton className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                  Rendre au pool commun
                </SubmitButton>
              </form>
            )}
            <form action={setDailyPriority.bind(null, id)}>
              <button
                type="submit"
                title={priorityActive ? "Retirer la priorité du jour" : "Marquer comme priorité du jour"}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                  priorityActive
                    ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                )}
              >
                {priorityActive ? "★ Priorité du jour" : "☆ Priorité du jour"}
              </button>
            </form>
            <Link href={`/salons/${id}/edit`} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50">
              Modifier
            </Link>
            <ArchiveSalonButton salonId={id} salonName={salon.name} archived={Boolean(salon.archivedAt)} />
          </div>
        )}
      </div>

      {!canEdit && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Consultation en lecture seule</strong> — compte attribué à {salon.assignedTo?.name ?? salon.assignedTo?.email ?? "un autre commercial"}. Vous pouvez consulter l’historique, les transcriptions et le coaching MENTOR pour vous inspirer, sans modifier cette fiche.
        </p>
      )}
      {sp.scoutNotice && (
        <p className="mb-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          {sp.scoutNotice}
        </p>
      )}

      {salon.archivedAt && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Ce salon est archivé ({frenchDate(salon.archivedAt)}) et masqué du pipeline et du suivi commercial.
        </p>
      )}

      <div className="mb-5 flex items-start gap-3">
        {salon.type && (
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold text-white", TYPE_STYLE[salon.type])}>{salon.type}</span>
        )}
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{salon.name}</h1>
          {canEdit && <Link href={`/taches?salon=${salon.id}`} className="mt-2 inline-block text-sm font-medium text-rose-700">+ Créer une tâche</Link>}{salon.prospect && <div className="mt-2 flex flex-wrap gap-3 text-sm">{salon.prospect.treatwellUrl && <a href={salon.prospect.treatwellUrl} target="_blank" rel="noreferrer" className="text-rose-700">Fiche Treatwell ↗</a>}{salon.prospect.planityUrl && <a href={salon.prospect.planityUrl} target="_blank" rel="noreferrer" className="text-sky-700">Fiche Planity ↗</a>}</div>}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {salon.metier.map((m) => (
              <span key={m} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{METIER_LABEL[m]}</span>
            ))}
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[salon.status])}>{STATUS_LABEL[salon.status]}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left: info + status + onboarding */}
        <div className="space-y-5">
          {(() => {
            const infoCard = (
              <div className={cn(card, canEdit && "cursor-pointer transition hover:border-rose-300 hover:shadow-md")}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-slate-900">Informations</h2>
                  {canEdit && <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600">Modifier</span>}
                </div>
                <dl className="space-y-2 text-sm">
                  <Row label="Adresse" value={salon.address} />
                  <Row label="Arrondissement" value={salon.arrondissement} />
                  <Row label="Contact" value={salon.contactName} />
                  <Row label="Email" value={salon.contactEmail} />
                  <Row label="Téléphone" value={salon.phone} />
                  <Row
                    label="Instagram"
                    value={
                      salon.instagram ? (
                        <a
                          href={`https://www.instagram.com/${salon.instagram}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-rose-600 hover:text-rose-700"
                        >
                          @{salon.instagram}
                        </a>
                      ) : null
                    }
                  />
                  <Row label="Réservation" value={salon.bookingTool !== "NONE" ? BOOKING_LABEL[salon.bookingTool] : null} />
                  <Row label="Note" value={salon.rating ? `${salon.rating}/5` : null} />
                  <Row label="Assigné à" value={salon.assignedTo?.name ?? salon.assignedTo?.email ?? null} />
                  <Row label="Priorité" value={salon.priorityLabel} />
                  <Row label="Lead" value={salon.leadTemperature ? LEAD_TEMPERATURE_LABEL[salon.leadTemperature] ?? salon.leadTemperature : null} />
                  <Row label="Provenance" value={<LeadProvenance lead={salon} />} />
                  {(salon.utmSource || salon.utmMedium || salon.utmCampaign || salon.referrer || salon.adClickId) && (
                    <Row
                      label="UTM / Source"
                      value={
                        <span className="text-xs text-slate-600 break-all">
                          {[salon.utmSource, salon.utmMedium, salon.utmCampaign].filter(Boolean).join(" / ") ||
                            salon.referrer ||
                            (salon.adClickId ? salon.adClickId.split(":")[0] : null)}
                        </span>
                      }
                    />
                  )}
                  <Row label="Compte" value={salon.accountStatusLabel} />
                  <Row label="Signature" value={formatDate(salon.signedAt)} />
                  <Row label="Activation" value={formatDate(salon.activatedAt)} />
                  <Row label="RDV" value={formatDate(salon.appointmentAt)} />
                  <Row label="Clients importés" value={salon.clientBaseImported ? `${salon.importedClientCount ?? 0}` : null} />
                </dl>
                {salon.airtableRecordUrl && (
                  <Link href={salon.airtableRecordUrl} className="mt-4 inline-flex text-sm font-medium text-rose-600 hover:text-rose-700">
                    Ouvrir dans Airtable →
                  </Link>
                )}
              </div>
            );
            return canEdit ? (
              <SalonEditModal action={updateSalon.bind(null, id)} salon={editSalon} isAdmin={canManage} assignableUsers={assignableUsers} priorityActive={priorityActive}>
                {infoCard}
              </SalonEditModal>
            ) : infoCard;
          })()}

          {(salon.notes || salon.objection) && (
            <div className={card}>
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Notes Airtable</h2>
              {salon.notes && <p className="whitespace-pre-wrap text-sm text-slate-600">{salon.notes}</p>}
              {salon.objection && (
                <div className="mt-3 rounded-lg bg-amber-50 p-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Objection</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-amber-900">{salon.objection}</p>
                </div>
              )}
            </div>
          )}

          {canEdit && (
            <div className={card}>
              <h2 className="mb-3 text-base font-semibold text-slate-950">Statut</h2>
              <form action={changeStatus.bind(null, id)} className="flex gap-2">
                <select name="status" defaultValue={salon.status} className={field}>
                  {STATUS_ORDER.map((s) => (
                    <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                  ))}
                </select>
                <button className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800">OK</button>
              </form>
            </div>
          )}

          {/* GTM 1 bis Score & Angle Card */}
          {(salon.gtmPriority || growth.growthPct != null) && (
            <div className={card}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">{salon.tamTier ? "Grade TAM v5" : "Scoring GTM 1 bis"}</h2>
                {(salon.tamTier ?? salon.gtmPriority) && (
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", gtmPriorityBadgeStyle(salon.tamTier ?? salon.gtmPriority))}>
                    {salon.tamTier ? `Grade ${salon.tamTier}` : `Priorité ${salon.gtmPriority}${salon.gtmScore != null ? ` · ${salon.gtmScore}/100` : ""}`}
                  </span>
                )}
              </div>
              {salon.tamTier && (
                <p className="text-xs text-slate-600">
                  {[
                    salon.prospect?.tamFitScore != null ? `Fit ${Math.round(salon.prospect.tamFitScore)}/100` : null,
                    salon.prospect?.tamMrrEur != null ? `${salon.prospect.tamMrrEur} €/mois` : null,
                    salon.prospect?.tamTargetOffer ?? null,
                    salon.prospect?.tamRank != null ? `rang ${salon.prospect.tamRank}` : null,
                  ].filter(Boolean).join(" · ") || "Grade issu du TAM v5"}
                </p>
              )}
              {salon.gtmAngle && <p className="text-xs font-medium text-violet-700">Angle conseillé : {salon.gtmAngle}</p>}
              {gtmBreakdown?.sharedIgHandle && <p className="mt-1 text-xs text-amber-700">Handle Instagram partagé par plusieurs salons (exclu du score audience).</p>}
              {gtmBreakdown?.igUnverified && <p className="mt-1 text-xs text-amber-700">Instagram non vérifié (non exclu).</p>}
              {gtmBreakdown?.filterReason && <p className="mt-1 text-xs text-slate-600">{gtmBreakdown.filterReason}</p>}
              {(gtmBreakdown?.revenueEur != null || gtmBreakdown?.legalEntity || gtmBreakdown?.siren) && (
                <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 text-xs text-emerald-950 space-y-0.5">
                  {gtmBreakdown.legalEntity && <p className="font-semibold">{gtmBreakdown.legalEntity}{gtmBreakdown.siren ? ` · SIREN ${gtmBreakdown.siren}` : ""}</p>}
                  {gtmBreakdown.revenueEur != null ? (
                    <p>
                      CA : <strong>{Math.round(gtmBreakdown.revenueEur / 1000).toLocaleString("fr-FR")} k€</strong>
                      {gtmBreakdown.revenueYear ? ` (${gtmBreakdown.revenueYear})` : ""}
                      {gtmBreakdown.netResultEur != null ? ` · Résultat net : ${Math.round(gtmBreakdown.netResultEur / 1000).toLocaleString("fr-FR")} k€` : ""}
                    </p>
                  ) : gtmBreakdown.revenueStatus === "CONFIDENTIAL" ? (
                    <p>Comptes déposés confidentiels (BODACC)</p>
                  ) : null}
                  {gtmBreakdown.filingUrl && (
                    <a href={gtmBreakdown.filingUrl} target="_blank" rel="noreferrer" className="font-medium text-sky-700 hover:underline">
                      Voir la fiche légale / BODACC ↗
                    </a>
                  )}
                </div>
              )}
              {growth.growthPct != null && (
                <p className="mt-2 rounded-lg bg-violet-50 p-2 text-xs text-violet-900">
                  Croissance audience 3 mois : <strong>{growth.growthPct > 0 ? `+${growth.growthPct}%` : `${growth.growthPct}%`}</strong>
                </p>
              )}
              {salon.tamTier && salon.gtmScore != null && (
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs font-semibold text-slate-700">Score GTM 1 bis (ancien) : {salon.gtmScore}/100</p>
              )}
              {gtmBreakdown?.criteria && gtmBreakdown.criteria.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-600">
                  {gtmBreakdown.criteria.filter((c) => c.points > 0).map((c) => (
                    <li key={c.key} className="flex justify-between gap-2">
                      <span>{c.label} ({c.detail})</span>
                      <span className="font-semibold text-slate-900">+{c.points}/{c.maxPoints}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className={card}>
            <h2 className="mb-1 text-base font-semibold text-slate-950">Préparer le compte</h2>
            <p className="mb-4 text-sm text-slate-600">Crée un compte Glaura désactivé via le moteur d&apos;onboarding.</p>
            {latestJob ? (
              <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">Dernier job</div>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold ring-1", onboardingStatusStyle[latestJob.status])}>
                    {onboardingStatusLabel[latestJob.status]}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500">{frenchDate(latestJob.updatedAt, true)}</div>
                {latestJob.loginEmail && <div className="mt-2 font-medium text-slate-700">{latestJob.loginEmail}</div>}
                {/* Only the job id crosses to the client — the encrypted password
                    stays server-side and is fetched on demand by the action. */}
                {credentialJob && canRevealPassword && <OnboardingPasswordReveal jobId={credentialJob.id} />}
                {latestJob.status === "DONE" && wasRepaired(latestJob.warnings) && (
                  <div className="mt-1 text-xs font-medium text-emerald-700">✓ Compte existant complété avec la page de réservation</div>
                )}
                {stats.text && <div className="mt-1 text-xs font-medium text-slate-500">{stats.text}</div>}
                {reels && stats.showReels && (
                  <div
                    className={cn(
                      "mt-1 text-xs font-medium",
                      reels.tone === "ok" ? "text-slate-500" : reels.tone === "warn" ? "text-amber-700" : "text-rose-700",
                    )}
                  >
                    {reels.text}
                  </div>
                )}
                {salonSlug && (
                  <a
                    href={salonPageUrl(salonSlug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-sm font-semibold text-rose-600 hover:text-rose-700"
                  >
                    Voir la page salon ↗
                  </a>
                )}
                {latestJob.error && <p className="mt-2 text-sm text-rose-700">{latestJob.error}</p>}
                {latestJob.status === "REVIEW_REQUIRED" && isAdminOnly && (
                  <form action={approveProIdentityAndRetry.bind(null, latestJob.id)} className="mt-3">
                    <button className="w-full rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-amber-600">
                      Valider l&apos;identité et relancer
                    </button>
                    <p className="mt-1 text-xs text-slate-500">
                      Vérifie que le salon est bien le propriétaire (Instagram, téléphone) avant de valider.
                    </p>
                  </form>
                )}
              </div>
            ) : null}
            <form action={triggerOnboarding.bind(null, id)}>
              <button
                disabled={!canTrigger}
                className="w-full rounded-lg bg-rose-500 px-3 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-rose-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                {onboardingBusy ? "Onboarding en cours" : "Préparer le compte"}
              </button>
            </form>
            {!canTrigger && (
              <p className="mt-2 text-xs text-slate-400">
                {!hasBookingUrl
                  ? "Ajoute une URL de réservation avant de lancer l'onboarding."
                  : onboardingBusy
                    ? "Un job est déjà en cours."
                    : `${me ? prepareAccountBlocker(me, salon) : "Connexion requise"}.`}
              </p>
            )}
          </div>
        </div>

        {/* Middle: activity */}
        <div className="space-y-5 lg:col-span-1">
          {canEdit && (
            <div className={card}>
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Nouvelle activité</h2>
              {sp.activityNotice && (
                <p className="mb-2.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs text-indigo-900">
                  {sp.activityNotice}
                </p>
              )}
              <ActivityLogForm
                action={logActivity.bind(null, id)}
                salon={{ name: salon.name, address: salon.address, contactEmail: salon.contactEmail }}
                defaultDate={parisDay(new Date())}
              />
            </div>
          )}

          {prepBrief && (
            <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-5 shadow-sm space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-violet-950">Fiche préparation SCOUT</h2>
                {salon.prepBriefUpdatedAt && <span className="text-violet-600">{frenchDate(salon.prepBriefUpdatedAt)}</span>}
              </div>
              {prepBrief.recommendedAngle && <p><strong>Angle conseillé :</strong> {prepBrief.recommendedAngle}</p>}
              {prepBrief.salonSummary && <p className="text-slate-700">{prepBrief.salonSummary}</p>}
              {prepBrief.demoReminder && (
                <p className={cn("rounded-lg p-2 font-medium", prepBrief.demoAccountReady ? "bg-emerald-50 text-emerald-800" : "bg-amber-100 text-amber-900")}>
                  {prepBrief.demoReminder}
                </p>
              )}
              {prepBrief.growthTalkingPoint && <p className="text-violet-800 font-medium">{prepBrief.growthTalkingPoint}</p>}
              {prepBrief.discoveryQuestions?.length ? (
                <div>
                  <p className="font-semibold text-slate-800">Questions de découverte</p>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                    {prepBrief.discoveryQuestions.map((q, i) => <li key={i}>{q}</li>)}
                  </ul>
                </div>
              ) : null}
              {prepBrief.probableObjections?.length ? (
                <div>
                  <p className="font-semibold text-slate-800">Objections probables</p>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                    {prepBrief.probableObjections.map((o, i) => <li key={i}>{o}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          )}

          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Historique</h2>
            {visibleActivities.length === 0 ? (
              <p className="text-sm text-slate-400">Aucune activité.</p>
            ) : (
              <ul className="space-y-3">
                {visibleActivities.map((a) => (
                  <li key={a.id} className="border-l-2 border-slate-100 pl-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-slate-700">{ACTIVITY_LABEL[a.type]}</span>
                      <span className="text-xs text-slate-400">{timeAgo(a.createdAt)}</span>
                    </div>
                    {a.scheduledAt && (
                      <p className="mt-0.5 text-xs font-medium text-indigo-700">
                        Planifié le {frenchDate(a.scheduledAt, true)}
                        {a.durationMin ? ` · ${a.durationMin} min` : ""}
                      </p>
                    )}
                    {(a.meetUrl || a.calendarEventUrl) && (
                      <div className="mt-1 flex flex-wrap gap-2 text-xs">
                        {a.meetUrl && (
                          <a href={a.meetUrl} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline">
                            Rejoindre Meet →
                          </a>
                        )}
                        {a.calendarEventUrl && (
                          <a href={a.calendarEventUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-700 hover:underline">
                            Google Agenda →
                          </a>
                        )}
                      </div>
                    )}
                    {a.notes && <p className="mt-0.5 text-sm text-slate-500">{a.notes}</p>}
                    {a.user?.name && <p className="text-xs text-slate-400">{a.user.name}</p>}
                    {canEdit && a.scheduledAt && (
                      <ActivityEditForm
                        action={updateActivity.bind(null, id, a.id)}
                        today={parisDay(new Date())}
                        initial={{
                          date: parisDay(a.scheduledAt),
                          time: parisTimeInput(a.scheduledAt),
                          durationMin: a.durationMin ?? 45,
                          notes: a.notes ?? "",
                        }}
                        linkedToCalendar={Boolean(a.calendarEventId)}
                        canCreateEvent={isCalendarMeetingType(a.type)}
                        offerMeet={a.type === "DEMO"}
                        defaultOpen={sp.editActivity === a.id}
                        anchorId={`activity-${a.id}`}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right: reminders */}
        <div className="space-y-5">
          {canEdit && (
          <div className={card}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Email</h2>
                <p className="text-xs text-slate-500">{mySender ? `Envoyé en votre nom (${mySender.address}), copie dans votre boîte` : "Envoyé depuis support@glaura.fr, réponses vers votre adresse"}</p>
              </div>
              {myAccount?.bookingUrl ? <CopyLinkButton url={myAccount.bookingUrl} label="Copier mon lien de RDV" /> : <a href="/liens" className="text-xs font-medium text-rose-700">Ajouter mon lien de RDV →</a>}
            </div>
            <EmailFollowUpForm
              action={queueFollowUpEmail.bind(null, id)}
              salon={{
                name: salon.name,
                contactName: salon.contactName,
                contactEmail: salon.contactEmail,
                bookingUrl: salon.bookingUrl,
              }}
              templates={emailTemplates}
              onboardingValues={onboardingValues}
              isAdmin={canManage}
            />
            {salon.emailJobs.length > 0 && (
              <ul className="mt-4 space-y-2">
                {salon.emailJobs.map((job) => (
                  <li key={job.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-700">{job.subject}</span>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 font-semibold ring-1", emailStatusStyle[job.status])}>
                        {emailStatusLabel[job.status]}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-slate-400">
                      <span className="truncate">{job.to}</span>
                      <span className="shrink-0">{job.sentAt ? timeAgo(job.sentAt) : timeAgo(job.createdAt)}</span>
                    </div>
                    {job.lastError && <p className="mt-1 text-rose-600">{job.lastError}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          )}

          <div className={card}>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Rappel / Relance</h2>
            {canEdit && (
              <form action={addReminder.bind(null, id)} className="space-y-2">
                <input name="title" className={field} placeholder="Relancer pour la démo…" required />
                <input name="dueAt" type="datetime-local" className={field} required />
                <button className="w-full rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800">Ajouter</button>
              </form>
            )}
            <ul className="mt-4 space-y-2">
              {salon.reminders.map((r) => (
                <li key={r.id} className={cn("flex items-center justify-between rounded-lg p-2 text-sm", (r.done || r.archivedAt) ? "bg-slate-50 text-slate-400 line-through" : "bg-amber-50")}>
                  <div>
                    <div className={cn(!r.done && !r.archivedAt && "font-medium text-slate-700")}>{r.title}</div>
                    <div className="text-xs text-slate-400">{frenchDate(r.dueAt, true)}{r.archivedAt ? " · Archivé" : ""}</div>
                  </div>
                  {canEdit && !r.done && !r.archivedAt && (
                    <form action={completeReminder.bind(null, r.id, id)}>
                      <button className="rounded-md px-2 py-1 text-xs font-medium text-emerald-600 hover:bg-emerald-50">✓</button>
                    </form>
                  )}
                </li>
              ))}
              {salon.reminders.length === 0 && <li className="text-sm text-slate-400">Aucun rappel.</li>}
            </ul>
          </div>
        </div>
      </div>

      {/* V1 / V1.5 Extensions: Pipeline Opportunities, Contacts, Rep IG DMs, Pending AI Suggestions & Pricing/Payment Links */}
      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Opportunities (13-stage deals + upsells) */}
        <div className={card}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Opportunités & Pipeline ({salon.opportunities.length})</h2>
            <Link href="/pipeline" className="text-xs font-medium text-rose-700 hover:underline">Voir tout le pipeline →</Link>
          </div>
          <div className="space-y-3">
            {salon.opportunities.map((opp) => {
              const meta = STAGE_META_MAP[opp.stage];
              return (
                <div key={opp.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{opp.title}</span>
                    <span className={cn("rounded-full px-2 py-0.5 font-semibold", meta.badgeClass)}>{meta.label}</span>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {opp.monthlyAmountEur ? `${opp.monthlyAmountEur} € HT/mois` : "MRR non défini"} · {opp.owner?.name ?? opp.owner?.email ?? "Non attribué"}
                    {opp.ownerLockedAt ? ` · Figé le ${frenchDate(opp.ownerLockedAt)}` : ""}
                  </p>
                  {canEdit && (
                    <form action={moveOpportunityStage} className="mt-2 flex flex-wrap gap-1.5">
                      <input type="hidden" name="opportunityId" value={opp.id} />
                      <input type="hidden" name="returnTo" value={`/salons/${salon.id}`} />
                      <select name="stage" defaultValue={opp.stage} className="h-8 rounded border border-slate-300 bg-white px-2 text-xs">
                        {OPPORTUNITY_STAGES.map((s) => <option key={s.stage} value={s.stage}>{s.label}</option>)}
                      </select>
                      <input name="lossReason" placeholder="Motif si Perdu…" className="h-8 flex-1 rounded border border-slate-300 bg-white px-2 text-xs" />
                      <button className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white">OK</button>
                    </form>
                  )}
                </div>
              );
            })}
            {canEdit && (
              <form action={createOpportunity} className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <input type="hidden" name="salonId" value={salon.id} />
                <input name="title" placeholder="Nouvelle opportunité (ex. Upsell Laura IA)…" required className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs" />
                <input name="monthlyAmountEur" type="number" step="0.01" placeholder="MRR €" className="h-9 w-24 rounded-lg border border-slate-300 px-2.5 text-xs" />
                <button className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700">+ Deal</button>
              </form>
            )}
          </div>
        </div>

        {/* Contacts (with decision-maker flag + contact-linked call transcripts per Nov 27 brief p. 10) */}
        <div className={card}>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Contacts & Décideurs ({salon.contacts.length})</h2>
          <ul className="mb-3 space-y-2 text-xs">
            {salon.contacts.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {c.name} {c.role ? `· ${c.role}` : ""}
                    </p>
                    <p className="text-slate-500">{[c.phone, c.email].filter(Boolean).join(" · ") || "—"}</p>
                  </div>
                  {c.isDecisionMaker && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">Décideur</span>
                  )}
                </div>
                {c.transcripts.length > 0 && (
                  <div className="border-t border-slate-200 pt-1.5 space-y-1">
                    <p className="text-[11px] font-semibold text-slate-600">Transcriptions liées ({c.transcripts.length})</p>
                    {c.transcripts.map((t) => (
                      <div key={t.id} className="rounded bg-white px-2 py-1 text-[11px] text-slate-600">
                        <span className="font-medium text-slate-800">{t.source} · {frenchDate(t.occurredAt, true)}</span>
                        {t.durationSec ? ` (${t.durationSec}s)` : ""}
                        {t.summary ? ` — ${t.summary.slice(0, 120)}` : ""}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
            {salon.contacts.length === 0 && <li className="text-slate-400">Aucun contact enregistré.</li>}
          </ul>
          {canEdit && (
            <form action={addContact} className="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2">
              <input type="hidden" name="salonId" value={salon.id} />
              <input name="name" required placeholder="Nom & prénom" className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs" />
              <input name="role" placeholder="Rôle (Gérante, Manager…)" className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs" />
              <input name="phone" placeholder="Téléphone (Allo)" className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs" />
              <input name="email" type="email" placeholder="Email" className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs" />
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" name="isDecisionMaker" /> Décideur / Gérant(e)
              </label>
              <button className="rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white">Ajouter contact</button>
            </form>
          )}
        </div>

        {/* Transcriptions & Coaching MENTOR (visible in read-only mode too per Nov 27 brief pp. 7 & 12) */}
        <div className={cn(card, "lg:col-span-2")}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Transcriptions & Coaching MENTOR ({salon.transcripts.length})</h2>
            {canEdit && <Link href="/suggestions?tab=transcripts" className="text-xs font-medium text-rose-700 hover:underline">+ Ajouter une transcription →</Link>}
          </div>
          {salon.transcripts.length === 0 ? (
            <p className="text-xs text-slate-400">Aucune transcription d’appel ou de réunion rattachée à ce salon.</p>
          ) : (
            <div className="space-y-3">
              {salon.transcripts.map((t) => (
                <div key={t.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {t.source} · {frenchDate(t.occurredAt, true)}
                      {t.contact ? ` · ${t.contact.name}` : ""}
                      {t.user?.name ? ` (${t.user.name})` : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {t.isDecisionMakerCall && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">Décideur</span>}
                      {t.callEvaluation && (
                        <span className="rounded-full bg-violet-100 px-2 py-0.5 font-bold text-violet-800">
                          MENTOR {t.callEvaluation.overallScore}/100
                        </span>
                      )}
                    </div>
                  </div>
                  {t.summary && <p className="text-slate-700">{t.summary}</p>}
                  {t.rawTranscript && (
                    <details className="text-slate-600">
                      <summary className="cursor-pointer font-medium text-slate-700 hover:text-rose-700">Lire la transcription complète</summary>
                      <p className="mt-1.5 max-h-56 overflow-y-auto whitespace-pre-wrap rounded border border-slate-200 bg-white p-2.5 text-slate-700">{t.rawTranscript}</p>
                    </details>
                  )}
                  {t.callEvaluation && (
                    <div className="rounded border border-violet-200 bg-white p-2 space-y-1">
                      {t.callEvaluation.strengths.length > 0 && <p className="text-emerald-800"><strong>Points forts :</strong> {t.callEvaluation.strengths.join(" · ")}</p>}
                      {t.callEvaluation.improvements.length > 0 && <p className="text-amber-800"><strong>Axes de progrès :</strong> {t.callEvaluation.improvements.join(" · ")}</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rep-scoped Instagram DM Panel */}
        {canEdit && me && canAccessSalonInstagram(me, salon) && (
          <SalonInstagramPanel salonId={salon.id} conversations={salon.instagramConversations} error={sp.igError} />
        )}

        {/* Pricing & Stripe Payment Link Builder */}
        {canEdit && (
        <div className={card}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Tarifs & Lien de paiement Stripe</h2>
            <Link href="/tarifs" className="text-xs font-medium text-rose-700 hover:underline">Grille complète →</Link>
          </div>
          {sp.offerNotice && <p className="mb-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">{sp.offerNotice}</p>}
          <PricingCalculator
            fixedSalon={{ id: salon.id, name: salon.name, providerId: salon.providerId ?? latestJob?.accountUid ?? null }}
            returnTo={`/salons/${salon.id}`}
          />
          {salon.subscriptions.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs">
              {salon.subscriptions.map((sub) => (
                <li key={sub.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <span>
                    <strong>{sub.label}</strong> · {formatEurCents(sub.listMonthlyCents)}/m ({sub.cadence})
                  </span>
                  {sub.checkoutUrl ? <CopyLinkButton url={sub.checkoutUrl} label="Copier lien Stripe" /> : <span className="text-slate-400">Brouillon</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        )}
      </div>

      {salon.suggestions.length > 0 && (
        <div className="mt-5 rounded-xl border border-violet-200 bg-violet-50 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-violet-950">
              {salon.suggestions.length} suggestion(s) IA en attente de validation pour ce salon
            </p>
            <Link href="/suggestions" className="text-xs font-semibold text-violet-800 hover:underline">
              Valider dans Suggestions IA →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value?: React.ReactNode | null }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900">{value ?? "—"}</dd>
    </div>
  );
}

function formatDate(value?: Date | string | null): string | null {
  if (!value) return null;
  return frenchDate(value);
}
