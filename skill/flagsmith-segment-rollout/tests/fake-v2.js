#!/usr/bin/env node
// Data-driven stand-in for the Flagsmith CLI (v2 tests: protocol live checks, guardrails, audit).
// $FAKE_DB JSON: {calls[], feature{default_value, variants[{key,value}]}, metrics[{id,name,aggregation,direction,event}],
//   experiment{status, metrics[{metric,aggregation,direction}]}, results[{metric_id, inference}]}. Returns post-`--jq` shapes.
'use strict';
const fs = require('fs');
const DB = process.env.FAKE_DB;
const db = JSON.parse(fs.readFileSync(DB, 'utf8'));
const argv = process.argv.slice(2);
db.calls = [...(db.calls || []), argv.join(' ')];
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const out = (x) => { fs.writeFileSync(DB, JSON.stringify(db)); process.stdout.write(typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
const [c1, c2] = argv;
const jq = flag('--jq') || '';

if (c1 === 'environment' && c2 === 'get') out(jq === '.name' ? (db.env || 'Development') : { name: db.env || 'Development', project: 1 });
if (c1 === 'feature' && c2 === 'get') out(db.feature);
if (c1 === 'api') {
  const p = c2, m = flag('-X');
  const input = () => JSON.parse(fs.readFileSync(0, 'utf8'));
  if (p.includes('experiment-metrics/') && m === 'GET') out(db.metrics || []);
  if (p.endsWith('experiment-metrics/') && m === 'POST') { const b = input(); const id = 500 + db.metrics.length; db.metrics.push({ id, name: b.name, aggregation: b.aggregation, direction: b.direction, event: b.definition.event }); out(String(id)); }
  const e = db.experiment;
  if (/experiments\/\d+\/metrics\/$/.test(p) && m === 'POST') { const b = input(); const mt = db.metrics.find((x) => x.id === b.metric); e.metrics.push({ metric: b.metric, aggregation: mt.aggregation, direction: mt.direction }); out('1'); }
  if (/experiments\/\d+\/results\/$/.test(p)) out(db.results || []);
  const act = p.match(/experiments\/\d+\/(start|pause|complete)\/$/);
  if (act) { e.status = { start: 'running', pause: 'paused', complete: 'completed' }[act[1]]; out({ status: e.status }); }
  if (/experiments\/\d+\/$/.test(p)) {
    if (jq === '[.metrics[]?.metric]') out(e.metrics.map((x) => x.metric));
    if (jq.startsWith('{status, metrics: [.metrics[]?.metric]}')) out({ status: e.status, metrics: e.metrics.map((x) => x.metric) });
    out({ status: e.status, metrics: e.metrics });
  }
}
fs.writeFileSync(DB, JSON.stringify(db));
process.stderr.write(`fake-v2: unhandled ${argv.join(' ')}`);
process.exit(1);
