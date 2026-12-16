import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { checkUserAiBudget, runCachedHaikuText } from "@/lib/agents/llm";
import { computeObjectionStats, KNOWN_OBJECTIONS, MENTOR_RUBRIC_STEPS } from "@/lib/agents/mentor";
import { searchDocs } from "@/lib/playbook-search/core";
import { loadSalesPlaybookDocs, salesPlaybookPromptContext } from "@/lib/sales-playbook/extract";
import { SALES_ANGLES } from "@/lib/gtm/scoring";
import { productPlaybookPromptContext } from "@/lib/product-playbook/prompt";
import { PRODUCT_MODULES } from "@/lib/product-playbook/content";
import { formatSearchFallback, searchProductPlaybook } from "@/lib/product-playbook/search";
import { GLAURA_PLANS, LAURA_OPTIONS, SYNC_OPTION_CENTS, formatEurCents } from "@/lib/pricing/catalog";
import { marketingAllowancePromptContext } from "@/lib/pricing/marketing";

const ANSWER_RULES = `Règles de réponse (obligatoires) :
- Commence par la réponse directe à la question posée : oui / non / le chiffre, en une ou deux phrases.
- N'écris que des faits présents dans le référentiel. Si un point n'y figure pas, dis-le en une phrase (« Pas dans le référentiel : vérifie avec l'équipe ») et n'invente rien sur ce point, même dans la phrase à dire.
- Ne te contredis pas : la phrase à dire reprend exactement les faits de ta réponse.
- Tu tutoies le commercial, mais la phrase « À dire » vouvoie toujours la gérante.
- 120 mots maximum. Pas de titres en majuscules, pas de gras, pas de section vide ou « non pertinente ».`;

const askSchema = z.object({
  question: z.string().trim().min(4).max(600),
  scope: z.enum(["commercial", "produit"]).default("commercial"),
});

function buildCommercialPrompt(): string {
  return `Tu es MENTOR, l'assistant Playbook commercial intégré au CRM Glaura.
Tu réponds de façon directe, actionnable et concise (en français, en tutoyant le commercial) aux questions terrain.
Base-toi UNIQUEMENT sur le référentiel Glaura ci-dessous et les statistiques réelles d'objections fournies :

1) Les 6 angles de vente Glaura :
${SALES_ANGLES.map((a, i) => `${i + 1}. ${a}`).join("\n")}

2) Les 8 étapes d'un rendez-vous réussi :
${MENTOR_RUBRIC_STEPS.map((s) => `${s.step}. ${s.label}`).join("\n")}

3) Les objections connues et réponses de référence :
${KNOWN_OBJECTIONS.map((o) => `- ${o.label} → ${o.referenceResponse}`).join("\n")}

4) Grille tarifaire V3 HT/mois :
${GLAURA_PLANS.map((p) => `- ${p.name} : ${formatEurCents(p.monthlyHtCents)}/mois (${p.targetSegment})${p.freeWebsiteOnAnnual ? " — site personnalisé 500 € offert en annuel" : ""}`).join("\n")}
- Options Laura IA : ${LAURA_OPTIONS.filter((o) => o.monthlyHtCents > 0).map((o) => `${o.label} (${formatEurCents(o.monthlyHtCents)})`).join(", ")}
- Synchronisation Planity / Treatwell : ${formatEurCents(SYNC_OPTION_CENTS)}/mois
- Annuel : ×10 en 1 fois (2 mois offerts), ×11 en 3 fois (1 mois offert).
- Commission Glaura : 0 % sur la clientèle du salon, 10 % une seule fois sur une nouvelle cliente apportée par l'app Glaura.

5) Référentiel produit (ne présente jamais comme disponible une fonctionnalité marquée NE PAS VENDRE ou bêta) :
${productPlaybookPromptContext()}

${marketingAllowancePromptContext()}

6) Playbook commercial publié (scripts, objections, checklists) — reprends ses formulations quand elles répondent à la question :
${salesPlaybookPromptContext()}

${ANSWER_RULES}

Format :
Réponse : la réponse directe (oui / non / chiffres).
À dire : une phrase prête à dire à la gérante.
Attention : un seul point, seulement s'il est utile.
Les statistiques CRM d'objections fournies avec la question ne se citent que si elles portent exactement sur le même sujet ; sinon n'en parle pas.`;
}

let commercialPrompt: string | null = null;
function commercialSystemPrompt(): string {
  if (!commercialPrompt) commercialPrompt = buildCommercialPrompt();
  return commercialPrompt;
}

function salesFallback(question: string): string {
  const hits = searchDocs(question, loadSalesPlaybookDocs());
  if (hits.length > 0) return formatSearchFallback(hits);
  const q = question.toLowerCase();
  const matched = KNOWN_OBJECTIONS.find(
    (o) =>
      (q.includes("planity") && o.category.includes("PLANITY")) ||
      (q.includes("commission") && o.category === "COMMISSION") ||
      (q.includes("ia") && o.category === "RETICENCE_IA") ||
      (q.includes("client") && o.category === "PAS_BESOIN_NOUVEAUX_CLIENTS"),
  );
  return matched
    ? `Réponse de référence (${matched.label}) :\n${matched.referenceResponse}`
    : "Utilise le déroulé Glaura : valide d’abord le besoin prioritaire, montre la solution sur le compte démo préparé, puis relie le prix au besoin.";
}

const PRODUCT_SYSTEM_PROMPT = `Tu es MENTOR, l'assistant Playbook produit du CRM Glaura.
Un commercial te pose une question sur le produit Glaura. Réponds en français, en le tutoyant, de façon courte et factuelle.
Base-toi UNIQUEMENT sur le référentiel produit ci-dessous. Si l'information n'y est pas, dis-le et conseille de demander à l'équipe : n'invente jamais une fonctionnalité, un prix ou un délai.
Une fonctionnalité marquée « bêta » est en pilote : elle ne se vend qu'après accord de l'équipe. « NE PAS VENDRE » = jamais la présenter comme disponible.

${productPlaybookPromptContext()}

${marketingAllowancePromptContext()}

Offres HT/mois : ${GLAURA_PLANS.map((p) => `${p.name} ${formatEurCents(p.monthlyHtCents)}`).join(" · ")} · Laura IA dès ${formatEurCents(Math.min(...LAURA_OPTIONS.filter((o) => o.monthlyHtCents > 0).map((o) => o.monthlyHtCents)))} · Synchro ${formatEurCents(SYNC_OPTION_CENTS)}.

${ANSWER_RULES}

Format :
Réponse : oui / non / en pilote / les chiffres, en une ou deux phrases.
Offre : quelle offre ou option l'inclut.
À montrer : où le montrer dans l'app (si disponible).
À dire : une phrase prête à dire à la gérante.
Attention : ce qu'il ne faut pas promettre (seulement si pertinent).`;

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Requête JSON invalide." }, { status: 400 });
  }

  const parsed = askSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Pose une question d’au moins 4 caractères." }, { status: 400 });
  }

  const recentObjections = await prisma.objectionRecord.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { category: true, responseGiven: true, succeeded: true },
  });
  const stats = computeObjectionStats(recentObjections).slice(0, 6);

  // Fallback offline response if ANTHROPIC_API_KEY is missing or monthly cap reached
  const budget = await checkUserAiBudget(session.user.id);
  if (!budget.allowed) {
    return NextResponse.json({ error: budget.reason ?? "Plafond IA mensuel atteint." }, { status: 429 });
  }

  const { question, scope } = parsed.data;

  if (scope === "produit") {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      return NextResponse.json({ answer: formatSearchFallback(searchProductPlaybook(question, PRODUCT_MODULES)), source: "playbook_static" });
    }
    try {
      const { text, usage } = await runCachedHaikuText({ systemPrompt: PRODUCT_SYSTEM_PROMPT, userContent: question, maxTokens: 600 });
      return NextResponse.json({ answer: text, usage, source: "mentor_haiku" });
    } catch (err) {
      console.error("[MENTOR Playbook produit] error:", err);
      return NextResponse.json({ answer: formatSearchFallback(searchProductPlaybook(question, PRODUCT_MODULES)), source: "playbook_static" });
    }
  }

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    return NextResponse.json({ answer: salesFallback(question), source: "playbook_static" });
  }

  try {
    const { text, usage } = await runCachedHaikuText({
      systemPrompt: commercialSystemPrompt(),
      userContent: JSON.stringify({
        question: parsed.data.question,
        liveCrmObjectionStats: stats,
      }),
      maxTokens: 600,
    });
    return NextResponse.json({ answer: text, usage, source: "mentor_haiku" });
  } catch (err) {
    console.error("[MENTOR Playbook Q&A] error:", err);
    return NextResponse.json({ answer: salesFallback(question), source: "playbook_static" });
  }
}
