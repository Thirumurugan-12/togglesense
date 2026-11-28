#!/usr/bin/env node
// Experiment lifecycle transitions. Every mutation is a DRY-RUN unless --confirm "<experiment name>".
// Usage:
//   experiment.js status
//   experiment.js start    [--confirm NAME] [--prod-ok]
//   experiment.js pause    [--confirm NAME] [--prod-ok]
//   experiment.js complete (--variant KEY | --control | --disable) [--override-guardrail "<reason>"] [--confirm NAME] [--prod-ok]
// start refuses if the protocol (experiments/<flag>.protocol.json) fails protocol.js validate.
// complete --variant refuses if a protocol guardrail breaches (or is unmeasured) for that arm. All gates are audited.
'use strict';
const L = require('./lib');
const G = require('./guard');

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
let evidence = {};
if (action === 'start') {
  if (!s.instrumented) L.refuse('start', ['code not instrumented yet (protocol.js validate, or state.js set instrumented=true)']);
  const proto = L.findProtocol(s);
  if (proto) {
    const v = require('./protocol').validate(proto.p, { path: a.path, state: s });
    if (v.fails.length) { for (const l of v.lines) console.log(l); L.refuse('start', [`protocol validate failed: ${v.fails.join(', ')}`], { protocol: proto.path }); }
    evidence = { protocol: require('path').relative(process.cwd(), proto.path), validate: 'PASS' };
  }
  plan = `START "${s.experiment_name}": flag ${s.feature} locked, rollout ${s.rollout ?? 100}% across control(${s.control}),${s.variants.join(',')} | metric ${s.metric_event} | env ${s.environment_name || '?'}`;
} else if (action === 'pause') {
  plan = `PAUSE "${s.experiment_name}" (exposures stop being bucketed into new variants)`;
} else if (action === 'complete') {
  if (a.variant) {
    const id = (s.variant_ids || {})[a.variant];
    if (!id) L.die(`unknown variant "${a.variant}" (known: ${Object.keys(s.variant_ids || {}).join(',')})`);
    evidence = G.enforce(a, s, 'complete', a.variant);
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
if (!L.gate(a, s, action, { ...evidence, plan })) process.exit(0);
if (evidence.override) L.audit('guardrail-override', 'allowed', [evidence.override, ...evidence.override_reasons], evidence, { actor: 'human' });
const r = L.api('POST', base + `${action}/`, body ?? {}, JQ);
const patch = { status: r.status };
if (action === 'complete') patch.decision = { ...(s.decision || {}), global: a.variant || (a.control ? 'control' : 'disable') };
L.writeState(patch);
console.log(`OK status=${r.status}${r.rollout_decision ? ` decision=${r.rollout_decision}` : ''}`);
if (action === 'start') console.log('next: results.js (first numbers ~minutes after traffic; refresh max once/5 min)');
if (action === 'complete') console.log('next: ship-segment.js for segment overrides (optional), then verify + cleanup.js');
