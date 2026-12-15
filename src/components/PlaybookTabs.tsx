import Link from "next/link";

const TABS = [
  { href: "/playbook", label: "Playbook commercial", key: "commercial" },
  { href: "/playbook/produit", label: "Playbook produit", key: "produit" },
] as const;

export function PlaybookTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Playbooks" className="flex gap-1 rounded-lg bg-slate-100 p-1">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-sm font-medium ${t.key === active ? "bg-white text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
