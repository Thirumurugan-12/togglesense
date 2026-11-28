#!/usr/bin/env node
// CREATE phase, idempotent. Dry-run by default; --apply creates whatever is missing:
//   multivariate flag (default value = control) -> keyed variants (one `variant add --key` each,
//   CLI bug #126) -> metric -> experiment (status "created", NOT started).
// Usage: create.js [--apply] [--split 33.33,33.33] [--rollout 100] [--direction up]
'use strict';
const L = require('./lib');

const a = L.args();
const s = L.requireState();
const { envKey } = L.env();
const apply = !!a.apply;
const n = s.variants.length;
const split = a.split ? String(a.split).split(',').map(Number) : s.variants.map(() => Math.floor((100 / (n + 1)) * 100) / 100);
if (split.length !== n) L.die(`--split needs ${n} numbers (control gets the remainder)`);
const rollout = Number(a.rollout || 100);
const lines = [];

// Environment name (for the production guard) — cached in state.
if (!s.environment_name) {
  const name = L.fs(['environment', 'get', envKey, '--jq', '.name'], { allowFail: true });
  if (typeof name === 'string') L.writeState({ environment_name: name });
}
const envName = L.readState().environment_name || '?';
if (apply && /prod/i.test(envName) && !a['prod-ok']) {
  L.audit('create', 'refused', [`production env "${envName}" without --prod-ok`], {}, { actor: 'human' });
  L.die(`environment "${envName}" looks like production; re-run with --apply --prod-ok after explicit human approval`);
}
lines.push(`env: ${envName}${/prod/i.test(envName) ? '  !! PRODUCTION — needs --prod-ok on mutations' : ''}`);

// Warehouse (results need one; Cloud may fall back to the managed store).
const wh = L.api('GET', L.envPath('warehouse-connections/'), undefined, '[.[]? | .status] | join(",")');
lines.push(`warehouse: ${wh || 'NONE (see https://docs.flagsmith.com/experimentation/connect-a-warehouse)'}`);

// 1. Feature + variants
let feat = L.fs(['feature', 'get', s.feature, '--json'], { allowFail: true });
if (feat.__error) {
  lines.push(`flag ${s.feature}: missing -> ${apply ? 'creating' : 'would create'} (default "${s.control}", enabled)`);
  if (apply) {
    L.fs(['feature', 'create', s.feature, '--value', s.control, '--enabled', '--description', s.hypothesis || s.experiment_name]);
    feat = L.fs(['feature', 'get', s.feature, '--json']);
  } else feat = { variants: [] };
} else lines.push(`flag ${s.feature}: exists (id ${feat.id}, type ${feat.type})`);

const have = new Set((feat.variants || []).map((v) => v.key).filter(Boolean));
const unkeyed = (feat.variants || []).filter((v) => !v.key).length;
if (unkeyed) lines.push(`WARN ${unkeyed} unkeyed variant(s): they record NO exposures — delete & re-add with --key`);
for (const v of s.variants) {
  if (have.has(v)) continue;
  lines.push(`variant ${v}: ${apply ? 'adding' : 'would add'} (--key ${v} --weight 0)`);
  if (apply) L.fs(['feature', 'variant', 'add', s.feature, '--value', v, '--key', v, '--weight', '0']);
}
if (apply) {
  feat = L.fs(['feature', 'get', s.feature, '--json']);
  const ids = Object.fromEntries((feat.variants || []).filter((v) => v.key).map((v) => [v.key, v.id]));
  const missing = s.variants.filter((v) => !ids[v]);
  if (missing.length) L.die(`variants still missing keys: ${missing.join(',')}`);
  L.writeState({ feature_id: feat.id, variant_ids: ids });
}

// 2. Metric (environment-scoped, matched by name)
let st = L.readState();
if (!st.metric_id) {
  const found = L.api('GET', L.envPath('experiment-metrics/?page_size=100'), undefined,
    `[.results[]? | select(.name == ${JSON.stringify(s.metric_name)}) | {id, event: .definition.event}] | first`);
  if (found && found.id) {
    if (found.event !== s.metric_event) L.die(`metric "${s.metric_name}" exists with event "${found.event}" != "${s.metric_event}"`);
    L.writeState({ metric_id: found.id });
    lines.push(`metric ${s.metric_name}: exists (id ${found.id})`);
  } else {
    const body = { name: s.metric_name, aggregation: 'occurrence', direction: a.direction || 'up', definition: { version: 1, event: s.metric_event } };
    lines.push(`metric ${s.metric_name}: ${apply ? 'creating' : 'would create'} occurrence of "${s.metric_event}"`);
    if (apply) L.writeState({ metric_id: L.api('POST', L.envPath('experiment-metrics/'), body, '.id') });
  }
} else lines.push(`metric: id ${st.metric_id}`);

// 3. Experiment (created, not started)
st = L.readState();
if (!st.experiment_id) {
  const body = {
    feature: st.feature_id ?? '<feature id>',
    name: s.experiment_name,
    hypothesis: s.hypothesis,
    metrics: [{ metric: st.metric_id ?? '<metric id>', expected_direction: a.expected || 'increase' }],
    experiment_rollout: {
      enabled: true,
      rollout_percentage: rollout,
      feature_state_value: { type: 'string', value: s.control },
      multivariate_feature_state_values: s.variants.map((v, i) => ({ multivariate_feature_option: (st.variant_ids || {})[v] ?? `<${v} id>`, percentage_allocation: split[i] })),
    },
  };
  const ctl = (100 - split.reduce((x, y) => x + y, 0)).toFixed(2);
  lines.push(`experiment "${s.experiment_name}": ${apply ? 'creating' : 'would create'} rollout ${rollout}% | ${s.variants.map((v, i) => `${v}=${split[i]}`).join(' ')} control=${ctl}`);
  if (apply) {
    const exp = L.api('POST', L.envPath('experiments/'), body, '{id, status}');
    L.writeState({ experiment_id: exp.id, status: exp.status, split, rollout });
  }
} else lines.push(`experiment: id ${st.experiment_id} (${st.status})`);

if (apply) L.writeState({ phase: 'INSTRUMENT' });
L.audit('create', apply ? 'allowed' : 'dry-run', [apply ? '--apply' : 'no --apply'], { plan: lines.filter((l) => /would|creating|adding/.test(l)) }, { actor: apply ? 'human' : 'agent' });
lines.push(apply ? 'done. next: INSTRUMENT (references/instrument.md)' : 'DRY-RUN: nothing changed. Show this to the human, then re-run with --apply');
console.log(lines.join('\n'));
