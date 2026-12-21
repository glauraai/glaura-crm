import { requireMember } from "@/lib/access";
import { PlaybookSearch } from "@/components/PlaybookSearch";
import { loadSalesPlaybookDocs, loadSalesPlaybookPage } from "@/lib/sales-playbook/extract";
import { PlaybookTabs } from "@/components/PlaybookTabs";
import "./playbook.css";

const QUICK_QUESTIONS = [
  "Que répondre à une gérante qui a déjà Planity ?",
  "Elle me dit « je dois réfléchir », je fais quoi ?",
  "Comment annoncer le prix de la formule Salon équipe ?",
  "Comment traiter un barrage au téléphone ?",
];

export default async function PlaybookPage() {
  await requireMember();
  const docs = loadSalesPlaybookDocs();
  const page = loadSalesPlaybookPage();
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-8">
        <h1 className="text-lg font-semibold text-slate-950">Playbook commercial & Assistant MENTOR</h1>
        <PlaybookTabs active="commercial" />
      </div>
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-4 md:px-8">
        <div className="mx-auto max-w-5xl">
          <PlaybookSearch
            scope="commercial"
            docs={docs}
            quickQuestions={QUICK_QUESTIONS}
            placeholder="Pose ta question : « Elle a déjà Treatwell », « C'est trop cher »…"
          />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-6xl gap-8 px-4 py-6 md:px-8">
        <nav aria-label="Sommaire du playbook" className="sticky top-4 hidden max-h-[calc(100vh-2rem)] w-64 shrink-0 overflow-y-auto text-sm lg:block">
          <p className="mb-2 font-semibold text-slate-950">Sommaire</p>
          <ul className="space-y-1">
            {page.toc.map((e) => (
              <li key={e.id} className={e.depth === 3 ? "pl-3" : "pt-2"}>
                <a href={`#${e.id}`} className={e.depth === 2 ? "font-medium text-slate-800 hover:text-slate-950" : "text-slate-500 hover:text-slate-900"}>
                  {e.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="playbook-prose min-w-0 flex-1">
          <h1>{page.title}</h1>
          {/* Trusted repo content (src/content/playbook/playbook.md), not user input. */}
          <div dangerouslySetInnerHTML={{ __html: page.html.replace(/^<h1>.*?<\/h1>\n?/, "") }} />
        </article>
      </div>
    </div>
  );
}
