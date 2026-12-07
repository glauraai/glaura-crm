// Categorize Instagram DM conversations into warm-lead buckets, filter out
// salon auto-responders, and extract phone/email dropped in DMs.

export type WarmLeadCategory =
  | "DEJA_CLIENT"
  | "OUTBOUND_NO_REPLY"
  | "FROID_REFUS"
  | "AUTO_REPLY"
  | "CHAUD_INTERET_FORT"
  | "TIEDE_INFO_PRIX"
  | "PRO_INTERACTION_COURTE"
  | "AUTRE_OU_PARTICULIER";

export type WarmLeadClassification = {
  category: WarmLeadCategory;
  suggestedQualification: "CHAUD" | "TIEDE" | "FROID" | null;
  extractedPhone: string | null;
  extractedEmail: string | null;
};

const PHONE_RE = /(?<!\d)(?:\+33\s?|0033\s?|0)[1-9](?:[\s.-]?\d{2}){4}(?!\d)/;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

const AUTO_REPLY_RE =
  /r[eé]ponse automatique|pour toute[s]? (?:prise de rdv|demande[s]? de rdv)|veuillez consulter notre page|merci d[’']avoir contact[eé] l[’'][eé]quipe|nous avons bien re[cç]u votre message|ceci est un message automatique|nous ne prenons pas de rdv par (?:dm|message)/i;

const HOT_RE =
  /\b(d[eé]mo|appel(?:er|ez)?|rappel(?:er|ez)?|rdv|rendez[- ]?vous|cr[eé]neau|essai|tester|test|int[eé]ress[eé]e?|partante?|dispo|disponible|whatsapp|num[eé]ro|visio|travailler avec vous|parfait.*(?:demain|\d{1,2}h))\b/i;

const PRICE_INFO_RE =
  /\b(tarif|prix|combien|payant|abonnement|commission|co[uû]t|infos?|information|comment [cç]a marche|fonctionne|planity|treatwell|laura)\b/i;

const NO_RE =
  /\b(pas int[eé]ress[eé]e?|non merci|stop|d[eé]sinscri|ne me contact|pas besoin|d[eé]j[aà] un logiciel|satisfait)\b/i;

const PRO_HANDLE_RE =
  /(salon|coiff|hair|nail|ongl|beaute|beauty|institut|spa|barber|brow|lash|cil|sourcil|studio|atelier|maison|estheti|laser|skin|headspa)/i;

function formatFrenchPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0033")) digits = "0" + digits.slice(4);
  else if (digits.startsWith("33") && digits.length === 11) digits = "0" + digits.slice(2);
  if (digits.length !== 10 || !digits.startsWith("0")) return null;
  return digits.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
}

export function extractContactFromMessages(texts: readonly string[]): {
  phone: string | null;
  email: string | null;
} {
  let phone: string | null = null;
  let email: string | null = null;
  for (const t of texts) {
    if (!t || AUTO_REPLY_RE.test(t)) continue;
    if (!phone) {
      const m = t.match(PHONE_RE);
      if (m) phone = formatFrenchPhone(m[0]);
    }
    if (!email) {
      const m = t.match(EMAIL_RE);
      if (m && !/\.(png|jpg|jpeg|webp)$/i.test(m[0])) {
        email = m[0].toLowerCase();
      }
    }
    if (phone && email) break;
  }
  return { phone, email };
}

export function isAutoReplyOnly(inboundTexts: readonly string[]): boolean {
  const meaningful = inboundTexts.map((t) => t.trim()).filter(Boolean);
  if (meaningful.length === 0) return false;
  return meaningful.every((t) => AUTO_REPLY_RE.test(t));
}

export function categorizeIgConversation(input: {
  username: string | null;
  inboundTexts: readonly string[];
  existingQualification: string | null;
  matchedSalonStatus: string | null;
  hasProSignal: boolean;
}): WarmLeadClassification {
  if (input.matchedSalonStatus === "SIGNE") {
    return { category: "DEJA_CLIENT", suggestedQualification: null, extractedPhone: null, extractedEmail: null };
  }
  if (input.inboundTexts.length === 0) {
    return { category: "OUTBOUND_NO_REPLY", suggestedQualification: null, extractedPhone: null, extractedEmail: null };
  }
  if (isAutoReplyOnly(input.inboundTexts)) {
    return { category: "AUTO_REPLY", suggestedQualification: null, extractedPhone: null, extractedEmail: null };
  }

  const humanTexts = input.inboundTexts.filter((t) => t.trim() && !AUTO_REPLY_RE.test(t));
  const joined = humanTexts.join(" || ");
  const { phone, email } = extractContactFromMessages(humanTexts);

  if (input.existingQualification === "FROID" || NO_RE.test(joined)) {
    return { category: "FROID_REFUS", suggestedQualification: "FROID", extractedPhone: phone, extractedEmail: email };
  }
  if (phone || email || HOT_RE.test(joined)) {
    return { category: "CHAUD_INTERET_FORT", suggestedQualification: "CHAUD", extractedPhone: phone, extractedEmail: email };
  }
  if (PRICE_INFO_RE.test(joined) || input.existingQualification === "TIEDE") {
    return { category: "TIEDE_INFO_PRIX", suggestedQualification: "TIEDE", extractedPhone: phone, extractedEmail: email };
  }
  if (input.hasProSignal || (input.username && PRO_HANDLE_RE.test(input.username))) {
    return { category: "PRO_INTERACTION_COURTE", suggestedQualification: null, extractedPhone: phone, extractedEmail: email };
  }
  return { category: "AUTRE_OU_PARTICULIER", suggestedQualification: null, extractedPhone: phone, extractedEmail: email };
}
