// Reconciles every dashboard contract: direct KQL (truth) vs the app's real server operations
// (refreshDashboardSnapshotsOp / getTransactionsOp / getTraceOp: MCP + Zod + consistency checks).
// Outcomes: PASS = shown and identical; SAFE-FAIL = rejected or errored (nothing wrong displayed); WRONG = displayed but differs (must be zero).
// Usage: node scripts/contracts-reconcile.mjs [--out ../docs/validation-contracts.md] [--repeat N]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { CONTRACT_KEYS } from '../packages/functions/dist/contracts.js';
import { contractKql, transactionsKql, traceKql } from '../packages/functions/dist/kql.js';
import { makeAsk } from '../packages/functions/dist/agent.js';
import { clearSnapshots } from '../packages/functions/dist/cache.js';
import { getTraceOp, getTransactionsOp, refreshDashboardSnapshotsOp } from '../packages/functions/dist/operations.js';

const KUSTO = 'https://trd-your-eventhouse.z1.kusto.fabric.microsoft.com';
const az = (res) => execFileSync('az', ['account', 'get-access-token', '--resource', res, '--query', 'accessToken', '-o', 'tsv'], { shell: true }).toString().trim();
const kustoToken = az(KUSTO);
const ask = makeAsk(az('https://api.fabric.microsoft.com'));
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const repeat = Number(arg('--repeat', '1'));

async function direct(csl) {
  const r = await fetch(`${KUSTO}/v1/rest/query`, { method: 'POST', headers: { Authorization: `Bearer ${kustoToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ db: 'eh_observability', csl }) });
  if (!r.ok) throw new Error(`KQL ${r.status}`);
  const v = (await r.json()).Tables[0].Rows[0][0];
  return typeof v === 'string' ? JSON.parse(v) : v;
}

const PCT = /p50|p95|p99|P50|P95|P99/;
function diff(a, b, path = '', out = []) {
  if (typeof a === 'number' && typeof b === 'number') {
    const tol = PCT.test(path) ? 0.01 * Math.abs(a) : path.endsWith('Rate') ? 0.0006 : path.endsWith('avgHandlingMs') ? 0.5 : 0;
    if (Math.abs(a - b) > tol) out.push(`${path}: direct=${a} app=${b}`);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}: rows direct=${a.length} app=${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${path}[${i}]`, out);
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path ? `${path}.${k}` : k, out);
  } else if (a !== b) out.push(`${path}: direct=${JSON.stringify(a)} app=${JSON.stringify(b)}`);
  return out;
}

const variants = [
  { name: 'full range', f: { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' } },
  { name: '2026-11-24..27 + agent "Review Agent"', f: { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-27T00:00:00Z', agent: 'Review Agent' } },
  { name: '2026-11-25..26 (single day)', f: { fromUtc: '2026-11-25T00:00:00Z', toUtc: '2026-11-26T00:00:00Z' } },
];

const rows = [];
const classify = async (variant, id, kql, res) => {
  const t0 = Date.now();
  let outcome = 'SAFE-FAIL';
  let diffs = [];
  if (res.payloadJson && (res.status === 'fresh' || res.status === 'cached')) {
    try {
      diffs = diff(await direct(kql), JSON.parse(res.payloadJson));
      outcome = diffs.length === 0 ? 'PASS' : 'WRONG';
    } catch (e) { outcome = 'WRONG'; diffs = [`compare error ${e.message}`]; }
  } else diffs = [`rejected: ${res.errorCode ?? res.status}`];
  rows.push({ variant, id, outcome, diffs: diffs.slice(0, 4), sec: ((Date.now() - t0) / 1000).toFixed(1) });
  console.log(`${outcome} [${variant}] ${id} ${diffs.slice(0, 2).join(' | ')}`);
};

for (let rep = 1; rep <= repeat; rep++) {
  for (const v of variants) {
    clearSnapshots();
    const t0 = Date.now();
    const results = await refreshDashboardSnapshotsOp(ask, v.f, [...CONTRACT_KEYS]);
    console.log(`-- [${v.name}] refresh of ${CONTRACT_KEYS.length} contracts took ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    for (const k of CONTRACT_KEYS) await classify(`${v.name} #${rep}`, k, contractKql(k, v.f), results.find((r) => r.key === k) ?? { status: 'error', errorCode: 'missing' });
    const q = { offset: 0, status: 'business' };
    await classify(`${v.name} #${rep}`, 'transactions(page 1, status=business)', transactionsKql(v.f, q), await getTransactionsOp(ask, v.f, q));
    if (!v.f.agent) await classify(`${v.name} #${rep}`, 'trace(first 40 spans)', traceKql('3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', v.f, 0), await getTraceOp(ask, '3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', 0, v.f));
  }
}
const count = (o) => rows.filter((r) => r.outcome === o).length;
console.log(`Summary: PASS ${count('PASS')} | SAFE-FAIL ${count('SAFE-FAIL')} | WRONG ${count('WRONG')} of ${rows.length}`);
const md = ['# Contract reconciliation: direct KQL vs app server operations', '', `Generated ${new Date().toISOString()} by observability-agent-console/scripts/contracts-reconcile.mjs (repeat ${repeat}). Each row compares the contract KQL run directly with what the app's server operation returns (MCP call, Zod validation, cross-contract consistency checks). Integers must match exactly; percentiles within 1%; rates within 0.0006.`, '', 'Outcomes: PASS = shown and identical; SAFE-FAIL = rejected/errored so nothing wrong is displayed; WRONG = displayed but different (must be 0).', '', `Result: PASS ${count('PASS')}, SAFE-FAIL ${count('SAFE-FAIL')}, WRONG ${count('WRONG')} of ${rows.length}.`, '', '| Filters | Contract | Outcome | Details |', '|---|---|---|---|', ...rows.map((r) => `| ${r.variant} | ${r.id} | ${r.outcome} | ${r.diffs.join('; ').replaceAll('|', '/')} |`)];
writeFileSync(arg('--out', '../docs/validation-contracts.md'), md.join('\n'));
process.exit(count('WRONG') === 0 && count('SAFE-FAIL') === 0 ? 0 : 1);
