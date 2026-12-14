import { z } from 'zod';

/** Dashboard contracts: every payload rendered by the app must parse with one of these schemas. */

export const CONTRACT_KEYS = [
  'kpis',
  'volumeDaily',
  'tokensDaily',
  'tokensByModel',
  'agents',
  'failureTypes',
  'failureDetails',
  'latencyDaily',
  'latencyOperations',
  'tokenHeavy',
  'telemetryGaps',
  'appSummary',
] as const;
export type ContractKey = (typeof CONTRACT_KEYS)[number];

const int = z.number().int();
const num = z.number();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ts = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
const id = z.string().regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);

const envelope = <K extends string, S extends z.ZodTypeAny>(key: K, payload: S) =>
  z.object({ key: z.literal(key), fromUtc: ts, toUtc: ts }).extend({ data: payload });

export const contractSchemas = {
  kpis: envelope(
    'kpis',
    z.object({
      totalTransactions: int,
      transactionsWithAgentCalls: int,
      agentCalls: int,
      llmCalls: int,
      inputTokens: int,
      outputTokens: int,
      totalTokens: int,
      businessFailureTransactions: int,
      technicalFailureTransactions: int,
      failedSpans: int,
      automationSuccessRate: num,
      technicalErrorRate: num,
      avgHandlingMs: num,
      p50HandlingMs: num,
      p95HandlingMs: num,
      p99HandlingMs: num,
    })
  ),
  volumeDaily: envelope(
    'volumeDaily',
    z.array(z.object({ date, transactions: int, businessFailures: int, technicalFailures: int, agentCalls: int }))
  ),
  tokensDaily: envelope(
    'tokensDaily',
    z.array(z.object({ date, inputTokens: int, outputTokens: int, totalTokens: int, llmCalls: int }))
  ),
  tokensByModel: envelope(
    'tokensByModel',
    z.array(z.object({ model: z.string(), inputTokens: int, outputTokens: int, totalTokens: int, llmCalls: int, transactions: int }))
  ),
  agents: envelope(
    'agents',
    z.array(z.object({ agent: z.string(), transactions: int, agentCalls: int, rollupTokens: int }))
  ),
  failureTypes: envelope(
    'failureTypes',
    z.array(z.object({ errorType: z.string(), message: z.string(), failedTransactions: int }))
  ),
  failureDetails: envelope(
    'failureDetails',
    z.array(
      z.object({
        transactionId: id,
        startTime: ts,
        kind: z.enum(['business', 'technical', 'both']),
        errorType: z.string(),
        message: z.string(),
        failedSpans: int,
      })
    )
  ),
  latencyDaily: envelope(
    'latencyDaily',
    z.array(z.object({ date, transactions: int, p50Ms: num, p95Ms: num, p99Ms: num }))
  ),
  latencyOperations: envelope(
    'latencyOperations',
    z.array(z.object({ name: z.string(), dependencyType: z.string(), calls: int, p50Ms: num, p95Ms: num, maxMs: num }))
  ),
  tokenHeavy: envelope(
    'tokenHeavy',
    z.array(z.object({ transactionId: id, inputTokens: int, outputTokens: int, totalTokens: int, llmCalls: int }))
  ),
  telemetryGaps: envelope(
    'telemetryGaps',
    z.object({
      llmSpans: int,
      llmSpansWithoutTokens: int,
      agentSpans: int,
      agentSpansWithoutName: int,
      failedSpansWithoutMessage: int,
      transactionsWithoutAgentCall: int,
    })
  ),
  appSummary: envelope(
    'appSummary',
    z.array(
      z.object({
        application: z.string(),
        client: z.string(),
        useCase: z.string(),
        environment: z.string(),
        transactions: int,
        businessFailures: int,
        technicalFailures: int,
        totalTokens: int,
      })
    )
  ),
} as const;

export const transactionsSchema = envelope(
  'transactions',
  z.object({
    totalMatching: int,
    offset: int,
    rows: z.array(
      z.object({
        transactionId: id,
        startTime: ts,
        agentCalls: int,
        llmCalls: int,
        model: z.string(),
        totalTokens: int,
        handlingMs: num,
        errorSpans: int,
        status: z.enum(['ok', 'technical', 'business', 'both']),
      })
    ),
  })
);

export const traceSchema = envelope(
  'trace',
  z.object({
    transactionId: id,
    totalSpans: int,
    offset: int,
    summary: z.object({
      startTime: ts,
      handlingMs: num,
      agentCalls: int,
      llmCalls: int,
      totalTokens: int,
      errorSpans: int,
      maxDepth: int,
    }),
    spans: z.array(
      z.object({
        order: int,
        depth: int,
        spanId: z.string(),
        parentSpanId: z.string(),
        parentPresent: z.boolean(),
        name: z.string(),
        operation: z.string(),
        agent: z.string(),
        dependencyType: z.string(),
        target: z.string(),
        startTime: ts,
        durationMs: num,
        success: z.boolean(),
        resultCode: int,
        tokens: int,
        message: z.string(),
      })
    ),
  })
);

export type ContractPayload<K extends ContractKey> = z.infer<(typeof contractSchemas)[K]>;
export type TransactionsPayload = z.infer<typeof transactionsSchema>;
export type TracePayload = z.infer<typeof traceSchema>;

const isoUtc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

/** Global filters; the agent value is embedded in a prompt/KQL string, so it is restricted to a safe charset. */
export const filtersSchema = z
  .object({
    fromUtc: isoUtc,
    toUtc: isoUtc,
    agent: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,79}$/)
      .optional(),
  })
  .refine((f) => Date.parse(f.fromUtc) < Date.parse(f.toUtc), { message: 'fromUtc must be before toUtc' })
  .refine((f) => Date.parse(f.toUtc) - Date.parse(f.fromUtc) <= 366 * 86_400_000, { message: 'range too large' });
export type Filters = z.infer<typeof filtersSchema>;

export const transactionIdSchema = id;

export const transactionQuerySchema = z.object({
  offset: z.number().int().min(0).max(100_000),
  search: z
    .string()
    .regex(/^[0-9a-fA-F-]{0,36}$/)
    .optional(),
  status: z.enum(['all', 'ok', 'technical', 'business', 'both']).optional(),
});
export type TransactionQuery = z.infer<typeof transactionQuerySchema>;

export const PAGE_SIZE = 25;
export const TRACE_PAGE_SIZE = 40;
export const MAX_QUESTION_CHARS = 600;
