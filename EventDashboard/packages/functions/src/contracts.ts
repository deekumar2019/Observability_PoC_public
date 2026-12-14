import { z } from 'zod';

/** Dashboard contract (camelCase). Identical shape to the Python service's response models. */

const int = z.number().int();
const rate = z.number().nullable();
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const entity = z.object({ total: int, active: int, inactive: int, newInPeriod: int });

export const dashboardSchema = z.object({
  filters: z.object({ fromUtc: iso, toUtc: iso, environment: z.string().nullable(), client: z.string().nullable(), application: z.string().nullable() }),
  asOfUtc: iso,
  kpis: z.object({
    applications: entity,
    agents: entity,
    clients: entity,
    useCases: entity,
    automationSuccessRate: rate,
    transactionVolume: int,
    totalTokens: int,
    inputTokens: int,
    outputTokens: int,
    tokenOutputRatio: rate,
  }),
  daily: z.array(z.object({ date: day, transactions: int, businessFailures: int, inputTokens: int, outputTokens: int, automationSuccessRate: rate })),
  byApplication: z.array(z.object({ application: z.string(), transactions: int })),
  topClients: z.array(z.object({ client: z.string(), totalTokens: int, inputTokens: int, outputTokens: int, transactionVolume: int, avgTokensPerTransaction: int })),
  activeClientsByApplication: z.array(
    z.object({ application: z.string(), activeClients: int, activeAgents: int, transactionVolume: int, totalTokens: int, inputTokens: int, outputTokens: int, avgTokensPerTransaction: int })
  ),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const filterOptionsSchema = z.object({
  environments: z.array(z.string()),
  clients: z.array(z.string()),
  applications: z.array(z.string()),
  dataMinUtc: iso.nullable(),
  dataMaxUtc: iso.nullable(),
});
export type FilterOptions = z.infer<typeof filterOptionsSchema>;

const text = z.string().regex(/^[^\x00-\x1f\x7f]{1,100}$/);

export const filtersSchema = z
  .object({
    fromUtc: iso,
    toUtc: iso,
    environment: text.nullable().optional(),
    client: text.nullable().optional(),
    application: text.nullable().optional(),
  })
  .refine((f) => Date.parse(f.fromUtc) < Date.parse(f.toUtc), { message: 'fromUtc must be before toUtc' })
  .refine((f) => Date.parse(f.toUtc) - Date.parse(f.fromUtc) <= 366 * 86_400_000, { message: 'range too large' });
export type Filters = z.infer<typeof filtersSchema>;

export * from './support_contracts.js';
