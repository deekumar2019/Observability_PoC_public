import type { ContractKey, ContractPayload } from '@rayfin-app/functions/contracts';
import { useData, useEnsure, type Slot } from '@/lib/data';
import { useRoute } from '@/lib/route-context';
import { PAGE_KEYS } from '@/lib/page-keys';
import { fmtCompact, fmtDuration, fmtInt, fmtPct, fmtUtc, ratio, shortId } from '@/lib/format';
import { HBars, LineChart, StackedBars } from '@/components/obs/charts';
import { DataTable, type Column } from '@/components/obs/table';
import { COLORS, Kpi, KpiStrip, Panel, StatusBadge } from '@/components/obs/ui';

type Data<K extends ContractKey> = ContractPayload<K>['data'];
type Kpis = Data<'kpis'>;
type Row<K extends ContractKey> = Data<K> extends readonly (infer R)[] ? R : never;

const rate = (n: number | null): string => (n === null ? '–' : fmtPct(n));

function KpiRow({ slot, children }: { slot: Slot<Kpis>; children: (k: Kpis) => React.ReactNode }) {
  if (slot.status === 'loading') return <div role="status" className="h-20 animate-pulse rounded-lg bg-[#111d36]">{null}<span className="sr-only">Loading KPIs</span></div>;
  if (slot.status === 'error' || !slot.data) return <p role="alert" className="text-sm text-[#f0616d]">KPIs unavailable.</p>;
  return <KpiStrip>{children(slot.data)}</KpiStrip>;
}

const dates = <T extends { date: string }>(rows: T[]) => rows.map((r) => r.date);

function useOpenTrace() {
  const { navigate } = useRoute();
  return (transactionId: string) => navigate({ page: 'trace', tx: transactionId, traceOffset: 0 });
}

const agentColumns: Column<Row<'agents'>>[] = [
  { key: 'agent', header: 'Agent', render: (r) => r.agent, sort: (r) => r.agent },
  { key: 'transactions', header: 'Transactions', align: 'right', render: (r) => fmtInt(r.transactions), sort: (r) => r.transactions },
  { key: 'agentCalls', header: 'Agent calls', align: 'right', render: (r) => fmtInt(r.agentCalls), sort: (r) => r.agentCalls },
  { key: 'rollupTokens', header: 'Rollup tokens*', align: 'right', render: (r) => fmtInt(r.rollupTokens), sort: (r) => r.rollupTokens },
];

const appColumns: Column<Row<'appSummary'>>[] = [
  { key: 'application', header: 'Application', render: (r) => r.application, sort: (r) => r.application },
  { key: 'client', header: 'Client', render: (r) => r.client, sort: (r) => r.client },
  { key: 'useCase', header: 'Use case', render: (r) => r.useCase, sort: (r) => r.useCase },
  { key: 'environment', header: 'Env', render: (r) => r.environment },
  { key: 'transactions', header: 'Transactions', align: 'right', render: (r) => fmtInt(r.transactions), sort: (r) => r.transactions },
  { key: 'business', header: 'Business failures', align: 'right', render: (r) => fmtInt(r.businessFailures), sort: (r) => r.businessFailures },
  { key: 'technical', header: 'Technical failures', align: 'right', render: (r) => fmtInt(r.technicalFailures), sort: (r) => r.technicalFailures },
  { key: 'tokens', header: 'LLM tokens', align: 'right', render: (r) => fmtInt(r.totalTokens), sort: (r) => r.totalTokens },
];

function failureColumns(open: (id: string) => void): Column<Row<'failureDetails'>>[] {
  return [
    { key: 'startTime', header: 'Started (UTC)', render: (r) => fmtUtc(r.startTime), sort: (r) => r.startTime },
    { key: 'transactionId', header: 'Transaction', render: (r) => <button type="button" className="underline decoration-dotted" onClick={(e) => { e.stopPropagation(); open(r.transactionId); }}>{shortId(r.transactionId)}</button> },
    { key: 'kind', header: 'Kind', render: (r) => <StatusBadge kind={r.kind} />, sort: (r) => r.kind },
    { key: 'errorType', header: 'Error type', render: (r) => r.errorType, sort: (r) => r.errorType },
    { key: 'message', header: 'Message', render: (r) => <span title={r.message}>{r.message.slice(0, 80) || '–'}</span> },
    { key: 'failedSpans', header: 'Failed spans', align: 'right', render: (r) => fmtInt(r.failedSpans), sort: (r) => r.failedSpans },
  ];
}

function VolumePanel({ title = 'Transaction volume' }: { title?: string }) {
  const { slot } = useData();
  return (
    <Panel title={title} unit="transactions per day (UTC)" slot={slot('volumeDaily')} isEmpty={(d) => d.length === 0}>
      {(d) => <LineChart title={title} unit="transactions per day" labels={dates(d)} series={[{ name: 'Transactions', color: COLORS.cyan, values: d.map((r) => r.transactions) }, { name: 'Agent calls', color: COLORS.blue, values: d.map((r) => r.agentCalls) }]} />}
    </Panel>
  );
}

export function ExecutivePage() {
  useEnsure(PAGE_KEYS.executive);
  const { slot } = useData();
  return (
    <div className="space-y-4">
      <KpiRow slot={slot('kpis')}>
        {(k) => (
          <>
            <Kpi label="Transactions" value={fmtInt(k.totalTransactions)} hint={`${fmtInt(k.transactionsWithAgentCalls)} invoked agents`} />
            <Kpi label="Automation success" value={rate(k.automationSuccessRate)} tone={k.automationSuccessRate >= 0.95 ? 'good' : 'warn'} hint={`${fmtInt(k.businessFailureTransactions)} business failures`} />
            <Kpi label="Technical error rate" value={rate(k.technicalErrorRate)} tone={k.technicalErrorRate > 0.05 ? 'warn' : 'good'} hint={`${fmtInt(k.technicalFailureTransactions)} transactions`} />
            <Kpi label="LLM tokens" value={fmtCompact(k.totalTokens)} hint="chat.completions spans" />
            <Kpi label="Agent calls" value={fmtInt(k.agentCalls)} hint={`${fmtInt(k.llmCalls)} LLM calls`} />
            <Kpi label="Avg handling time" value={fmtDuration(k.avgHandlingMs)} hint={`P95 ${fmtDuration(k.p95HandlingMs)}`} />
          </>
        )}
      </KpiRow>
      <div className="grid gap-4 xl:grid-cols-2">
        <VolumePanel />
        <Panel title="Token consumption" unit="LLM tokens per day" slot={slot('tokensDaily')} isEmpty={(d) => d.length === 0}>
          {(d) => <StackedBars title="Token consumption" unit="tokens per day" labels={dates(d)} series={[{ name: 'Input', color: COLORS.cyan, values: d.map((r) => r.inputTokens) }, { name: 'Output', color: COLORS.blue, values: d.map((r) => r.outputTokens) }]} />}
        </Panel>
        <Panel title="Automation success trend" unit="% of transactions without business failure" slot={slot('volumeDaily')} isEmpty={(d) => d.length === 0}>
          {(d) => <LineChart title="Automation success trend" unit="percent" labels={dates(d)} format={(n) => `${n.toFixed(0)}%`} series={[{ name: 'Automation success', color: COLORS.green, values: d.map((r) => 100 * (1 - (ratio(r.businessFailures, r.transactions) ?? 0))) }]} />}
        </Panel>
        <Panel title="Transactions by agent" unit="distinct transactions invoking the agent" slot={slot('agents')} isEmpty={(d) => d.length === 0}>
          {(d) => <HBars title="Transactions by agent" unit="transactions" rows={d.map((r) => ({ label: r.agent, value: r.transactions }))} />}
        </Panel>
      </div>
      <Panel title="Application summary" unit="grouped by application, client, use case and environment" slot={slot('appSummary')} isEmpty={(d) => d.length === 0}>
        {(d) => <DataTable caption="Application summary" columns={appColumns} rows={d} rowKey={(r) => `${r.application}|${r.client}|${r.useCase}|${r.environment}`} defaultSort={{ key: 'transactions', dir: 'desc' }} />}
      </Panel>
    </div>
  );
}

export function TransactionsPage() {
  useEnsure(PAGE_KEYS.transactions);
  const { slot } = useData();
  const open = useOpenTrace();
  return (
    <div className="space-y-4">
      <KpiRow slot={slot('kpis')}>
        {(k) => (
          <>
            <Kpi label="Total transactions" value={fmtInt(k.totalTransactions)} />
            <Kpi label="Agent calls" value={fmtInt(k.agentCalls)} />
            <Kpi label="LLM tokens" value={fmtInt(k.totalTokens)} />
            <Kpi label="Failed transactions" value={fmtInt(k.businessFailureTransactions)} tone="bad" hint="business failures" />
            <Kpi label="Technical failures" value={fmtInt(k.technicalFailureTransactions)} tone="warn" hint={`${fmtInt(k.failedSpans)} failed spans`} />
            <Kpi label="Avg handling time" value={fmtDuration(k.avgHandlingMs)} />
          </>
        )}
      </KpiRow>
      <div className="grid gap-4 xl:grid-cols-2">
        <VolumePanel title="Transactions and agent calls" />
        <Panel title="Missing telemetry indicators" unit="counts in the selected scope" slot={slot('telemetryGaps')}>
          {(g) => (
            <ul className="grid gap-2 text-sm">
              {[
                ['LLM spans without tokens', g.llmSpansWithoutTokens, g.llmSpans],
                ['Agent spans without agent name', g.agentSpansWithoutName, g.agentSpans],
                ['Failed spans without exception message', g.failedSpansWithoutMessage, null],
                ['Transactions without an agent call', g.transactionsWithoutAgentCall, null],
              ].map(([label, n, of]) => (
                <li key={String(label)} className="flex justify-between gap-2 border-b border-[#1a2a4a] pb-1">
                  <span className="text-[#e6ecf8]">{label}</span>
                  <span className={`tabular-nums ${Number(n) > 0 ? 'text-[#f5b73b]' : 'text-[#3ecf8e]'}`}>
                    {fmtInt(Number(n))}
                    {of !== null ? ` of ${fmtInt(Number(of))}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Agent status" unit="*rollup tokens are agent-span totals and are not additive with LLM tokens" slot={slot('agents')} isEmpty={(d) => d.length === 0}>
        {(d) => <DataTable caption="Agent status" columns={agentColumns} rows={d} rowKey={(r) => r.agent} defaultSort={{ key: 'transactions', dir: 'desc' }} />}
      </Panel>
      <Panel title="Recent failed transactions" unit="open a row to see its trace" slot={slot('failureDetails')} isEmpty={(d) => d.length === 0}>
        {(d) => <DataTable caption="Recent failed transactions" columns={failureColumns(open)} rows={d} rowKey={(r) => r.transactionId} onActivate={(r) => open(r.transactionId)} />}
      </Panel>
    </div>
  );
}

export function TokensPage() {
  useEnsure(PAGE_KEYS.tokens);
  const { slot } = useData();
  const open = useOpenTrace();
  return (
    <div className="space-y-4">
      <p className="text-xs text-[#8ea0c4]">Tokens are summed over LLM-call (chat.completions) spans only. Agent spans carry rollup values that would double count.</p>
      <KpiRow slot={slot('kpis')}>
        {(k) => (
          <>
            <Kpi label="Total tokens" value={fmtInt(k.totalTokens)} />
            <Kpi label="Input tokens" value={fmtInt(k.inputTokens)} />
            <Kpi label="Output tokens" value={fmtInt(k.outputTokens)} />
            <Kpi label="LLM calls" value={fmtInt(k.llmCalls)} />
            <Kpi label="Avg tokens / transaction" value={fmtInt(Math.round(ratio(k.totalTokens, k.totalTransactions) ?? 0))} hint="all transactions" />
            <Kpi label="Avg tokens / LLM call" value={fmtInt(Math.round(ratio(k.totalTokens, k.llmCalls) ?? 0))} />
          </>
        )}
      </KpiRow>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Token consumption over time" unit="input and output tokens per day" slot={slot('tokensDaily')} isEmpty={(d) => d.length === 0}>
          {(d) => <StackedBars title="Token consumption over time" unit="tokens per day" labels={dates(d)} series={[{ name: 'Input', color: COLORS.cyan, values: d.map((r) => r.inputTokens) }, { name: 'Output', color: COLORS.blue, values: d.map((r) => r.outputTokens) }]} />}
        </Panel>
        <Panel title="Tokens by model" unit="total tokens" slot={slot('tokensByModel')} isEmpty={(d) => d.length === 0}>
          {(d) => (
            <div className="space-y-3">
              <HBars title="Tokens by model" unit="tokens" rows={d.map((r) => ({ label: r.model, value: r.totalTokens }))} />
              <DataTable
                caption="Tokens by model"
                rows={d}
                rowKey={(r) => r.model}
                columns={[
                  { key: 'model', header: 'Model', render: (r) => r.model },
                  { key: 'input', header: 'Input', align: 'right', render: (r) => fmtInt(r.inputTokens), sort: (r) => r.inputTokens },
                  { key: 'output', header: 'Output', align: 'right', render: (r) => fmtInt(r.outputTokens), sort: (r) => r.outputTokens },
                  { key: 'calls', header: 'LLM calls', align: 'right', render: (r) => fmtInt(r.llmCalls), sort: (r) => r.llmCalls },
                  { key: 'tx', header: 'Transactions', align: 'right', render: (r) => fmtInt(r.transactions), sort: (r) => r.transactions },
                ]}
              />
            </div>
          )}
        </Panel>
      </div>
      <Panel title="Most token-heavy transactions" unit="open a row to see its trace" slot={slot('tokenHeavy')} isEmpty={(d) => d.length === 0}>
        {(d) => (
          <DataTable
            caption="Most token-heavy transactions"
            rows={d}
            rowKey={(r) => r.transactionId}
            onActivate={(r) => open(r.transactionId)}
            columns={[
              { key: 'id', header: 'Transaction', render: (r) => shortId(r.transactionId) },
              { key: 'total', header: 'Total tokens', align: 'right', render: (r) => fmtInt(r.totalTokens), sort: (r) => r.totalTokens },
              { key: 'input', header: 'Input', align: 'right', render: (r) => fmtInt(r.inputTokens), sort: (r) => r.inputTokens },
              { key: 'output', header: 'Output', align: 'right', render: (r) => fmtInt(r.outputTokens), sort: (r) => r.outputTokens },
              { key: 'calls', header: 'LLM calls', align: 'right', render: (r) => fmtInt(r.llmCalls), sort: (r) => r.llmCalls },
            ]}
          />
        )}
      </Panel>
    </div>
  );
}

export function FailuresPage() {
  useEnsure(PAGE_KEYS.failures);
  const { slot } = useData();
  const open = useOpenTrace();
  return (
    <div className="space-y-4">
      <KpiRow slot={slot('kpis')}>
        {(k) => (
          <>
            <Kpi label="Business failures" value={fmtInt(k.businessFailureTransactions)} tone="bad" hint="transactions" />
            <Kpi label="Technical failures" value={fmtInt(k.technicalFailureTransactions)} tone="warn" hint="transactions with a failed span" />
            <Kpi label="Failed spans" value={fmtInt(k.failedSpans)} tone="warn" />
            <Kpi label="Automation success" value={rate(k.automationSuccessRate)} tone={k.automationSuccessRate >= 0.95 ? 'good' : 'warn'} />
            <Kpi label="Technical error rate" value={rate(k.technicalErrorRate)} />
            <Kpi label="Transactions" value={fmtInt(k.totalTransactions)} />
          </>
        )}
      </KpiRow>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Failure trend" unit="failed transactions per day" slot={slot('volumeDaily')} isEmpty={(d) => d.length === 0}>
          {(d) => <LineChart title="Failure trend" unit="failed transactions per day" labels={dates(d)} series={[{ name: 'Business failures', color: COLORS.red, values: d.map((r) => r.businessFailures) }, { name: 'Technical failures', color: COLORS.amber, values: d.map((r) => r.technicalFailures) }]} />}
        </Panel>
        <Panel title="Failure categories" unit="distinct failed transactions by error type and message" slot={slot('failureTypes')} isEmpty={(d) => d.length === 0}>
          {(d) => (
            <div className="space-y-3">
              <HBars title="Failure categories" unit="transactions" color={COLORS.red} rows={d.map((r) => ({ label: `${r.errorType}: ${r.message.slice(0, 40)}`, value: r.failedTransactions }))} />
              <DataTable caption="Failure categories" rows={d} rowKey={(r) => `${r.errorType}|${r.message}`} columns={[{ key: 'type', header: 'Error type', render: (r) => r.errorType }, { key: 'msg', header: 'Message', render: (r) => <span title={r.message}>{r.message.slice(0, 90)}</span> }, { key: 'n', header: 'Transactions', align: 'right', render: (r) => fmtInt(r.failedTransactions), sort: (r) => r.failedTransactions }]} />
            </div>
          )}
        </Panel>
      </div>
      <Panel title="Failures by application and use case" unit="worst first when sorted by failures" slot={slot('appSummary')} isEmpty={(d) => d.length === 0}>
        {(d) => <DataTable caption="Failures by application and use case" columns={appColumns} rows={d} rowKey={(r) => `${r.application}|${r.client}|${r.useCase}`} defaultSort={{ key: 'business', dir: 'desc' }} />}
      </Panel>
      <Panel title="Failure details" unit="most recent failed transactions; open a row to see its trace" slot={slot('failureDetails')} isEmpty={(d) => d.length === 0}>
        {(d) => <DataTable caption="Failure details" columns={failureColumns(open)} rows={d} rowKey={(r) => r.transactionId} onActivate={(r) => open(r.transactionId)} />}
      </Panel>
    </div>
  );
}

export function LatencyPage() {
  useEnsure(PAGE_KEYS.latency);
  const { slot } = useData();
  return (
    <div className="space-y-4">
      <p className="text-xs text-[#8ea0c4]">Handling time = last span end minus first span start per transaction. Span latency = span duration. Latency has a very long tail; percentiles are more representative than averages.</p>
      <KpiRow slot={slot('kpis')}>
        {(k) => (
          <>
            <Kpi label="Handling P50" value={fmtDuration(k.p50HandlingMs)} />
            <Kpi label="Handling P95" value={fmtDuration(k.p95HandlingMs)} tone="warn" />
            <Kpi label="Handling P99" value={fmtDuration(k.p99HandlingMs)} tone="bad" />
            <Kpi label="Avg handling" value={fmtDuration(k.avgHandlingMs)} />
            <Kpi label="Transactions" value={fmtInt(k.totalTransactions)} />
          </>
        )}
      </KpiRow>
      <Panel title="Handling time percentiles by day" unit="seconds" slot={slot('latencyDaily')} isEmpty={(d) => d.length === 0}>
        {(d) => <LineChart title="Handling time percentiles" unit="seconds" labels={dates(d)} format={(n) => `${n.toFixed(0)}s`} series={[{ name: 'P50', color: COLORS.green, values: d.map((r) => r.p50Ms / 1000) }, { name: 'P95', color: COLORS.amber, values: d.map((r) => r.p95Ms / 1000) }, { name: 'P99', color: COLORS.red, values: d.map((r) => r.p99Ms / 1000) }]} />}
      </Panel>
      <Panel title="Slowest operations" unit="P95 span latency; operations with at least 20 calls" slot={slot('latencyOperations')} isEmpty={(d) => d.length === 0}>
        {(d) => (
          <div className="space-y-3">
            <HBars title="Slowest operations by P95" unit="seconds" color={COLORS.amber} rows={d.map((r) => ({ label: r.name, value: r.p95Ms }))} format={(n) => fmtDuration(n)} />
            <DataTable
              caption="Slowest operations"
              rows={d}
              rowKey={(r) => `${r.name}|${r.dependencyType}`}
              columns={[
                { key: 'name', header: 'Operation', render: (r) => <span title={r.name}>{r.name.slice(0, 60)}</span> },
                { key: 'dep', header: 'Type', render: (r) => r.dependencyType },
                { key: 'calls', header: 'Calls', align: 'right', render: (r) => fmtInt(r.calls), sort: (r) => r.calls },
                { key: 'p50', header: 'P50', align: 'right', render: (r) => fmtDuration(r.p50Ms), sort: (r) => r.p50Ms },
                { key: 'p95', header: 'P95', align: 'right', render: (r) => fmtDuration(r.p95Ms), sort: (r) => r.p95Ms },
                { key: 'max', header: 'Max', align: 'right', render: (r) => fmtDuration(r.maxMs), sort: (r) => r.maxMs },
              ]}
            />
          </div>
        )}
      </Panel>
    </div>
  );
}
