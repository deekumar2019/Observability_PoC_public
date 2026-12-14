import type { ZodType } from 'zod';
import { AgentError, askDataAgent } from './mcp.js';
import { contractQuestion } from './kql.js';

export const DEFAULT_ENDPOINT =
  'https://api.fabric.microsoft.com/v1/mcp/workspaces/<WORKSPACE_ID>/dataagents/<DATA_AGENT_ID>/agent';

/** Server-side configuration. The endpoint can be overridden without code changes via DATA_AGENT_MCP_URL. */
export function agentConfig() {
  return {
    endpoint: process.env['DATA_AGENT_MCP_URL'] ?? DEFAULT_ENDPOINT,
    timeoutMs: 200_000, // below the 250 s Fabric UDF host ceiling
  };
}

/** Extracts a JSON value from an answer that may be wrapped in a code fence or surrounding prose. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.search(/[\[{]/);
  const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
  if (start < 0 || end <= start) throw new AgentError('bad_output');
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new AgentError('bad_output');
  }
}

export type Ask = (question: string) => Promise<string>;

export function makeAsk(token: string): Ask {
  const cfg = agentConfig();
  return (question) => askDataAgent(question, { endpoint: cfg.endpoint, token, timeoutMs: cfg.timeoutMs });
}

/**
 * Runs a contract query through the Data Agent and validates the JSON; on a malformed or inconsistent
 * answer retries once with a summary of the validation problems (paths only, never values).
 */
export async function askContract<T>(ask: Ask, kql: string, schema: ZodType<T>, header = '', check?: (data: T) => string | null): Promise<T> {
  const question = contractQuestion(kql, header);
  let hint = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const answer = await ask(hint ? `${question}\n\nYour previous reply was rejected: ${hint}. Return only the JSON object produced by the query.` : question);
      const parsed = schema.safeParse(extractJson(answer));
      if (parsed.success) {
        const problem = check?.(parsed.data) ?? null;
        if (!problem) return parsed.data;
        hint = problem;
        continue;
      }
      hint = parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');
    } catch (e) {
      if (!(e instanceof AgentError) || e.code !== 'bad_output') throw e;
      hint = 'the reply was not valid JSON';
    }
  }
  throw new AgentError('bad_output');
}
