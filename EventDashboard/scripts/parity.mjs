// Parity check: the deployed TypeScript function path (kusto.ts + operations.ts) vs the Python service (service/app),
// both against the live Eventhouse, for several filter combinations. Tokens come from the Azure CLI at runtime (memory only).
import { execFileSync } from 'node:child_process';
import { buildDashboard, buildFilterOptions } from '../packages/functions/dist/operations.js';
import { kustoConfig, makeQuery } from '../packages/functions/dist/kusto.js';
import { dashboardSchema, filterOptionsSchema } from '../packages/functions/dist/contracts.js';

const cfg = kustoConfig();
const token = execFileSync('az', ['account', 'get-access-token', '--resource', cfg.queryUri, '--query', 'accessToken', '-o', 'tsv'], { shell: true }).toString().trim();
const query = makeQuery(cfg, token);
import { resolve } from 'node:path';
const py = process.env.PYTHON ?? resolve('service/.venv/Scripts/python.exe');

const cases = [
  { name: 'full range', f: { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z' } },
  { name: 'last 14 days to 2026-12-08', f: { fromUtc: '2026-11-24T00:00:00Z', toUtc: '2026-12-08T00:00:00Z' } },
  { name: 'single day', f: { fromUtc: '2026-11-25T00:00:00Z', toUtc: '2026-11-26T00:00:00Z' } },
  { name: 'env+client+app', f: { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z', environment: 'Prod', client: 'Contoso Ltd', application: 'ExceptionTriage' } },
  { name: 'unknown client (empty)', f: { fromUtc: '2026-11-20T00:00:00Z', toUtc: '2026-12-01T00:00:00Z', client: 'Nobody' } },
  { name: 'before data (empty)', f: { fromUtc: '2026-01-01T00:00:00Z', toUtc: '2026-01-15T00:00:00Z' } },
];

const pyScript = `
import json, sys
from datetime import datetime, timezone
from app.config import load_settings
from app.repository import KustoRepository
from app.service import Filters, build_dashboard, build_filter_options
s = load_settings(); r = KustoRepository(s)
out = {"filters": json.loads(build_filter_options(r, s).model_dump_json(by_alias=True)), "cases": {}}
for name, f in json.loads(sys.argv[1]).items():
    p = lambda v: datetime.fromisoformat(v.replace("Z", "+00:00"))
    d = build_dashboard(r, s, Filters(p(f["fromUtc"]), p(f["toUtc"]), f.get("environment"), f.get("client"), f.get("application")))
    j = json.loads(d.model_dump_json(by_alias=True)); j.pop("asOfUtc"); out["cases"][name] = j
print(json.dumps(out))
`;
const pyOut = JSON.parse(execFileSync(py, ['-c', pyScript, JSON.stringify(Object.fromEntries(cases.map((c) => [c.name, c.f])))], { cwd: 'service', env: { ...process.env, PYTHONPATH: '.' } }).toString().split('\n').filter(Boolean).at(-1));

const strip = (d) => { const { asOfUtc, ...rest } = d; return rest; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let bad = 0;
const fo = await buildFilterOptions(query, cfg);
const foOk = fo.ok && filterOptionsSchema.safeParse(fo.data).success && eq(fo.data, pyOut.filters);
console.log(`${foOk ? 'PASS' : 'FAIL'} filter options`); bad += foOk ? 0 : 1;
for (const c of cases) {
  const r = await buildDashboard(query, cfg, c.f);
  const valid = r.ok && dashboardSchema.safeParse(r.data).success;
  const same = r.ok && eq(strip(r.data), pyOut.cases[c.name]);
  console.log(`${valid && same ? 'PASS' : 'FAIL'} ${c.name}${valid ? '' : ' (schema invalid)'}${same ? '' : ' (differs from Python)'}${r.ok ? ` tx=${r.data.kpis.transactionVolume}` : ` ${r.code}`}`);
  if (!(valid && same)) { bad++; if (r.ok) { const a = strip(r.data), b = pyOut.cases[c.name]; for (const k of Object.keys(a)) if (!eq(a[k], b[k])) console.log('   differs in', k, JSON.stringify(a[k]).slice(0, 160), '|', JSON.stringify(b[k]).slice(0, 160)); } }
}
console.log(bad ? `${bad} FAILED` : 'ALL PARITY CHECKS PASS');
process.exit(bad ? 1 : 0);
