import { useEffect, useMemo, useState } from 'react';
import { AppNav } from '@/components/app-nav';
import { inputCls, Select, type View } from '@/components/ui';
import { defaultBackend, errorText, parseSupportFilterOptions, parseSupportOverview, type Backend } from '@/lib/api';
import { useRemote } from '@/lib/remote';
import {
  buildHash,
  defaultState,
  parseHash,
  RANGE_LABELS,
  RANGES,
  rangeError,
  resolveRange,
  TAB_LABELS,
  TABS,
  toSupportFilters,
  VIEW_LABELS,
  type RangePreset,
  type SupportState,
  type Tab,
} from '@/lib/support-state';
import { AnalyticsTab, type AnalyticsTabId } from '@/support/AnalyticsTab';
import { DeepDiveTab } from '@/support/DeepDiveTab';
import { ExplorerTab } from '@/support/ExplorerTab';
import type { SupportOverview } from '@rayfin-app/functions/contracts';

const ANALYTIC: readonly Tab[] = ['transactions', 'tokens', 'latency', 'failures'];
const fullDate = (iso: string): string => iso.replace('T', ' ').replace('Z', ' UTC');
const short = (iso: string): string => iso.slice(0, 16).replace('T', ' ');

export function SupportConsole({ backend = defaultBackend, now: nowProp }: { backend?: Backend; now?: Date }) {
  const [state, setState] = useState<SupportState>(() => parseHash(window.location.hash));
  const [now] = useState(() => nowProp ?? new Date());
  const [panelOpen, setPanelOpen] = useState(true);

  useEffect(() => {
    const onHash = () => setState(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const update = (patch: Partial<SupportState>) => {
    const next = { ...state, ...patch, page: patch.page ?? 1 };
    setState(next);
    window.location.hash = buildHash(next);
  };
  const reset = () => {
    const next = { ...defaultState(), tab: state.tab };
    setState(next);
    window.location.hash = buildHash(next);
  };

  const options = useRemote(async () => parseSupportFilterOptions(await backend.supportFilterOptions()), 'support-filters');
  const optionsSettled = options.status !== 'loading';
  const range = useMemo(() => resolveRange(state, now, options.data?.dataMinUtc ?? null, options.data?.dataMaxUtc ?? null), [state, now, options.data]);
  const filters = useMemo(() => (range ? toSupportFilters(state, range) : null), [state, range]);
  const err = rangeError(state);
  const analytic = ANALYTIC.includes(state.tab);
  const ready = Boolean(filters) && !err && optionsSettled;

  const overview = useRemote(async () => parseSupportOverview(await backend.supportOverview(filters!)), JSON.stringify(filters), ready && analytic);
  const view: View<SupportOverview> = !ready ? (err ? { status: 'error', code: 'invalid_range' } : { status: 'loading' }) : { status: overview.status, ...(overview.data ? { data: overview.data } : {}), ...(overview.code ? { code: overview.code } : {}) };

  const o = options.data;
  const chips: [string, string, (() => void) | null][] = [
    ['View By', VIEW_LABELS[state.viewBy], null],
    ['Time Range (UTC)', range ? `${short(range.fromUtc)} → ${short(range.toUtc)}` : RANGE_LABELS[state.range], null],
    ...(state.environment ? ([['Environment', state.environment, null]] as [string, string, null][]) : []),
    ...(state.application ? ([['App', state.application, null]] as [string, string, null][]) : []),
    ...(state.client ? ([['Client', state.client, null]] as [string, string, null][]) : []),
    ...(state.useCase ? ([['Use Case', state.useCase, null]] as [string, string, null][]) : []),
    ...(state.agent ? ([['Agent', state.agent, null]] as [string, string, null][]) : []),
    ...(state.model ? ([['Model', state.model, null]] as [string, string, null][]) : []),
    ...(state.failureType ? ([['Failure Type', state.failureType, null]] as [string, string, null][]) : []),
    ['Exclude Weekends', state.excludeWeekends ? 'Yes' : 'No', null],
    ...(state.drillDim && state.drillName ? ([[`Drilled Entity`, `${VIEW_LABELS[state.drillDim]}: ${state.drillName}`, () => update({ drillDim: '', drillName: '' })]] as [string, string, () => void][]) : []),
    ...(state.status ? ([['Txn Status', state.status, () => update({ status: '' })]] as [string, string, () => void][]) : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#071238] text-[#e8eeff]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#0a1f6b] px-4 py-2">
        <h1 className="text-lg font-bold">Support Engineer Console</h1>
        <div className="flex items-center gap-3 text-xs text-[#b9c7f0]">
          <span>{overview.data ? `Data as of ${fullDate(overview.data.asOfUtc)}` : 'Times in UTC'}</span>
          <button type="button" onClick={overview.reload} disabled={overview.refreshing || !analytic} className="rounded border border-[#3a56b3] px-2 py-1 hover:bg-[#13296f] disabled:opacity-50">{overview.refreshing && analytic ? 'Refreshing…' : 'Refresh'}</button>
        </div>
      </header>
      <AppNav current="support" />
      <nav aria-label="Console tabs" className="flex flex-wrap gap-1 border-b border-[#1d2f6e] bg-[#08164a] px-4">
        {TABS.map((t) => (
          <a
            key={t}
            href={buildHash({ ...state, tab: t, page: 1 })}
            aria-current={t === state.tab ? 'page' : undefined}
            className={`inline-block border-b-2 px-3 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#22c8dc] ${t === state.tab ? 'border-[#22c8dc] text-[#e8eeff]' : 'border-transparent text-[#8fa3d4] hover:text-[#e8eeff]'}`}
          >
            {TAB_LABELS[t]}
          </a>
        ))}
      </nav>
      <div className="flex flex-1">
        {panelOpen ? (
          <aside aria-label="Global filters" className="w-56 shrink-0 space-y-2 border-r border-[#1d2f6e] bg-[#08164a] p-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold">Global filters</h2>
              <button type="button" aria-label="Collapse filters" onClick={() => setPanelOpen(false)} className="text-[#8fa3d4] hover:text-white">‹</button>
            </div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Environment" value={state.environment} options={o?.environments ?? []} onChange={(v) => update({ environment: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="App" value={state.application} options={o?.applications ?? []} onChange={(v) => update({ application: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Client" value={state.client} options={o?.clients ?? []} onChange={(v) => update({ client: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Use Case" value={state.useCase} options={o?.useCases ?? []} onChange={(v) => update({ useCase: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Agent" value={state.agent} options={o?.agents ?? []} onChange={(v) => update({ agent: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Model" value={state.model} options={o?.models ?? []} onChange={(v) => update({ model: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2"><Select label="Failure Type" value={state.failureType} options={o?.failureTypes ?? []} onChange={(v) => update({ failureType: v })} /></div>
            <div className="rounded border border-[#1d2f6e] p-2">
              <label className="block text-xs font-semibold">
                Exclude Weekends
                <select aria-label="Exclude Weekends" value={state.excludeWeekends ? 'Yes' : 'No'} onChange={(e) => update({ excludeWeekends: e.target.value === 'Yes' })} className={inputCls}>
                  <option>No</option>
                  <option>Yes</option>
                </select>
              </label>
            </div>
            <fieldset className="space-y-2 rounded border border-[#1d2f6e] p-2">
              <legend className="px-1 text-xs font-semibold">Time Range (UTC)</legend>
              <select aria-label="Time range" value={state.range} onChange={(e) => update({ range: e.target.value as RangePreset })} className={inputCls}>
                {RANGES.map((r) => <option key={r} value={r}>{RANGE_LABELS[r]}</option>)}
              </select>
              {state.range === 'custom' ? (
                <>
                  <label className="block text-[11px] text-[#8fa3d4]">From (UTC)<input type="datetime-local" value={state.from} onChange={(e) => update({ from: e.target.value })} className={inputCls} /></label>
                  <label className="block text-[11px] text-[#8fa3d4]">To (UTC, inclusive)<input type="datetime-local" value={state.to} onChange={(e) => update({ to: e.target.value })} className={inputCls} /></label>
                  {err ? <p role="alert" className="text-xs text-[#ff7b8a]">{err}</p> : null}
                </>
              ) : (
                <p className="text-[11px] text-[#8fa3d4]">Relative ranges end at the latest data{o?.dataMaxUtc ? ` (${short(o.dataMaxUtc)} UTC)` : ''}.</p>
              )}
            </fieldset>
            {options.status === 'error' ? <p role="alert" className="text-xs text-[#ff7b8a]">Filter options unavailable: {errorText(options.code)}</p> : null}
          </aside>
        ) : (
          <button type="button" aria-label="Expand filters" onClick={() => setPanelOpen(true)} className="w-6 shrink-0 border-r border-[#1d2f6e] bg-[#08164a] text-[#8fa3d4] hover:text-white">›</button>
        )}
        <main className="min-w-0 flex-1 space-y-3 p-3">
          <ul aria-label="Applied filters" className="flex flex-wrap items-center gap-2 text-[11px]">
            <li className="rounded border border-[#22c8dc] px-2 py-0.5">Global filters</li>
            {chips.map(([k, v, clear]) => (
              <li key={k} className="rounded bg-[#13296f] px-2 py-0.5">
                <span className="text-[#8fa3d4]">{k}:</span> <b>{v}</b>
                {clear ? <button type="button" aria-label={`Clear ${k}`} onClick={clear} className="ml-1 text-[#8fa3d4] hover:text-white">×</button> : null}
              </li>
            ))}
            <li className="ml-auto"><button type="button" onClick={reset} className="text-[#22c8dc] hover:underline">Reset all to default</button></li>
          </ul>
          {analytic && overview.stale ? <p role="status" className="rounded border border-[#f5b73b]/40 bg-[#f5b73b]/10 px-2 py-1 text-xs text-[#f5b73b]">Showing the last good data. Refresh failed: {errorText(overview.code)}</p> : null}
          {analytic ? (
            <div aria-busy={overview.refreshing} className={overview.refreshing ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <AnalyticsTab tab={state.tab as AnalyticsTabId} view={view} state={state} update={update} />
            </div>
          ) : null}
          {state.tab === 'explorer' ? <ExplorerTab backend={backend} filters={ready ? filters : null} state={state} update={update} /> : null}
          {state.tab === 'deepdive' ? <DeepDiveTab backend={backend} filters={ready ? filters : null} state={state} update={update} /> : null}
        </main>
      </div>
    </div>
  );
}
