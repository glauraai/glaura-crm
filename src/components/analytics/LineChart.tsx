export type Series = { label: string; color: string; values: number[] };

/** Dependency-free SVG line chart; `days` are YYYY-MM-DD labels for the x axis. */
export function LineChart({ days, series, title }: { days: string[]; series: Series[]; title: string }) {
  const w = 640, h = 160, pad = 24;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i: number) => pad + (days.length > 1 ? (i * (w - 2 * pad)) / (days.length - 1) : 0);
  const y = (v: number) => h - pad - (v / max) * (h - 2 * pad);
  return (
    <figure className="m-0">
      <svg role="img" aria-label={title} viewBox={`0 0 ${w} ${h}`} className="w-full">
        <line x1={pad} x2={w - pad} y1={h - pad} y2={h - pad} stroke="#e2e8f0" />
        <text x={pad} y={12} fontSize="10" fill="#94a3b8">{max}</text>
        <text x={pad} y={h - 6} fontSize="10" fill="#94a3b8">{days[0]?.slice(5)}</text>
        <text x={w - pad} y={h - 6} fontSize="10" fill="#94a3b8" textAnchor="end">{days.at(-1)?.slice(5)}</text>
        {series.map((s) => <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />)}
      </svg>
      <figcaption className="flex gap-4 text-xs text-slate-500">
        {series.map((s) => <span key={s.label}><span aria-hidden style={{ color: s.color }}>●</span> {s.label}</span>)}
      </figcaption>
    </figure>
  );
}
