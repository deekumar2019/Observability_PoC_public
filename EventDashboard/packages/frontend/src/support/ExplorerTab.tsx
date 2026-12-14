import { parseTransactions, errorText, type Backend, type SupportFiltersInput } from '@/lib/api';
import { useRemote } from '@/lib/remote';
import { type Sort, type SupportState } from '@/lib/support-state';
import { Card, Empty, inputCls, Skeleton } from '@/components/ui';

export const PAGE_SIZE = 25;

type Props = { backend: Backend; filters: SupportFiltersInput | null; state: SupportState; update: (patch: Partial<SupportState>) => void };

const SORTABLE: { key: Sort; label: string; right?: boolean }[] = [
  { key: 'time', label: 'TIME (UTC)' },
  { key: 'calls', label: 'AGENT CALLS', right: true },
  { key: 'tokens', label: 'TOTAL TOKENS', right: true },
  { key: 'duration', label: 'DURATION (S)', right: true },
  { key: 'spans', label: 'SPANS (ERROR/TOTAL)', right: true },
];

const clock = (iso: string): string => iso.replace('T', ' ').replace('Z', '');

function pageWindow(page: number, pages: number): number[] {
  const lo = Math.max(1, Math.min(page - 2, pages - 4));
  const hi = Math.min(pages, lo + 4);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

export function ExplorerTab({ backend, filters, state, update }: Props) {
  const scope = filters ? { ...filters, viewBy: 'global' } : null;
  const request = scope ? { filters: scope, page: state.page, pageSize: PAGE_SIZE, search: state.search, status: state.status, drillDim: state.drillDim, drillName: state.drillName, sort: state.sort, direction: state.dir } : null;
  const remote = useRemote(async () => parseTransactions(await backend.supportTransactions(request!)), JSON.stringify(request), Boolean(request));
  const d = remote.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / PAGE_SIZE)) : 1;

  const sortBy = (key: Sort) => update({ sort: key, dir: state.sort === key && state.dir === 'desc' ? 'asc' : 'desc', page: 1 });

  return (
    <div className="space-y-3">
      <Card title="Transaction Explorer">
        <p className="text-xs text-[#b9c7f0]">Browse all transactions matching the global filters. Select a row to open its span trace in Deep Dive. Select a row in the Transactions, Tokens, Latency or Failures tables to arrive here filtered to that entity.</p>
      </Card>
      <Card title="All Transactions">
        <form
          key={state.search}
          className="mb-2 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            update({ search: String(new FormData(e.currentTarget).get('q') ?? '').trim(), page: 1 });
          }}
        >
          <label className="block min-w-[16rem] flex-1 text-xs font-semibold">
            Search
            <input type="search" name="q" defaultValue={state.search} maxLength={100} placeholder="Transaction ID, app unique ID, app, client, use case, agent or model" className={inputCls} />
          </label>
          <label className="block text-xs font-semibold">
            Txn Status
            <select aria-label="Txn Status" value={state.status} onChange={(e) => update({ status: e.target.value === 'FAILED' ? 'FAILED' : e.target.value === 'SUCCESS' ? 'SUCCESS' : '', page: 1 })} className={inputCls}>
              <option value="">All</option>
              <option value="FAILED">Failed</option>
              <option value="SUCCESS">Success</option>
            </select>
          </label>
          <button type="submit" className="rounded border border-[#3a56b3] px-3 py-1.5 text-sm hover:bg-[#13296f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">Search</button>
        </form>
        {remote.status === 'loading' ? <Skeleton /> : null}
        {remote.status === 'error' ? <p role="alert" className="py-4 text-sm text-[#ff7b8a]">{errorText(remote.code)}</p> : null}
        {remote.stale ? <p role="status" className="mb-2 rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">Showing the last good data. Refresh failed: {errorText(remote.code)}</p> : null}
        {d ? (
          d.rows.length ? (
            <>
              <p className="mb-1 text-xs text-[#8fa3d4]" aria-live="polite">{d.total.toLocaleString('en-US')} transactions · {d.failed.toLocaleString('en-US')} failed</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">All transactions</caption>
                  <thead className="text-[#8fa3d4]">
                    <tr>
                      <th scope="col" className="whitespace-nowrap px-2 py-1.5">APP UNIQUE ID</th>
                      <th scope="col" className="px-2 py-1.5">TRANSACTION ID</th>
                      {SORTABLE.slice(0, 1).map((c) => (
                        <th key={c.key} scope="col" aria-sort={state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="whitespace-nowrap px-2 py-1.5">
                          <button type="button" onClick={() => sortBy(c.key)} className="hover:text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">{c.label}{state.sort === c.key ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                        </th>
                      ))}
                      {['APP', 'CLIENT', 'USE CASE', 'AGENT', 'MODEL'].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-2 py-1.5">{h}</th>)}
                      {SORTABLE.slice(1, 2).map((c) => (
                        <th key={c.key} scope="col" aria-sort={state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="whitespace-nowrap px-2 py-1.5 text-right">
                          <button type="button" onClick={() => sortBy(c.key)} className="hover:text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">{c.label}{state.sort === c.key ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                        </th>
                      ))}
                      <th scope="col" className="whitespace-nowrap px-2 py-1.5">TXN STATUS</th>
                      {SORTABLE.slice(2).map((c) => (
                        <th key={c.key} scope="col" aria-sort={state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="whitespace-nowrap px-2 py-1.5 text-right">
                          <button type="button" onClick={() => sortBy(c.key)} className="hover:text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">{c.label}{state.sort === c.key ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((r) => (
                      <tr
                        key={r.transactionId}
                        tabIndex={0}
                        onClick={() => update({ tab: 'deepdive', tx: r.transactionId })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            update({ tab: 'deepdive', tx: r.transactionId });
                          }
                        }}
                        className="cursor-pointer border-b border-[#13245f] hover:bg-[#13245f] focus-visible:bg-[#13245f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]"
                      >
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px]">{r.appUniqueId || '–'}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px]">{r.transactionId}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{clock(r.startedAt)}</td>
                        <td className="px-2 py-1.5">{r.app}</td>
                        <td className="px-2 py-1.5">{r.client}</td>
                        <td className="px-2 py-1.5">{r.useCase}</td>
                        <td className="max-w-[16rem] truncate px-2 py-1.5" title={r.agent}>{r.agent || '–'}</td>
                        <td className="px-2 py-1.5">{r.model || '–'}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.agentCalls}</td>
                        <td className="px-2 py-1.5 font-semibold" style={{ color: r.status === 'FAILED' ? '#ff5a6e' : '#3ddc84' }} title={r.failureType || undefined}>{r.status}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.totalTokens.toLocaleString('en-US')}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.durationSeconds.toFixed(2)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: r.spansError ? '#ff5a6e' : undefined }}>{r.spansError}/{r.spansTotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <nav aria-label="Pagination" className="mt-2 flex items-center justify-center gap-1 text-xs">
                <button type="button" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })} className="rounded border border-[#2a3f86] px-2 py-1 disabled:opacity-40">Previous</button>
                {pageWindow(state.page, pages).map((p) => (
                  <button key={p} type="button" aria-current={p === state.page ? 'page' : undefined} onClick={() => update({ page: p })} className={`rounded border px-2 py-1 ${p === state.page ? 'border-[#22c8dc] bg-[#13296f]' : 'border-[#2a3f86]'}`}>{p}</button>
                ))}
                <span className="px-1 text-[#8fa3d4]">of {pages.toLocaleString('en-US')}</span>
                <button type="button" disabled={state.page >= pages} onClick={() => update({ page: state.page + 1 })} className="rounded border border-[#2a3f86] px-2 py-1 disabled:opacity-40">Next</button>
              </nav>
            </>
          ) : (
            <Empty>No transactions match the selected filters.</Empty>
          )
        ) : null}
      </Card>
    </div>
  );
}
