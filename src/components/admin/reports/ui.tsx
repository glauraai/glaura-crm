import Link from "next/link";
import { cn } from "@/lib/utils";

export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border border-slate-200 bg-white p-5", className)}>{children}</div>;
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-slate-950">{title}</h2>{hint && <p className="text-sm text-slate-500">{hint}</p>}</div>
      {children}
    </section>
  );
}

export function KpiCard({ label, value, hint, delta, tone, icon, iconBg }: { label: string; value: string; hint?: string | null; delta?: string | null; tone?: "good" | "bad" | "neutral"; icon?: string; iconBg?: string }) {
  const negative = delta?.startsWith("-") || delta?.startsWith("−");
  if (icon) return <IconKpiCard label={label} value={value} hint={hint} tone={tone} icon={icon} iconBg={iconBg} />;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-2">
        <span className={cn("text-2xl font-semibold", tone === "bad" ? "text-rose-700" : tone === "good" ? "text-emerald-700" : "text-slate-950")}>{value}</span>
        {delta && <span className={cn("text-sm font-semibold", delta === "±0" ? "text-slate-500" : negative ? "text-rose-700" : "text-emerald-700")}>{delta}</span>}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

const toneText = (tone?: "good" | "bad" | "neutral") => (tone === "bad" ? "text-rose-700" : tone === "good" ? "text-emerald-700" : "text-slate-950");

/** Compact KPI: emoji badge on the left, value + label stacked on the right. */
function IconKpiCard({ label, value, hint, tone, icon, iconBg = "bg-slate-100" }: { label: string; value: string; hint?: string | null; tone?: "good" | "bad" | "neutral"; icon: string; iconBg?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3" title={hint ?? undefined}>
      <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg", iconBg)}>{icon}</span>
      <div className="min-w-0">
        <p className={cn("text-xl font-semibold leading-tight tabular-nums", toneText(tone))}>{value}</p>
        <p className="truncate text-xs font-medium text-slate-500">{label}</p>
      </div>
    </div>
  );
}

export function KpiGrid({ children, cols = 4 }: { children: React.ReactNode; cols?: 3 | 4 | 5 }) {
  return <div className={cn("grid gap-3 sm:grid-cols-2", cols === 3 && "lg:grid-cols-3", cols === 4 && "lg:grid-cols-4", cols === 5 && "lg:grid-cols-5")}>{children}</div>;
}

/** A failed data source: the rest of the page keeps working. */
export function ErrorNote({ message }: { message: string }) {
  return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{message}</p>;
}

export function InfoNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">{children}</p>;
}

export function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? "true" : undefined} scroll={false}
      className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", active ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400")}>
      {children}
    </Link>
  );
}

export const inputClass = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";
export const buttonClass = "rounded-lg bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800";

/** Table-header cell: either plain text or a link that sorts by [href]. */
export function Th({ children, href, active, dir, numeric }: { children: React.ReactNode; href?: string; active?: boolean; dir?: "asc" | "desc"; numeric?: boolean }) {
  const arrow = active ? (dir === "asc" ? " ↑" : " ↓") : "";
  return (
    <th scope="col" aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn("whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500", numeric ? "text-right" : "text-left")}>
      {href ? <Link href={href} scroll={false} className={cn("hover:text-slate-900", active && "text-slate-950")}>{children}{arrow}</Link> : children}
    </th>
  );
}

/** Horizontal CSS bars: label, bar proportional to the max, count. */
export function BarList({ rows, empty = "Aucune donnée." }: { rows: { label: string; value: number; detail?: string }[]; empty?: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[10rem_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-slate-700" title={r.label}>{r.label}</span>
          <span className="h-3 rounded-full bg-slate-100"><span className="block h-3 rounded-full bg-rose-500" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="tabular-nums text-slate-950">{r.value}{r.detail && <span className="ml-2 text-xs text-slate-400">{r.detail}</span>}</span>
        </li>
      ))}
    </ul>
  );
}
