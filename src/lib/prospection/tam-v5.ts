// Growth Playbook TAM v5 (06/12/2026) — shared vocabulary, CSV parser/joiner,
// and idempotent prospect matcher. Pure TypeScript (no Prisma / Node fs).

import type { Metier, ProspectStatus } from "@/generated/prisma/enums";
import { inferMetiersFromName } from "@/lib/gtm/fit-score";
import { normalizeInstagramHandle } from "@/lib/instagram";
import { parseCsv } from "@/lib/prospection/csv-import";
import { normalizeBookingUrl, normalizeName } from "@/lib/prospection/match";
import { zoneForPostalCode } from "@/lib/prospection/zones";

export const TAM_TIERS = ["S", "S_A_SOURCER", "A", "B", "C", "D"] as const;
export type TamTier = (typeof TAM_TIERS)[number];

export const TAM_TIER_LABEL: Record<TamTier, string> = {
  S: "S · Stratégique",
  S_A_SOURCER: "S à sourcer",
  A: "A · Prioritaire",
  B: "B · Assisté",
  C: "C · Produit",
  D: "D · Self-serve",
};

export const TAM_TIER_BADGE_STYLE: Record<TamTier, string> = {
  S: "bg-amber-100 text-amber-900 border border-amber-300",
  S_A_SOURCER: "bg-orange-100 text-orange-900 border border-orange-300",
  A: "bg-emerald-100 text-emerald-900 border border-emerald-200",
  B: "bg-sky-100 text-sky-900 border border-sky-200",
  C: "bg-slate-100 text-slate-800 border border-slate-200",
  D: "bg-zinc-100 text-zinc-700 border border-zinc-200",
};

export function isTamTier(value: unknown): value is TamTier {
  return typeof value === "string" && (TAM_TIERS as readonly string[]).includes(value);
}

export function normalizeTamTier(raw: string | null | undefined): TamTier | null {
  const s = (raw ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (s === "s") return "S";
  if (s === "s a sourcer" || s === "s_a_sourcer") return "S_A_SOURCER";
  if (s === "a") return "A";
  if (s === "b") return "B";
  if (s === "c") return "C";
  if (s === "d") return "D";
  return null;
}

export type TamEstablishmentRow = {
  tamTier: TamTier;
  tamRank: number | null;
  isAccountHead: boolean;
  accountKey: string;
  accountName: string | null;
  tamPriority: number;
  tamMrrEur: number;
  tamTargetOffer: string | null;
  tamFitScore: number;
  activeSites: number;
  practitionerCount: number | null;
  name: string;
  legalEntity: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  zone: string | null;
  metiers: Metier[];
  reviewCount: number;
  rating: number | null;
  planityUrl: string | null;
  treatwellUrl: string | null;
  isDualPlatform: boolean;
  sourceUrl: string;
  instagram: string | null;
  instagramFollowers: number | null;
  phone: string | null;
  email: string | null;
  contactName: string | null;
  notes: string | null;
  siren: string | null;
  siret: string | null;
  revenueEur: number | null;
  revenueYear: number | null;
};

export type TamClosedRow = {
  siren: string | null;
  siret: string | null;
  address: string | null;
  postalCode: string | null;
  motif: string;
  source: string;
};

export type TamV5Dataset = {
  establishments: TamEstablishmentRow[];
  skippedASourcer: number;
  closedRows: TamClosedRow[];
};

export type ExistingProspectLite = {
  id: string;
  name: string;
  postalCode: string | null;
  address: string | null;
  siren: string | null;
  siret: string | null;
  sourceUrl: string;
  planityUrl: string | null;
  treatwellUrl: string | null;
  status: ProspectStatus;
  phone: string | null;
  email: string | null;
  contactName: string | null;
  instagram: string | null;
  instagramFollowers: number | null;
  reviewCount: number;
  notes: string | null;
  metiers: Metier[];
};

export type ExistingProspectIndex = {
  bySiret: Map<string, ExistingProspectLite>;
  byUrl: Map<string, ExistingProspectLite>;
  bySirenAddr: Map<string, ExistingProspectLite>;
  byNamePostal: Map<string, ExistingProspectLite[]>;
};

const STREET_STOP = new Set([
  "rue", "r", "avenue", "av", "ave", "boulevard", "bd", "bld", "blvd",
  "place", "pl", "allee", "all", "chemin", "che", "ch", "route", "rte",
  "impasse", "imp", "passage", "pass", "quai", "square", "sq", "cours",
  "villa", "cite", "galerie", "grande", "gde", "faubourg", "fg", "fbg",
  "du", "de", "des", "la", "le", "les", "l", "d", "et", "au", "aux",
]);

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function normalizeAddressKey(address: string | null | undefined, postalCode?: string | null): string | null {
  if (!address) return null;
  let a = stripAccents(address).replace(/^\s*(\d+)\s*(bis|ter|b|t)?\s*,/, "$1 $2 ");
  const cpMatch = a.match(/\b(75|77|78|91|92|93|94|95)\d{3}\b/);
  const cp = cpMatch?.[0] ?? (postalCode?.trim() || "");
  a = a.split(",")[0];
  if (cpMatch) a = a.split(cpMatch[0])[0];
  const m = a.match(/(\d+)\s*(bis|ter|b|t)?\b\s+(.*)/);
  if (!m || !cp) return null;
  const words = (m[3].match(/[a-z0-9]+/g) ?? []).filter((w) => !STREET_STOP.has(w));
  return words.length ? `${cp}|${m[1]}|${words.join("").slice(0, 14)}` : null;
}

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function toNum(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function toInt(v: string | undefined): number | null {
  const n = toNum(v);
  return n == null ? null : Math.round(n);
}

function cleanStr(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  return s.length > 0 ? s : null;
}

function extractCity(address: string | null, fallback?: string | null): string | null {
  if (fallback?.trim()) return fallback.trim();
  if (!address) return null;
  const m = address.match(/\b\d{5}\s+([^,]+)$/);
  return m ? m[1].trim() : null;
}

function mapMetiers(naf: string | null, name: string): Metier[] {
  const set = new Set<Metier>();
  const n = stripAccents(naf ?? "");
  if (n.includes("coiff")) set.add("COIFFURE");
  if (n.includes("beaute") || n.includes("esthet")) set.add("ESTHETIQUE");
  if (n.includes("corporel") || n.includes("spa")) set.add("SPA");
  for (const m of inferMetiersFromName(name)) {
    if (["COIFFURE", "ESTHETIQUE", "ONGLES", "BARBIER", "SPA", "AUTRE"].includes(m)) {
      set.add(m as Metier);
    }
  }
  return [...set];
}

function rowsToRecords(csvText: string): Record<string, string>[] {
  const { headers, rows } = parseCsv(csvText);
  return rows.map((row) => {
    const rec: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) rec[headers[i]] = row[i] ?? "";
    return rec;
  });
}

function cleanUrl(v: string | undefined): string | null {
  const s = cleanStr(v);
  if (!s) return null;
  return s.startsWith("http") ? s : null;
}

function extractSiretFromFiche(url: string | undefined): string | null {
  const m = (url ?? "").match(/\/etablissement\/(\d{14})/);
  return m ? m[1] : null;
}

export function parseTamV5Dataset(input: {
  scoresCsv: string;
  prospectionCsv?: string;
  salonsSCsv?: string;
  fermesCsv?: string;
}): TamV5Dataset {
  // 1. Index prospection_S_a_D by (tamTier, rang) for cleaned account-level fields
  const prospectionByTierRank = new Map<string, Record<string, string>>();
  if (input.prospectionCsv) {
    for (const rec of rowsToRecords(input.prospectionCsv)) {
      const tier = normalizeTamTier(rec["Niveau"]);
      const rank = toInt(rec["Rang"]);
      if (tier && rank != null) prospectionByTierRank.set(`${tier}:${rank}`, rec);
    }
  }

  // 2. Index salons_comptes_S by siret (and fallback addressKey)
  const salonSBySiret = new Map<string, Record<string, string>>();
  const salonSByAddr = new Map<string, Record<string, string>>();
  if (input.salonsSCsv) {
    for (const rec of rowsToRecords(input.salonsSCsv)) {
      const siret = extractSiretFromFiche(rec["Fiche entreprise"]);
      if (siret) salonSBySiret.set(siret, rec);
      const ak = normalizeAddressKey(rec["Adresse"]);
      if (ak) salonSByAddr.set(ak, rec);
    }
  }

  // 3. First pass over scores_v5: build account-level metadata from tete_compte rows
  const scoreRecords = rowsToRecords(input.scoresCsv);
  const accountMeta = new Map<string, { accountName: string | null; contactName: string | null; email: string | null }>();
  for (const rec of scoreRecords) {
    const tier = normalizeTamTier(rec["niveau_v3"]);
    if (!tier || rec["tete_compte"] !== "True") continue;
    const rank = toInt(rec["rang_niveau"]);
    const key = cleanStr(rec["compte"]) ?? cleanStr(rec["siren"]) ?? "";
    if (!key) continue;
    const pRec = rank != null ? prospectionByTierRank.get(`${tier}:${rank}`) : undefined;
    accountMeta.set(key, {
      accountName: cleanStr(pRec?.["Compte"]) ?? cleanStr(rec["nom"]),
      contactName: cleanStr(pRec?.["Dirigeants"]),
      email: cleanStr(pRec?.["E-mail"]),
    });
  }

  // 4. Parse S..D establishments
  const establishments: TamEstablishmentRow[] = [];
  let skippedASourcer = 0;
  const seenSourceUrls = new Set<string>();

  for (const rec of scoreRecords) {
    const tier = normalizeTamTier(rec["niveau_v3"]);
    if (!tier) {
      skippedASourcer++;
      continue;
    }

    const isAccountHead = rec["tete_compte"] === "True";
    const tamRank = toInt(rec["rang_niveau"]);
    const siren = cleanStr(rec["siren"]);
    const siret = cleanStr(rec["siret"]);
    const address = cleanStr(rec["adresse"]);
    const postalCode = cleanStr(rec["code_postal"]);
    const name = cleanStr(rec["nom"]) ?? cleanStr(rec["raison_sociale"]) ?? "Salon sans nom";
    const accountKey = cleanStr(rec["compte"]) ?? siren ?? `row-${fnv1a(`${name}|${address ?? ""}`)}`;

    const pRec = isAccountHead && tamRank != null ? prospectionByTierRank.get(`${tier}:${tamRank}`) : undefined;
    const sRec = (siret ? salonSBySiret.get(siret) : undefined) ?? (address ? salonSByAddr.get(normalizeAddressKey(address, postalCode) ?? "") : undefined);
    const meta = accountMeta.get(accountKey);

    const planityUrl = cleanUrl(rec["url_planity"]);
    const treatwellUrl = cleanUrl(rec["url_treatwell"]);
    const isDualPlatform = rec["double"]?.trim().toLowerCase() === "oui" || (Boolean(planityUrl) && Boolean(treatwellUrl));

    // Clean Instagram: ignore non_confirme and chaine_globale
    const igStatus = (rec["statut_instagram"] ?? "").trim().toLowerCase();
    const rawIg = cleanStr(rec["instagram"]);
    const instagram = rawIg && igStatus !== "non_confirme" && igStatus !== "chaine_globale"
      ? normalizeInstagramHandle(rawIg)
      : null;
    const instagramFollowers = instagram ? toInt(rec["ig_abonnes"]) : null;

    // Phone priority: manual/cleaned prospection/S-salon phone -> Planity phone
    const phone = cleanStr(sRec?.["Téléphone"]) ?? cleanStr(pRec?.["Téléphone"]) ?? cleanStr(rec["tel_planity"]);
    const email = cleanStr(pRec?.["E-mail"]) ?? (isAccountHead ? meta?.email ?? null : null);
    const contactName = cleanStr(pRec?.["Dirigeants"]) ?? meta?.contactName ?? cleanStr(sRec?.["Dirigeants"]) ?? null;
    const notes = cleanStr(sRec?.["Notes"]) ?? cleanStr(pRec?.["Notes"]);
    const city = extractCity(address, cleanStr(pRec?.["Ville"]) ?? cleanStr(sRec?.["Ville"]));
    const zone = zoneForPostalCode(postalCode)?.slug ?? null;

    const caKEur = toNum(rec["ca_k_eur"]);
    const revenueEur = caKEur != null ? Math.round(caKEur * 1000) : null;
    const revenueYear = toInt(rec["annee_ca"]);

    let sourceUrl = planityUrl ?? treatwellUrl ?? (siret ? `https://annuaire-entreprises.data.gouv.fr/etablissement/${siret}` : `tam-v5://${accountKey}/${fnv1a(`${name}|${address ?? ""}|${postalCode ?? ""}`)}`);
    if (seenSourceUrls.has(sourceUrl)) {
      sourceUrl = `tam-v5://${accountKey}/${siret ?? fnv1a(`${name}|${address ?? ""}|${establishments.length}`)}`;
    }
    seenSourceUrls.add(sourceUrl);

    establishments.push({
      tamTier: tier,
      tamRank,
      isAccountHead,
      accountKey,
      accountName: meta?.accountName ?? cleanStr(pRec?.["Compte"]) ?? name,
      tamPriority: toNum(rec["priorite"]) ?? 0,
      tamMrrEur: toInt(rec["valeur_mrr"]) ?? 0,
      tamTargetOffer: cleanStr(rec["offre_cible"]),
      tamFitScore: toNum(rec["score_fit"]) ?? 0,
      activeSites: toInt(rec["nb_sites_idf"]) ?? 1,
      practitionerCount: toInt(rec["nb_praticiens_planity"]),
      name,
      legalEntity: cleanStr(rec["raison_sociale"]),
      address,
      postalCode,
      city,
      zone,
      metiers: mapMetiers(cleanStr(rec["naf"]), name),
      reviewCount: toInt(rec["avis"]) ?? 0,
      rating: toNum(rec["note_treatwell"]) ?? toNum(pRec?.["Note Treatwell"]),
      planityUrl,
      treatwellUrl,
      isDualPlatform,
      sourceUrl,
      instagram,
      instagramFollowers,
      phone,
      email,
      contactName,
      notes,
      siren,
      siret,
      revenueEur,
      revenueYear,
    });
  }

  // 5. Parse closed establishments
  const closedRows: TamClosedRow[] = [];
  if (input.fermesCsv) {
    for (const rec of rowsToRecords(input.fermesCsv)) {
      const motif = cleanStr(rec["motif"]) ?? "Établissement fermé";
      closedRows.push({
        siren: cleanStr(rec["siren"]),
        siret: cleanStr(rec["siret"]),
        address: cleanStr(rec["adresse"]),
        postalCode: cleanStr(rec["code_postal"]),
        motif,
        source: cleanStr(rec["source"]) ?? "SIRENE",
      });
    }
  }

  return { establishments, skippedASourcer, closedRows };
}

export function buildExistingProspectIndex(rows: ExistingProspectLite[]): ExistingProspectIndex {
  const bySiret = new Map<string, ExistingProspectLite>();
  const byUrl = new Map<string, ExistingProspectLite>();
  const bySirenAddr = new Map<string, ExistingProspectLite>();
  const byNamePostal = new Map<string, ExistingProspectLite[]>();

  for (const row of rows) {
    if (row.siret) bySiret.set(row.siret.trim(), row);
    for (const rawUrl of [row.sourceUrl, row.planityUrl, row.treatwellUrl]) {
      if (!rawUrl) continue;
      byUrl.set(rawUrl.trim(), row);
      const norm = normalizeBookingUrl(rawUrl);
      if (norm) byUrl.set(norm, row);
    }
    if (row.siren) {
      const ak = normalizeAddressKey(row.address, row.postalCode);
      if (ak) bySirenAddr.set(`${row.siren.trim()}|${ak}`, row);
    }
    if (row.postalCode) {
      const np = `${normalizeName(row.name)}|${row.postalCode.trim()}`;
      const list = byNamePostal.get(np) ?? [];
      list.push(row);
      byNamePostal.set(np, list);
    }
  }

  return { bySiret, byUrl, bySirenAddr, byNamePostal };
}

export function matchExistingProspect(
  candidate: {
    siret: string | null;
    siren: string | null;
    name: string;
    postalCode: string | null;
    address: string | null;
    planityUrl: string | null;
    treatwellUrl: string | null;
    sourceUrl: string;
  },
  indexOrRows: ExistingProspectIndex | ExistingProspectLite[],
): ExistingProspectLite | null {
  const index = Array.isArray(indexOrRows) ? buildExistingProspectIndex(indexOrRows) : indexOrRows;

  if (candidate.siret) {
    const m = index.bySiret.get(candidate.siret.trim());
    if (m) return m;
  }

  for (const rawUrl of [candidate.planityUrl, candidate.treatwellUrl, candidate.sourceUrl]) {
    if (!rawUrl) continue;
    const direct = index.byUrl.get(rawUrl.trim());
    if (direct) return direct;
    const norm = normalizeBookingUrl(rawUrl);
    if (norm) {
      const normMatch = index.byUrl.get(norm);
      if (normMatch) return normMatch;
    }
  }

  if (candidate.siren) {
    const ak = normalizeAddressKey(candidate.address, candidate.postalCode);
    if (ak) {
      const m = index.bySirenAddr.get(`${candidate.siren.trim()}|${ak}`);
      if (m) return m;
    }
  }

  if (candidate.postalCode) {
    const np = `${normalizeName(candidate.name)}|${candidate.postalCode.trim()}`;
    const cands = index.byNamePostal.get(np) ?? [];
    if (cands.length === 1) return cands[0];
  }

  return null;
}

export function buildClosedUpdate(
  existing: { status: ProspectStatus; notes: string | null },
  closed: { motif: string; source: string },
): { closedInSirene: true; status?: ProspectStatus; notes?: string } {
  const tag = `[Fermé ${closed.source}] ${closed.motif}`;
  if (existing.status === "NOUVEAU") {
    const notes = existing.notes?.includes(tag)
      ? existing.notes
      : existing.notes
        ? `${tag}\n${existing.notes}`
        : tag;
    return { closedInSirene: true, status: "ECARTE", notes };
  }
  return { closedInSirene: true };
}

export type ZoneClientRow = {
  name: string;
  postalCode: string;
  city: string | null;
  address: string | null;
  metiers: Metier[];
  phone: string | null;
  email: string | null;
  contactName: string | null;
  instagram: string | null;
  website: string | null;
  planityUrl: string | null;
  treatwellUrl: string | null;
  reviewCount: number;
  rating: number | null;
  zonesTags: string | null;
  notes: string | null;
  zone: string | null;
  sourceUrl: string;
};

export function parseZoneClientCsv(csvText: string): ZoneClientRow[] {
  const out: ZoneClientRow[] = [];
  for (const rec of rowsToRecords(csvText)) {
    const name = cleanStr(rec["salon"]);
    const postalCode = cleanStr(rec["cp"]);
    if (!name || !postalCode) continue;
    const phone = cleanStr(rec["mobile"]) ?? cleanStr(rec["telephone"]);
    const email = cleanStr(rec["email"]);
    const instagram = cleanStr(rec["instagram"]) ? normalizeInstagramHandle(rec["instagram"]) : null;
    const resa = cleanStr(rec["resa"]);
    const planityUrl = resa && resa.includes("planity.com") ? resa : null;
    const treatwellUrl = resa && resa.includes("treatwell.fr") ? resa : null;
    const website = cleanStr(rec["site"]) ?? (resa && !planityUrl && !treatwellUrl && resa.startsWith("http") ? resa : null);
    const zonesTags = cleanStr(rec["zones_tags"]);
    const rawNotes = cleanStr(rec["notes"]);
    const notes = [zonesTags ? `[Zone: ${zonesTags}]` : null, rawNotes].filter(Boolean).join(" ") || null;
    const address = cleanStr(rec["adresse"]);
    const sourceUrl =
      planityUrl ??
      treatwellUrl ??
      `zone-client://${postalCode}/${fnv1a(`${normalizeName(name)}|${address ?? ""}`)}`;
    out.push({
      name,
      postalCode,
      city: cleanStr(rec["ville"]),
      address,
      metiers: mapMetiers(`${rec["pole"] ?? ""} ${rec["metiers"] ?? ""}`, name),
      phone,
      email,
      contactName: cleanStr(rec["gerant"]),
      instagram,
      website,
      planityUrl,
      treatwellUrl,
      reviewCount: toInt(rec["avis"]) ?? 0,
      rating: toNum(rec["note"]),
      zonesTags,
      notes,
      zone: zoneForPostalCode(postalCode)?.slug ?? null,
      sourceUrl,
    });
  }
  return out;
}

export function mergeZoneClientIntoTam(
  establishments: TamEstablishmentRow[],
  zoneRows: ZoneClientRow[],
): { enrichedCount: number; extraRows: ZoneClientRow[] } {
  const byNameCp = new Map<string, TamEstablishmentRow[]>();
  const byAddr = new Map<string, TamEstablishmentRow[]>();
  for (const e of establishments) {
    if (e.postalCode) {
      const k = `${normalizeName(e.name)}|${e.postalCode}`;
      const list = byNameCp.get(k) ?? [];
      list.push(e);
      byNameCp.set(k, list);
    }
    const ak = normalizeAddressKey(e.address, e.postalCode);
    if (ak) {
      const list = byAddr.get(ak) ?? [];
      list.push(e);
      byAddr.set(ak, list);
    }
  }

  let enrichedCount = 0;
  const extraRows: ZoneClientRow[] = [];
  for (const z of zoneRows) {
    const k = `${normalizeName(z.name)}|${z.postalCode}`;
    const ak = normalizeAddressKey(z.address, z.postalCode);
    const matches = byNameCp.get(k) ?? (ak ? byAddr.get(ak) : undefined);
    if (matches && matches.length > 0) {
      enrichedCount++;
      for (const m of matches) {
        if (!m.phone && z.phone) m.phone = z.phone;
        if (!m.email && z.email) m.email = z.email;
        if (!m.contactName && z.contactName) m.contactName = z.contactName;
        if (!m.instagram && z.instagram) m.instagram = z.instagram;
        if (!m.planityUrl && z.planityUrl) m.planityUrl = z.planityUrl;
        if (!m.treatwellUrl && z.treatwellUrl) m.treatwellUrl = z.treatwellUrl;
        if (z.notes) {
          m.notes = m.notes ? (m.notes.includes(z.notes) ? m.notes : `${m.notes}\n${z.notes}`) : z.notes;
        }
      }
      continue;
    }
    // Keep additional Zone Client salons that have at least one actionable contact or digital link
    if (z.phone || z.email || z.instagram || z.planityUrl || z.treatwellUrl || z.website) {
      extraRows.push(z);
    }
  }
  return { enrichedCount, extraRows };
}

export type TamV5ScoreInput = {
  hasPlanity: boolean;
  hasTreatwell: boolean;
  hasFresha?: boolean;
  hasOtherBooking?: boolean;
  staffCount?: number | null;
  reviewCount?: number | null;
  instagramHandle?: string | null;
  instagramFollowers?: number | null;
  igConfirmed?: boolean;
  activeSites?: number | null;
};

export type TamV5ScoreResult = {
  tamTier: TamTier;
  tamFitScore: number;
  tamPriority: number;
  tamMrrEur: number;
  tamTargetOffer: string;
};

// Exact 2026-12-07 IDF quartile priority cutoffs from glaura_salons_IDF_scores_v5_2026-12-07.csv
const QUARTILE_A_MIN = 64.8;
const QUARTILE_B_MIN = 51.4;
const QUARTILE_C_MIN = 27.3;

export function computeTamV5Score(input: TamV5ScoreInput): TamV5ScoreResult {
  const sites = Math.max(1, input.activeSites ?? 1);
  const staff = input.staffCount ?? null;
  const reviews = input.reviewCount ?? 0;
  const isTeam3Plus = staff != null && staff >= 3;
  const isTeam2Plus = staff != null && staff >= 2;
  const price = isTeam2Plus ? 79 : 39;
  const tamMrrEur = Math.round(sites * price);
  const tamTargetOffer = isTeam2Plus ? "Salon équipe (79 €)" : "Studio solo (39 €)";

  // 1. Booking / Sync (max 30)
  let ptsRes = 0;
  if (input.hasPlanity && input.hasTreatwell) ptsRes = 30;
  else if (input.hasPlanity || input.hasTreatwell) ptsRes = input.hasFresha ? 24 : 22;
  else if (input.hasFresha || input.hasOtherBooking) ptsRes = 10;

  // 2. Team >= 2 (max 25)
  let ptsEq = 0;
  if (isTeam3Plus) ptsEq = 25;
  else if (isTeam2Plus) ptsEq = 20;
  else if (staff == null && reviews >= 150) ptsEq = 10;

  // 3. Reviews (max 25)
  let ptsAv = 0;
  if (reviews >= 400) ptsAv = 25;
  else if (reviews >= 150) ptsAv = 18;
  else if (reviews >= 50) ptsAv = 10;
  else if (reviews > 0) ptsAv = 4;

  // 4. Active Instagram (max 20)
  const hasIg = Boolean((input.instagramHandle ?? "").trim());
  const igConfirmed = hasIg && (input.igConfirmed ?? true);
  const fIg = input.instagramFollowers ?? null;
  let ptsIg = 0;
  if (igConfirmed) {
    let p = 10;
    if (fIg != null) {
      p += fIg >= 4875 ? 6 : fIg >= 1442 ? 5 : fIg >= 507 ? 3 : 1;
    }
    ptsIg = Math.max(0, Math.min(20, p));
  }

  const tamFitScore = Math.max(0, Math.min(100, ptsRes + ptsEq + ptsAv + ptsIg));
  let bonus = 1.0;
  if (igConfirmed && fIg != null) {
    if (fIg >= 5000) bonus += 0.25;
    else if (fIg >= 2000) bonus += 0.15;
    else if (fIg >= 500) bonus += 0.05;
  }
  if (input.hasPlanity && input.hasTreatwell) bonus += 0.10;
  const tamPriority = Math.round(tamMrrEur * (tamFitScore / 100) * bonus * 10) / 10;

  const hasData = reviews > 0 || input.hasPlanity || input.hasTreatwell || Boolean(input.hasFresha) || Boolean(input.hasOtherBooking);
  const mrrOk = tamMrrEur >= 200;
  const vitrineOk =
    isTeam2Plus &&
    tamFitScore >= 75 &&
    ((igConfirmed && (fIg ?? 0) >= 5000) || (reviews >= 1000 && input.hasPlanity && input.hasTreatwell));

  let tamTier: TamTier;
  if (mrrOk && !hasData) tamTier = "S_A_SOURCER";
  else if ((mrrOk && tamFitScore >= 50) || vitrineOk) tamTier = "S";
  else if (tamPriority >= QUARTILE_A_MIN) tamTier = "A";
  else if (tamPriority >= QUARTILE_B_MIN) tamTier = "B";
  else if (tamPriority >= QUARTILE_C_MIN) tamTier = "C";
  else tamTier = "D";

  return { tamTier, tamFitScore, tamPriority, tamMrrEur, tamTargetOffer };
}
