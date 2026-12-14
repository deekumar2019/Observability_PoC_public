import { useState } from 'react';

const COLORS = { key: '#4f9dff', string: '#7ed957', number: '#f5a25d', boolean: '#c586c0', null: '#8a93a8', punct: '#8fa3d4' } as const;

const isContainer = (v: unknown): v is Record<string, unknown> | unknown[] => typeof v === 'object' && v !== null;
const count = (v: Record<string, unknown> | unknown[]): number => (Array.isArray(v) ? v.length : Object.keys(v).length);

function Leaf({ value }: { value: string | number | boolean | null }) {
  if (value === null) return <span style={{ color: COLORS.null }}>null</span>;
  if (typeof value === 'string') return <span style={{ color: COLORS.string }} className="break-words">{JSON.stringify(value)}</span>;
  if (typeof value === 'number') return <span style={{ color: COLORS.number }}>{value}</span>;
  return <span style={{ color: COLORS.boolean }}>{String(value)}</span>;
}

function Node({ name, value, label, depth }: { name: string | null; value: unknown; label?: string; depth: number }) {
  const [open, setOpen] = useState(false);
  const key = name === null ? null : <span style={{ color: COLORS.key }}>{JSON.stringify(name)}<span style={{ color: COLORS.punct }}>: </span></span>;
  if (!isContainer(value)) return <div className="pl-4">{key}<Leaf value={value as string | number | boolean | null} /></div>;
  const n = count(value);
  const array = Array.isArray(value);
  return (
    <div className={depth ? 'pl-4' : ''}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={label ?? `${name ?? 'JSON'} ${array ? 'array' : 'object'}, ${n} items`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-baseline gap-1 text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]"
      >
        <span aria-hidden style={{ color: COLORS.punct }}>{open ? '▾' : '▸'}</span>
        {key}
        <span style={{ color: COLORS.punct }}>{array ? '[ ]' : '{ }'}</span>
        {open ? null : <span className="text-[#6b7ab3]">{`// ${n} item${n === 1 ? '' : 's'}`}</span>}
      </button>
      {open ? (
        <div className="ml-1 border-l border-[#2a3f86]">
          {(array ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value)).map(([k, v]) => (
            <Node key={k} name={k} value={v} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Collapsible, syntax-colored view of a JSON document. Text that is not valid JSON is shown as is. */
export function JsonTree({ text, label }: { text: string; label: string }) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-[11px] text-[#b9c7f0]">{text}</pre>;
  }
  return <div className="font-mono text-[11px] leading-5"><Node name={null} value={value} label={label} depth={0} /></div>;
}
