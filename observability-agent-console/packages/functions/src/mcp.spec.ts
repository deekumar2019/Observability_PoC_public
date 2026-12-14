import { describe, expect, it, vi } from 'vitest';
import { AgentError, askDataAgent, parseJsonRpc } from './mcp.js';

const rpc = (id: number, result: unknown) => JSON.stringify({ jsonrpc: '2.0', id, result });
const json = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' }, ...init });

/** Minimal MCP server: initialize -> initialized -> tools/list -> tools/call. */
function server(opts: { sse?: boolean; sessionId?: string; callResult?: unknown; failFirst?: number } = {}) {
  const seen: { method: string; headers: Headers }[] = [];
  let failed = 0;
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
    seen.push({ method: body.method, headers: new Headers(init?.headers) });
    if (opts.failFirst && failed < opts.failFirst && body.method === 'tools/call') {
      failed++;
      return new Response('slow down', { status: 429 });
    }
    const wrap = (id: number, result: unknown) => (opts.sse ? new Response(`event: message\ndata: ${rpc(id, result)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } }) : json(rpc(id, result)));
    switch (body.method) {
      case 'initialize': {
        const r = wrap(body.id!, { protocolVersion: '2025-06-18' });
        if (opts.sessionId) r.headers.set('mcp-session-id', opts.sessionId);
        return r;
      }
      case 'notifications/initialized':
        return new Response('Accepted', { status: 202, headers: { 'content-type': 'text/plain' } });
      case 'tools/list':
        return wrap(body.id!, { tools: [{ name: 'DataAgent_X', inputSchema: { type: 'object', properties: { userQuestion: { type: 'string' } }, required: ['userQuestion'] } }] });
      default:
        return wrap(body.id!, opts.callResult ?? { content: [{ type: 'text', text: 'hello' }] });
    }
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, seen };
}

const base = { endpoint: 'https://example.test/agent', token: 'SECRET-TOKEN', timeoutMs: 5000, sleep: async () => {} };

describe('parseJsonRpc', () => {
  it('parses plain JSON, SSE data lines (last wins) and rejects garbage', () => {
    expect(parseJsonRpc('{"id":1,"result":2}')).toEqual({ id: 1, result: 2 });
    expect(parseJsonRpc('event: message\ndata: {"id":1}\n\ndata: {"id":2}\n')).toEqual({ id: 2 });
    expect(parseJsonRpc('Accepted')).toBeNull();
    expect(parseJsonRpc('   ')).toBeNull();
  });
});

describe('askDataAgent', () => {
  it('runs initialize, initialized, tools/list, tools/call in order and discovers tool and argument', async () => {
    const s = server();
    const text = await askDataAgent('how many?', { ...base, fetchImpl: s.fetchImpl });
    expect(s.seen.map((x) => x.method)).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
    expect(text).toBe('hello');
    const call = (s.fetchImpl as unknown as { mock: { calls: [unknown, RequestInit][] } }).mock.calls[3]![1];
    expect(JSON.parse(String(call.body)).params).toEqual({ name: 'DataAgent_X', arguments: { userQuestion: 'how many?' } });
  });

  it('accepts server-sent-event responses and forwards the optional session id', async () => {
    const s = server({ sse: true, sessionId: 'sess-1' });
    await askDataAgent('q', { ...base, fetchImpl: s.fetchImpl });
    expect(s.seen[2]!.headers.get('mcp-session-id')).toBe('sess-1');
  });

  it('works without a session id', async () => {
    const s = server();
    await askDataAgent('q', { ...base, fetchImpl: s.fetchImpl });
    expect(s.seen.every((x) => x.headers.get('mcp-session-id') === null)).toBe(true);
  });

  it('sends the token only in the Authorization header', async () => {
    const s = server();
    await askDataAgent('q', { ...base, fetchImpl: s.fetchImpl });
    const calls = (s.fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
    for (const [url, init] of calls) {
      expect(String(url)).not.toContain('SECRET-TOKEN');
      expect(String(init.body)).not.toContain('SECRET-TOKEN');
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer SECRET-TOKEN');
    }
  });

  it('retries a throttled call with backoff and then succeeds', async () => {
    const s = server({ failFirst: 2 });
    await expect(askDataAgent('q', { ...base, fetchImpl: s.fetchImpl })).resolves.toBe('hello');
    expect(s.seen.filter((x) => x.method === 'tools/call')).toHaveLength(3);
  });

  it('gives up after the retry budget on persistent throttling', async () => {
    const s = server({ failFirst: 10 });
    await expect(askDataAgent('q', { ...base, fetchImpl: s.fetchImpl })).rejects.toMatchObject({ code: 'throttled' });
  });

  it('does not retry forbidden responses', async () => {
    const f = vi.fn(async () => new Response('no', { status: 403 })) as unknown as typeof fetch;
    await expect(askDataAgent('q', { ...base, fetchImpl: f })).rejects.toMatchObject({ code: 'forbidden', retryable: false });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('maps a tool error and an empty answer to safe error codes', async () => {
    await expect(askDataAgent('q', { ...base, fetchImpl: server({ callResult: { isError: true, content: [] } }).fetchImpl })).rejects.toMatchObject({ code: 'tool_error' });
    await expect(askDataAgent('q', { ...base, fetchImpl: server({ callResult: { content: [] } }).fetchImpl })).rejects.toMatchObject({ code: 'protocol' });
  });

  it('maps an aborted request to a timeout and bounds the answer length', async () => {
    const abort = vi.fn(async () => {
      throw Object.assign(new Error('x'), { name: 'TimeoutError' });
    }) as unknown as typeof fetch;
    await expect(askDataAgent('q', { ...base, fetchImpl: abort })).rejects.toBeInstanceOf(AgentError);
    const long = server({ callResult: { content: [{ type: 'text', text: 'x'.repeat(500) }] } });
    expect((await askDataAgent('q', { ...base, maxAnswerChars: 50, fetchImpl: long.fetchImpl })).length).toBe(50);
  });

  it('never logs the token, question or answer', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await askDataAgent('private question', { ...base, fetchImpl: server().fetchImpl });
    expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
    spies.forEach((s) => s.mockRestore());
  });
});
