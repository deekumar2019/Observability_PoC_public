import { useId, useState } from 'react';
import { COLORS } from './ui';

export type Series = { name: string; color: string; values: number[] };

const W = 640;
const H = 220;
const M = { l: 52, r: 12, t: 12, b: 28 };

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
};
const compact = (n: number): string => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function Fallback({ labels, series, unit, format }: { labels: string[]; series: Series[]; unit: string; format: (n: number) => string }) {
  return (
    <details className="mt-2 text-xs text-[#8ea0c4]">
      <summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4cc2ff]">View data table</summary>
      <div className="mt-2 max-h-48 overflow-auto">
        <table className="w-full text-left">
          <caption className="sr-only">{unit}</caption>
          <thead>
            <tr>
              <th scope="col" className="pr-3">Date (UTC)</th>
              {series.map((s) => (
                <th scope="col" key={s.name} className="pr-3">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((l, i) => (
              <tr key={l}>
                <th scope="row" className="pr-3 font-normal">{l}</th>
                {series.map((s) => (
                  <td key={s.name} className="pr-3 tabular-nums">{format(s.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Axes({ max, n, labels, format }: { max: number; n: number; labels: string[]; format: (n: number) => string }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const step = Math.max(1, Math.ceil(n / 6));
  return (
    <>
      {ticks.map((t) => {
        const y = M.t + (1 - t) * (H - M.t - M.b);
        return (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y} y2={y} stroke={COLORS.grid} strokeWidth={1} />
            <text x={M.l - 6} y={y + 4} textAnchor="end" fontSize={10} fill={COLORS.muted}>
              {format(max * t)}
            </text>
          </g>
        );
      })}
      {labels.map((l, i) =>
        i % step === 0 ? (
          <text key={l} x={M.l + ((i + 0.5) / n) * (W - M.l - M.r)} y={H - 8} textAnchor="middle" fontSize={10} fill={COLORS.muted}>
            {l.slice(5)}
          </text>
        ) : null
      )}
    </>
  );
}

function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="mt-1 flex flex-wrap gap-3 text-xs text-[#8ea0c4]">
      {series.map((s) => (
        <li key={s.name} className="flex items-center gap-1">
          <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: s.color }} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

export function LineChart({ title, unit, labels, series, format = compact }: { title: string; unit: string; labels: string[]; series: Series[]; format?: (n: number) => string }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const n = labels.length;
  const x = (i: number) => M.l + ((i + 0.5) / n) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - v / max) * (H - M.t - M.b);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} className="h-auto w-full">
        <title id={id}>{`${title} (${unit})`}</title>
        <Axes max={max} n={n} labels={labels} format={format} />
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth={2} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 4 : 2.5} fill={s.color} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <title>{`${labels[i]} · ${s.name}: ${format(v)}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <Legend series={series} />
      <Fallback labels={labels} series={series} unit={unit} format={(v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v)} />
    </figure>
  );
}

export function StackedBars({ title, unit, labels, series, format = compact }: { title: string; unit: string; labels: string[]; series: Series[]; format?: (n: number) => string }) {
  const id = useId();
  const totals = labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const n = labels.length;
  const bw = ((W - M.l - M.r) / n) * 0.7;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} className="h-auto w-full">
        <title id={id}>{`${title} (${unit})`}</title>
        <Axes max={max} n={n} labels={labels} format={format} />
        {labels.map((l, i) => {
          let acc = 0;
          const cx = M.l + ((i + 0.5) / n) * (W - M.l - M.r);
          return (
            <g key={l}>
              {series.map((s) => {
                const v = s.values[i] ?? 0;
                const h = (v / max) * (H - M.t - M.b);
                const yTop = M.t + (1 - (acc + v) / max) * (H - M.t - M.b);
                acc += v;
                return (
                  <rect key={s.name} x={cx - bw / 2} y={yTop} width={bw} height={Math.max(h, 0)} fill={s.color}>
                    <title>{`${l} · ${s.name}: ${format(v)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
      </svg>
      <Legend series={series} />
      <Fallback labels={labels} series={series} unit={unit} format={(v) => new Intl.NumberFormat('en-US').format(v)} />
    </figure>
  );
}

export function HBars({ title, unit, rows, color = COLORS.cyan, format = compact }: { title: string; unit: string; rows: { label: string; value: number }[]; color?: string; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <figure aria-label={`${title} (${unit})`}>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate text-[#e6ecf8]" title={r.label}>
              {r.label}
            </span>
            <span className="h-3 rounded bg-[#1a2a4a]" role="presentation">
              <span className="block h-3 rounded" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
            </span>
            <span className="tabular-nums text-[#8ea0c4]">{format(r.value)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
