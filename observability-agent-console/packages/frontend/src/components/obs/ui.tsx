import type { ReactNode } from 'react';
import type { Slot } from '@/lib/data';
import { errorText, fmtUtc } from '@/lib/format';

export const COLORS = {
  green: '#3ecf8e',
  amber: '#f5b73b',
  red: '#f0616d',
  cyan: '#4cc2ff',
  blue: '#7c93ff',
  muted: '#8ea0c4',
  grid: '#223256',
} as const;

/** Wraps a data-backed panel with loading, error, empty and stale states. Children render only with valid data. */
export function Panel<T>({
  title,
  unit,
  slot,
  isEmpty,
  children,
  className = '',
}: {
  title: string;
  unit?: string;
  slot: Slot<T>;
  isEmpty?: (data: T) => boolean;
  children: (data: T) => ReactNode;
  className?: string;
}) {
  const empty = slot.data !== undefined && isEmpty?.(slot.data);
  return (
    <section aria-label={title} className={`rounded-lg border border-[#223256] bg-[#111d36] p-4 ${className}`}>
      <header className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#e6ecf8]">{title}</h2>
        {unit ? <span className="text-xs text-[#8ea0c4]">{unit}</span> : null}
      </header>
      {slot.stale ? (
        <p role="status" className="mb-2 rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">
          Showing the last good snapshot{slot.asOfUtc ? ` (${fmtUtc(slot.asOfUtc)} UTC)` : ''}. Refresh failed: {errorText(slot.code)}
        </p>
      ) : null}
      {slot.status === 'loading' ? (
        <div role="status" aria-live="polite" className="animate-pulse space-y-2" data-testid="panel-loading">
          <div className="h-4 w-1/3 rounded bg-[#223256]" />
          <div className="h-24 rounded bg-[#1a2a4a]" />
          <span className="sr-only">Loading {title}</span>
        </div>
      ) : slot.status === 'error' ? (
        <p role="alert" className="text-sm text-[#f0616d]">
          {errorText(slot.code)}
        </p>
      ) : empty || slot.data === undefined ? (
        <p className="text-sm text-[#8ea0c4]">No data for the selected filters.</p>
      ) : (
        children(slot.data)
      )}
      {slot.refreshing ? <p className="mt-2 text-xs text-[#8ea0c4]">Refreshing…</p> : null}
    </section>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'warn' | 'bad' }) {
  const color = tone === 'good' ? COLORS.green : tone === 'warn' ? COLORS.amber : tone === 'bad' ? COLORS.red : '#e6ecf8';
  return (
    <div className="rounded-lg border border-[#223256] bg-[#111d36] px-4 py-3" role="group" aria-label={label}>
      <div className="text-xs uppercase tracking-wide text-[#8ea0c4]">{label}</div>
      <div className="mt-1 text-2xl font-semibold" style={{ color }}>
        {value}
      </div>
      {hint ? <div className="mt-0.5 text-xs text-[#8ea0c4]">{hint}</div> : null}
    </div>
  );
}

export function KpiStrip({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{children}</div>;
}

const KIND_STYLE: Record<string, string> = {
  ok: 'bg-[#3ecf8e]/15 text-[#3ecf8e]',
  technical: 'bg-[#f5b73b]/15 text-[#f5b73b]',
  business: 'bg-[#f0616d]/15 text-[#f0616d]',
  both: 'bg-[#f0616d]/25 text-[#f0616d]',
};

export function StatusBadge({ kind }: { kind: string }) {
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${KIND_STYLE[kind] ?? KIND_STYLE['ok']}`}>{kind}</span>;
}
