// Generates Data Agent few-shot examples (data-agent/examples/contracts/*.kql) from the app's own KQL builders,
// so the few-shot question text and query are identical to what the server-side function sends.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { CONTRACT_KEYS } from '../packages/functions/dist/contracts.js';
import { contractHeader, contractKql, traceHeader, traceKql, transactionsHeader, transactionsKql } from '../packages/functions/dist/kql.js';

const out = new URL('../../data-agent/examples/contracts/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(new URL(f, out));

const base = { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' };
const agent = { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-11-27T00:00:00Z', agent: 'Review Agent' };
const write = (name, header, kql) => writeFileSync(new URL(`${name}.kql`, out), `// question: ${header}\n${kql}\n`);
let n = 0;
for (const k of CONTRACT_KEYS) {
  write(`c${String(++n).padStart(2, '0')}-${k}-all`, contractHeader(k, base), contractKql(k, base));
  write(`c${String(++n).padStart(2, '0')}-${k}-agent`, contractHeader(k, agent), contractKql(k, agent));
}
write(`c${String(++n).padStart(2, '0')}-transactions-p1`, transactionsHeader(base, { offset: 0, status: 'all' }), transactionsKql(base, { offset: 0, status: 'all' }));
write(`c${String(++n).padStart(2, '0')}-transactions-business`, transactionsHeader(base, { offset: 0, status: 'business' }), transactionsKql(base, { offset: 0, status: 'business' }));
write(`c${String(++n).padStart(2, '0')}-trace`, traceHeader('3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', 0), traceKql('3f6c2a10-8b4d-4e57-9a31-7c5d2e8f4b60', base, 0));
console.log(`wrote ${n} few-shot examples`);
