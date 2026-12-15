// Plain SVG charts (no chart dependency). Hover tooltips come from <title>.
import { cn } from "@/lib/utils";

export type Point = { label: string; tooltip: string; value: number; partial?: boolean };

const W = 800;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 26, left: 36 };

/** Round the axis maximum up to a readable tick. */
export function niceMax(max: number): number {
  if (max <= 4) return Math.max(max, 1);
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= max / 4) ?? pow * 10;
  return Math.ceil(max / step) * step;
}

/** Labels to print on the x axis: at most ~10, always readable. */
function tickIndexes(n: number): Set<number> {
  const every = Math.max(1, Math.ceil(n / 10));
  return new Set(Array.from({ length: n }, (_, i) => i).filter((i) => i % every === 0));
}

export function BarChart({ points, average, title, color = "fill-slate-300" }: { points: Point[]; average?: number[]; title: string; color?: string }) {
  if (points.length === 0) return <p className="text-sm text-slate-500">Aucune donnée pour cette vue.</p>;
  const top = niceMax(Math.max(...points.map((p) => p.value), ...(average ?? [0])));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / points.length;
  const barW = Math.max(1, slot * 0.78);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const ticks = tickIndexes(points.length);
  const line = average?.map((v, i) => `${i === 0 ? "M" : "L"}${(PAD.left + slot * i + slot / 2).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="h-auto w-full">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(top * f)} y2={y(top * f)} className="stroke-slate-100" />
          <text x={PAD.left - 6} y={y(top * f) + 3} textAnchor="end" className="fill-slate-400 text-[10px]">{Math.round(top * f)}</text>
        </g>
      ))}
      {points.map((p, i) => (
        <g key={`${p.label}-${i}`}>
          <rect x={PAD.left + slot * i + (slot - barW) / 2} y={y(p.value)} width={barW} height={Math.max(0, PAD.top + innerH - y(p.value))} rx={1}
            className={cn(p.partial ? "fill-slate-200" : color, "hover:fill-rose-400")}>
            <title>{p.tooltip}</title>
          </rect>
          {ticks.has(i) && <text x={PAD.left + slot * i + slot / 2} y={H - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">{p.label}</text>}
        </g>
      ))}
      {line && <path d={line} fill="none" strokeWidth={2} className="stroke-emerald-600" />}
    </svg>
  );
}

export function ChartLegend({ average }: { average: boolean }) {
  return (
    <p className="flex flex-wrap gap-4 text-xs text-slate-500">
      <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />Valeur du jour</span>
      {average && <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-emerald-600" />Moyenne sur 7 jours</span>}
    </p>
  );
}
