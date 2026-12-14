/**
 * Function schema types for RayfinClient.
 *
 * AUTO-GENERATED — do not edit manually.
 * Re-generated automatically when function source files change.
 *
 * If this file is not updating automatically, run:
 *   rayfin dev functions apply
 *
 * The schema is a closed object type: only the function names listed
 * below are accepted by RayfinClient.functions.<name>.invoke(...).
 * Adding, renaming, or changing the signature of a udf.func() call
 * regenerates this file and surfaces type errors at every consumer.
 *
 * IMPORTANT: This file must NOT import any Node.js packages — it is
 * resolved by the frontend app's TypeScript compiler.
 */

export type AppFunctionsSchema = {
  refreshDashboardSnapshots: {
    input: { filters: { fromUtc: string; toUtc: string; agent?: undefined | string }; keys: string[] };
    output: { key: string; status: 'fresh' | 'cached' | 'stale' | 'missing' | 'error'; asOfUtc: null | string; payloadJson: null | string; errorCode: null | string }[];
  };
  getDashboardSnapshot: {
    input: { key: string; filters: { fromUtc: string; toUtc: string; agent?: undefined | string } };
    output: { key: string; status: 'fresh' | 'cached' | 'stale' | 'missing' | 'error'; asOfUtc: null | string; payloadJson: null | string; errorCode: null | string };
  };
  getTransactions: {
    input: { filters: { fromUtc: string; toUtc: string; agent?: undefined | string }; query: { offset: number; search?: undefined | string; status?: undefined | 'all' | 'ok' | 'technical' | 'business' | 'both' } };
    output: { key: string; status: 'fresh' | 'cached' | 'stale' | 'missing' | 'error'; asOfUtc: null | string; payloadJson: null | string; errorCode: null | string };
  };
  getTrace: {
    input: { transactionId: string; offset: number; filters: { fromUtc: string; toUtc: string; agent?: undefined | string } };
    output: { key: string; status: 'fresh' | 'cached' | 'stale' | 'missing' | 'error'; asOfUtc: null | string; payloadJson: null | string; errorCode: null | string };
  };
  askObservability: {
    input: { question: string; filters: { fromUtc: string; toUtc: string; agent?: undefined | string } };
    output: { answer: string; asOfUtc: string; errorCode: null | string };
  };
};
