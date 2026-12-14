import { useId } from 'react';

export const C = { cyan: '#22c8dc', blue: '#4a6cf7', green: '#7ed321', orange: '#ff6b35', blueLine: '#3b8be8', grid: '#1d2f6e', muted: '#8fa3d4', text: '#e8eeff' } as const;

const W = 640;
const H = 230;
const M = { l: 48, r: 14, t: 14, b: 38 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

export const compact = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${+(n / 1e9).toFixed(2)} B`;
  if (a >= 1e6) return `${+(n / 1e6).toFixed(2)} M`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(1)} K`;
  return `${Math.round(n)}`;
};

/** KPI tile format: always two decimals above 1,000 (e.g. 616.11 K, 17.52 B). */
export const big = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)} B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(2)} K`;
  return `${Math.round(n)}`;
};

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
};

const shortDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: '2-digit', timeZone: 'UTC' });

function XLabels({ labels }: { labels: string[] }) {
  const step = Math.max(1, Math.ceil(labels.length / 14));
  return (
    <>
      {labels.map((l, i) =>
        i % step === 0 ? (
          <text key={l} transform={`translate(${M.l + ((i + 0.5) / labels.length) * PW},${H - M.b + 12}) rotate(-45)`} textAnchor="end" fontSize={9} fill={C.muted}>
            {shortDate(l)}
          </text>
        ) : null
      )}
    </>
  );
}

function YGrid({ min, max, format }: { min: number; max: number; format: (n: number) => string }) {
  return (
    <>
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = M.t + (1 - t) * PH;
        return (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y} y2={y} stroke={C.grid} strokeWidth={1} />
            <text x={M.l - 6} y={y + 3} textAnchor="end" fontSize={9} fill={C.muted}>
              {format(min + (max - min) * t)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** Table fallback so every chart has an accessible equivalent. */
export function DataFallback({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-1 text-xs text-[#8fa3d4]">
      <summary className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">View data table</summary>
      <div className="mt-1 max-h-40 overflow-auto">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>{columns.map((c) => <th key={c} scope="col" className="pr-3">{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{r.map((v, j) => (j === 0 ? <th key={j} scope="row" className="pr-3 font-normal">{v}</th> : <td key={j} className="pr-3 tabular-nums">{typeof v === 'number' ? v.toLocaleString('en-US') : v}</td>))}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** Smooth path through the points; control-point heights are clamped between neighbouring values so the curve never overshoots. */
const smooth = (pts: [number, number][]): string => {
  if (pts.length < 2) return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6, p1[1], p2[1]);
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6, p1[1], p2[1]);
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${c1y} ${p2[0] - (p3[0] - p1[0]) / 6},${c2y} ${p2[0]},${p2[1]}`;
  }
  return d;
};
/** Smooth line, optionally filled (area). `zeroBased` keeps the axis at 0; otherwise it is fitted to the data. */
export function SmoothChart({ title, unit, labels, values, color, area = false, zeroBased = true, maxCap, format = compact }: { title: string; unit: string; labels: string[]; values: (number | null)[]; color: string; area?: boolean; zeroBased?: boolean; maxCap?: number; format?: (n: number) => string }) {
  const id = useId();
  const nums = values.filter((v): v is number => v !== null);
  const lo0 = Math.min(...nums), hi0 = Math.max(...nums);
  const pad = (hi0 - lo0) * 0.1 || Math.abs(hi0) * 0.01 || 1;
  const min = zeroBased ? 0 : lo0 - pad;
  const rawMax = zeroBased ? niceMax(hi0) : hi0 + pad;
  const max = maxCap !== undefined ? Math.min(rawMax, maxCap) : rawMax;
  const x = (i: number) => M.l + ((i + 0.5) / labels.length) * PW;
  const y = (v: number) => M.t + (1 - (v - min) / (max - min || 1)) * PH;
  const parts: [number, number][][] = [];
  let cur: [number, number][] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (cur.length) parts.push(cur);
      cur = [];
    } else cur.push([x(i), y(v)]);
  });
  if (cur.length) parts.push(cur);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} className="h-auto w-full">
        <title id={id}>{`${title} (${unit})`}</title>
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.35" /><stop offset="100%" stopColor={color} stopOpacity="0.02" /></linearGradient>
        </defs>
        <YGrid min={min} max={max} format={format} />
        <XLabels labels={labels} />
        {parts.map((pts, k) => (
          <g key={k}>
            {area ? <path d={`${smooth(pts)} L${pts.at(-1)![0]},${M.t + PH} L${pts[0]![0]},${M.t + PH} Z`} fill={`url(#${id}g)`} /> : null}
            <path d={smooth(pts)} fill="none" stroke={color} strokeWidth={2} />
          </g>
        ))}
        {values.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={color} opacity={0.01}><title>{`${labels[i]}: ${format(v)}`}</title></circle>))}
      </svg>
      <DataFallback caption={`${title} (${unit})`} columns={['Date (UTC)', unit]} rows={labels.map((l, i) => [l, values[i] === null ? '–' : Number((values[i] as number).toFixed(4))])} />
    </figure>
  );
}

const trend = (v: number[]): [number, number] => {
  const n = v.length, mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n;
  const num = v.reduce((a, y, i) => a + (i - mx) * (y - my), 0), den = v.reduce((a, _, i) => a + (i - mx) ** 2, 0) || 1;
  const slope = num / den;
  return [my + slope * (0 - mx), my + slope * (n - 1 - mx)];
};

/** Stacked input/output bars with a dotted linear trend line per series. */
export function StackedTrend({ title, unit, labels, input, output }: { title: string; unit: string; labels: string[]; input: number[]; output: number[] }) {
  const id = useId();
  const stackMax = niceMax(Math.max(1, ...labels.map((_, i) => (input[i] ?? 0) + (output[i] ?? 0))));
  const n = labels.length, bw = (PW / n) * 0.7;
  const x = (i: number) => M.l + ((i + 0.5) / n) * PW;
  const y = (v: number) => M.t + (1 - v / stackMax) * PH;
  const tOut = n > 1 ? trend(output) : null, tIn = n > 1 ? trend(input.map((v, i) => v + (output[i] ?? 0))) : null;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id} className="h-auto w-full">
        <title id={id}>{`${title} (${unit})`}</title>
        <YGrid min={0} max={stackMax} format={compact} />
        <XLabels labels={labels} />
        {labels.map((l, i) => (
          <g key={l}>
            <rect x={x(i) - bw / 2} y={y(output[i] ?? 0)} width={bw} height={Math.max(0, M.t + PH - y(output[i] ?? 0))} fill={C.blue}><title>{`${l} output: ${compact(output[i] ?? 0)}`}</title></rect>
            <rect x={x(i) - bw / 2} y={y((input[i] ?? 0) + (output[i] ?? 0))} width={bw} height={Math.max(0, y(output[i] ?? 0) - y((input[i] ?? 0) + (output[i] ?? 0)))} fill={C.cyan}><title>{`${l} input: ${compact(input[i] ?? 0)}`}</title></rect>
          </g>
        ))}
        {tIn ? <line x1={x(0)} x2={x(n - 1)} y1={y(tIn[0])} y2={y(tIn[1])} stroke={C.cyan} strokeDasharray="3 3" strokeWidth={1.5} /> : null}
        {tOut ? <line x1={x(0)} x2={x(n - 1)} y1={y(tOut[0])} y2={y(tOut[1])} stroke={C.blue} strokeDasharray="3 3" strokeWidth={1.5} /> : null}
      </svg>
      <ul className="flex flex-wrap justify-center gap-3 text-[10px] text-[#8fa3d4]">
        {[['Input', C.cyan], ['Output', C.blue], ['Linear (Input)', C.cyan], ['Linear (Output)', C.blue]].map(([l, c]) => (
          <li key={l} className="flex items-center gap-1"><span aria-hidden className="inline-block h-1.5 w-3" style={{ background: c }} />{l}</li>
        ))}
      </ul>
      <DataFallback caption={`${title} (${unit})`} columns={['Date (UTC)', 'Input', 'Output']} rows={labels.map((l, i) => [l, input[i] ?? 0, output[i] ?? 0])} />
    </figure>
  );
}

const BAR_COLORS = [C.orange, '#3b8be8', '#1fd39a', C.cyan, '#ffd23f'];

export function HorizontalBars({ title, unit, rows }: { title: string; unit: string; rows: { label: string; value: number }[] }) {
  const max = niceMax(Math.max(1, ...rows.map((r) => r.value)));
  return (
    <figure aria-label={`${title} (${unit})`}>
      <ul className="space-y-3 pt-2">
        {rows.map((r, i) => (
          <li key={r.label} className="grid grid-cols-[6rem_1fr] items-center gap-2 text-xs">
            <span className="truncate text-right text-[#e8eeff]" title={r.label}>{r.label}</span>
            <span className="relative h-9 rounded-sm bg-[#0e2160]" role="presentation">
              <span className="absolute inset-y-0 left-0 flex items-center justify-end rounded-sm pr-2 font-medium text-white" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: BAR_COLORS[i % BAR_COLORS.length] }}>{compact(r.value)}</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
