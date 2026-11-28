#!/usr/bin/env node
// Writes assets/fixture-events.jsonl: deterministic event log in the CONTRACT.md shape.
// Global winner: no_label. EU: ai_label_verified clearly better. NA: no_label better.
'use strict';
const fs = require('fs');
const path = require('path');

const plan = {
  EU: { countries: ['DE', 'FR'], n: 150, conv: { no_label: 8, ai_label: 5, ai_label_verified: 20 } },
  NA: { countries: ['US'], n: 350, conv: { no_label: 35, ai_label: 21, ai_label_verified: 21 } },
};
const lines = [];
let i = 0;
const t0 = Date.parse('2026-11-28T00:00:00Z');
const ts = (k) => new Date(t0 + k * 1000).toISOString();
for (const [region, p] of Object.entries(plan)) {
  for (const variant of Object.keys(p.conv)) {
    for (let j = 0; j < p.n; j++) {
      i++;
      const base = { identity: `visitor_${i}`, variant, country: p.countries[j % p.countries.length], region, device: j % 2 ? 'mobile' : 'desktop' };
      lines.push({ ts: ts(i * 3), type: 'exposure', ...base });
      if (j % 4 === 0) lines.push({ ts: ts(i * 3 + 1), type: 'summary_expanded', ...base });
      if (j < p.conv[variant]) lines.push({ ts: ts(i * 3 + 2), type: 'add_to_cart', ...base });
    }
  }
}
// Edge cases: identity exposed to two variants (excluded); conversion before exposure (not counted).
lines.push({ ts: ts(1), type: 'exposure', identity: 'visitor_mixed', variant: 'no_label', country: 'US', region: 'NA', device: 'desktop' });
lines.push({ ts: ts(2), type: 'exposure', identity: 'visitor_mixed', variant: 'ai_label', country: 'US', region: 'NA', device: 'desktop' });
lines.push({ ts: ts(0), type: 'add_to_cart', identity: 'visitor_early', variant: 'ai_label', country: 'GB', region: 'EU', device: 'mobile' });
lines.push({ ts: ts(5), type: 'exposure', identity: 'visitor_early', variant: 'ai_label', country: 'GB', region: 'EU', device: 'mobile' });
const out = path.join(__dirname, '..', 'assets', 'fixture-events.jsonl');
fs.writeFileSync(out, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
console.log(`wrote ${lines.length} lines -> ${out}`);
