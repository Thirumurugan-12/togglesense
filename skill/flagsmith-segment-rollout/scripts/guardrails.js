#!/usr/bin/env node
// Guardrail metrics from the protocol -> Flagsmith metrics attached to the experiment (running is fine; completed is frozen).
// Idempotent. Dry-run by default; --apply creates missing metrics + attaches them (--prod-ok for prod-looking envs).
// Then prints the live guardrail status (lift, 95% CI, P(harm), ok/WARN/BREACH) per arm.
// Usage: guardrails.js [--apply] [--prod-ok] [--protocol experiments/<flag>.protocol.json]
'use strict';
const L = require('./lib');
const G = require('./guard');

const a = L.args();
const s = L.requireState();
const found = L.findProtocol(s, a.protocol) || L.die(`no protocol for ${s.feature} (experiments/${s.feature}.protocol.json)`);
const gs = found.p.guardrails || [];
if (!gs.length) { console.log('protocol has no guardrails'); process.exit(0); }
if (!s.experiment_id) L.die('no experiment_id in state — run create.js --apply first');
const apply = !!a.apply;
const envName = s.environment_name || '?';
const plan = [];
if (apply && /prod/i.test(envName) && !a['prod-ok']) {
  L.audit('guardrails-attach', 'refused', [`production env "${envName}" without --prod-ok`], {}, { actor: 'human' });
  L.die(`environment "${envName}" looks like production; re-run with --apply --prod-ok after explicit human approval`);
}

const EXPECT = { up: 'not_decrease', down: 'not_increase' };
const list = L.api('GET', L.envPath('experiment-metrics/?page_size=100'), undefined, '[.results[]? | {id, name, aggregation, direction, event: .definition.event}]') || [];
const e = L.api('GET', L.envPath(`experiments/${s.experiment_id}/`), undefined, '{status, metrics: [.metrics[]?.metric]}') || {};
const attached = new Set(e.metrics || []);
const lines = [`env: ${envName}${/prod/i.test(envName) ? ' !! PRODUCTION' : ''} | experiment ${s.experiment_id} (${e.status})`];
const ids = { ...(s.guardrail_ids || {}) };
for (const g of gs) {
  const tag = `guardrail ${g.aggregation}(${g.event}) ${g.direction}`;
  const m = list.find((x) => x.event === g.event && x.aggregation === g.aggregation);
  if (m && m.direction !== g.direction) L.die(`metric "${m.name}" exists with direction ${m.direction}, protocol says ${g.direction}; fix one of them`);
  let id = m && m.id;
  if (id) lines.push(`${tag}: exists id ${id}`);
  else {
    const name = list.some((x) => x.name === g.event) ? `${g.event}_guardrail` : g.event;
    lines.push(`${tag}: ${apply ? 'creating' : 'would create'} "${name}"`); plan.push(`create ${g.event}`);
    if (apply) id = L.api('POST', L.envPath('experiment-metrics/'), { name, aggregation: g.aggregation, direction: g.direction, definition: { version: 1, event: g.event } }, '.id');
  }
  if (id) ids[g.event] = id;
  if (e.status === 'completed') { lines.push('  experiment completed: metrics are frozen, not attaching'); continue; }
  if (id && attached.has(id)) { lines.push('  attached'); continue; }
  lines.push(`  ${apply ? 'attaching' : 'would attach'} (expected ${EXPECT[g.direction]})`); plan.push(`attach ${g.event}`);
  if (apply) { L.api('POST', L.envPath(`experiments/${s.experiment_id}/metrics/`), { metric: id, expected_direction: EXPECT[g.direction] }, '.id'); attached.add(id); }
}
if (apply) L.writeState({ guardrail_ids: ids });
L.audit('guardrails-attach', apply ? 'allowed' : 'dry-run', [apply ? '--apply' : 'no --apply'], { plan }, { actor: apply ? 'human' : 'agent' });
const st = G.evaluate({ ...s, guardrail_ids: ids }, found.p, { attached: [...attached] });
lines.push(...st.lines);
lines.push(apply ? 'done. results.js now reports guardrails; complete/ship refuse on BREACH' : plan.length ? 'DRY-RUN: nothing changed. Show the human, then re-run with --apply (--prod-ok in prod)' : 'nothing to do');
console.log(lines.join('\n'));
