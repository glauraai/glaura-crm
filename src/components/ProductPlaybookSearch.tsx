"use client";

import { useMemo, useState } from "react";
import { PRODUCT_MODULES } from "@/lib/product-playbook/content";
import { searchProductPlaybook } from "@/lib/product-playbook/search";
import type { FeatureStatus } from "@/lib/product-playbook/types";

const QUICK_QUESTIONS = [
  "Est-ce que Shopify est disponible pour un salon ?",
  "Le marketing est inclus dans l'offre Indépendante ?",
  "Comment le salon connecte son WhatsApp ?",
  "La caisse est certifiée NF525 ?",
];

const STATUS_BADGE: Record<FeatureStatus, { label: string; className: string }> = {
  LIVE: { label: "Disponible", className: "bg-emerald-50 text-emerald-700" },
  BETA: { label: "Pilote", className: "bg-amber-50 text-amber-800" },
  SOON: { label: "Ne pas vendre", className: "bg-slate-100 text-slate-600" },
};

export function ProductPlaybookSearch() {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<{ question: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const hits = useMemo(() => searchProductPlaybook(query, PRODUCT_MODULES, 5), [query]);

  async function ask(raw: string) {
    const question = raw.trim();
    if (question.length < 4 || loading) return;
    setQuery(question);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/playbook/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, scope: "produit" }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        setError(data.error ?? "MENTOR n'a pas pu répondre.");
      } else {
        setAnswer({ question, text: data.answer });
      }
    } catch {
      setError("Erreur réseau, réessaie.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Recherche dans le playbook produit" className="rounded-2xl border border-violet-200 bg-white p-4 shadow-xs md:p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(query);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="product-search" className="sr-only">Pose ta question produit</label>
        <input
          id="product-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pose ta question : « Shopify c'est dispo ? », « Laura répond sur WhatsApp ? »…"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
        />
        <button
          type="submit"
          disabled={loading || query.trim().length < 4}
          className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
        >
          {loading ? "MENTOR réfléchit…" : "✦ Demander à MENTOR"}
        </button>
      </form>

      {!query.trim() && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((q) => (
            <button key={q} type="button" onClick={() => void ask(q)} className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:border-violet-300 hover:text-violet-800">
              {q}
            </button>
          ))}
        </div>
      )}

      {hits.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {hits.map((h) => (
            <li key={h.key}>
              <a href={`#${h.moduleId}`} className="block px-3 py-2 hover:bg-slate-50">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-slate-900">{h.title}</span>
                  {h.status && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[h.status].className}`}>{STATUS_BADGE[h.status].label}</span>}
                  <span className="text-xs text-slate-400">{h.moduleTitle}</span>
                </span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{h.snippet}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {answer && (
        <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">MENTOR · {answer.question}</p>
          <div className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{answer.text.replace(/\*\*/g, "")}</div>
          <p className="mt-2 text-[11px] text-slate-400">Réponse générée à partir du playbook produit. En cas de doute, vérifie avec l’équipe avant de promettre.</p>
        </div>
      )}
    </section>
  );
}
