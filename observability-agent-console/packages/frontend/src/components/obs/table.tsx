import { useMemo, useState, type ReactNode } from 'react';

export type Column<R> = {
  key: string;
  header: string;
  render: (row: R) => ReactNode;
  sort?: (row: R) => number | string;
  align?: 'right';
};

/** Sortable table; rows with onActivate are keyboard reachable (Enter/Space). */
export function DataTable<R>({
  caption,
  columns,
  rows,
  rowKey,
  onActivate,
  defaultSort,
}: {
  caption: string;
  columns: Column<R>[];
  rows: R[];
  rowKey: (row: R) => string;
  onActivate?: (row: R) => void;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
}) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const f = col.sort;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  }, [rows, columns, sort]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-[#8ea0c4]">
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : c.sort ? 'none' : undefined}
                  className={`whitespace-nowrap border-b border-[#223256] px-2 py-1.5 font-medium ${c.align === 'right' ? 'text-right' : ''}`}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      className="hover:text-[#e6ecf8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4cc2ff]"
                      onClick={() => setSort({ key: c.key, dir: active && sort?.dir === 'desc' ? 'asc' : 'desc' })}
                    >
                      {c.header}
                      {active ? (sort?.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr
              key={rowKey(r)}
              tabIndex={onActivate ? 0 : undefined}
              onClick={onActivate ? () => onActivate(r) : undefined}
              onKeyDown={
                onActivate
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onActivate(r);
                      }
                    }
                  : undefined
              }
              className={`border-b border-[#1a2a4a] text-[#e6ecf8] ${onActivate ? 'cursor-pointer hover:bg-[#1a2a4a] focus-visible:bg-[#1a2a4a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4cc2ff]' : ''}`}
            >
              {columns.map((c) => (
                <td key={c.key} className={`px-2 py-1.5 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
