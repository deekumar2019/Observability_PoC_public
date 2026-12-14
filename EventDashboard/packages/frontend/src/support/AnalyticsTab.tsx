import { useMemo } from 'react';
import type { SupportOverview } from '@rayfin-app/functions/contracts';
import { compact } from '@/components/charts';
import { DataTable, type Column } from '@/components/table';
import { Donut, TimeChart, type TimeLine } from '@/components/time-chart';
import { Body, Card, Empty, inputCls, type View } from '@/components/ui';
import {
  average,
  bigNumber,
  colorFor,
  DIM_LABELS,
  DIMS,
  failRate,
  fmtPct,
  fmtSeconds,
  fmtUsd,
  peakP95,
  pctChange,
  pivot,
  previousOf,
  rowsFor,
  topBy,
  totals,
  trend,
  type Dim,
  type Group,
} from '@/lib/support-metrics';
import { VIEW_BYS, VIEW_LABELS, type SupportState, type ViewBy } from '@/lib/support-state';

export type AnalyticsTabId = 'transactions' | 'tokens' | 'latency' | 'failures';
type Props = { tab: AnalyticsTabId; view: View<SupportOverview>; state: SupportState; update: (patch: Partial<SupportState>) => void };

const fmtInt = (n: number): string => n.toLocaleString('en-US');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (key: string): string => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(8, 10)}`;
const hour12 = (h: number): string => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;
const countOrBig = (n: number): string => (n >= 1000 ? bigNumber(n) : fmtInt(n));

function Delta({ change, goodWhenUp }: { change: number | null; goodWhenUp: boolean | null }) {
  if (change === null) return <span className="text-[#8fa3d4]">–</span>;
  const up = change >= 0;
  const color = goodWhenUp === null ? '#8fa3d4' : up === goodWhenUp ? '#3ddc84' : '#ff5a6e';
  return (
    <span style={{ color }} aria-label={`${up ? 'up' : 'down'} ${Math.abs(change * 100).toFixed(0)} percent versus the previous period`}>
      {up ? '▲' : '▼'} {Math.abs(change * 100).toFixed(0)}%
    </span>
  );
}

function Kpi({ title, color, value, change, goodWhenUp, previous, top, insight }: { title: string; color: string; value: string; change: number | null; goodWhenUp: boolean | null; previous: string; top: string; insight: string }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-md border border-[#1d2f6e] bg-[#0b1b4d] p-3" style={{ borderTop: `3px solid ${color}` }}>
      <h3 className="text-xs font-semibold text-[#e8eeff]">{title}</h3>
      <div className="mt-1 text-4xl font-semibold tabular-nums" style={{ color }}>{value}</div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
        <Delta change={change} goodWhenUp={goodWhenUp} />
        <span className="truncate text-[#b9c7f0]" title={top}>{top}</span>
      </div>
      <dl className="mt-2 space-y-0.5 border-t border-[#1d2f6e] pt-1 text-[11px] text-[#8fa3d4]">
        <div className="flex justify-between"><dt>Previous period</dt><dd className="tabular-nums text-[#e8eeff]">{previous}</dd></div>
        <div className="flex justify-between"><dt>Insight</dt><dd className="tabular-nums text-[#e8eeff]">{insight}</dd></div>
      </dl>
    </section>
  );
}

const topText = (g: Group | undefined, value: number, total: number, label = 'Top'): string => (g && total > 0 ? `${label}: ${g.name} (${Math.round((value / total) * 100)}%)` : `${label}: –`);

function KpiStrip({ o }: { o: SupportOverview }) {
  const { current: c, previous: p, groups } = o;
  const hasPrev = p.transactions > 0;
  const prevBig = (n: number): string => (hasPrev ? bigNumber(n) : '–');
  const days = Math.max((Date.parse(o.filters.toUtc) - Date.parse(o.filters.fromUtc)) / 86_400_000, 1 / 24);
  const apps = rowsFor(groups, 'app');
  const sum = (f: (g: Group) => number) => apps.reduce((a, g) => a + f(g), 0);
  const top = (f: (g: Group) => number) => topBy(groups, 'app', f);
  const tTx = top((g) => g.transactions);
  const tCalls = top((g) => g.agentCalls);
  const tTok = top((g) => g.totalTokens);
  const tFail = top((g) => g.failures);
  const slow = topBy(groups, 'app', (g) => g.avgHandlingSeconds);
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
      <Kpi title="Total Transactions" color="#4a90ff" value={bigNumber(c.transactions)} change={pctChange(c.transactions, p.transactions)} goodWhenUp={null} previous={prevBig(p.transactions)} top={topText(tTx, tTx?.transactions ?? 0, sum((g) => g.transactions))} insight={`${fmtPct(c.transactions ? 1 - c.failures / c.transactions : null)} success rate`} />
      <Kpi title="Agent Calls" color="#22c8dc" value={bigNumber(c.agentCalls)} change={pctChange(c.agentCalls, p.agentCalls)} goodWhenUp={null} previous={prevBig(p.agentCalls)} top={topText(tCalls, tCalls?.agentCalls ?? 0, sum((g) => g.agentCalls))} insight={`${bigNumber(c.agentCalls / days)}/day`} />
      <Kpi title="Total Tokens" color="#b56cff" value={bigNumber(c.totalTokens)} change={pctChange(c.totalTokens, p.totalTokens)} goodWhenUp={null} previous={prevBig(p.totalTokens)} top={topText(tTok, tTok?.totalTokens ?? 0, sum((g) => g.totalTokens))} insight={`${bigNumber(c.totalTokens / days)}/day`} />
      <Kpi title="Total Failures" color="#ff3b4d" value={fmtInt(c.failures)} change={pctChange(c.failures, p.failures)} goodWhenUp={false} previous={hasPrev ? fmtInt(p.failures) : '–'} top={topText(tFail, tFail?.failures ?? 0, sum((g) => g.failures))} insight={`${fmtPct(c.transactions ? c.failures / c.transactions : null)} fail rate`} />
      <Kpi title="Average Handling Time" color="#ffb02e" value={fmtSeconds(c.avgHandlingSeconds)} change={c.avgHandlingSeconds !== null && p.avgHandlingSeconds ? pctChange(c.avgHandlingSeconds, p.avgHandlingSeconds) : null} goodWhenUp={false} previous={fmtSeconds(p.avgHandlingSeconds)} top={slow ? `Slowest: ${slow.name}` : 'Slowest: –'} insight={`P95: ${fmtSeconds(c.p95HandlingSeconds)}`} />
    </div>
  );
}

type Highlight = { label: string; value: string; sub: string; color: string; change?: number | null };

function Sidebar({ items }: { items: Highlight[] }) {
  return (
    <aside aria-label="Highlights" className="space-y-2">
      <h2 className="text-[13px] font-semibold">Sidebar</h2>
      {items.length ? (
        items.map((h) => (
          <div key={h.label} className="rounded-sm bg-[#0b1b4d] p-2" style={{ borderLeft: `3px solid ${h.color}` }}>
            <div className="text-[10px] font-bold tracking-wide text-[#b9c7f0]">{h.label}</div>
            <div className="text-2xl font-semibold tabular-nums" style={{ color: h.color }}>{h.value}</div>
            <div className="truncate text-[11px] text-[#b9c7f0]" title={h.sub}>{h.sub}</div>
            {h.change !== undefined ? <div className="text-[11px]"><Delta change={h.change} goodWhenUp={null} /></div> : null}
          </div>
        ))
      ) : (
        <Empty />
      )}
    </aside>
  );
}

function dimHighlights(
  o: SupportOverview,
  metric: (g: Group) => number | null,
  show: (g: Group, total: number) => { value: string; sub: string },
  color: string,
  label: (d: Dim) => string,
  change: (g: Group) => number | null = () => null
): Highlight[] {
  const out: Highlight[] = [];
  for (const d of DIMS) {
    const best = topBy(o.groups, d, metric);
    if (!best) continue;
    const total = rowsFor(o.groups, d).reduce((a, g) => a + g.transactions, 0);
    out.push({ label: label(d), ...show(best, total), color, change: change(best) });
  }
  return out;
}

const txChange = (o: SupportOverview) => (g: Group) => pctChange(g.transactions, previousOf(o.groups, g)?.transactions ?? 0);

function sidebarFor(tab: AnalyticsTabId, o: SupportOverview, dim: Dim): Highlight[] {
  const rows = rowsFor(o.groups, dim);
  const best = (metric: (g: Group) => number | null) => rows.reduce<Group | undefined>((a, g) => ((metric(g) ?? -Infinity) > (a ? (metric(a) ?? -Infinity) : -Infinity) ? g : a), undefined);
  const days = o.timeStats.filter((t) => t.grain === 'day');
  switch (tab) {
    case 'transactions': {
      const hours = o.timeStats.filter((t) => t.grain === 'hour');
      const peak = hours.reduce<(typeof hours)[number] | undefined>((a, h) => (!a || h.transactions > a.transactions ? h : a), undefined);
      const items = dimHighlights(o, (g) => g.transactions, (g, total) => ({ value: countOrBig(g.transactions), sub: `${g.name} · ${total ? Math.round((g.transactions / total) * 100) : 0}%` }), '#4a90ff', (d) => DIM_LABELS[d], txChange(o));
      return peak ? [...items, { label: 'PEAK HOUR', value: hour12(Number(peak.key)), sub: `${fmtInt(peak.transactions)} txns`, color: '#1fd39a' }] : items;
    }
    case 'tokens': {
      const avgTok = (g: Group) => (g.transactions ? g.totalTokens / g.transactions : null);
      const mk = (label: string, g: Group | undefined, value: (g: Group) => string, color: string): Highlight[] => (g ? [{ label, value: value(g), sub: g.name, color }] : []);
      const cost = (o.current.inputTokens * o.cost.inputUsdPerMillion + o.current.outputTokens * o.cost.outputUsdPerMillion) / 1_000_000;
      return [
        ...mk('MOST TOKENS PER TXN', best(avgTok), (g) => bigNumber(avgTok(g) ?? 0), '#b56cff'),
        ...mk('HIGHEST TOKENS', best((g) => g.totalTokens), (g) => bigNumber(g.totalTokens), '#8fa3d4'),
        ...mk('HIGHEST INPUT', best((g) => g.inputTokens), (g) => bigNumber(g.inputTokens), '#b56cff'),
        ...mk('HIGHEST OUTPUT', best((g) => g.outputTokens), (g) => bigNumber(g.outputTokens), '#1fd39a'),
        ...mk('HIGHEST TRANSACTIONS', best((g) => g.transactions), (g) => bigNumber(g.transactions), '#4a90ff'),
        ...(rows.length ? [{ label: 'EST. COST', value: fmtUsd(cost), sub: `across all combined · assumed $${o.cost.inputUsdPerMillion} in / $${o.cost.outputUsdPerMillion} out per 1M tokens`, color: '#ffb02e' }] : []),
      ];
    }
    case 'latency': {
      const items = dimHighlights(o, (g) => g.p95HandlingSeconds, (g) => ({ value: fmtSeconds(g.p95HandlingSeconds), sub: `${g.name} p95` }), '#ff3b4d', (d) => `WORST ${DIM_LABELS[d]}`);
      const worst = days.reduce<(typeof days)[number] | undefined>((a, d) => ((d.p95HandlingSeconds ?? -1) > (a?.p95HandlingSeconds ?? -1) ? d : a), undefined);
      return worst && worst.p95HandlingSeconds !== null ? [...items, { label: 'WORST DAY', value: shortDay(worst.key), sub: `${fmtSeconds(worst.p95HandlingSeconds)} p95 · worst across all apps`, color: '#ff3b4d' }] : items;
    }
    case 'failures': {
      const items = dimHighlights(o, (g) => (g.failures > 0 ? failRate(g) : null), (g) => ({ value: fmtPct(failRate(g)), sub: `${g.name} • ${fmtInt(g.failures)} failures` }), '#ff3b4d', (d) => `WORST ${DIM_LABELS[d]}`);
      const worst = days.reduce<(typeof days)[number] | undefined>((a, d) => (d.failures > (a?.failures ?? 0) ? d : a), undefined);
      return worst ? [...items, { label: 'WORST DAY', value: fmtInt(worst.failures), sub: `${shortDay(worst.key)} • most failures`, color: '#ff3b4d' }] : items;
    }
  }
}

function columnsFor(tab: AnalyticsTabId, o: SupportOverview): Column<Group>[] {
  const name: Column<Group> = { key: 'name', header: 'NAME', render: (r) => r.name, sort: (r) => r.name };
  switch (tab) {
    case 'transactions':
      return [
        name,
        { key: 'tx', header: 'TRANSACTIONS', align: 'right', render: (r) => fmtInt(r.transactions), sort: (r) => r.transactions },
        { key: 'calls', header: 'AGENT CALLS', align: 'right', render: (r) => fmtInt(r.agentCalls), sort: (r) => r.agentCalls },
        { key: 'fail', header: 'FAIL %', align: 'right', render: (r) => ((failRate(r) ?? 0) * 100).toFixed(2), sort: (r) => failRate(r) ?? 0 },
        { key: 'p95', header: 'P95 (S)', align: 'right', render: (r) => (r.p95HandlingSeconds ?? 0).toFixed(2), sort: (r) => r.p95HandlingSeconds ?? 0 },
      ];
    case 'tokens':
      return [
        name,
        { key: 'avg', header: 'AVG TOKENS/TXN', align: 'right', render: (r) => fmtInt(r.transactions ? Math.floor(r.totalTokens / r.transactions + 0.5) : 0), sort: (r) => (r.transactions ? r.totalTokens / r.transactions : 0) },
        { key: 'tx', header: 'TXN', align: 'right', render: (r) => fmtInt(r.transactions), sort: (r) => r.transactions },
        { key: 'total', header: 'TOTAL', align: 'right', render: (r) => fmtInt(r.totalTokens), sort: (r) => r.totalTokens },
        { key: 'in', header: 'INPUT', align: 'right', render: (r) => fmtInt(r.inputTokens), sort: (r) => r.inputTokens },
        { key: 'out', header: 'OUTPUT', align: 'right', render: (r) => fmtInt(r.outputTokens), sort: (r) => r.outputTokens },
        { key: 'cost', header: 'EST. COST', align: 'right', render: (r) => fmtUsd(r.estCostUsd), sort: (r) => r.estCostUsd },
      ];
    case 'latency': {
      const peak = peakP95(o.series);
      return [
        name,
        { key: 'calls', header: 'AGENT CALLS', align: 'right', render: (r) => fmtInt(r.agentCalls), sort: (r) => r.agentCalls },
        { key: 'p95', header: 'P95 (S)', align: 'right', render: (r) => (r.p95HandlingSeconds ?? 0).toFixed(2), sort: (r) => r.p95HandlingSeconds ?? 0 },
        { key: 'peak', header: 'PEAK P95 (S)', align: 'right', render: (r) => (peak.get(r.name) ?? 0).toFixed(2), sort: (r) => peak.get(r.name) ?? 0 },
      ];
    }
    case 'failures':
      return [
        name,
        { key: 'fail', header: 'FAILURES', align: 'right', render: (r) => fmtInt(r.failures), sort: (r) => r.failures },
        { key: 'pct', header: 'FAIL %', align: 'right', render: (r) => ((failRate(r) ?? 0) * 100).toFixed(2), sort: (r) => failRate(r) ?? 0 },
        { key: 'reason', header: 'TOP REASON', render: (r) => r.topReason || '–', sort: (r) => r.topReason },
        { key: 'trend', header: 'SEV / TREND', render: (r) => (r.failures ? <span aria-label={`failure trend ${trend(r) === '↑' ? 'rising' : trend(r) === '↓' ? 'falling' : 'flat'}`}>{trend(r)}</span> : '–') },
      ];
  }
}

const TITLES: Record<AnalyticsTabId, { chart: string; table: string; unit: string; sort: string }> = {
  transactions: { chart: 'Transaction Volume', table: 'Transaction Details', unit: 'transactions', sort: 'tx' },
  tokens: { chart: 'Token Consumption', table: 'Token Usage Details', unit: 'average tokens per transaction', sort: 'total' },
  latency: { chart: 'P95 AHT', table: 'AHT Details', unit: 'P95 handling time in seconds', sort: 'p95' },
  failures: { chart: 'Failures', table: 'Failures Details', unit: 'failed transactions', sort: 'fail' },
};

function Chart({ tab, o, dim }: { tab: AnalyticsTabId; o: SupportOverview; dim: string }) {
  const metric = tab === 'transactions' ? 'transactions' : tab === 'tokens' ? 'avgTokensPerTransaction' : tab === 'latency' ? 'p95HandlingSeconds' : 'failures';
  const { labels, lines } = useMemo(() => pivot(o, metric), [o, metric]);
  if (!lines.length) return <Empty />;
  const colored: TimeLine[] = lines.map((l, i) => ({ ...l, color: colorFor(i) }));
  const all = lines.flatMap((l) => l.values.filter((v): v is number => v !== null));
  const t = TITLES[tab];
  const bars = tab === 'tokens' ? { name: 'Total tokens', values: totals(o, 'totalTokens'), color: '#4a90ff' } : tab === 'latency' ? { name: 'Agent calls', values: totals(o, 'agentCalls'), color: '#4a90ff' } : undefined;
  return (
    <TimeChart
      title={`${t.chart} by ${dim}`}
      unit={t.unit}
      labels={labels}
      bucketSeconds={o.bucketSeconds}
      lines={colored}
      {...(bars ? { bars, barsUnit: tab === 'tokens' ? 'tokens' : 'calls' } : {})}
      average={tab === 'transactions' || tab === 'failures' ? average(all) : null}
      format={compact}
    />
  );
}

export function AnalyticsTab({ tab, view, state, update }: Props) {
  const dim: Dim = state.viewBy === 'global' ? 'app' : state.viewBy;
  const viewLabel = VIEW_LABELS[state.viewBy];
  const drill = (r: Group) => update({ tab: 'explorer', drillDim: dim, drillName: r.name, status: tab === 'failures' ? 'FAILED' : '', page: 1, search: '' });
  const t = TITLES[tab];
  const multi = dim === 'agent' || dim === 'model';

  return (
    <div className="space-y-3">
      <Body view={view}>{(o) => <KpiStrip o={o} />}</Body>
      <div className="flex items-center gap-3 rounded-md border border-[#1d2f6e] bg-[#0b1b4d] p-2">
        <span className="text-xs font-bold">View By</span>
        <div className="flex-1">
          <select aria-label="View By" value={state.viewBy} onChange={(e) => update({ viewBy: (VIEW_BYS.find((x) => x === e.target.value) ?? 'global') as ViewBy })} className={inputCls}>
            {VIEW_BYS.map((v) => <option key={v} value={v}>{VIEW_LABELS[v]}</option>)}
          </select>
        </div>
      </div>
      {multi ? <p className="px-1 text-[11px] text-[#8fa3d4]">An {viewLabel.toLowerCase()} view counts a transaction toward every {viewLabel.toLowerCase()} that took part in it, so rows can add up to more than the total.</p> : null}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-3">
          <Card title={`${t.chart} — by ${viewLabel}`}>
            <Body view={view}>{(o) => <Chart tab={tab} o={o} dim={viewLabel} />}</Body>
          </Card>
          {tab === 'failures' ? (
            <Card title="Failure Types">
              <Body view={view}>
                {(o) =>
                  o.failureTypes.length ? (
                    <Donut title="Failure types, share of failed transactions" slices={o.failureTypes.map((f, i) => ({ name: f.name, value: f.count, color: colorFor(i) }))} />
                  ) : (
                    <Empty>No failures in the selected period.</Empty>
                  )
                }
              </Body>
            </Card>
          ) : null}
          <Card title={`${t.table} — by ${viewLabel}`}>
            <Body view={view}>
              {(o) => {
                const rows = rowsFor(o.groups, dim);
                return rows.length ? <DataTable caption={`${t.table} by ${viewLabel}`} columns={columnsFor(tab, o)} rows={rows} rowKey={(r) => r.name} onActivate={drill} defaultSort={{ key: t.sort, dir: 'desc' }} /> : <Empty />;
              }}
            </Body>
            <p className="mt-1 text-[11px] text-[#8fa3d4]">Select a row to open its transactions in the Explorer.</p>
          </Card>
        </div>
        <Body view={view}>{(o) => <Sidebar items={sidebarFor(tab, o, dim)} />}</Body>
      </div>
    </div>
  );
}
