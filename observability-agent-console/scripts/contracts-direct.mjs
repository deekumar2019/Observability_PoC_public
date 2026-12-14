// Direct (agent-free) execution of every dashboard contract KQL, parsed with the Zod contracts.
// Usage: node scripts/contracts-direct.mjs [--json out.json] [--agent "Summary Agent"] [--from ISO --to ISO]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { CONTRACT_KEYS, contractSchemas, transactionsSchema, traceSchema } from '../packages/functions/dist/contracts.js';
import { contractKql, transactionsKql, traceKql } from '../packages/functions/dist/kql.js';

const KUSTO = 'https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const filters = { fromUtc: arg('--from', '2026-11-20T00:00:00Z'), toUtc: arg('--to', '2026-12-01T00:00:00Z'), ...(arg('--agent') ? { agent: arg('--agent') } : {}) };
const token = execFileSync('az', ['account', 'get-access-token', '--resource', KUSTO, '--query', 'accessToken', '-o', 'tsv'], { shell: true }).toString().trim();

export async function runKql(csl) {
  const r = await fetch(`${KUSTO}/v1/rest/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ db: 'eh_observability', csl }) });
  if (!r.ok) throw new Error(`KQL HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  const v = j.Tables[0].Rows[0][0];
  return typeof v === 'string' ? JSON.parse(v) : v;
}

const out = {};
let failed = 0;
const check = async (name, kql, schema) => {
  try {
    const t0 = Date.now();
    const raw = await runKql(kql);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) { failed++; console.log(`FAIL ${name}: schema ${JSON.stringify(parsed.error.issues.slice(0, 2))}`); return; }
    out[name] = raw;
    console.log(`OK   ${name} (${Date.now() - t0}ms)`);
  } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};
for (const k of CONTRACT_KEYS) await check(k, contractKql(k, filters), contractSchemas[k]);
await check('transactions', transactionsKql(filters, { offset: 0 }), transactionsSchema);
await check('trace', traceKql('3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', filters, 0), traceSchema);
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(out, null, 1));
console.log(failed ? `${failed} FAILED` : 'ALL CONTRACTS VALID (direct KQL)');
process.exit(failed ? 1 : 0);
