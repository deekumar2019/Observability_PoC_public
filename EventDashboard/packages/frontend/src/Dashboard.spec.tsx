import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventDashboard } from '@/Dashboard';
import type { Backend } from '@/lib/api';
import { dashboard, fail, fakeBackend, ok } from '@/test/fixtures';

const NOW = new Date('2026-12-07T15:30:12Z');
const show = (backend: Backend, hash = '') => {
  window.location.hash = hash;
  return render(<EventDashboard backend={backend} now={NOW} />);
};
beforeEach(() => {
  window.location.hash = '';
});

describe('layout (matches the reference dashboard)', () => {
  it('shows the filter panel, applied-filter chips, 4 entity tiles, 4 KPIs, 4 charts and 2 tables', async () => {
    show(fakeBackend());
    expect(screen.getByRole('heading', { name: 'Event Dashboard' })).toBeInTheDocument();
    const panel = screen.getByRole('complementary', { name: 'Global filters' });
    for (const label of ['Date range', 'Environment', 'Client', 'Application']) expect(within(panel).getByLabelText(label)).toBeInTheDocument();
    const chips = screen.getByRole('list', { name: 'Applied filters' });
    expect(within(chips).getByText('Last 14 days')).toBeInTheDocument();
    expect(within(chips).getByText('Prod')).toBeInTheDocument();
    for (const t of ['Total Applications', 'Total Agents', 'Total Clients', 'Total Use Cases', 'Automation Success Rate %', 'Transaction Volume', 'Total Token Consumption', 'Token Output Ratio', 'Transaction Volume Trend', 'Token Consumption Trend', 'Automation Success Rate Trend', 'Transactions by Application', 'Top 10 Clients by Token Volume', 'Active Clients by Application']) {
      expect(screen.getByRole('region', { name: t })).toBeInTheDocument();
    }
    await screen.findByText('99.91%');
  });

  it('renders the KPI values and entity tiles from the data', async () => {
    show(fakeBackend());
    expect(await screen.findByText('99.91%')).toBeInTheDocument();
    expect(screen.getByText('616.11 K')).toBeInTheDocument();
    expect(screen.getByText('17.52 B')).toBeInTheDocument();
    expect(screen.getByText('33.84%')).toBeInTheDocument();
    const clients = screen.getByRole('region', { name: 'Total Clients' });
    expect(within(clients).getByText('74')).toBeInTheDocument();
    expect(within(clients).getByText('67 / 7')).toBeInTheDocument();
    expect(within(clients).getByText('New in selected period')).toBeInTheDocument();
  });

  it('renders both tables with every column and chart fallbacks', async () => {
    show(fakeBackend());
    const top = await screen.findByRole('table', { name: 'Top 10 clients by token volume' });
    for (const h of ['Client', 'Total Tokens', 'Input Tokens', 'Output Tokens', 'Transaction Volume', 'Avg Tokens/Transaction']) expect(within(top).getByRole('columnheader', { name: new RegExp(h) })).toBeInTheDocument();
    expect(within(top).getByText('4,998,035,050')).toBeInTheDocument();
    expect(within(top).getByText('36,535')).toBeInTheDocument();
    const apps = screen.getByRole('table', { name: 'Active clients by application' });
    for (const h of ['Application', 'Active Clients', 'Active Agents']) expect(within(apps).getByRole('columnheader', { name: new RegExp(h) })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Transaction Volume Trend/ })).toBeInTheDocument();
    expect(screen.getAllByText('View data table').length).toBeGreaterThanOrEqual(3);
  });
});

describe('filters', () => {
  it('requests the last 14 days for Prod by default', async () => {
    const dash = vi.fn(fakeBackend().dashboard);
    show(fakeBackend({ dashboard: dash }));
    await screen.findByText('99.91%');
    expect(dash.mock.calls[0]![0]).toEqual({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-08T00:00:00Z', environment: 'Prod', client: null, application: null });
  });

  it('Environment, Client and Application filters re-query and update the chips and URL', async () => {
    const dash = vi.fn(fakeBackend().dashboard);
    show(fakeBackend({ dashboard: dash }));
    await screen.findByText('99.91%');
    const panel = screen.getByRole('complementary', { name: 'Global filters' });
    await waitFor(() => expect(within(within(panel).getByLabelText('Client')).getByRole('option', { name: 'Northwind' })).toBeInTheDocument());
    await act(async () => fireEvent.change(within(panel).getByLabelText('Client'), { target: { value: 'Northwind' } }));
    await act(async () => fireEvent.change(within(panel).getByLabelText('Application'), { target: { value: 'IntakeApp' } }));
    await act(async () => fireEvent.change(within(panel).getByLabelText('Environment'), { target: { value: '' } }));
    await waitFor(() => expect(dash.mock.calls.at(-1)![0]).toMatchObject({ environment: null, client: 'Northwind', application: 'IntakeApp' }));
    const chips = screen.getByRole('list', { name: 'Applied filters' });
    expect(within(chips).getByText('Northwind')).toBeInTheDocument();
    expect(within(chips).getByText('IntakeApp')).toBeInTheDocument();
    expect(within(chips).queryByText('Prod')).toBeNull();
    expect(window.location.hash).toContain('client=Northwind');
    expect(window.location.hash).toContain('app=IntakeApp');
  });

  it('Date Range presets and a custom inclusive range re-query', async () => {
    const dash = vi.fn(fakeBackend().dashboard);
    show(fakeBackend({ dashboard: dash }));
    await screen.findByText('99.91%');
    const select = screen.getByLabelText('Date range');
    await act(async () => fireEvent.change(select, { target: { value: 'last7' } }));
    await waitFor(() => expect(dash.mock.calls.at(-1)![0].fromUtc).toBe('2026-12-01T00:00:00Z'));
    await act(async () => fireEvent.change(select, { target: { value: 'full' } }));
    await waitFor(() => expect(dash.mock.calls.at(-1)![0]).toMatchObject({ fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' }));
    await act(async () => fireEvent.change(select, { target: { value: 'custom' } }));
    await act(async () => fireEvent.change(screen.getByLabelText(/From \(UTC\)/), { target: { value: '2026-11-24' } }));
    await act(async () => fireEvent.change(screen.getByLabelText(/To \(UTC, inclusive\)/), { target: { value: '2026-11-26' } }));
    await waitFor(() => expect(dash.mock.calls.at(-1)![0]).toMatchObject({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-27T00:00:00Z' }));
  });

  it('does not query for a reversed custom range and says why', async () => {
    const dash = vi.fn(fakeBackend().dashboard);
    show(fakeBackend({ dashboard: dash }), '#/?range=custom&from=2026-12-02&to=2026-12-01&env=Prod');
    expect(await screen.findAllByText('Start must be on or before the end date.')).not.toHaveLength(0);
    expect(dash).not.toHaveBeenCalled();
  });

  it('restores state from a deep link', async () => {
    const dash = vi.fn(fakeBackend().dashboard);
    show(fakeBackend({ dashboard: dash }), '#/?range=custom&from=2026-11-24&to=2026-11-30&env=&client=Fabrikam&app=IntakeApp');
    await screen.findByText('99.91%');
    expect(dash.mock.calls[0]![0]).toEqual({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-01T00:00:00Z', environment: null, client: 'Fabrikam', application: 'IntakeApp' });
  });
});

describe('states', () => {
  it('shows loading placeholders while data is pending', async () => {
    show(fakeBackend({ dashboard: () => new Promise(() => {}) }));
    expect((await screen.findAllByTestId('panel-loading')).length).toBeGreaterThan(5);
  });

  it('shows a readable error and no chart when the Eventhouse call fails', async () => {
    show(fakeBackend({ dashboard: async () => fail('forbidden') }));
    expect((await screen.findAllByRole('alert')).some((a) => /permission to read the Eventhouse/.test(a.textContent ?? ''))).toBe(true);
    expect(screen.queryByRole('img', { name: /Transaction Volume Trend/ })).toBeNull();
  });

  it('never renders a malformed payload', async () => {
    show(fakeBackend({ dashboard: async () => ok({ ...dashboard, kpis: { ...dashboard.kpis, transactionVolume: 'x' } }) }));
    expect((await screen.findAllByRole('alert')).some((a) => /failed validation/.test(a.textContent ?? ''))).toBe(true);
  });

  it('keeps the last good data with a stale warning when a refresh fails', async () => {
    let n = 0;
    show(fakeBackend({ dashboard: async () => (n++ === 0 ? ok(dashboard) : fail('timeout')) }));
    await screen.findByText('99.91%');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' })));
    expect(await screen.findByText(/Showing the last good data/)).toHaveTextContent(/timed out/);
    expect(screen.getByText('99.91%')).toBeInTheDocument();
  });

  it('shows empty states for an empty window and a dash for undefined rates', async () => {
    const empty = { ...dashboard, kpis: { ...dashboard.kpis, automationSuccessRate: null, tokenOutputRatio: null, transactionVolume: 0, totalTokens: 0 }, daily: [], byApplication: [], topClients: [], activeClientsByApplication: [] };
    show(fakeBackend({ dashboard: async () => ok(empty) }));
    expect((await screen.findAllByText('No data for the selected filters.')).length).toBe(6);
    expect(screen.getAllByText('–').length).toBe(2);
  });

  it('degrades gracefully when filter options cannot load', async () => {
    show(fakeBackend({ filterOptions: async () => fail('unavailable') }));
    await screen.findByText('99.91%');
    expect(await screen.findByText(/Filter options unavailable/)).toBeInTheDocument();
    expect(within(screen.getByLabelText('Environment')).getByRole('option', { name: 'Prod' })).toBeInTheDocument();
  });

  it('collapses and expands the filter panel', async () => {
    show(fakeBackend());
    await screen.findByText('99.91%');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse filters' }));
    expect(screen.queryByRole('complementary', { name: 'Global filters' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand filters' }));
    expect(screen.getByRole('complementary', { name: 'Global filters' })).toBeInTheDocument();
  });

  it('table columns sort on click', async () => {
    show(fakeBackend());
    const top = await screen.findByRole('table', { name: 'Top 10 clients by token volume' });
    const first = () => within(top).getAllByRole('row')[1]!.textContent ?? '';
    expect(first()).toContain('Northwind');
    fireEvent.click(within(top).getByRole('button', { name: /Avg Tokens\/Transaction/ }));
    expect(first()).toContain('Fabrikam');
  });
});
