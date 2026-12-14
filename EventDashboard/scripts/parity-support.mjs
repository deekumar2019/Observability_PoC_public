// Parity check for the Support Engineer Console: the deployed TypeScript function path (support_operations.ts) vs the Python
// service (service/app/support_service.py), both against the live Eventhouse. Tokens come from the Azure CLI at runtime
// (memory only). Run after `npm run build -w packages/functions` from the EventDashboard folder.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { kustoConfig, makeQuery } from '../packages/functions/dist/kusto.js';
import { buildSupportFilterOptions, buildSupportOverview, buildTransactions, buildTrace, pricing } from '../packages/functions/dist/support_operations.js';
import { supportFilterOptionsSchema, supportOverviewSchema, traceSchema, transactionPageSchema } from '../packages/functions/dist/contracts.js';

const cfg = kustoConfig();
const token = execFileSync('az', ['account', 'get-access-token', '--resource', cfg.queryUri, '--query', 'accessToken', '-o', 'tsv'], { shell: true }).toString().trim();
const query = makeQuery(cfg, token);
const py = process.env.PYTHON ?? resolve('service/.venv/Scripts/python.exe');
const FULL = { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' };

const overviewCases = {
  'full range, global': { ...FULL, environment: 'Prod', viewBy: 'global' },
  'last week, agent view': { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-01T00:00:00Z', environment: 'Prod', viewBy: 'agent' },
  'single day, model view': { fromUtc: '2026-11-25T00:00:00Z', toUtc: '2026-11-26T00:00:00Z', viewBy: 'model' },
  'exclude weekends, client view': { ...FULL, excludeWeekends: true, viewBy: 'client' },
  'agent + failure type, use case view': { ...FULL, agent: 'Review Agent', failureType: 'BusinessFailure', viewBy: 'use_case' },
  'two hours (5-minute buckets)': { fromUtc: '2026-11-30T20:00:00Z', toUtc: '2026-11-30T22:00:00Z', viewBy: 'app' },
  'all filters': { ...FULL, environment: 'Prod', application: 'ExceptionTriage', client: 'Contoso Ltd', useCase: 'ExceptionTriageLogger', model: 'gpt-4.1', viewBy: 'global' },
  'before the data (empty)': { fromUtc: '2026-01-01T00:00:00Z', toUtc: '2026-01-15T00:00:00Z', viewBy: 'global' },
  'daily buckets (60 days)': { fromUtc: '2026-10-01T00:00:00Z', toUtc: '2026-12-01T00:00:00Z', viewBy: 'agent' },
};
const txCases = {
  'failed, page 2, by duration asc': { filters: { ...FULL, environment: 'Prod' }, page: 2, pageSize: 10, status: 'FAILED', sort: 'duration', direction: 'asc' },
  'drill to an agent, newest first': { filters: FULL, page: 1, pageSize: 25, drillDim: 'agent', drillName: 'Review Agent' },
  'search text': { filters: FULL, page: 1, pageSize: 25, search: 'contoso' },
  'success only, by tokens desc': { filters: FULL, page: 1, pageSize: 25, status: 'SUCCESS', sort: 'tokens', direction: 'desc' },
};

const pyScript = `
import json, sys
from datetime import datetime, timezone
from app.config import load_settings
from app.repository import KustoRepository
from app import support_service as ss
s = load_settings(); r = KustoRepository(s)
p = lambda v: datetime.fromisoformat(v.replace("Z", "+00:00"))
dump = lambda m: json.loads(m.model_dump_json(by_alias=True))
spec = json.loads(sys.argv[1])
def flt(f):
    return ss.SupportFilters(p(f["fromUtc"]), p(f["toUtc"]), f.get("environment"), f.get("application"), f.get("client"), f.get("useCase"), f.get("agent"), f.get("model"), f.get("failureType"), f.get("excludeWeekends", False), f.get("viewBy", "global"))
out = {"options": dump(ss.build_filter_options(r, s)), "overview": {}, "tx": {}, "trace": {}}
for n, f in spec["overview"].items():
    j = dump(ss.build_overview(r, s, flt(f))); j.pop("asOfUtc"); out["overview"][n] = j
for n, q in spec["tx"].items():
    out["tx"][n] = dump(ss.build_transactions(r, s, flt(q["filters"]), q.get("page", 1), q.get("pageSize", 25), q.get("search", ""), q.get("status", ""), q.get("drillDim", ""), q.get("drillName", ""), q.get("sort", "time"), q.get("direction", "desc")))
for tx in spec["traces"]:
    t = ss.build_trace(r, s, tx); out["trace"][tx] = dump(t) if t else None
print(json.dumps(out))
`;

// Pick transactions for the trace comparison: a failed one, a successful one, and a long one, using the TS path itself.
const pick = async (status, sort, direction) => {
  const r = await buildTransactions(query, cfg, { filters: FULL, page: 1, pageSize: 1, status, sort, direction });
  return r.ok && r.data.rows[0] ? r.data.rows[0].transactionId : null;
};
const traces = [await pick('FAILED', 'time', 'desc'), await pick('SUCCESS', 'time', 'asc'), await pick('', 'spans', 'desc'), '00000000-0000-0000-0000-000000000000'].filter(Boolean);

const spec = JSON.stringify({ overview: overviewCases, tx: txCases, traces });
const pyOut = JSON.parse(execFileSync(py, ['-c', pyScript, spec], { cwd: 'service', env: { ...process.env, PYTHONPATH: '.' }, maxBuffer: 256 * 1024 * 1024 }).toString().split('\n').filter(Boolean).at(-1));

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let bad = 0;
const report = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`);
  if (!ok) bad++;
};
const diff = (a, b) => {
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    if (eq(a?.[k], b?.[k])) continue;
    if (Array.isArray(a?.[k]) && Array.isArray(b?.[k]) && a[k].length === b[k].length) {
      a[k].forEach((row, i) => {
        for (const f of Object.keys(row)) if (!eq(row[f], b[k][i][f])) console.log(`   differs in ${k}[${i}].${f}:`, JSON.stringify(row[f]), '|', JSON.stringify(b[k][i][f]), `(${row.name ?? ''})`);
      });
    } else console.log('   differs in', k, JSON.stringify(a?.[k]).slice(0, 200), '|', JSON.stringify(b?.[k]).slice(0, 200));
  }
};

const fo = await buildSupportFilterOptions(query, cfg);
report('filter options', fo.ok && supportFilterOptionsSchema.safeParse(fo.data).success && eq(fo.data, pyOut.options));

for (const [name, f] of Object.entries(overviewCases)) {
  const r = await buildSupportOverview(query, cfg, f, pricing());
  const { asOfUtc, ...rest } = r.ok ? r.data : {};
  const valid = r.ok && supportOverviewSchema.safeParse(r.data).success;
  const same = r.ok && eq(rest, pyOut.overview[name]);
  report(`overview: ${name}`, valid && same, r.ok ? `tx=${r.data.current.transactions} prev=${r.data.previous.transactions} series=${r.data.series.length} groups=${r.data.groups.length}${valid ? '' : ' (schema invalid)'}${same ? '' : ' (differs from Python)'}` : r.code);
  if (r.ok && !same) diff(rest, pyOut.overview[name]);
}
for (const [name, q] of Object.entries(txCases)) {
  const r = await buildTransactions(query, cfg, q);
  const valid = r.ok && transactionPageSchema.safeParse(r.data).success;
  const same = r.ok && eq(r.data, pyOut.tx[name]);
  report(`transactions: ${name}`, valid && same, r.ok ? `total=${r.data.total} rows=${r.data.rows.length}${same ? '' : ' (differs from Python)'}` : r.code);
  if (r.ok && !same) diff(r.data, pyOut.tx[name]);
}
for (const id of traces) {
  const r = await buildTrace(query, cfg, { transactionId: id });
  const expected = pyOut.trace[id];
  const same = r.ok ? eq(r.data, expected) : expected === null;
  const valid = !r.ok || traceSchema.safeParse(r.data).success;
  report(`trace: ${id}`, valid && same, r.ok ? `spans=${r.data.spans.length}` : r.code);
  if (r.ok && !same) diff(r.data, expected);
}
console.log(bad ? `${bad} FAILED` : 'ALL SUPPORT PARITY CHECKS PASS');
process.exit(bad ? 1 : 0);
