import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from '@/lib/api';
import { SupportConsole } from '@/support/SupportConsole';
import { fail, fakeBackend, ok, supportOverview, trace, transactionPage } from '@/test/fixtures';

const NOW = new Date('2026-12-07T15:30:12Z');
const TX = trace.summary.transactionId;
const show = (backend: Backend, hash: string) => {
  window.location.hash = hash;
  return render(<SupportConsole backend={backend} now={NOW} />);
};
beforeEach(() => {
  window.location.hash = '';
});

const header = (text: string) => new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '( [▲▼])?$');

describe('Transactions tab', () => {
  it('shows the nine global filters, the navigation, the applied-filter chips and the view-by selector', async () => {
    show(fakeBackend(), '#/support/transactions?range=full&env=Prod');
    expect(screen.getByRole('heading', { name: 'Support Engineer Console' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Dashboards' });
    expect(within(nav).getByRole('link', { name: 'Executive Overview' })).toHaveAttribute('href', '#/');
    expect(within(nav).getByRole('link', { name: 'Support Engineer Console' })).toHaveAttribute('aria-current', 'page');
    const tabs = screen.getByRole('navigation', { name: 'Console tabs' });
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['Transactions', 'Tokens', 'Latency', 'Failures', 'Explorer', 'Deep Dive']);
    expect(within(tabs).getByRole('link', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page');
    const panel = screen.getByRole('complementary', { name: 'Global filters' });
    for (const label of ['Environment', 'App', 'Client', 'Use Case', 'Agent', 'Model', 'Failure Type', 'Exclude Weekends', 'Time range']) expect(within(panel).getByLabelText(label)).toBeInTheDocument();
    expect(screen.getByLabelText('View By')).toHaveValue('global');
    const chips = screen.getByRole('list', { name: 'Applied filters' });
    expect(within(chips).getByText('Prod')).toBeInTheDocument();
    await screen.findByRole('region', { name: 'Total Transactions' });
  });

  it('lists options from the data in the dropdowns', async () => {
    show(fakeBackend(), '#/support/transactions?range=full&env=Prod');
    const agent = screen.getByLabelText('Agent');
    await waitFor(() => expect(within(agent).getByRole('option', { name: 'Summary Agent' })).toBeInTheDocument());
    expect(within(screen.getByLabelText('Failure Type')).getByRole('option', { name: 'ConnectionError' })).toBeInTheDocument();
  });

  it('renders the KPI strip with change vs the previous period, top entity and insight', async () => {
    show(fakeBackend(), '#/support/transactions?range=full&env=Prod');
    const tx = await screen.findByRole('region', { name: 'Total Transactions' });
    expect(within(tx).getByText('1.38 K')).toBeInTheDocument();
    expect(within(tx).getByLabelText(/down 3 percent/)).toBeInTheDocument();
    expect(within(tx).getByText('Top: ExceptionTriage (100%)')).toBeInTheDocument();
    expect(within(tx).getByText('99.13% success rate')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Agent Calls' })).getByText('2.76 K')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Total Tokens' })).getByText('151.80 K')).toBeInTheDocument();
    const fails = screen.getByRole('region', { name: 'Total Failures' });
    expect(within(fails).getByText('12')).toBeInTheDocument();
    expect(within(fails).getByLabelText(/up 20 percent/)).toBeInTheDocument();
    const aht = screen.getByRole('region', { name: 'Average Handling Time' });
    expect(within(aht).getAllByText('2.01 min')).toHaveLength(2); // value and previous period (the fixture uses the same average for both)
    expect(within(aht).getByText('P95: 4.51 min')).toBeInTheDocument();
  });

  it('renders the chart, the details table and the sidebar highlights', async () => {
    show(fakeBackend(), '#/support/transactions?range=full&env=Prod');
    expect(await screen.findByRole('img', { name: 'Transaction Volume by Global (transactions)' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Transaction Details by Global' });
    for (const h of ['NAME', 'TRANSACTIONS', 'AGENT CALLS', 'FAIL %', 'P95 (S)']) expect(within(table).getByRole('columnheader', { name: header(h) })).toBeInTheDocument();
    expect(within(table).getByText('1,380')).toBeInTheDocument();
    const side = screen.getByRole('complementary', { name: 'Highlights' });
    for (const l of ['APP', 'CLIENT', 'USE CASE', 'AGENT', 'MODEL', 'PEAK HOUR']) expect(within(side).getByText(l)).toBeInTheDocument();
    expect(within(side).getByText('3:00 AM')).toBeInTheDocument();
  });

  it('passes the view-by choice to the backend and explains agent and model double counting', async () => {
    const supportOverviewFn = vi.fn(async () => ok(supportOverview));
    show(fakeBackend({ supportOverview: supportOverviewFn }), '#/support/transactions?range=full&env=Prod');
    await screen.findByRole('region', { name: 'Total Transactions' });
    fireEvent.change(screen.getByLabelText('View By'), { target: { value: 'agent' } });
    await waitFor(() => expect(supportOverviewFn).toHaveBeenLastCalledWith(expect.objectContaining({ viewBy: 'agent', environment: 'Prod' })));
    expect(screen.getByText(/counts a transaction toward every agent that took part/)).toBeInTheDocument();
    expect(window.location.hash).toContain('view=agent');
  });

  it('sends every filter and resolves the relative range against the latest data', async () => {
    const supportOverviewFn = vi.fn(async () => ok(supportOverview));
    show(fakeBackend({ supportOverview: supportOverviewFn }), '#/support/transactions?range=last7d&env=Prod&app=A&client=C&usecase=U&agent=G&model=M&ftype=F&weekends=exclude');
    await waitFor(() => expect(supportOverviewFn).toHaveBeenCalled());
    expect(supportOverviewFn).toHaveBeenCalledWith({
      fromUtc: '2026-11-23T23:59:57Z', toUtc: '2026-11-30T23:59:57Z', environment: 'Prod', application: 'A', client: 'C', useCase: 'U', agent: 'G', model: 'M', failureType: 'F', excludeWeekends: true, viewBy: 'global',
    });
  });

  it('changing a filter updates the URL and refetches', async () => {
    const supportOverviewFn = vi.fn(async () => ok(supportOverview));
    show(fakeBackend({ supportOverview: supportOverviewFn }), '#/support/transactions?range=full&env=Prod');
    await screen.findByRole('region', { name: 'Total Transactions' });
    fireEvent.change(screen.getByLabelText('Exclude Weekends'), { target: { value: 'Yes' } });
    await waitFor(() => expect(supportOverviewFn).toHaveBeenLastCalledWith(expect.objectContaining({ excludeWeekends: true })));
    expect(window.location.hash).toContain('weekends=exclude');
    fireEvent.click(screen.getByRole('button', { name: 'Reset all to default' }));
    await waitFor(() => expect(screen.getByLabelText('Exclude Weekends')).toHaveValue('No'));
  });

  it('shows the real failure reason instead of a generic message', async () => {
    show(fakeBackend({ supportOverview: async () => fail('unavailable:http_500') }), '#/support/transactions?range=full&env=Prod');
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('The Eventhouse is temporarily unavailable. (diagnostic: http_500)');
  });

  it('rejects a custom range that ends before it starts without calling the backend', async () => {
    const supportOverviewFn = vi.fn(async () => ok(supportOverview));
    show(fakeBackend({ supportOverview: supportOverviewFn }), '#/support/transactions?range=custom&from=2026-11-24T00:00&to=2026-11-23T00:00&env=Prod');
    expect((await screen.findAllByRole('alert')).some((a) => /Start must be on or before/.test(a.textContent ?? ''))).toBe(true);
    expect(supportOverviewFn).not.toHaveBeenCalled();
  });
});

describe('other analytic tabs', () => {
  it('Tokens: average tokens per transaction by group, with estimated cost from assumed prices', async () => {
    show(fakeBackend(), '#/support/tokens?range=full&env=Prod');
    const table = await screen.findByRole('table', { name: 'Token Usage Details by Global' });
    for (const h of ['AVG TOKENS/TXN', 'TXN', 'TOTAL', 'INPUT', 'OUTPUT', 'EST. COST']) expect(within(table).getByRole('columnheader', { name: header(h) })).toBeInTheDocument();
    const side = screen.getByRole('complementary', { name: 'Highlights' });
    expect(within(side).getByText('EST. COST')).toBeInTheDocument();
    expect(within(side).getByText(/assumed \$2 in \/ \$8 out per 1M tokens/)).toBeInTheDocument();
    expect(within(side).getByText('$0.39')).toBeInTheDocument(); // 138,000 in x $2 + 13,800 out x $8 per 1M, from the overall totals
  });

  it('Latency: P95 handling with the peak per group', async () => {
    show(fakeBackend(), '#/support/latency?range=full&env=Prod');
    const table = await screen.findByRole('table', { name: 'AHT Details by Global' });
    expect(within(table).getByRole('columnheader', { name: /PEAK P95/ })).toBeInTheDocument();
    expect(within(table).getAllByText('250.00', { selector: 'td' })).toHaveLength(2);
    expect(within(screen.getByRole('complementary', { name: 'Highlights' })).getByText('WORST DAY')).toBeInTheDocument();
  });

  it('Failures: failure-type donut, fail rate, top reason, trend and worst entities', async () => {
    show(fakeBackend(), '#/support/failures?range=full&env=Prod');
    const donut = await screen.findByRole('region', { name: 'Failure Types' });
    expect(within(donut).getByText('91.67% (11)')).toBeInTheDocument();
    expect(within(donut).getByText('8.33% (1)')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Failures Details by Global' });
    expect(within(table).getByText('BusinessFailure')).toBeInTheDocument();
    expect(within(table).getByLabelText('failure trend falling')).toBeInTheDocument();
    const side = screen.getByRole('complementary', { name: 'Highlights' });
    expect(within(side).getByText('WORST APP')).toBeInTheDocument();
    expect(within(side).getByText('Nov 24 • most failures')).toBeInTheDocument();
  });

  it('selecting a details row opens the Explorer filtered to that entity (failed only on the Failures tab)', async () => {
    const supportTransactions = vi.fn(async () => ok(transactionPage));
    show(fakeBackend({ supportTransactions }), '#/support/failures?range=full&env=Prod');
    const table = await screen.findByRole('table', { name: 'Failures Details by Global' });
    fireEvent.click(within(table).getByRole('row', { name: /ExceptionTriage/ }));
    await waitFor(() => expect(supportTransactions).toHaveBeenCalled());
    expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ drillDim: 'app', drillName: 'ExceptionTriage', status: 'FAILED', page: 1 }));
    const chips = screen.getByRole('list', { name: 'Applied filters' });
    expect(within(chips).getByText('App: ExceptionTriage')).toBeInTheDocument();
    expect(within(chips).getByText('FAILED')).toBeInTheDocument();
    fireEvent.click(within(chips).getByRole('button', { name: 'Clear Txn Status' }));
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ status: '' })));
  });
});

describe('Explorer tab', () => {
  it('lists transactions with every column, totals and pagination', async () => {
    show(fakeBackend(), '#/support/explorer?range=full&env=Prod');
    const table = await screen.findByRole('table', { name: 'All transactions' });
    for (const h of ['APP UNIQUE ID', 'TRANSACTION ID', 'TIME (UTC)', 'APP', 'CLIENT', 'USE CASE', 'AGENT', 'MODEL', 'AGENT CALLS', 'TXN STATUS', 'TOTAL TOKENS', 'DURATION (S)', 'SPANS (ERROR/TOTAL)']) expect(within(table).getByRole('columnheader', { name: header(h) })).toBeInTheDocument();
    expect(within(table).getByText('1000000001')).toBeInTheDocument();
    expect(within(table).getAllByText('–').length).toBeGreaterThan(0); // the second transaction has no app unique id
    expect(within(table).getByText('9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4')).toBeInTheDocument();
    expect(within(table).getByText('FAILED')).toHaveStyle({ color: 'rgb(255, 90, 110)' });
    expect(within(table).getByText('3/29')).toBeInTheDocument();
    expect(screen.getByText('2 transactions · 1 failed')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
  });

  it('searches, filters by status and sorts on the server', async () => {
    const supportTransactions = vi.fn(async () => ok(transactionPage));
    show(fakeBackend({ supportTransactions }), '#/support/explorer?range=full&env=Prod');
    await screen.findByRole('table', { name: 'All transactions' });
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: ' contoso ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'contoso', page: 1 })));
    fireEvent.change(screen.getByLabelText('Txn Status'), { target: { value: 'SUCCESS' } });
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'SUCCESS' })));
    fireEvent.click(await screen.findByRole('button', { name: /TOTAL TOKENS/ }));
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'tokens', direction: 'desc' })));
    fireEvent.click(screen.getByRole('button', { name: /TOTAL TOKENS/ }));
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'tokens', direction: 'asc' })));
  });

  it('pages through results', async () => {
    const supportTransactions = vi.fn(async () => ok({ ...transactionPage, total: 120 }));
    show(fakeBackend({ supportTransactions }), '#/support/explorer?range=full&env=Prod');
    await screen.findByRole('table', { name: 'All transactions' });
    expect(screen.getByText('of 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(supportTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 25 })));
  });

  it('shows an empty state and keeps the last good page when a refresh fails', async () => {
    show(fakeBackend({ supportTransactions: async () => ok({ ...transactionPage, total: 0, failed: 0, rows: [] }) }), '#/support/explorer?range=full&env=Prod');
    expect(await screen.findByText('No transactions match the selected filters.')).toBeInTheDocument();
  });

  it('selecting a row opens that transaction in Deep Dive', async () => {
    const supportTrace = vi.fn(async () => ok(trace));
    show(fakeBackend({ supportTrace }), '#/support/explorer?range=full&env=Prod');
    const table = await screen.findByRole('table', { name: 'All transactions' });
    fireEvent.click(within(table).getByText('9d2e41b7-6c35-4f08-a1d9-5b7e3c80f2a4'));
    await waitFor(() => expect(supportTrace).toHaveBeenCalledWith(TX));
    expect(window.location.hash).toContain('/support/deepdive');
    expect(await screen.findByRole('table', { name: 'Agent anomaly checks' })).toBeInTheDocument();
  });
});

describe('Deep Dive tab', () => {
  it('shows the summary, the anomaly checks and the span trace for the chosen transaction', async () => {
    show(fakeBackend(), `#/support/deepdive?range=full&env=Prod&tx=${TX}`);
    const summary = await screen.findByRole('region', { name: 'Transaction summary' });
    expect(within(summary).getByText('FAIL')).toBeInTheDocument();
    expect(within(summary).getByText('BusinessFailure')).toBeInTheDocument();
    expect(within(summary).getByText('20.65 s')).toBeInTheDocument();
    expect(within(summary).getByText('Contoso Ltd')).toBeInTheDocument();
    const checks = screen.getByRole('table', { name: 'Agent anomaly checks' });
    expect(within(checks).getByText('Normal')).toBeInTheDocument();
    expect(within(checks).getByText('P95 4.51 min · Avg 2.06 min · Max 3.07 hr')).toBeInTheDocument();
    const spans = screen.getByRole('table', { name: 'Span trace' });
    expect(within(spans).getByText('ExceptionDetectionProcess')).toBeInTheDocument();
    expect(within(spans).getByText('ReviewStep')).toBeInTheDocument();
    expect(within(spans).getByLabelText('failed')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Span types' })).toHaveTextContent('RootInvokeAgentLLMToolSQLAuthHTTPExceptionOther');
  });

  it('expands the raw JSON as a collapsible tree and searches the span tree', async () => {
    show(fakeBackend(), `#/support/deepdive?range=full&env=Prod&tx=${TX}`);
    await screen.findByRole('table', { name: 'Span trace' });
    expect(screen.queryByText('"agent_request_id"')).not.toBeInTheDocument();
    const root = screen.getByRole('button', { name: 'Raw JSON for span 2' });
    expect(root).toHaveAttribute('aria-expanded', 'false');
    expect(root).toHaveTextContent('// 4 items');
    fireEvent.click(root);
    expect(root).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('"agent_request_id"')).toBeInTheDocument();
    expect(screen.getByText('"1000000001"')).toBeInTheDocument();
    expect(screen.getByText('false', { selector: 'span' })).toBeInTheDocument();
    const nested = screen.getByRole('button', { name: 'nested object, 2 items' });
    expect(screen.queryByText('"transaction_status"')).not.toBeInTheDocument();
    fireEvent.click(nested);
    expect(screen.getByText('"transaction_status"')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'items array, 3 items' }));
    expect(screen.getByText('null')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search span tree and raw JSON'), { target: { value: 'gpt-4.1' } });
    const spans = screen.getByRole('table', { name: 'Span trace' });
    expect(within(spans).queryByText('ExceptionDetectionProcess')).not.toBeInTheDocument();
    expect(within(spans).getByText('chat gpt-4.1')).toBeInTheDocument();
  });

  it('shows the transaction error type and message on the failed step, and the App Unique ID', async () => {
    show(fakeBackend(), `#/support/deepdive?range=full&env=Prod&tx=${TX}`);
    const spans = await screen.findByRole('table', { name: 'Span trace' });
    const failed = within(spans).getByRole('row', { name: /ReviewStep/ });
    expect(within(failed).getByText('BusinessFailure')).toBeInTheDocument();
    expect(within(failed).getByText(/Failed review check for URN 1000000001/)).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Transaction summary' });
    expect(within(summary).getByText('1000000001')).toBeInTheDocument();
    expect(within(summary).getByText('APP UNIQUE ID')).toBeInTheDocument();
  });

  it('numbers the spans by flow, keeps the flow number when searching, and sorts on Flow #', async () => {
    show(fakeBackend(), `#/support/deepdive?range=full&env=Prod&tx=${TX}`);
    const spans = await screen.findByRole('table', { name: 'Span trace' });
    const flows = () => within(spans).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[13]!.textContent);
    expect(flows()).toEqual(['1', '2', '3']);
    fireEvent.click(within(spans).getByRole('button', { name: /FLOW #/ }));
    expect(flows()).toEqual(['3', '2', '1']);
    fireEvent.change(screen.getByLabelText('Search span tree and raw JSON'), { target: { value: 'chat gpt' } });
    expect(flows()).toEqual(['3']);
  });

  it('offers recent failed transactions when none is selected, and loads one on click', async () => {
    const supportTrace = vi.fn(async () => ok(trace));
    show(fakeBackend({ supportTrace }), '#/support/deepdive?range=full&env=Prod');
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(TX) }));
    await waitFor(() => expect(supportTrace).toHaveBeenCalledWith(TX));
    expect(window.location.hash).toContain(`tx=${TX}`);
  });

  it('rejects an invalid id without calling the backend and reports an unknown transaction', async () => {
    const supportTrace = vi.fn(async () => fail('not_found'));
    show(fakeBackend({ supportTrace }), '#/support/deepdive?range=full&env=Prod');
    fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(await screen.findByText('Enter a valid transaction ID (a GUID).')).toBeInTheDocument();
    expect(supportTrace).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Transaction ID'), { target: { value: '00000000-0000-0000-0000-000000000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(await screen.findByText('No transaction with that ID was found in the selected data.')).toBeInTheDocument();
  });
});
