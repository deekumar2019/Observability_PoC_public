import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Console } from '@/Console';
import { AuthContext, type AuthContextValue } from '@/hooks/auth.context';
import { contractData, fakeBackend, snap, TX } from '@/test/fixtures';
import type { Backend } from '@/lib/api';

const auth = { session: { user: { id: 'u1', email: 'analyst@contoso.com' }, isAuthenticated: true, isAnonymous: false }, isAuthenticated: true } as unknown as AuthContextValue;

function renderConsole(backend: Backend, hash = '#/executive') {
  window.location.hash = hash;
  return render(
    <AuthContext.Provider value={auth}>
      <Console backend={backend} />
    </AuthContext.Provider>
  );
}

beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => vi.restoreAllMocks());

describe('console shell', () => {
  it('shows every view in navigation, the UTC note, identity and live KPIs', async () => {
    renderConsole(fakeBackend());
    const nav = screen.getByRole('navigation', { name: 'Views' });
    for (const label of ['Executive', 'Transactions', 'Tokens', 'Failures', 'Latency', 'Transaction Explorer', 'Trace / DAG']) {
      expect(within(nav).getByRole('link', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText('Times in UTC')).toBeInTheDocument();
    expect(screen.getByText('analyst@contoso.com')).toBeInTheDocument();
    const kpi = await screen.findByRole('group', { name: 'Transactions' });
    expect(within(kpi).getByText('100')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Automation success' })).toHaveTextContent('95.00%');
    expect(await screen.findByText(/Source: healthy/)).toBeInTheDocument();
  });

  it('renders charts with a title, units and a tabular fallback', async () => {
    renderConsole(fakeBackend());
    const chart = await screen.findByRole('img', { name: /Transaction volume \(transactions per day\)/ });
    expect(chart).toBeInTheDocument();
    expect(screen.getAllByText('View data table').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('table', { hidden: true }).length).toBeGreaterThan(0);
  });
});

describe('panel states', () => {
  it('shows loading placeholders while the Data Agent is answering', async () => {
    renderConsole(fakeBackend({ refresh: () => new Promise(() => {}) }));
    expect((await screen.findAllByTestId('panel-loading')).length).toBeGreaterThan(0);
  });

  it('shows a visible error and no chart when a contract fails', async () => {
    renderConsole(fakeBackend({ refresh: async (_f, keys) => keys.map((k) => ({ key: k, status: 'error' as const, asOfUtc: null, payloadJson: null, errorCode: 'timeout' })) }));
    expect((await screen.findAllByRole('alert')).some((a) => /did not answer in time/.test(a.textContent ?? ''))).toBe(true);
    expect(screen.queryByRole('img', { name: /Transaction volume/ })).toBeNull();
  });

  it('keeps the last good snapshot with a non-blocking stale warning', async () => {
    renderConsole(fakeBackend({ refresh: async (_f, keys) => keys.map((k) => snap(k, contractData[k], { status: 'stale', errorCode: 'throttled' })) }));
    expect((await screen.findAllByText(/Showing the last good snapshot/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: /Transaction volume/ })).toBeInTheDocument();
    expect(await screen.findByText(/Source: degraded/)).toBeInTheDocument();
  });

  it('renders an empty state for an empty list without breaking other panels', async () => {
    renderConsole(
      fakeBackend({ refresh: async (_f, keys) => keys.map((k) => snap(k, k === 'volumeDaily' ? { ...(contractData.volumeDaily as object), data: [] } : contractData[k])) }),
    );
    expect((await screen.findAllByText('No data for the selected filters.')).length).toBeGreaterThan(0);
    expect(screen.getByRole('group', { name: 'Transactions' })).toBeInTheDocument();
  });

  it('never renders a malformed payload', async () => {
    renderConsole(fakeBackend({ refresh: async (_f, keys) => keys.map((k) => snap(k, k === 'volumeDaily' ? { key: 'volumeDaily', fromUtc: 'x', toUtc: 'y', data: [{ date: 'bad' }] } : contractData[k])) }));
    expect((await screen.findAllByRole('alert')).some((a) => /failed client-side validation/.test(a.textContent ?? ''))).toBe(true);
    expect(screen.queryByRole('img', { name: /Transaction volume/ })).toBeNull();
  });
});

describe('filters and deep links', () => {
  it('requests data for the URL filters, including the agent scope', async () => {
    const refresh = vi.fn(fakeBackend().refresh);
    renderConsole(fakeBackend({ refresh }), '#/executive?from=2026-11-24T00:00:00Z&to=2026-11-27T00:00:00Z&agent=Summary%20Agent');
    await screen.findByRole('group', { name: 'Transactions' });
    expect(refresh.mock.calls[0]![0]).toEqual({ fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-27T00:00:00Z', agent: 'Summary Agent' });
    expect(screen.getByLabelText(/From \(UTC\)/)).toHaveValue('2026-11-24');
    expect(screen.getByLabelText(/To \(UTC, inclusive\)/)).toHaveValue('2026-11-26');
  });

  it('changing the agent filter re-requests data and updates the URL', async () => {
    const refresh = vi.fn(fakeBackend().refresh);
    renderConsole(fakeBackend({ refresh }));
    await screen.findByRole('group', { name: 'Transactions' });
    const select = await screen.findByLabelText('Agent');
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Summary Agent' })).toBeInTheDocument());
    await act(async () => fireEvent.change(select, { target: { value: 'Summary Agent' } }));
    await waitFor(() => expect(window.location.hash).toContain('agent=Summary+Agent'));
    await waitFor(() => expect(refresh.mock.calls.some((c) => c[0].agent === 'Summary Agent')).toBe(true));
  });

  it('rejects an end date before the start date', async () => {
    renderConsole(fakeBackend(), '#/executive?from=2026-11-25T00:00:00Z&to=2026-11-25T00:00:00Z');
    expect(await screen.findByText('Start must be before end.')).toBeInTheDocument();
  });
});

describe('drill-down from a failed transaction to its trace', () => {
  it('opens the trace from a keyboard-activated row and highlights the failed span', async () => {
    const trace = vi.fn(fakeBackend().trace);
    renderConsole(fakeBackend({ trace }), '#/failures');
    const table = await screen.findByRole('table', { name: 'Failure details' });
    const row = within(table).getAllByRole('row')[1]!;
    expect(row).toHaveAttribute('tabindex', '0');
    row.focus();
    await act(async () => fireEvent.keyDown(row, { key: 'Enter' }));
    await waitFor(() => expect(window.location.hash).toContain(`tx=${TX}`));
    expect(await screen.findByRole('table', { name: 'Span tree' })).toBeInTheDocument();
    expect(trace.mock.calls[0]![0]).toBe(TX);
    expect(screen.getByText(/500 failed/)).toBeInTheDocument();
    expect(screen.getByText(/1 failed span\(s\) highlighted/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Span call graph/ })).toBeInTheDocument();
  });

  it('tells the user how to pick a transaction when none is selected', async () => {
    renderConsole(fakeBackend(), '#/trace');
    expect(await screen.findByText(/Select a transaction/)).toBeInTheDocument();
  });

  it('shows a trace error without crashing when the Data Agent fails', async () => {
    renderConsole(fakeBackend({ trace: async () => ({ key: 'trace', status: 'error', asOfUtc: null, payloadJson: null, errorCode: 'bad_output' }) }), `#/trace?tx=${TX}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/failed validation/);
  });
});

describe('transaction explorer', () => {
  it('lists transactions, sorts columns and searches server-side', async () => {
    const transactions = vi.fn(fakeBackend().transactions);
    renderConsole(fakeBackend({ transactions }), '#/explorer');
    const table = await screen.findByRole('table', { name: 'Transactions' });
    expect(within(table).getByText('3f6c2a10…4b60')).toBeInTheDocument();
    await act(async () => fireEvent.click(within(table).getByRole('button', { name: /Tokens/ })));
    expect(within(table).getByRole('columnheader', { name: /Tokens/ })).toHaveAttribute('aria-sort', 'descending');
    fireEvent.change(screen.getByLabelText(/Transaction ID starts with/), { target: { value: '71b4<xyz>' } });
    expect(screen.getByLabelText(/Transaction ID starts with/)).toHaveValue('71b4');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Search' })));
    await waitFor(() => expect(transactions.mock.calls.some((c) => c[1].search === '71b4')).toBe(true));
  });
});

describe('Ask Observability', () => {
  it('opens from the header, sends a bounded question and shows the answer as text', async () => {
    const ask = vi.fn(fakeBackend().ask);
    renderConsole(fakeBackend({ ask }));
    await screen.findByRole('group', { name: 'Transactions' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Ask Observability' })));
    const panel = await screen.findByRole('complementary', { name: 'Ask Observability' });
    const box = within(panel).getByLabelText('Question');
    expect(box).toHaveAttribute('maxlength', '600');
    fireEvent.change(box, { target: { value: 'How many transactions?' } });
    await act(async () => fireEvent.click(within(panel).getByRole('button', { name: 'Ask' })));
    expect(await within(panel).findByText('There are 100 transactions.')).toBeInTheDocument();
    expect(ask.mock.calls[0]![0]).toBe('How many transactions?');
  });

  it('shows a readable error when the agent fails', async () => {
    renderConsole(fakeBackend({ ask: async () => ({ answer: '', asOfUtc: 'x', errorCode: 'throttled' }) }), '#/executive?ask=1');
    const panel = await screen.findByRole('complementary', { name: 'Ask Observability' });
    fireEvent.change(within(panel).getByLabelText('Question'), { target: { value: 'hi' } });
    await act(async () => fireEvent.click(within(panel).getByRole('button', { name: 'Ask' })));
    expect(await within(panel).findByRole('alert')).toHaveTextContent(/rate limited/);
  });
});
