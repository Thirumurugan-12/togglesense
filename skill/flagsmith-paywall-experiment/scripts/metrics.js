#!/usr/bin/env node
// Revenue (Sum of event value) + guardrail metrics next to the lifecycle's primary Occurrence metric. Idempotent.
// Dry-run by default; --apply creates missing metrics and attaches them to the experiment (if not completed).
// Events not found in code (git grep) are skipped unless --include-missing: a metric on a never-fired event is noise.
// Usage: metrics.js [--apply] [--prod-ok] [--path app] [--include-missing]
'use strict';
const { spawnSync } = require('child_process');
const { L } = require('./pw');

const a = L.args();
const s = L.requireState();
const p = s.paywall || L.die('no paywall config in state — run plan.js first');
const apply = !!a.apply;
const { envKey } = L.env();

if (!s.environment_name) {
  const name = L.fs(['environment', 'get', envKey, '--jq', '.name'], { allowFail: true });
  if (typeof name === 'string') L.writeState({ environment_name: name });
}
const envName = L.readState().environment_name || '?';
const prod = /prod/i.test(envName);
if (apply && prod && !a['prod-ok']) L.die(`environment "${envName}" looks like production; re-run with --prod-ok after explicit human approval`);

const EXPECT = { down: 'not_increase', up: 'not_decrease', informational: 'increase' };
const want = [
  { role: 'revenue', name: p.revenue_event, event: p.revenue_event, aggregation: 'sum', direction: 'up', expected: 'increase' },
  ...(p.guardrails || []).map((g) => ({ role: 'guardrail', name: g.event, event: g.event, aggregation: g.aggregation, direction: g.direction, expected: g.expected || EXPECT[g.direction] })),
];

// Search the app code (incl. uncommitted files) but never the skills' own folder, whose playbooks name every event.
const skillsRel = require('path').relative(process.cwd(), require('path').resolve(__dirname, '..', '..'));
const selfExclude = skillsRel && !skillsRel.startsWith('..') ? [`:!${skillsRel}/**`] : [];
const inCode = (ev) => spawnSync('git', ['grep', '--untracked', '-q', '-F', ev, '--', a.path || '.', ':!**/node_modules/**', ':!**/*.jsonl', ':!**/*.md', ':!.flagsmith-*.json', ':!**/.flagsmith-*.json', ...selfExclude], { encoding: 'utf8' }).status === 0;
const existing = L.api('GET', L.envPath('experiment-metrics/?page_size=100'), undefined,
  '[.results[]? | {id, name, aggregation, event: .definition.event}]') || [];
let attached = null;
let expStatus = null;
if (s.experiment_id) {
  const e = L.api('GET', L.envPath(`experiments/${s.experiment_id}/`), undefined, '{status, metrics: [.metrics[]?.metric]}');
  expStatus = e.status;
  attached = new Set(e.metrics || []);
}

const lines = [`env: ${envName}${prod ? ' !! PRODUCTION' : ''} | experiment ${s.experiment_id ?? '-'} (${expStatus ?? 'not created'})`];
const ids = { ...(p.metric_ids || {}) };
for (const m of want) {
  const tag = `${m.role} ${m.aggregation}(${m.event}) ${m.direction}`;
  if (!inCode(m.event) && !a['include-missing']) { lines.push(`${tag}: SKIP event not found in code (--include-missing to force)`); continue; }
  const found = existing.find((x) => x.name === m.name);
  let id = found && found.id;
  if (found && (found.event !== m.event || found.aggregation !== m.aggregation)) L.die(`metric "${m.name}" exists as ${found.aggregation}(${found.event}); rename or fix it`);
  if (id) lines.push(`${tag}: exists id ${id}`);
  else {
    lines.push(`${tag}: ${apply ? 'creating' : 'would create'}`);
    if (apply) id = L.api('POST', L.envPath('experiment-metrics/'), { name: m.name, aggregation: m.aggregation, direction: m.direction, definition: { version: 1, event: m.event } }, '.id');
  }
  if (id) ids[m.role === 'revenue' ? 'revenue' : m.event] = id;
  if (!attached) continue;
  if (expStatus === 'completed') { lines.push('  experiment completed: metrics are frozen, not attaching'); continue; }
  if (id && attached.has(id)) continue;
  lines.push(`  ${apply ? 'attaching' : 'would attach'} to experiment (expected ${m.expected})`);
  if (apply) L.api('POST', L.envPath(`experiments/${s.experiment_id}/metrics/`), { metric: id, expected_direction: m.expected }, '.id');
}
if (attached && s.metric_id && !attached.has(s.metric_id)) lines.push(`WARN primary metric ${s.metric_id} not attached to experiment`);
if (!s.experiment_id) lines.push('note: no experiment yet — run lifecycle create.js --apply, then re-run to attach');
if (apply) L.writeState({ paywall: { ...p, metric_ids: ids } });
lines.push(apply ? 'done. next: instrument + lifecycle check-instrumentation.js' : 'DRY-RUN: nothing changed. Show the human, then re-run with --apply');
console.log(lines.join('\n'));
