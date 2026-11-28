#!/usr/bin/env node
// Writes assets/fixture-paywall-events.jsonl (deterministic, CONTRACT.md "Experiment 2" shape).
// Story: trial_7d wins on subscribe rate, annual_first wins on revenue per visitor (the trap);
// in EU (price sensitive) monthly_first leads on RPV.
'use strict';
const fs = require('fs');
const path = require('path');

const M = 4.99, A = 39.99;
// per region/arm: visitors n, monthly subs, annual subs, trial starts
const plan = {
  NA: { countries: ['US'], n: 600, arms: { monthly_first: [36, 0, 0], annual_first: [9, 21, 0], trial_7d: [0, 0, 72] } },
  EU: { countries: ['DE', 'FR'], n: 500, arms: { monthly_first: [50, 0, 0], annual_first: [8, 2, 0], trial_7d: [0, 0, 70] } },
};
const lines = [];
const t0 = Date.parse('2026-11-28T00:00:00Z');
const ts = (k) => new Date(t0 + k * 1000).toISOString();
let i = 0;
for (const [region, p] of Object.entries(plan)) {
  for (const [variant, [mo, an, tr]] of Object.entries(p.arms)) {
    for (let j = 0; j < p.n; j++) {
      i++;
      const base = { experiment: 'paywall_layout', identity: `visitor_${i}`, variant, country: p.countries[j % p.countries.length], region, device: j % 2 ? 'mobile' : 'desktop' };
      lines.push({ ts: ts(i * 3), type: 'paywall_view', ...base });
      const value = j < mo ? M : j < mo + an ? A : j < mo + an + tr ? 0 : null;
      if (value === null) continue;
      lines.push({ ts: ts(i * 3 + 1), type: 'paywall_subscribe', ...base });
      lines.push({ ts: ts(i * 3 + 1), type: 'subscription_revenue', value, ...base });
    }
  }
}
// Edge cases: two-variant identity (excluded), subscribe before view (ignored), experiment-1 record (filtered out).
const e = { experiment: 'paywall_layout', country: 'US', region: 'NA', device: 'desktop' };
lines.push({ ts: ts(1), type: 'paywall_view', identity: 'visitor_mixed', variant: 'monthly_first', ...e });
lines.push({ ts: ts(2), type: 'paywall_view', identity: 'visitor_mixed', variant: 'annual_first', ...e });
lines.push({ ts: ts(0), type: 'subscription_revenue', value: A, identity: 'visitor_early', variant: 'trial_7d', ...e });
lines.push({ ts: ts(5), type: 'paywall_view', identity: 'visitor_early', variant: 'trial_7d', ...e });
lines.push({ ts: ts(6), type: 'exposure', identity: 'visitor_exp1', variant: 'no_label', country: 'US', region: 'NA', device: 'desktop' });
const out = path.join(__dirname, '..', 'assets', 'fixture-paywall-events.jsonl');
fs.writeFileSync(out, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
console.log(`wrote ${lines.length} lines -> ${out}`);
