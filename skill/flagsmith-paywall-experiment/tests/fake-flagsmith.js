#!/usr/bin/env node
// Stand-in for the Flagsmith CLI (same pattern as the lifecycle skill's fake). Returns post-`--jq` shapes.
// State + call log in $FAKE_DB. $FAKE_ENV_NAME sets the environment name (production gate tests).
'use strict';
const fs = require('fs');
const DB = process.env.FAKE_DB;
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : { calls: [], metrics: [], attached: [], status: 'created' };
const argv = process.argv.slice(2);
db.calls.push(argv.join(' '));
const out = (x) => { fs.writeFileSync(DB, JSON.stringify(db)); process.stdout.write(typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const input = () => JSON.parse(fs.readFileSync(0, 'utf8'));
const [c1, c2] = argv;

if (c1 === 'environment' && c2 === 'get') out(process.env.FAKE_ENV_NAME || 'Development');
if (c1 === 'api') {
  const p = c2, m = flag('-X');
  if (p.endsWith('experiment-metrics/?page_size=100')) out(db.metrics);
  if (p.endsWith('experiment-metrics/') && m === 'POST') {
    const b = input(); const id = 20 + db.metrics.length;
    db.metrics.push({ id, name: b.name, aggregation: b.aggregation, event: b.definition.event });
    out(String(id));
  }
  if (p.endsWith('experiments/3/metrics/') && m === 'POST') { db.attached.push(input().metric); out('1'); }
  if (p.endsWith('experiments/3/complete/')) { db.status = 'completed'; out({ status: 'completed', rollout_decision: 'variant' }); }
  if (p.endsWith('experiments/3/results/')) out('');
  if (p.endsWith('experiments/3/')) out({ status: db.status, metrics: db.attached });
}
fs.writeFileSync(DB, JSON.stringify(db));
process.stderr.write(`fake: unhandled ${argv.join(' ')}`);
process.exit(1);
