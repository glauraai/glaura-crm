"use client";

import { useMemo, useState } from "react";
import { searchDocs, type SearchDoc, type SearchStatus } from "@/lib/playbook-search/core";
import { CopyTextButton } from "@/components/CopyTextButton";

export type PlaybookScope = "commercial" | "produit";

const STATUS_BADGE: Record<SearchStatus, { label: string; className: string }> = {
  LIVE: { label: "Disponible", className: "bg-emerald-50 text-emerald-700" },
  BETA: { label: "Pilote", className: "bg-amber-50 text-amber-800" },
  SOON: { label: "Ne pas vendre", className: "bg-slate-100 text-slate-600" },
};

type Props = {
  scope: PlaybookScope;
  docs: readonly SearchDoc[];
  quickQuestions: readonly string[];
  placeholder: string;
};

export function PlaybookSearch({ scope, docs, quickQuestions, placeholder }: Props) {
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ question: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [showHits, setShowHits] = useState(false);

  const hits = useMemo(() => searchDocs(query, docs, 5), [query, docs]);
  // Once MENTOR has answered this exact question, the keyword hits are secondary: fold them away.
  const answered = answer !== null && answer.question === query.trim();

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
        body: JSON.stringify({ question, scope }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        setError(data.error ?? "MENTOR n'a pas pu répondre.");
      } else {
        setAnswer({ question, text: data.answer });
        setShowHits(false);
      }
    } catch {
      setError("Erreur réseau, réessaie.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Recherche dans le playbook" className="rounded-2xl border border-violet-200 bg-white p-4 shadow-xs md:p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(query);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor={`playbook-search-${scope}`} className="sr-only">Pose ta question</label>
        <input
          id={`playbook-search-${scope}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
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
          {quickQuestions.map((q) => (
            <button key={q} type="button" onClick={() => void ask(q)} className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:border-violet-300 hover:text-violet-800">
              {q}
            </button>
          ))}
        </div>
      )}

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {answer && (
        <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
          <p className="text-xs font-semibold text-violet-700">✦ Réponse de MENTOR</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{answer.question}</p>
          <div className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{answer.text.replace(/\*\*/g, "")}</div>
          <p className="mt-2 text-[11px] text-slate-400">Réponse générée à partir du playbook. En cas de doute, vérifie avec l’équipe avant de promettre.</p>
        </div>
      )}

      {answered && hits.length > 0 && (
        <button type="button" onClick={() => setShowHits((v) => !v)} className="mt-3 text-xs font-medium text-violet-700 hover:underline">
          {showHits ? "Masquer les passages du playbook" : `Voir les passages du playbook liés (${hits.length})`}
        </button>
      )}

      {hits.length > 0 && (!answered || showHits) && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {hits.map((h) => {
            const open = openKey === h.key;
            const header = (
              <span className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">{h.kind}</span>
                <span className="text-sm font-medium text-slate-900">{h.title}</span>
                {h.status && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[h.status].className}`}>{STATUS_BADGE[h.status].label}</span>}
                <span className="text-xs text-slate-400">{h.section}</span>
              </span>
            );
            return (
              <li key={h.key}>
                {h.href ? (
                  <a href={h.href} className="block px-3 py-2 hover:bg-slate-50">
                    {header}
                    <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{h.body}</span>
                  </a>
                ) : (
                  <div className="px-3 py-2">
                    <button type="button" aria-expanded={open} onClick={() => setOpenKey(open ? null : h.key)} className="block w-full text-left">
                      {header}
                      {!open && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{h.body}</span>}
                    </button>
                    {open && (
                      <div className="mt-2 space-y-2">
                        <p className="whitespace-pre-wrap text-sm text-slate-800">{h.body}</p>
                        <CopyTextButton text={h.body} />
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

    </section>
  );
}
