import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppNav } from '@/components/app-nav';
import { defaultBackend, errorText, parseDashboard, parseFilterOptions, type Backend } from '@/lib/api';
import { buildHash, parseHash, PRESET_LABELS, rangeError, toFilters, type FilterState, type Preset } from '@/lib/filters';
import { useRemote } from '@/lib/remote';
import { big, C, HorizontalBars, SmoothChart, StackedTrend } from '@/components/charts';
import { DataTable, type Column } from '@/components/table';
import type { Dashboard } from '@rayfin-app/functions/contracts';

const fmt = (n: number) => n.toLocaleString('en-US');
const pct = (r: number | null) => (r === null ? '–' : `${(r * 100).toFixed(2)}%`);
const fullDate = (iso: string) => iso.replace('T', ' ').replace('Z', ' UTC');

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-md border border-[#1d2f6e] bg-[#0b1b4d] p-3 ${className}`}>
      <h2 className="mb-1 text-[13px] font-semibold text-[#e8eeff]">{title}</h2>
      {children}
    </section>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-live="polite" data-testid="panel-loading" className="animate-pulse py-4">
      <div className="mx-auto h-10 w-24 rounded bg-[#13245f]" />
      <span className="sr-only">Loading</span>
    </div>
  );
}

type View = { status: 'loading' | 'ready' | 'error'; data?: Dashboard; code?: string };

/** Shows loading / error / content for a card; children render only with validated data. */
function Body({ view, children }: { view: View; children: (d: Dashboard) => ReactNode }) {
  if (view.status === 'loading') return <Skeleton />;
  if (view.status === 'error' || !view.data) return <p role="alert" className="py-4 text-sm text-[#ff7b8a]">{errorText(view.code)}</p>;
  return <>{children(view.data)}</>;
}

function EntityTile({ title, color, view, pick }: { title: string; color: string; view: View; pick: (d: Dashboard) => Dashboard['kpis']['applications'] }) {
  return (
    <Card title={title}>
      <Body view={view}>
        {(d) => {
          const e = pick(d);
          return (
            <div>
              <div className="py-2 text-center text-5xl font-semibold" style={{ color }}>{fmt(e.total)}</div>
              <dl className="space-y-1 text-xs text-[#8fa3d4]">
                <div className="flex justify-between"><dt>Active / Inactive</dt><dd className="tabular-nums text-[#e8eeff]">{e.active} / {e.inactive}</dd></div>
                <div className="flex justify-between"><dt>New in selected period</dt><dd className="tabular-nums text-[#e8eeff]">{e.newInPeriod}</dd></div>
              </dl>
            </div>
          );
        }}
      </Body>
    </Card>
  );
}

function BigNumber({ title, color, view, value }: { title: string; color: string; view: View; value: (d: Dashboard) => string }) {
  return (
    <Card title={title} className="min-h-[7.5rem]">
      <Body view={view}>{(d) => <div className="py-4 text-center text-5xl font-semibold" style={{ color }}>{value(d)}</div>}</Body>
    </Card>
  );
}

const clientColumns: Column<Dashboard['topClients'][number]>[] = [
  { key: 'client', header: 'Client', render: (r) => r.client, sort: (r) => r.client },
  { key: 'total', header: 'Total Tokens', align: 'right', render: (r) => fmt(r.totalTokens), sort: (r) => r.totalTokens },
  { key: 'in', header: 'Input Tokens', align: 'right', render: (r) => fmt(r.inputTokens), sort: (r) => r.inputTokens },
  { key: 'out', header: 'Output Tokens', align: 'right', render: (r) => fmt(r.outputTokens), sort: (r) => r.outputTokens },
  { key: 'tx', header: 'Transaction Volume', align: 'right', render: (r) => fmt(r.transactionVolume), sort: (r) => r.transactionVolume },
  { key: 'avg', header: 'Avg Tokens/Transaction', align: 'right', render: (r) => fmt(r.avgTokensPerTransaction), sort: (r) => r.avgTokensPerTransaction },
];

const appColumns: Column<Dashboard['activeClientsByApplication'][number]>[] = [
  { key: 'app', header: 'Application', render: (r) => r.application, sort: (r) => r.application },
  { key: 'clients', header: 'Active Clients', align: 'right', render: (r) => fmt(r.activeClients), sort: (r) => r.activeClients },
  { key: 'agents', header: 'Active Agents', align: 'right', render: (r) => fmt(r.activeAgents), sort: (r) => r.activeAgents },
  { key: 'tx', header: 'Transaction Volume', align: 'right', render: (r) => fmt(r.transactionVolume), sort: (r) => r.transactionVolume },
  { key: 'total', header: 'Total Tokens', align: 'right', render: (r) => fmt(r.totalTokens), sort: (r) => r.totalTokens },
  { key: 'in', header: 'Input Tokens', align: 'right', render: (r) => fmt(r.inputTokens), sort: (r) => r.inputTokens },
  { key: 'out', header: 'Output Tokens', align: 'right', render: (r) => fmt(r.outputTokens), sort: (r) => r.outputTokens },
  { key: 'avg', header: 'Avg Tokens/Transaction', align: 'right', render: (r) => fmt(r.avgTokensPerTransaction), sort: (r) => r.avgTokensPerTransaction },
];

const inputCls = 'mt-1 block w-full rounded border border-[#2a3f86] bg-[#0b1b4d] px-2 py-1.5 text-sm text-[#e8eeff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc]';

function Select({ label, value, options, onChange }: { label: string; value: string | null; options: string[]; onChange: (v: string | null) => void }) {
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label className="block text-xs font-semibold text-[#e8eeff]">
      {label}
      <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={inputCls}>
        <option value="">All</option>
        {all.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function EventDashboard({ backend = defaultBackend, now: nowProp }: { backend?: Backend; now?: Date }) {
  const [state, setState] = useState<FilterState>(() => parseHash(window.location.hash));
  const [now] = useState(() => nowProp ?? new Date());
  const [panelOpen, setPanelOpen] = useState(true);

  useEffect(() => {
    const onHash = () => setState(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const update = (patch: Partial<FilterState>) => {
    const next = { ...state, ...patch };
    setState(next);
    window.location.hash = buildHash(next);
  };

  const options = useRemote(async () => parseFilterOptions(await backend.filterOptions()), 'filters');
  const filters = useMemo(() => toFilters(state, now, options.data?.dataMinUtc ?? null, options.data?.dataMaxUtc ?? null), [state, now, options.data]);
  const err = rangeError(state);
  const waitingForRange = state.preset === 'full' && !filters && options.status !== 'error';
  const key = filters ? JSON.stringify(filters) : 'none';
  const dash = useRemote(async () => parseDashboard(await backend.dashboard(filters!)), key, Boolean(filters) && !err);

  const view: View = waitingForRange || (!filters && !err) ? { status: 'loading' } : err ? { status: 'error', code: 'invalid_range' } : { status: dash.status, ...(dash.data ? { data: dash.data } : {}), ...(dash.code ? { code: dash.code } : {}) };
  const chips = [
    ['Date Range', state.preset === 'custom' ? `${state.from || '…'} – ${state.to || '…'}` : PRESET_LABELS[state.preset]],
    ...(state.environment ? [['Environment', state.environment]] : []),
    ...(state.client ? [['Client', state.client]] : []),
    ...(state.application ? [['Application', state.application]] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#071238] text-[#e8eeff]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#0a1f6b] px-4 py-2">
        <h1 className="text-lg font-bold">Event Dashboard</h1>
        <div className="flex items-center gap-3 text-xs text-[#b9c7f0]">
          <span>{dash.data ? `Data as of ${fullDate(dash.data.asOfUtc)}` : 'Times in UTC'}</span>
          <button type="button" onClick={dash.reload} disabled={dash.refreshing} className="rounded border border-[#3a56b3] px-2 py-1 hover:bg-[#13296f] disabled:opacity-50">{dash.refreshing ? 'Refreshing…' : 'Refresh'}</button>
        </div>
      </header>
      <AppNav current="executive" />
      <div className="flex flex-1">
        {panelOpen ? (
          <aside aria-label="Global filters" className="w-52 shrink-0 space-y-3 border-r border-[#1d2f6e] bg-[#08164a] p-3">
            <div className="flex items-center justify-between"><h2 className="text-xs font-bold">Global filters</h2><button type="button" aria-label="Collapse filters" onClick={() => setPanelOpen(false)} className="text-[#8fa3d4] hover:text-white">‹</button></div>
            <fieldset className="space-y-2 rounded border border-[#1d2f6e] p-2">
              <legend className="px-1 text-xs font-semibold">Date Range</legend>
              <select aria-label="Date range" value={state.preset} onChange={(e) => update({ preset: e.target.value as Preset })} className={inputCls}>
                {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABELS[p]}</option>)}
              </select>
              {state.preset === 'custom' ? (
                <>
                  <label className="block text-[11px] text-[#8fa3d4]">From (UTC)<input type="date" value={state.from} onChange={(e) => update({ from: e.target.value })} className={inputCls} /></label>
                  <label className="block text-[11px] text-[#8fa3d4]">To (UTC, inclusive)<input type="date" value={state.to} onChange={(e) => update({ to: e.target.value })} className={inputCls} /></label>
                  {err ? <p role="alert" className="text-xs text-[#ff7b8a]">{err}</p> : null}
                </>
              ) : null}
            </fieldset>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Environment" value={state.environment} options={options.data?.environments ?? []} onChange={(v) => update({ environment: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Client" value={state.client} options={options.data?.clients ?? []} onChange={(v) => update({ client: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Application" value={state.application} options={options.data?.applications ?? []} onChange={(v) => update({ application: v })} /></div>
            {options.status === 'error' ? <p role="alert" className="text-xs text-[#ff7b8a]">Filter options unavailable: {errorText(options.code)}</p> : null}
          </aside>
        ) : (
          <button type="button" aria-label="Expand filters" onClick={() => setPanelOpen(true)} className="w-6 shrink-0 border-r border-[#1d2f6e] bg-[#08164a] text-[#8fa3d4] hover:text-white">›</button>
        )}
        <main className="min-w-0 flex-1 space-y-3 p-3">
          <ul aria-label="Applied filters" className="flex flex-wrap gap-2 text-[11px]">
            <li className="rounded border border-[#22c8dc] px-2 py-0.5">Global filters</li>
            {chips.map(([k, v]) => <li key={k} className="rounded bg-[#13296f] px-2 py-0.5"><span className="text-[#8fa3d4]">{k}:</span> <b>{v}</b></li>)}
          </ul>
          {dash.stale ? <p role="status" className="rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">Showing the last good data. Refresh failed: {errorText(dash.code)}</p> : null}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <EntityTile title="Total Applications" color="#3b8be8" view={view} pick={(d) => d.kpis.applications} />
            <EntityTile title="Total Agents" color="#1fd39a" view={view} pick={(d) => d.kpis.agents} />
            <EntityTile title="Total Clients" color="#ffd23f" view={view} pick={(d) => d.kpis.clients} />
            <EntityTile title="Total Use Cases" color="#22c8dc" view={view} pick={(d) => d.kpis.useCases} />
            <BigNumber title="Automation Success Rate %" color={C.green} view={view} value={(d) => pct(d.kpis.automationSuccessRate)} />
            <BigNumber title="Transaction Volume" color="#e040fb" view={view} value={(d) => big(d.kpis.transactionVolume)} />
            <BigNumber title="Total Token Consumption" color={C.orange} view={view} value={(d) => big(d.kpis.totalTokens)} />
            <BigNumber title="Token Output Ratio" color={C.cyan} view={view} value={(d) => pct(d.kpis.tokenOutputRatio)} />
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            <Card title="Transaction Volume Trend">
              <Body view={view}>{(d) => (d.daily.length ? <SmoothChart title="Transaction Volume Trend" unit="transactions per day" labels={d.daily.map((p) => p.date)} values={d.daily.map((p) => p.transactions)} color={C.blueLine} area /> : <Empty />)}</Body>
            </Card>
            <Card title="Token Consumption Trend">
              <Body view={view}>{(d) => (d.daily.length ? <StackedTrend title="Token Consumption Trend" unit="LLM tokens per day" labels={d.daily.map((p) => p.date)} input={d.daily.map((p) => p.inputTokens)} output={d.daily.map((p) => p.outputTokens)} /> : <Empty />)}</Body>
            </Card>
            <Card title="Automation Success Rate Trend">
              <Body view={view}>{(d) => (d.daily.some((p) => p.automationSuccessRate !== null) ? <SmoothChart title="Automation Success Rate Trend" unit="percent" labels={d.daily.map((p) => p.date)} values={d.daily.map((p) => (p.automationSuccessRate === null ? null : p.automationSuccessRate * 100))} color={C.green} zeroBased={false} maxCap={100} format={(n) => `${n.toFixed(2)}%`} /> : <Empty />)}</Body>
            </Card>
            <Card title="Transactions by Application">
              <Body view={view}>{(d) => (d.byApplication.length ? <HorizontalBars title="Transactions by Application" unit="transactions" rows={d.byApplication.map((r) => ({ label: r.application, value: r.transactions }))} /> : <Empty />)}</Body>
            </Card>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            <Card title="Top 10 Clients by Token Volume">
              <Body view={view}>{(d) => (d.topClients.length ? <DataTable caption="Top 10 clients by token volume" columns={clientColumns} rows={d.topClients} rowKey={(r) => r.client} defaultSort={{ key: 'total', dir: 'desc' }} /> : <Empty />)}</Body>
            </Card>
            <Card title="Active Clients by Application">
              <Body view={view}>{(d) => (d.activeClientsByApplication.length ? <DataTable caption="Active clients by application" columns={appColumns} rows={d.activeClientsByApplication} rowKey={(r) => r.application} defaultSort={{ key: 'tx', dir: 'desc' }} /> : <Empty />)}</Body>
            </Card>
          </div>
        </main>
      </div>
    </div>
  );
}

const Empty = () => <p className="py-4 text-sm text-[#8fa3d4]">No data for the selected filters.</p>;