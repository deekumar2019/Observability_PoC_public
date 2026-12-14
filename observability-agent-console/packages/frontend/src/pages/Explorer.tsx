import { useState } from 'react';
import { parseTrace, parseTransactions } from '@/lib/api';
import { useData } from '@/lib/data';
import { useRemote } from '@/lib/remote';
import { useRoute } from '@/lib/route-context';
import type { StatusFilter } from '@/lib/route';
import { errorText, fmtDuration, fmtInt, fmtUtc, shortId } from '@/lib/format';
import { DataTable } from '@/components/obs/table';
import { COLORS, Kpi, KpiStrip, StatusBadge } from '@/components/obs/ui';
import type { TracePayload, TransactionsPayload } from '@rayfin-app/functions/contracts';

const PAGE = 25;
const TRACE_PAGE = 40;

function RemoteState({ status, code, stale, asOfUtc, children }: { status: string; code?: string | undefined; stale?: boolean | undefined; asOfUtc?: string | undefined; children: React.ReactNode }) {
  return (
    <>
      {stale ? (
        <p role="status" className="mb-2 rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">
          Showing the last good result{asOfUtc ? ` (${fmtUtc(asOfUtc)} UTC)` : ''}. Refresh failed: {errorText(code)}
        </p>
      ) : null}
      {status === 'loading' ? (
        <div role="status" aria-live="polite" className="animate-pulse space-y-2" data-testid="panel-loading">
          <div className="h-32 rounded bg-[#1a2a4a]" />
          <span className="sr-only">Loading</span>
        </div>
      ) : status === 'error' ? (
        <p role="alert" className="text-sm text-[#f0616d]">
          {errorText(code)}
        </p>
      ) : (
        children
      )}
    </>
  );
}

export function ExplorerPage() {
  const { filters, backend } = useData();
  const { route, navigate } = useRoute();
  const [search, setSearch] = useState(route.search);
  const r = useRemote<TransactionsPayload['data']>(
    async () => parseTransactions(await backend.transactions(filters, { offset: route.offset, ...(route.search ? { search: route.search } : {}), status: route.status })),
    [filters.fromUtc, filters.toUtc, filters.agent, route.offset, route.search, route.status]
  );
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          navigate({ search: search.trim(), offset: 0 });
        }}
      >
        <label className="text-xs text-[#8ea0c4]">
          Transaction ID starts with
          <input value={search} onChange={(e) => setSearch(e.target.value.replace(/[^0-9a-fA-F-]/g, '').slice(0, 36))} className="mt-1 block w-72 rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm text-[#e6ecf8]" placeholder="e.g. 3f6c2a10" inputMode="text" />
        </label>
        <label className="text-xs text-[#8ea0c4]">
          Status
          <select value={route.status} onChange={(e) => navigate({ status: e.target.value as StatusFilter, offset: 0 })} className="mt-1 block rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm text-[#e6ecf8]">
            {['all', 'ok', 'technical', 'business', 'both'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded bg-[#4cc2ff] px-3 py-1.5 text-sm font-medium text-[#0b1426] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          Search
        </button>
      </form>
      <section aria-label="Transactions" className="rounded-lg border border-[#223256] bg-[#111d36] p-4">
        <RemoteState status={r.status} code={r.code} stale={r.stale} asOfUtc={r.asOfUtc}>
          {r.data ? (
            r.data.rows.length === 0 ? (
              <p className="text-sm text-[#8ea0c4]">No transactions match the filters.</p>
            ) : (
              <>
                <DataTable
                  caption="Transactions"
                  rows={r.data.rows}
                  rowKey={(x) => x.transactionId}
                  onActivate={(x) => navigate({ page: 'trace', tx: x.transactionId, traceOffset: 0 })}
                  columns={[
                    { key: 'start', header: 'Started (UTC)', render: (x) => fmtUtc(x.startTime), sort: (x) => x.startTime },
                    { key: 'id', header: 'Transaction', render: (x) => shortId(x.transactionId) },
                    { key: 'agents', header: 'Agent calls', align: 'right', render: (x) => fmtInt(x.agentCalls), sort: (x) => x.agentCalls },
                    { key: 'model', header: 'Model', render: (x) => x.model || '–' },
                    { key: 'status', header: 'Status', render: (x) => <StatusBadge kind={x.status} />, sort: (x) => x.status },
                    { key: 'tokens', header: 'Tokens', align: 'right', render: (x) => fmtInt(x.totalTokens), sort: (x) => x.totalTokens },
                    { key: 'dur', header: 'Duration', align: 'right', render: (x) => fmtDuration(x.handlingMs), sort: (x) => x.handlingMs },
                    { key: 'err', header: 'Error spans', align: 'right', render: (x) => fmtInt(x.errorSpans), sort: (x) => x.errorSpans },
                  ]}
                />
                <nav aria-label="Pagination" className="mt-3 flex items-center justify-between text-xs text-[#8ea0c4]">
                  <span>
                    {fmtInt(r.data.offset + 1)}–{fmtInt(Math.min(r.data.offset + PAGE, r.data.totalMatching))} of {fmtInt(r.data.totalMatching)}
                  </span>
                  <span className="flex gap-2">
                    <button type="button" disabled={route.offset === 0} onClick={() => navigate({ offset: Math.max(0, route.offset - PAGE) })} className="rounded border border-[#223256] px-2 py-1 disabled:opacity-40">
                      Previous
                    </button>
                    <button type="button" disabled={route.offset + PAGE >= r.data.totalMatching} onClick={() => navigate({ offset: route.offset + PAGE })} className="rounded border border-[#223256] px-2 py-1 disabled:opacity-40">
                      Next
                    </button>
                  </span>
                </nav>
              </>
            )
          ) : null}
        </RemoteState>
      </section>
    </div>
  );
}

const LAYER_W = 90;
const ROW_H = 18;

function TraceGraph({ spans }: { spans: TracePayload['data']['spans'] }) {
  const maxDepth = Math.max(0, ...spans.map((s) => s.depth));
  const index = new Map(spans.map((s, i) => [s.spanId, i] as const));
  const w = (maxDepth + 1) * LAYER_W + 40;
  const h = spans.length * ROW_H + 20;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Span call graph: columns are hierarchy depth, rows are span order" className="h-auto w-full max-w-3xl">
      {spans.map((s, i) => {
        const p = index.get(s.parentSpanId);
        if (p === undefined) return null;
        const ps = spans[p]!;
        return <line key={`e-${s.spanId}`} x1={ps.depth * LAYER_W + 20} y1={p * ROW_H + 14} x2={s.depth * LAYER_W + 20} y2={i * ROW_H + 14} stroke={COLORS.grid} strokeWidth={1} />;
      })}
      {spans.map((s, i) => (
        <circle key={s.spanId} cx={s.depth * LAYER_W + 20} cy={i * ROW_H + 14} r={4} fill={s.success ? (s.parentPresent ? COLORS.cyan : COLORS.muted) : COLORS.red}>
          <title>{`#${s.order} depth ${s.depth} ${s.name} · ${fmtDuration(s.durationMs)}${s.success ? '' : ' · FAILED'}${s.parentPresent ? '' : ' · parent not in table'}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export function TracePage() {
  const { filters, backend } = useData();
  const { route, navigate } = useRoute();
  const r = useRemote<TracePayload['data']>(async () => parseTrace(await backend.trace(route.tx ?? '', route.traceOffset, filters)), [route.tx, route.traceOffset, filters.fromUtc, filters.toUtc, filters.agent], Boolean(route.tx));

  if (!route.tx) {
    return (
      <section aria-label="Trace" className="rounded-lg border border-[#223256] bg-[#111d36] p-6 text-sm text-[#8ea0c4]">
        Select a transaction in the Transaction Explorer, Transactions, Tokens or Failures view to open its trace.
      </section>
    );
  }
  const d = r.data;
  const repeated = d ? Object.entries(d.spans.reduce<Record<string, number>>((a, s) => ((a[s.name] = (a[s.name] ?? 0) + 1), a), {})).filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).slice(0, 3) : [];
  const gaps = d ? d.spans.filter((s) => !s.parentPresent).length : 0;
  return (
    <div className="space-y-4">
      <RemoteState status={r.status} code={r.code} stale={r.stale} asOfUtc={r.asOfUtc}>
        {d ? (
          <>
            <KpiStrip>
              <Kpi label="Transaction" value={shortId(d.transactionId)} hint={fmtUtc(d.summary.startTime) + ' UTC'} />
              <Kpi label="Spans" value={fmtInt(d.totalSpans)} hint={`max depth ${d.summary.maxDepth}`} />
              <Kpi label="Handling time" value={fmtDuration(d.summary.handlingMs)} />
              <Kpi label="Agent / LLM calls" value={`${fmtInt(d.summary.agentCalls)} / ${fmtInt(d.summary.llmCalls)}`} />
              <Kpi label="LLM tokens" value={fmtInt(d.summary.totalTokens)} />
              <Kpi label="Error spans" value={fmtInt(d.summary.errorSpans)} tone={d.summary.errorSpans > 0 ? 'warn' : 'good'} />
            </KpiStrip>
            <section aria-label="Cues" className="rounded-lg border border-[#223256] bg-[#111d36] p-4 text-xs text-[#8ea0c4]">
              <h2 className="mb-1 text-sm font-semibold text-[#e6ecf8]">Cues on this page of spans (deterministic rules, not root-cause analysis)</h2>
              <ul className="list-disc pl-5">
                <li>{fmtInt(d.spans.filter((s) => !s.success).length)} failed span(s) highlighted in red.</li>
                <li>{fmtInt(gaps)} span(s) reference a parent that is not present in the table (parent gap).</li>
                {repeated.map(([name, n]) => (
                  <li key={name}>
                    Repeated operation (≥5 on this page): {name.slice(0, 60)} × {n}
                  </li>
                ))}
              </ul>
            </section>
            <div className="grid gap-4 xl:grid-cols-[1fr_auto]">
              <section aria-label="Span tree" className="rounded-lg border border-[#223256] bg-[#111d36] p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#e6ecf8]">Span tree (ordered by span_order, indented by depth)</h2>
                <DataTable
                  caption="Span tree"
                  rows={d.spans}
                  rowKey={(s) => `${s.order}|${s.spanId}`}
                  columns={[
                    { key: 'order', header: '#', align: 'right', render: (s) => s.order },
                    { key: 'name', header: 'Operation', render: (s) => <span style={{ paddingLeft: `${s.depth * 12}px` }} className={s.success ? '' : 'text-[#f0616d]'} title={`${s.name} → ${s.target}`}>{s.depth > 0 ? '└ ' : ''}{s.operation !== 'null' ? s.operation : s.name.slice(0, 60)}{s.parentPresent ? '' : ' ⚠'}</span> },
                    { key: 'type', header: 'Type', render: (s) => s.dependencyType },
                    { key: 'dur', header: 'Duration', align: 'right', render: (s) => fmtDuration(s.durationMs), sort: (s) => s.durationMs },
                    { key: 'tok', header: 'Tokens', align: 'right', render: (s) => (s.tokens ? fmtInt(s.tokens) : '–') },
                    { key: 'code', header: 'Result', align: 'right', render: (s) => (s.success ? s.resultCode : <span className="text-[#f0616d]">{s.resultCode} failed</span>) },
                    { key: 'msg', header: 'Exception', render: (s) => (s.message && s.message !== 'null' ? s.message : '–') },
                  ]}
                />
                <nav aria-label="Span pagination" className="mt-3 flex items-center justify-between text-xs text-[#8ea0c4]">
                  <span>
                    Spans {fmtInt(d.offset + 1)}–{fmtInt(Math.min(d.offset + TRACE_PAGE, d.totalSpans))} of {fmtInt(d.totalSpans)}
                  </span>
                  <span className="flex gap-2">
                    <button type="button" disabled={route.traceOffset === 0} onClick={() => navigate({ traceOffset: Math.max(0, route.traceOffset - TRACE_PAGE) })} className="rounded border border-[#223256] px-2 py-1 disabled:opacity-40">
                      Previous
                    </button>
                    <button type="button" disabled={route.traceOffset + TRACE_PAGE >= d.totalSpans} onClick={() => navigate({ traceOffset: route.traceOffset + TRACE_PAGE })} className="rounded border border-[#223256] px-2 py-1 disabled:opacity-40">
                      Next
                    </button>
                  </span>
                </nav>
              </section>
              <section aria-label="Call graph" className="rounded-lg border border-[#223256] bg-[#111d36] p-4">
                <h2 className="mb-2 text-sm font-semibold text-[#e6ecf8]">Call graph</h2>
                <TraceGraph spans={d.spans} />
                <p className="mt-1 text-xs text-[#8ea0c4]">Cyan: ok · grey: parent not in table · red: failed. Edges only where the parent span is present.</p>
              </section>
            </div>
          </>
        ) : null}
      </RemoteState>
    </div>
  );
}
