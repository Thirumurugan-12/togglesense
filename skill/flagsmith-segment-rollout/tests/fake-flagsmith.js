#!/usr/bin/env node
// Minimal stand-in for the Flagsmith CLI used by lifecycle.test.js (set FLAGSMITH_BIN to this file).
// Returns post-`--jq` shapes the scripts expect; records every call in $FAKE_DB.calls.
'use strict';
const fs = require('fs');
const DB = process.env.FAKE_DB;
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : { calls: [], feature: null, status: 'created' };
const argv = process.argv.slice(2);
db.calls.push(argv.join(' '));
const save = () => fs.writeFileSync(DB, JSON.stringify(db));
const out = (x) => { save(); process.stdout.write(typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
const fail = (m) => { save(); process.stderr.write(m); process.exit(1); };
const [c1, c2, c3] = argv;
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };

if (c1 === '--version') out('flagsmith version 2.0.0');
if (c1 === 'environment' && c2 === 'get') out(flag('--jq') === '.name' ? 'Development' : { name: 'Development', project: 1 });
if (c1 === 'feature' && c2 === 'get') db.feature ? out(db.feature) : fail('Error: feature not found');
if (c1 === 'feature' && c2 === 'create') { db.feature = { id: 10, name: c3, type: 'STANDARD', variants: [] }; out(''); }
if (c1 === 'feature' && c2 === 'variant' && c3 === 'add') {
  db.feature.type = 'MULTIVARIATE';
  db.feature.variants.push({ id: 100 + db.feature.variants.length, key: flag('--key'), value: flag('--value'), weight: 0 });
  out('');
}
if (c1 === 'feature' && c2 === 'update') out('');
if (c1 === 'segment' && c2 === 'get') fail('Error: segment not found');
if (c1 === 'segment' && c2 === 'create') out('');
if (c1 === 'flag' && c2 === 'update') { db.override = argv; out(''); }
if (c1 === 'evaluate') {
  const trait = flag('--trait') || '';
  out(db.override && trait.endsWith('=EU') ? 'ai_label_verified' : 'no_label');
}
if (c1 === 'api') {
  const p = c2;
  const method = flag('-X');
  if (p.endsWith('warehouse-connections/')) out('connected');
  if (p.includes('experiment-metrics/') && method === 'GET') out('null');
  if (p.endsWith('experiment-metrics/') && method === 'POST') out('7');
  if (p.endsWith('experiments/') && method === 'POST') out({ id: 3, status: 'created' });
  const m = p.match(/experiments\/3\/(\w+)\/$/);
  if (m && ['start', 'pause', 'complete'].includes(m[1])) {
    db.status = { start: 'running', pause: 'paused', complete: 'completed' }[m[1]];
    out({ status: db.status, rollout_decision: m[1] === 'complete' ? 'control' : null });
  }
  if (p.endsWith('experiments/3/')) out({ status: db.status });
}
fail(`fake: unhandled ${argv.join(' ')}`);
