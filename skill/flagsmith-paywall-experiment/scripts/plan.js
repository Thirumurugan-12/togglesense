#!/usr/bin/env node
// PLAN: write lifecycle state for a paywall playbook + the paywall config (prices, revenue event, trial assumption).
// Usage:
//   plan.js --list
//   plan.js --playbook annual_vs_trial --feature paywall_layout [--name "<name>"] [--app-url http://localhost:3000]
//           [--prices monthly=4.99,annual=39.99] [--trial-to-paid 0.4] [--months 1] [--variants a,b] [--control v] [--force]
'use strict';
const { L, lifecycle, PLAYBOOKS, DEFAULT_PAYWALL } = require('./pw');

const a = L.args();
if (a.list || !a.playbook) {
  for (const [k, p] of Object.entries(PLAYBOOKS)) console.log(`${k.padEnd(16)} ${p.control} vs ${p.variants.join(',')} | ${p.title}`);
  if (!a.list) console.log('usage: plan.js --playbook <key> --feature <flag> [--name ...]   (details: references/playbooks.md)');
  process.exit(0);
}
const pb = PLAYBOOKS[a.playbook];
if (!pb) L.die(`unknown playbook "${a.playbook}" (plan.js --list)`);
if (!a.feature) L.die('plan.js needs --feature <flag key>');

const prices = { ...DEFAULT_PAYWALL.prices };
if (a.prices) {
  for (const kv of String(a.prices).split(',')) {
    const [k, v] = kv.split('=');
    if (!k || !(Number(v) > 0)) L.die(`bad --prices entry "${kv}" (want plan=price)`);
    prices[k.trim()] = Number(v);
  }
}
const rate = a['trial-to-paid'] != null ? Number(a['trial-to-paid']) : DEFAULT_PAYWALL.trial_to_paid;
if (!(rate >= 0 && rate <= 1)) L.die('--trial-to-paid must be between 0 and 1');
const variants = a.variants ? String(a.variants).split(',') : pb.variants;
const control = a.control || pb.control;

const init = ['init', '--feature', a.feature, '--control', control, '--variants', variants.join(','),
  '--metric-event', DEFAULT_PAYWALL.subscribe_event, '--name', a.name || `${a.feature} ${a.playbook}`,
  '--hypothesis', a.hypothesis || pb.hypothesis];
if (a['app-url']) init.push('--app-url', a['app-url']);
if (a.force) init.push('--force');
const r = lifecycle('state.js', init);
if (r.code !== 0) L.die(r.out.replace(/^ERROR: /, ''));

const s = L.writeState({
  paywall: {
    ...DEFAULT_PAYWALL,
    playbook: a.playbook,
    prices,
    prices_locked_at: new Date().toISOString(),
    trial_to_paid: rate,
    trial_to_paid_source: a['trial-to-paid'] != null ? 'provided by human' : DEFAULT_PAYWALL.trial_to_paid_source,
    months: Number(a.months || DEFAULT_PAYWALL.months),
    trial_variants: (pb.trial_variants || []).filter((v) => variants.includes(v)),
    guardrails: pb.guardrails,
  },
});
const p = s.paywall;
console.log(`state: ${L.STATE_FILE}`);
console.log(`"${s.experiment_name}" | ${s.feature}: ${control}(ctl) vs ${variants.join(',')} | primary Occurrence(${p.subscribe_event})`);
console.log(`revenue Sum(${p.revenue_event}) | guardrails ${p.guardrails.map((g) => `${g.event}:${g.direction}`).join(',')} | prices ${Object.entries(prices).map(([k, v]) => `${k}=$${v}`).join(' ')} (LOCKED)`);
if (p.trial_variants.length) console.log(`trial arms ${p.trial_variants.join(',')}: trial->paid ${(rate * 100).toFixed(0)}% ${p.trial_to_paid_source}`);
console.log('next: lifecycle preflight.js + create.js, then metrics.js (dry-run) -> metrics.js --apply');
