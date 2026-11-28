#!/usr/bin/env node
// Experiment lifecycle transitions. Every mutation is a DRY-RUN unless --confirm "<experiment name>".
// Usage:
//   experiment.js status
//   experiment.js start    [--confirm NAME] [--prod-ok]
//   experiment.js pause    [--confirm NAME] [--prod-ok]
//   experiment.js complete (--variant KEY | --control | --disable) [--confirm NAME] [--prod-ok]
'use strict';
const L = require('./lib');

const a = L.args();
const action = a._[0] || 'status';
const s = L.requireState();
if (!s.experiment_id) L.die('no experiment_id in state — run create.js --apply first');
const base = L.envPath(`experiments/${s.experiment_id}/`);
const JQ = '{status, started_at, ended_at, rollout_decision, rollout_variant}';

if (action === 'status') {
  const r = L.api('GET', base, undefined, JQ);
  L.writeState({ status: r.status });
  console.log(`"${s.experiment_name}" id=${s.experiment_id} status=${r.status} started=${r.started_at || '-'} ended=${r.ended_at || '-'}${r.rollout_decision ? ` decision=${r.rollout_decision}` : ''}`);
  process.exit(0);
}

let body;
let plan;
if (action === 'start') {
  if (!s.instrumented) L.die('code not instrumented yet (state.js set instrumented=true after verifying event names)');
  plan = `START "${s.experiment_name}": flag ${s.feature} locked, rollout ${s.rollout ?? 100}% across control(${s.control}),${s.variants.join(',')} | metric ${s.metric_event} | env ${s.environment_name || '?'}`;
} else if (action === 'pause') {
  plan = `PAUSE "${s.experiment_name}" (exposures stop being bucketed into new variants)`;
} else if (action === 'complete') {
  if (a.variant) {
    const id = (s.variant_ids || {})[a.variant];
    if (!id) L.die(`unknown variant "${a.variant}" (known: ${Object.keys(s.variant_ids || {}).join(',')})`);
    body = { rollout_decision: 'variant', rollout_variant: id };
    plan = `COMPLETE "${s.experiment_name}": serve ${a.variant} to everyone (results frozen, cannot restart)`;
  } else if (a.control) {
    body = { rollout_decision: 'control' };
    plan = `COMPLETE "${s.experiment_name}": serve control (${s.control}) to everyone (results frozen, cannot restart)`;
  } else if (a.disable) {
    body = { rollout_decision: 'disable' };
    plan = `COMPLETE "${s.experiment_name}": disable flag ${s.feature} (results frozen, cannot restart)`;
  } else L.die('complete needs --variant KEY, --control or --disable');
} else L.die(`unknown action "${action}"`);

console.log(plan);
if (!L.gate(a, s, action)) process.exit(0);
const r = L.api('POST', base + `${action}/`, body ?? {}, JQ);
const patch = { status: r.status };
if (action === 'complete') patch.decision = { ...(s.decision || {}), global: a.variant || (a.control ? 'control' : 'disable') };
L.writeState(patch);
console.log(`OK status=${r.status}${r.rollout_decision ? ` decision=${r.rollout_decision}` : ''}`);
if (action === 'start') console.log('next: results.js (first numbers ~minutes after traffic; refresh max once/5 min)');
if (action === 'complete') console.log('next: ship-segment.js for segment overrides (optional), then verify + cleanup.js');
