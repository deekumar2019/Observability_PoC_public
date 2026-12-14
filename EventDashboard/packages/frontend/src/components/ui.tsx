import type { ReactNode } from 'react';
import { errorText } from '@/lib/api';

export const inputCls = 'mt-1 block w-full rounded border border-[#2a3f86] bg-[#0b1b4d] px-2 py-1.5 text-sm text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]';

export function Card({ title, children, className = '', actions }: { title: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-md border border-[#1d2f6e] bg-[#0b1b4d] p-3 ${className}`}>
      <div className="mb-1 flex items-start justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-[#e8eeff]">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Skeleton() {
  return (
    <div role="status" aria-live="polite" data-testid="panel-loading" className="animate-pulse py-4">
      <div className="mx-auto h-10 w-24 rounded bg-[#13245f]" />
      <span className="sr-only">Loading</span>
    </div>
  );
}

export const Empty = ({ children = 'No data for the selected filters.' }: { children?: ReactNode }) => <p className="py-4 text-sm text-[#8fa3d4]">{children}</p>;

export type View<T> = { status: 'loading' | 'ready' | 'error'; data?: T; code?: string };

/** Shows loading / error / content; children render only with validated data. */
export function Body<T>({ view, children }: { view: View<T>; children: (d: T) => ReactNode }) {
  if (view.status === 'loading') return <Skeleton />;
  if (view.status === 'error' || !view.data) return <p role="alert" className="py-4 text-sm text-[#ff7b8a]">{errorText(view.code)}</p>;
  return <>{children(view.data)}</>;
}

export function Select({ label, value, options, onChange, allLabel = 'All' }: { label: string; value: string | null; options: string[]; onChange: (v: string | null) => void; allLabel?: string }) {
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label className="block text-xs font-semibold text-[#e8eeff]">
      {label}
      <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={`${inputCls} italic`}>
        <option value="">{allLabel}</option>
        {all.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}
