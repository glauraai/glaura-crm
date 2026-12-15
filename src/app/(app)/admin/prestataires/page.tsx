import { requireAdmin } from "@/lib/access";

export default async function Page() {
  await requireAdmin();
  return <div className="mx-auto max-w-6xl p-4 md:p-8"><h1 className="text-2xl font-semibold text-slate-950">Prestataires</h1><p className="mt-2 text-sm text-slate-500">Bientôt disponible.</p></div>;
}
