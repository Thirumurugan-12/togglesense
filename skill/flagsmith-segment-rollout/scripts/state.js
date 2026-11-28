#!/usr/bin/env node
// Resumable state: reads .flagsmith-experiment.json (+ live status with --live) and prints the phase + next step.
// Usage:
//   state.js [--live]                         print phase summary (<=8 lines)
//   state.js init --feature K --control V --variants a,b --metric-event E [--name N] [--hypothesis H] [--app-url URL]
//   state.js set key=value [key=value...]     patch state (numbers/true/false parsed)
'use strict';
const L = require('./lib');

const NEXT = {
  PLAN: 'Agree hypothesis/metric/variants/guardrails, write experiments/<flag>.protocol.json, then: protocol.js init --from it',
  CREATE: 'create.js (dry-run) -> show plan -> create.js --apply; then guardrails.js (dry-run) -> --apply',
  INSTRUMENT: 'Edit code (references/instrument.md), then: protocol.js validate --path app (PASS sets instrumented=true)',
  START: 'Show plan, get explicit "yes", then: experiment.js start --confirm "<name>"',
  MONITOR: 'results.js (refresh max every 5 min; SRM + guardrails). Decide when chance_to_win >95% or <5%, or sample reached',
  DECIDE: 'results.js + segments.js --url <app>/api/events/export; recommend global vs segment ship',
  SHIP: 'experiment.js complete ... then (optional) ship-segment.js; verify with flagsmith evaluate',
  CLEANUP: 'cleanup.js (git grep) -> remove losing branches -> cleanup.js --archive --confirm "<name>"',
  DONE: 'Nothing left. Experiment fully shipped and cleaned up.',
};

function detect(s) {
  if (!s) return 'PLAN';
  if (!s.feature_id || !s.experiment_id) return 'CREATE';
  if (!s.instrumented) return 'INSTRUMENT';
  if (s.cleaned) return 'DONE';
  if (s.shipped) return 'CLEANUP';
  switch (s.status) {
    case 'created': return 'START';
    case 'running': return s.decision_ready ? 'DECIDE' : 'MONITOR';
    case 'paused': return 'DECIDE';
    case 'completed': return 'SHIP';
    default: return 'START';
  }
}

function parseVal(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

const a = L.args();
const cmd = a._[0] || 'status';

if (cmd === 'init') {
  for (const k of ['feature', 'control', 'variants', 'metric-event']) if (!a[k]) L.die(`init needs --${k}`);
  if (L.readState() && !a.force) L.die('state file exists; pass --force to overwrite');
  const variants = String(a.variants).split(',').map((x) => x.trim()).filter(Boolean);
  if (variants.includes('control')) L.die('"control" is reserved by Flagsmith for the flag\'s own value; do not use it as a variant key');
  if (variants.includes(a.control)) L.die('the control value must not also be a variant (control = flag default value)');
  const s = L.writeState({
    experiment_name: a.name || `${a.feature} test`,
    hypothesis: a.hypothesis || '',
    feature: a.feature,
    control: a.control,
    variants,
    metric_event: a['metric-event'],
    metric_name: a['metric-name'] || a['metric-event'],
    app_url: a['app-url'] || '',
    min_per_variant: Number(a['min-per-variant'] || 200),
    phase: 'CREATE',
    created_at: new Date().toISOString(),
  });
  console.log(`state: ${L.STATE_FILE}`);
  console.log(`experiment "${s.experiment_name}" | flag ${s.feature} | control=${s.control} | variants=${variants.join(',')} | metric=${s.metric_event}`);
  console.log(`next: ${NEXT.CREATE}`);
  process.exit(0);
}

if (cmd === 'set') {
  const patch = {};
  for (const kv of a._.slice(1)) {
    const i = kv.indexOf('=');
    if (i < 1) L.die(`bad pair "${kv}" (want key=value)`);
    patch[kv.slice(0, i)] = parseVal(kv.slice(i + 1));
  }
  const s = L.writeState({ ...L.requireState(), ...patch });
  const ph = detect(s);
  L.writeState({ phase: ph });
  console.log(`set ${Object.keys(patch).join(', ')} | phase=${ph}`);
  process.exit(0);
}

// status
let s = L.readState();
if (s && a.live && s.experiment_id) {
  const live = L.api('GET', L.envPath(`experiments/${s.experiment_id}/`), undefined, '{status, started_at, ended_at, rollout_decision}');
  s = L.writeState({ status: live.status, started_at: live.started_at, ended_at: live.ended_at });
}
const phase = detect(s);
if (s) s = L.writeState({ phase });
console.log(`phase: ${phase}${s ? ` (state ${s.updated_at.slice(0, 16)}Z)` : ' (no state file)'}`);
if (s) {
  console.log(`experiment: "${s.experiment_name}" id=${s.experiment_id ?? '-'} status=${s.status ?? '-'}${a.live ? ' [live]' : ''}`);
  console.log(`flag: ${s.feature} (id ${s.feature_id ?? '-'}) control=${s.control} variants=${(s.variants || []).join(',')}`);
  console.log(`metric: ${s.metric_event} (id ${s.metric_id ?? '-'})${s.last_refresh ? ` | last refresh ${s.last_refresh.slice(0, 16)}Z` : ''}`);
  const pr = L.findProtocol(s);
  if (pr) console.log(`protocol: ${require('path').relative(process.cwd(), pr.path)} | guardrails: ${(pr.p.guardrails || []).map((g) => g.event).join(',') || 'none'}`);
  if (s.decision) console.log(`decision: ${JSON.stringify(s.decision)}`);
}
console.log(`next: ${NEXT[phase]}`);
