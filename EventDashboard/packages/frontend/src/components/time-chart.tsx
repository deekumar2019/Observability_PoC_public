import { useId } from 'react';
import { C, compact, DataFallback } from '@/components/charts';
import { bucketLabel } from '@/lib/support-metrics';

export type TimeLine = { name: string; values: (number | null)[]; color: string };

const W = 900;
const H = 320;
const M = { l: 54, r: 54, t: 14, b: 48 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => m <= s) ?? 10) * p;
};

/** Multi-series line chart over a complete bucket grid, with optional volume bars on a second axis and a dashed average line. */
export function TimeChart({
  title,
  unit,
  labels,
  bucketSeconds,
  lines,
  bars,
  barsUnit,
  average,
  format = compact,
}: {
  title: string;
  unit: string;
  labels: string[];
  bucketSeconds: number;
  lines: TimeLine[];
  bars?: { name: string; values: number[]; color: string };
  barsUnit?: string;
  average?: number | null;
  format?: (n: number) => string;
}) {
  const id = useId();
  const n = labels.length;
  const lineMax = niceMax(Math.max(0, ...lines.flatMap((l) => l.values.filter((v): v is number => v !== null)), average ?? 0));
  const barMax = bars ? niceMax(Math.max(0, ...bars.values)) : 1;
  const x = (i: number) => M.l + ((i + 0.5) / n) * PW;
  const yL = (v: number) => M.t + (1 - v / lineMax) * PH;
  const yR = (v: number) => M.t + (1 - v / barMax) * PH;
  const step = Math.max(1, Math.ceil(n / 8));
  const bw = Math.max(1, (PW / n) * 0.7);

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} className="h-auto w-full">
        <title id={id}>{`${title} (${unit})`}</title>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = M.t + (1 - t) * PH;
          return (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={y} y2={y} stroke={C.grid} />
              <text x={M.l - 6} y={y + 3} textAnchor="end" fontSize={10} fill={C.muted}>{format(lineMax * t)}</text>
              {bars ? <text x={W - M.r + 6} y={y + 3} fontSize={10} fill={C.muted}>{compact(barMax * t)}</text> : null}
            </g>
          );
        })}
        {bars
          ? bars.values.map((v, i) => (v > 0 ? <rect key={i} x={x(i) - bw / 2} y={yR(v)} width={bw} height={M.t + PH - yR(v)} fill={bars.color} opacity={0.35}><title>{`${bucketLabel(labels[i]!, bucketSeconds)}: ${bars.name} ${compact(v)}`}</title></rect> : null))
          : null}
        {average ? (
          <g>
            <line x1={M.l} x2={W - M.r} y1={yL(average)} y2={yL(average)} stroke="#ff5a6e" strokeDasharray="5 4" opacity={0.8} />
            <text x={W - M.r - 4} y={yL(average) - 4} textAnchor="end" fontSize={10} fill="#ff5a6e">{`Avg: ${format(average)}`}</text>
          </g>
        ) : null}
        {lines.map((l) => {
          const segments: [number, number][][] = [];
          let cur: [number, number][] = [];
          l.values.forEach((v, i) => {
            if (v === null) {
              if (cur.length) segments.push(cur);
              cur = [];
            } else cur.push([x(i), yL(v)]);
          });
          if (cur.length) segments.push(cur);
          return (
            <g key={l.name}>
              {segments.map((s, k) => (
                <polyline key={k} points={s.map((p) => p.join(',')).join(' ')} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" />
              ))}
              {n <= 90 ? l.values.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={yL(v)} r={2.5} fill={l.color}><title>{`${l.name} · ${bucketLabel(labels[i]!, bucketSeconds)}: ${format(v)}`}</title></circle>)) : null}
            </g>
          );
        })}
        {labels.map((l, i) =>
          i % step === 0 ? (
            <text key={l} transform={`translate(${x(i)},${H - M.b + 14}) rotate(-30)`} textAnchor="end" fontSize={10} fill={C.muted}>{bucketLabel(l, bucketSeconds)}</text>
          ) : null
        )}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#b9c7f0]">
        {lines.map((l) => (
          <span key={l.name} className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-0.5 w-4" style={{ background: l.color }} />{l.name}</span>
        ))}
        {bars ? <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 opacity-50" style={{ background: bars.color }} />{bars.name}{barsUnit ? ` (${barsUnit})` : ''}</span> : null}
      </figcaption>
      <DataFallback
        caption={`${title} (${unit})`}
        columns={['Bucket (UTC)', ...lines.map((l) => l.name), ...(bars ? [bars.name] : [])]}
        rows={labels.map((l, i) => [bucketLabel(l, bucketSeconds), ...lines.map((s) => (s.values[i] === null ? '–' : Number((s.values[i] as number).toFixed(2)))), ...(bars ? [bars.values[i]!] : [])])}
      />
    </figure>
  );
}

export type Slice = { name: string; value: number; color: string };

/** Donut of shares; the table fallback carries the exact counts. */
export function Donut({ title, slices }: { title: string; slices: Slice[] }) {
  const id = useId();
  const total = slices.reduce((a, s) => a + s.value, 0);
  const R = 52;
  const CIRC = 2 * Math.PI * R;
  const arcs = slices.reduce<{ s: Slice; len: number; start: number }[]>((acc, s) => {
    const prev = acc[acc.length - 1];
    acc.push({ s, len: total ? (s.value / total) * CIRC : 0, start: prev ? prev.start + prev.len : 0 });
    return acc;
  }, []);
  return (
    <figure className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 140 140" role="img" aria-labelledby={id} className="h-36 w-36 shrink-0">
        <title id={id}>{title}</title>
        <g transform="rotate(-90 70 70)">
          {total === 0 ? <circle cx={70} cy={70} r={R} fill="none" stroke={C.grid} strokeWidth={22} /> : null}
          {arcs.map(({ s, len, start }) => (
            <circle key={s.name} cx={70} cy={70} r={R} fill="none" stroke={s.color} strokeWidth={22} strokeDasharray={`${len} ${CIRC - len}`} strokeDashoffset={-start}><title>{`${s.name}: ${s.value}`}</title></circle>
          ))}
        </g>
      </svg>
      <figcaption className="space-y-1 text-xs text-[#b9c7f0]">
        {slices.map((s) => (
          <div key={s.name} className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            <span>{s.name}</span>
            <span className="tabular-nums text-[#e8eeff]">{total ? ((s.value / total) * 100).toFixed(2) : '0.00'}% ({s.value.toLocaleString('en-US')})</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}
