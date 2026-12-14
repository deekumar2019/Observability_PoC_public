/**
 * Streamable-HTTP MCP client for a published Fabric Data Agent. Server-side only.
 * Sequence: initialize -> notifications/initialized -> tools/list -> tools/call.
 * Never logs the token, questions, answers or provider bodies.
 */

export type AgentErrorCode =
  | 'timeout'
  | 'forbidden'
  | 'unauthorized'
  | 'throttled'
  | 'unavailable'
  | 'protocol'
  | 'tool_error'
  | 'bad_output'
  | 'invalid_input'
  | 'unauthenticated';

export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    readonly retryable = false
  ) {
    super(code);
    this.name = 'AgentError';
  }
}

type JsonRpc = { id?: number; result?: unknown; error?: { code?: number; message?: string } };
type Post = { status: number; sessionId: string | null; body: JsonRpc | null };

export type McpOptions = {
  endpoint: string;
  token: string;
  timeoutMs: number;
  maxAnswerChars?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

const PROTOCOL_VERSION = '2025-06-18';
const MAX_ATTEMPTS = 3;

export function parseJsonRpc(text: string): JsonRpc | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim());
  const payload = dataLines.at(-1) ?? trimmed;
  try {
    const parsed: unknown = JSON.parse(payload);
    return parsed && typeof parsed === 'object' ? (parsed as JsonRpc) : null;
  } catch {
    return null;
  }
}

function statusToError(status: number): AgentError {
  if (status === 401) return new AgentError('unauthorized');
  if (status === 403) return new AgentError('forbidden');
  if (status === 429) return new AgentError('throttled', true);
  if (status >= 500) return new AgentError('unavailable', true);
  return new AgentError('protocol');
}

export async function askDataAgent(question: string, opts: McpOptions): Promise<string> {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const signal = AbortSignal.timeout(opts.timeoutMs);
  let sessionId: string | null = null;
  let nextId = 1;

  const post = async (payload: Record<string, unknown>): Promise<Post> => {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await doFetch(opts.endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${opts.token}`,
            'Content-Type': 'application/json',
            'MCP-Protocol-Version': PROTOCOL_VERSION,
            ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
          },
          body: JSON.stringify(payload),
          signal,
        });
      } catch (e) {
        if (signal.aborted || (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))) {
          throw new AgentError('timeout');
        }
        throw new AgentError('unavailable', true);
      }
      sessionId = response.headers.get('mcp-session-id') ?? sessionId;
      if (!response.ok) {
        const err = statusToError(response.status);
        if (err.retryable && attempt < MAX_ATTEMPTS) {
          await sleep(500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
          continue;
        }
        throw err;
      }
      const type = response.headers.get('content-type')?.toLowerCase() ?? '';
      const text = await response.text();
      const isRpc = type.includes('application/json') || type.includes('text/event-stream');
      return { status: response.status, sessionId, body: isRpc ? parseJsonRpc(text) : null };
    }
  };

  const rpc = async (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    const id = nextId++;
    const { body } = await post({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
    if (!body || body.error || body.id !== id) throw new AgentError('protocol');
    return body.result;
  };

  await rpc('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'observability-agent-console', version: '1.0.0' },
  });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' });

  const list = (await rpc('tools/list')) as { tools?: { name?: string; inputSchema?: { properties?: Record<string, unknown>; required?: string[] } }[] };
  const tool = list.tools?.[0];
  const argName = tool?.inputSchema?.required?.[0] ?? Object.keys(tool?.inputSchema?.properties ?? {})[0];
  if (!tool?.name || !argName) throw new AgentError('protocol');

  const result = (await rpc('tools/call', { name: tool.name, arguments: { [argName]: question } })) as {
    isError?: boolean;
    content?: { type?: string; text?: string }[];
  };
  if (result.isError) throw new AgentError('tool_error');
  const text = (result.content ?? [])
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
  if (!text) throw new AgentError('protocol');
  return text.slice(0, opts.maxAnswerChars ?? 200_000);
}
