import { useMemo, useState } from 'react';
import type { Trace } from '@rayfin-app/functions/contracts';
import { errorText, parseTrace, parseTransactions, type Backend, type SupportFiltersInput } from '@/lib/api';
import { useRemote } from '@/lib/remote';
import { bigNumber, fmtSeconds } from '@/lib/support-metrics';
import type { SupportState } from '@/lib/support-state';
import { JsonTree } from '@/components/json-tree';
import { Card, Empty, inputCls, Skeleton } from '@/components/ui';

type Props = { backend: Backend; filters: SupportFiltersInput | null; state: SupportState; update: (patch: Partial<SupportState>) => void };

const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const KIND_COLORS: Record<string, string> = { Root: '#ffb02e', Invoke: '#ffd23f', Agent: '#4a90ff', LLM: '#b56cff', Tool: '#22c8dc', SQL: '#a3e635', Auth: '#ff7ac6', HTTP: '#8fa3d4', Exception: '#ff3b4d', Other: '#6b7ab3' };
const INITIAL_SPANS = 300;
const SEVERITY_COLORS: Record<string, string> = { Anomaly: '#ff5a6e', Normal: '#3ddc84', 'No baseline': '#8fa3d4' };

function Tile({ label, value, color, sub }: { label: string; value: string; color: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-sm bg-[#0b1b4d] p-2" style={{ borderLeft: `3px solid ${color}` }}>
      <div className="truncate text-lg font-semibold" style={{ color }} title={value}>{value}</div>
      <div className="text-[10px] font-bold tracking-wide text-[#b9c7f0]">{label}</div>
      {sub ? <div className="truncate text-[10px] text-[#8fa3d4]" title={sub}>{sub}</div> : null}
    </div>
  );
}

function Summary({ t }: { t: Trace }) {
  const s = t.summary;
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
      <Tile label="DATE" value={s.day} color="#3ddc84" />
      <Tile label="APP UNIQUE ID" value={s.appUniqueId || '–'} color="#22c8dc" />
      <Tile label="TXN STATUS" value={s.failed ? 'FAIL' : 'SUCCESS'} color={s.failed ? '#ff5a6e' : '#3ddc84'} sub={s.failureType || undefined} />
      <Tile label="DURATION" value={fmtSeconds(s.durationSeconds)} color="#22c8dc" />
      <Tile label="CLIENT" value={s.client} color="#4a90ff" />
      <Tile label="APP" value={s.app} color="#b56cff" />
      <Tile label="USE CASE" value={s.useCase} color="#b56cff" />
      <Tile label="AGENTS" value={String(s.agents)} color="#ffb02e" sub={`${s.agentCalls} calls`} />
      <Tile label="MODELS" value={String(s.models)} color="#ffb02e" />
      <Tile label="TOKENS" value={bigNumber(s.totalTokens)} color="#4a90ff" sub={`in ${bigNumber(s.inputTokens)} · out ${bigNumber(s.outputTokens)}`} />
      <Tile label="ERROR SPANS" value={String(s.failedSpans)} color={s.failedSpans ? '#ff5a6e' : '#3ddc84'} sub={`of ${s.spans} spans`} />
      <Tile label="ENVIRONMENT" value={s.environment} color="#8fa3d4" />
      <Tile label="DRIFT TYPE" value="–" color="#b56cff" sub="not available in this data" />
    </div>
  );
}

function Checks({ t }: { t: Trace }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Agent anomaly checks</caption>
        <thead className="text-[#8fa3d4]">
          <tr>{['CHECK', 'SEVERITY', 'ACTUAL', 'EXPECTED (P95 / BASELINE)', 'VARIANCE', 'DETAILS'].map((h) => <th key={h} scope="col" className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {t.checks.map((c) => (
            <tr key={c.check} className="border-b border-[#13245f]">
              <th scope="row" className="px-2 py-1.5 text-left font-semibold">{c.check}</th>
              <td className="px-2 py-1.5 font-semibold" style={{ color: SEVERITY_COLORS[c.severity] ?? '#e8eeff' }}>{c.severity}</td>
              <td className="px-2 py-1.5 tabular-nums">{c.actual}</td>
              <td className="px-2 py-1.5">{c.expected}</td>
              <td className="px-2 py-1.5 tabular-nums">{c.variance}</td>
              <td className="px-2 py-1.5 text-[#b9c7f0]">{c.details}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const treePrefix = (depth: number): string => (depth <= 0 ? '' : `${'│  '.repeat(depth - 1)}├─ `);

function SpanTrace({ t }: { t: Trace }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [flowDesc, setFlowDesc] = useState(false);
  // Flow # is the position in the original span order, kept when the list is searched or re-sorted.
  const spans = useMemo(() => {
    const q = query.trim().toLowerCase();
    const numbered = t.spans.map((s, i) => ({ s, flow: i + 1 }));
    const matched = q ? numbered.filter(({ s }) => `${s.name} ${s.errorMessage} ${s.agent} ${s.model} ${s.raw}`.toLowerCase().includes(q)) : numbered;
    return flowDesc ? [...matched].reverse() : matched;
  }, [t.spans, query, flowDesc]);
  const shown = all ? spans : spans.slice(0, INITIAL_SPANS);
  return (
    <div>
      <ul aria-label="Span types" className="mb-2 flex flex-wrap gap-3 text-[11px] text-[#b9c7f0]">
        {Object.entries(KIND_COLORS).map(([k, c]) => <li key={k} className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: c }} />{k}</li>)}
      </ul>
      <label className="mb-2 block text-xs font-semibold">
        Search span tree and raw JSON
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={inputCls} />
      </label>
      {t.truncated ? <p role="status" className="mb-2 text-xs text-[#f5b73b]">This transaction has {t.summary.spans.toLocaleString('en-US')} spans; the first 2,000 are shown.</p> : null}
      <div className="max-h-[36rem] overflow-auto">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">Span trace</caption>
          <thead className="sticky top-0 z-10 bg-[#0b1b4d] text-[#8fa3d4]">
            <tr>
              {['#', 'SPAN TREE', 'TIME', 'STATUS', 'ERROR TYPE', 'ERROR MESSAGE', 'DURATION (MS)', 'DEP TYPE', 'AGENT', 'MODEL', 'TOKENS', 'IN', 'OUT'].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-2 py-1.5 font-medium">{h}</th>)}
              <th scope="col" aria-sort={flowDesc ? 'descending' : 'ascending'} className="whitespace-nowrap px-2 py-1.5 font-medium">
                <button type="button" onClick={() => setFlowDesc((d) => !d)} className="hover:text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">FLOW # {flowDesc ? '▼' : '▲'}</button>
              </th>
              <th scope="col" className="whitespace-nowrap px-2 py-1.5 font-medium">RAW JSON</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ s, flow }, i) => (
              <tr key={`${s.spanId}-${s.spanOrder}`} className="border-b border-[#13245f] align-top" style={s.success ? undefined : { background: 'rgba(255,59,77,0.08)' }}>
                <td className="px-2 py-1 tabular-nums">{i + 1}</td>
                <td className="whitespace-nowrap px-2 py-1 font-mono text-[11px]"><span className="whitespace-pre text-[#6b7ab3]">{treePrefix(s.depth)}</span><span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: KIND_COLORS[s.spanKind] ?? KIND_COLORS['Other'] }} /><span title={`${s.spanKind}: ${s.name}`}>{s.name.length > 70 ? `${s.name.slice(0, 70)}…` : s.name}</span></td>
                <td className="whitespace-nowrap px-2 py-1 tabular-nums">{s.clock}</td>
                <td className="px-2 py-1 font-semibold" style={{ color: s.success ? '#3ddc84' : '#ff5a6e' }}><span aria-label={s.success ? 'success' : 'failed'}>{s.success ? '✓' : '✗'}</span></td>
                <td className="px-2 py-1 text-[#ff7b8a]">{s.errorType || '–'}</td>
                <td className="max-w-[14rem] truncate px-2 py-1 text-[#ff7b8a]" title={s.errorMessage}>{s.errorMessage || '–'}</td>
                <td className="px-2 py-1 text-right tabular-nums">{s.durationMs.toLocaleString('en-US')}</td>
                <td className="px-2 py-1">{s.depType || '–'}</td>
                <td className="px-2 py-1">{s.agent || '–'}</td>
                <td className="px-2 py-1">{s.model || '–'}</td>
                <td className="px-2 py-1 text-right tabular-nums">{s.totalTokens}</td>
                <td className="px-2 py-1 text-right tabular-nums">{s.inputTokens}</td>
                <td className="px-2 py-1 text-right tabular-nums">{s.outputTokens}</td>
                <td className="px-2 py-1 text-right tabular-nums">{flow}</td>
                <td className="min-w-[22rem] px-2 py-1"><JsonTree text={s.raw} label={`Raw JSON for span ${flow}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!all && spans.length > INITIAL_SPANS ? (
        <button type="button" onClick={() => setAll(true)} className="mt-2 rounded border border-[#3a56b3] px-3 py-1 text-xs hover:bg-[#13296f]">Show all {spans.length.toLocaleString('en-US')} spans</button>
      ) : null}
    </div>
  );
}

export function DeepDiveTab({ backend, filters, state, update }: Props) {
  const [invalid, setInvalid] = useState(false);
  const valid = GUID.test(state.tx);
  const trace = useRemote(async () => parseTrace(await backend.supportTrace(state.tx)), state.tx || 'none', valid);

  const scope = filters ? { ...filters, viewBy: 'global' } : null;
  const request = scope ? { filters: scope, page: 1, pageSize: 15, status: 'FAILED' as const, drillDim: state.drillDim, drillName: state.drillName } : null;
  const recent = useRemote(async () => parseTransactions(await backend.supportTransactions(request!)), JSON.stringify(request), Boolean(request) && !state.tx);

  return (
    <div className="space-y-3">
      <Card title="Select Transaction ID">
        <form
          key={state.tx}
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const value = String(new FormData(e.currentTarget).get('tx') ?? '').trim();
            // An invalid id is never put in the URL (the URL parser would drop it); the error stays visible here.
            setInvalid(!GUID.test(value));
            if (GUID.test(value)) update({ tx: value });
          }}
        >
          <label className="block min-w-[20rem] flex-1 text-xs font-semibold">
            Transaction ID
            <input name="tx" defaultValue={state.tx} onChange={() => setInvalid(false)} placeholder="00000000-0000-0000-0000-000000000000" spellCheck={false} className={`${inputCls} font-mono`} />
          </label>
          <button type="submit" className="rounded border border-[#3a56b3] px-3 py-1.5 text-sm hover:bg-[#13296f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">Load</button>
        </form>
        {invalid ? <p role="alert" className="mt-2 text-xs text-[#ff7b8a]">{errorText('invalid_transaction_id')}</p> : null}
      </Card>

      {!state.tx ? (
        <Card title="Recent failed transactions">
          {recent.status === 'loading' ? <Skeleton /> : null}
          {recent.status === 'error' ? <p role="alert" className="text-sm text-[#ff7b8a]">{errorText(recent.code)}</p> : null}
          {recent.data ? (
            recent.data.rows.length ? (
              <ul className="space-y-1 text-xs">
                {recent.data.rows.map((r) => (
                  <li key={r.transactionId}>
                    <button type="button" onClick={() => update({ tx: r.transactionId })} className="w-full rounded px-2 py-1 text-left hover:bg-[#13245f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]">
                      <span className="font-mono">{r.transactionId}</span> <span className="text-[#8fa3d4]">· {r.startedAt.replace('T', ' ').replace('Z', ' UTC')} · {r.agent || r.app} · {r.failureType || 'failed'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No failed transactions for the selected filters. Enter a transaction ID above, or pick one in the Explorer.</Empty>
            )
          ) : null}
        </Card>
      ) : null}

      {valid && trace.status === 'loading' ? <Skeleton /> : null}
      {valid && trace.status === 'error' ? <p role="alert" className="py-2 text-sm text-[#ff7b8a]">{errorText(trace.code)}</p> : null}
      {valid && trace.data ? (
        <>
          {trace.stale ? <p role="status" className="rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">Showing the last good data. Refresh failed: {errorText(trace.code)}</p> : null}
          <Card title="Transaction summary"><Summary t={trace.data} /></Card>
          <Card title="Agent Anomaly Checks">
            <p className="mb-1 text-[11px] text-[#8fa3d4]">Latency, tokens and repeats compared with the 28-day history of the same application in this data (P95 baseline). Path has no baseline because the data carries no expected flow.</p>
            <Checks t={trace.data} />
          </Card>
          <Card title="Span Trace"><SpanTrace t={trace.data} /></Card>
        </>
      ) : null}
    </div>
  );
}
