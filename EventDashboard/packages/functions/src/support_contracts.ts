import { z } from 'zod';

/** Support Engineer Console contracts (camelCase). Identical shapes to service/app/support_schemas.py. */

const int = z.number().int();
const num = z.number().nullable();
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const text = z.string().regex(/^[^\x00-\x1f\x7f]{1,100}$/);
const optText = text.nullable().optional();

export const VIEW_BY = ['global', 'app', 'client', 'use_case', 'agent', 'model'] as const;
export const DRILL_DIMS = ['', 'app', 'client', 'use_case', 'agent', 'model'] as const;
export const SORTS = ['time', 'duration', 'tokens', 'calls', 'spans'] as const;
export const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const supportFiltersSchema = z
  .object({
    fromUtc: iso,
    toUtc: iso,
    environment: optText,
    application: optText,
    client: optText,
    useCase: optText,
    agent: optText,
    model: optText,
    failureType: optText,
    excludeWeekends: z.boolean().optional().default(false),
    viewBy: z.enum(VIEW_BY).optional().default('global'),
  })
  .refine((f) => Date.parse(f.fromUtc) < Date.parse(f.toUtc), { message: 'fromUtc must be before toUtc' })
  .refine((f) => Date.parse(f.toUtc) - Date.parse(f.fromUtc) <= 366 * 86_400_000, { message: 'range too large' });
export type SupportFilters = z.infer<typeof supportFiltersSchema>;

export const transactionsRequestSchema = z.object({
  filters: supportFiltersSchema,
  page: int.min(1).optional().default(1),
  pageSize: int.min(1).max(100).optional().default(25),
  search: z.string().max(100).regex(/^[^\x00-\x1f\x7f]*$/).optional().default(''),
  status: z.enum(['', 'FAILED', 'SUCCESS']).optional().default(''),
  drillDim: z.enum(DRILL_DIMS).optional().default(''),
  drillName: z.string().max(100).regex(/^[^\x00-\x1f\x7f]*$/).optional().default(''),
  sort: z.enum(SORTS).optional().default('time'),
  direction: z.enum(['asc', 'desc']).optional().default('desc'),
});
export type TransactionsRequest = z.infer<typeof transactionsRequestSchema>;

export const traceRequestSchema = z.object({ transactionId: z.string().regex(GUID) });

export const supportFilterOptionsSchema = z.object({
  environments: z.array(z.string()),
  applications: z.array(z.string()),
  clients: z.array(z.string()),
  useCases: z.array(z.string()),
  agents: z.array(z.string()),
  models: z.array(z.string()),
  failureTypes: z.array(z.string()),
  dataMinUtc: iso.nullable(),
  dataMaxUtc: iso.nullable(),
});
export type SupportFilterOptions = z.infer<typeof supportFilterOptionsSchema>;

const periodKpis = z.object({
  transactions: int,
  agentCalls: int,
  inputTokens: int,
  outputTokens: int,
  totalTokens: int,
  failures: int,
  avgHandlingSeconds: num,
  p95HandlingSeconds: num,
});
export type PeriodKpis = z.infer<typeof periodKpis>;

export const supportOverviewSchema = z.object({
  filters: z.object({
    fromUtc: iso,
    toUtc: iso,
    environment: z.string().nullable(),
    application: z.string().nullable(),
    client: z.string().nullable(),
    useCase: z.string().nullable(),
    agent: z.string().nullable(),
    model: z.string().nullable(),
    failureType: z.string().nullable(),
    excludeWeekends: z.boolean(),
    viewBy: z.string(),
  }),
  asOfUtc: iso,
  previousFromUtc: iso,
  bucketSeconds: int,
  current: periodKpis,
  previous: periodKpis,
  series: z.array(
    z.object({
      name: z.string(),
      bucket: iso,
      transactions: int,
      agentCalls: int,
      inputTokens: int,
      outputTokens: int,
      totalTokens: int,
      failures: int,
      avgTokensPerTransaction: int,
      p95HandlingSeconds: num,
    })
  ),
  groups: z.array(
    z.object({
      dim: z.string(),
      name: z.string(),
      period: z.string(),
      transactions: int,
      agentCalls: int,
      inputTokens: int,
      outputTokens: int,
      totalTokens: int,
      failures: int,
      failuresFirstHalf: int,
      failuresSecondHalf: int,
      avgHandlingSeconds: num,
      p95HandlingSeconds: num,
      topReason: z.string(),
      estCostUsd: z.number(),
    })
  ),
  timeStats: z.array(z.object({ grain: z.string(), key: z.string(), transactions: int, failures: int, p95HandlingSeconds: num })),
  failureTypes: z.array(z.object({ name: z.string(), count: int })),
  cost: z.object({ inputUsdPerMillion: z.number(), outputUsdPerMillion: z.number() }),
});
export type SupportOverview = z.infer<typeof supportOverviewSchema>;

export const transactionPageSchema = z.object({
  total: int,
  failed: int,
  page: int,
  pageSize: int,
  rows: z.array(
    z.object({
      transactionId: z.string(),
      appUniqueId: z.string(),
      startedAt: iso,
      app: z.string(),
      client: z.string(),
      useCase: z.string(),
      agent: z.string(),
      model: z.string(),
      agentCalls: int,
      status: z.string(),
      failureType: z.string(),
      totalTokens: int,
      durationSeconds: z.number(),
      spansError: int,
      spansTotal: int,
    })
  ),
});
export type TransactionPage = z.infer<typeof transactionPageSchema>;

export const traceSchema = z.object({
  summary: z.object({
    transactionId: z.string(),
    appUniqueId: z.string(),
    startedAt: iso,
    day: z.string(),
    durationSeconds: z.number(),
    spans: int,
    failedSpans: int,
    failed: z.boolean(),
    failureType: z.string(),
    app: z.string(),
    client: z.string(),
    useCase: z.string(),
    environment: z.string(),
    agentCalls: int,
    agents: int,
    models: int,
    inputTokens: int,
    outputTokens: int,
    totalTokens: int,
  }),
  checks: z.array(z.object({ check: z.string(), severity: z.string(), actual: z.string(), expected: z.string(), variance: z.string(), details: z.string() })),
  spans: z.array(
    z.object({
      spanOrder: int,
      spanId: z.string(),
      parentSpanId: z.string(),
      depth: int,
      name: z.string(),
      spanKind: z.string(),
      clock: z.string(),
      success: z.boolean(),
      errorType: z.string(),
      errorMessage: z.string(),
      durationMs: int,
      depType: z.string(),
      agent: z.string(),
      model: z.string(),
      inputTokens: int,
      outputTokens: int,
      totalTokens: int,
      raw: z.string(),
    })
  ),
  truncated: z.boolean(),
});
export type Trace = z.infer<typeof traceSchema>;
