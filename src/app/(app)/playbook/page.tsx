import { requireMember } from "@/lib/access";
import { PlaybookSearch } from "@/components/PlaybookSearch";
import { loadSalesPlaybookDocs } from "@/lib/sales-playbook/extract";
import { PlaybookTabs } from "@/components/PlaybookTabs";

const QUICK_QUESTIONS = [
  "Que répondre à une gérante qui a déjà Planity ?",
  "Elle me dit « je vais réfléchir », je fais quoi ?",
  "Comment présenter Laura à une gérante réticente à l’IA ?",
  "Quel script pour proposer l’activation ?",
];

export default async function PlaybookPage() {
  await requireMember();
  const docs = loadSalesPlaybookDocs();
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-8">
        <h1 className="text-lg font-semibold text-slate-950">Playbook commercial & Assistant MENTOR</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PlaybookTabs active="commercial" />
          <a href="/playbook-files/index.html" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Ouvrir en plein écran ↗
          </a>
        </div>
      </div>
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-4 md:px-8">
        <div className="mx-auto max-w-5xl">
          <PlaybookSearch
            scope="commercial"
            docs={docs}
            quickQuestions={QUICK_QUESTIONS}
            placeholder="Pose ta question : « Elle a déjà Treatwell », « Script d’appel Instagram »…"
          />
        </div>
      </div>
      <iframe src="/playbook-files/index.html" title="Playbook commercial" className="min-h-[75vh] w-full flex-1 border-0" />
    </div>
  );
}
