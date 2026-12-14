import { useCallback, useEffect, useMemo, useState } from 'react';
import { liveBackend, type Backend, type Filters } from '@/lib/api';
import { DataProvider, useData } from '@/lib/data';
import { fmtUtc } from '@/lib/format';
import { buildHash, dayAfter, dayStart, inclusiveEndDate, PAGES, PAGE_LABELS, parseHash, toDateInput, DEFAULT_RANGE, type Page, type RouteState } from '@/lib/route';
import { RouteContext, useRoute } from '@/lib/route-context';
import { PAGE_KEYS } from '@/lib/page-keys';
import { AskPanel, UserChip } from '@/components/obs/AskPanel';
import { ExecutivePage, FailuresPage, LatencyPage, TokensPage, TransactionsPage } from '@/pages/Dashboards';
import { ExplorerPage, TracePage } from '@/pages/Explorer';

// Agents present in the source table (agent_name on invoke_agent spans). The filter scopes transactions that invoked the agent.
const AGENT_FILTER_NOTE = 'Scopes to transactions that invoked the agent';

function renderPage(page: Page) {
  switch (page) {
    case 'executive':
      return <ExecutivePage />;
    case 'transactions':
      return <TransactionsPage />;
    case 'tokens':
      return <TokensPage />;
    case 'failures':
      return <FailuresPage />;
    case 'latency':
      return <LatencyPage />;
    case 'explorer':
      return <ExplorerPage />;
    case 'trace':
      return <TracePage />;
  }
}

function FilterBar({ agents }: { agents: string[] }) {
  const { route, navigate } = useRoute();
  const setDate = (kind: 'from' | 'to', value: string) => {
    const iso = kind === 'from' ? dayStart(value) : dayAfter(value);
    if (iso) navigate(kind === 'from' ? { fromUtc: iso, offset: 0 } : { toUtc: iso, offset: 0 });
  };
  const bad = Date.parse(route.fromUtc) >= Date.parse(route.toUtc);
  return (
    <form className="flex flex-wrap items-end gap-3 text-xs text-[#8ea0c4]" aria-label="Global filters" onSubmit={(e) => e.preventDefault()}>
      <label>
        From (UTC)
        <input type="date" value={toDateInput(route.fromUtc)} onChange={(e) => setDate('from', e.target.value)} className="mt-1 block rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm text-[#e6ecf8]" />
      </label>
      <label>
        To (UTC, inclusive)
        <input type="date" value={inclusiveEndDate(route.toUtc)} onChange={(e) => setDate('to', e.target.value)} className="mt-1 block rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm text-[#e6ecf8]" />
      </label>
      <label title={AGENT_FILTER_NOTE}>
        Agent
        <select value={route.agent ?? ''} onChange={(e) => navigate({ agent: e.target.value || undefined, offset: 0 })} className="mt-1 block max-w-56 rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm text-[#e6ecf8]">
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => navigate({ ...DEFAULT_RANGE, agent: undefined, offset: 0 })} className="rounded border border-[#223256] px-2 py-1 hover:text-white">
        Full data range
      </button>
      {bad ? (
        <span role="alert" className="text-[#f0616d]">
          Start must be before end.
        </span>
      ) : null}
    </form>
  );
}

function Header() {
  const { refreshing, lastRefreshUtc, failures, ensure, filters } = useData();
  const { route, navigate } = useRoute();
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#223256] bg-[#0e182e] px-4 py-2">
      <div className="flex items-center gap-3">
        <h1 className="text-base font-semibold text-[#e6ecf8]">Observability Agent Console</h1>
        <span className="rounded bg-[#1a2a4a] px-2 py-0.5 text-xs text-[#8ea0c4]">Times in UTC</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#8ea0c4]">
        <span>Data as of {lastRefreshUtc ? `${fmtUtc(lastRefreshUtc)} UTC` : '–'}</span>
        <span className={failures > 0 ? 'text-[#f5b73b]' : 'text-[#3ecf8e]'} role="status">
          Source: {failures > 0 ? `degraded (${failures})` : 'healthy'}
        </span>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => { if (route.page !== 'explorer' && route.page !== 'trace') void ensure(PAGE_KEYS[route.page], true); else navigate({}); }}
          className="rounded border border-[#223256] px-2 py-1 hover:text-white disabled:opacity-50"
          aria-label={`Refresh data for ${fmtUtc(filters.fromUtc)} to ${fmtUtc(filters.toUtc)}`}
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
        <button type="button" onClick={() => navigate({ ask: !route.ask })} aria-pressed={route.ask} className={`rounded border px-2 py-1 ${route.ask ? 'border-[#4cc2ff] text-[#4cc2ff]' : 'border-[#223256] hover:text-white'}`}>
          Ask Observability
        </button>
        <UserChip />
      </div>
    </header>
  );
}

function Shell({ agents }: { agents: string[] }) {
  const { route, navigate } = useRoute();
  const content = renderPage(route.page);
  return (
    <div className="flex min-h-screen flex-col bg-[#0b1426] text-[#e6ecf8]">
      <Header />
      <div className="flex flex-1">
        <nav aria-label="Views" className="hidden w-48 shrink-0 border-r border-[#223256] bg-[#0e182e] p-2 md:block">
          <ul className="space-y-1">
            {PAGES.map((p) => (
              <li key={p}>
                <a
                  href={buildHash({ ...route, page: p, offset: 0, traceOffset: 0 })}
                  aria-current={route.page === p ? 'page' : undefined}
                  className={`block rounded px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4cc2ff] ${route.page === p ? 'bg-[#1b2e55] text-white' : 'text-[#8ea0c4] hover:bg-[#13213f]'}`}
                >
                  {PAGE_LABELS[p]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 space-y-4 p-4">
          <nav aria-label="Views (compact)" className="md:hidden">
            <label className="text-xs text-[#8ea0c4]">
              View
              <select value={route.page} onChange={(e) => navigate({ page: e.target.value as Page, offset: 0, traceOffset: 0 })} className="ml-2 rounded border border-[#223256] bg-[#0b1426] px-2 py-1 text-sm">
                {PAGES.map((p) => (
                  <option key={p} value={p}>
                    {PAGE_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
          </nav>
          <FilterBar agents={agents} />
          <h2 className="text-lg font-semibold">{PAGE_LABELS[route.page]}</h2>
          {content}
        </main>
        {route.ask ? <AskPanel onClose={() => navigate({ ask: false })} /> : null}
      </div>
    </div>
  );
}

/** Reads the current hash into route state and writes updates back, so every view and filter set is deep-linkable. */
export function Console({ backend = liveBackend }: { backend?: Backend }) {
  const [route, setRoute] = useState<RouteState>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const navigate = useCallback((patch: Partial<RouteState>) => {
    const next = { ...parseHash(window.location.hash), ...patch };
    window.location.hash = buildHash(next);
  }, []);
  const filters: Filters = useMemo(() => ({ fromUtc: route.fromUtc, toUtc: route.toUtc, ...(route.agent ? { agent: route.agent } : {}) }), [route.fromUtc, route.toUtc, route.agent]);
  const ctx = useMemo(() => ({ route, navigate }), [route, navigate]);
  return (
    <RouteContext.Provider value={ctx}>
      <DataProvider backend={backend} filters={filters}>
        <AgentsShell />
      </DataProvider>
    </RouteContext.Provider>
  );
}

/** The agent filter options come from the validated agents contract, never a hard-coded list. */
function AgentsShell() {
  const { slot, ensure } = useData();
  useEffect(() => {
    void ensure(['agents']);
  }, [ensure]);
  const agents = slot('agents').data?.map((a) => a.agent) ?? [];
  const { route } = useRoute();
  const merged = route.agent && !agents.includes(route.agent) ? [route.agent, ...agents] : agents;
  return <Shell agents={merged} />;
}
