#!/usr/bin/env node
// CLEANUP: locate losing code paths, count flag references with `git grep`, archive only at zero refs.
// Usage: cleanup.js [--archive --confirm NAME [--prod-ok]] [--path .]
'use strict';
const { execFileSync } = require('child_process');
const L = require('./lib');
// Never count the skills' own files (docs/tests name the flag); only the app code matters.
const SELF = ((r) => (r && !r.startsWith('..') ? [`:!${r}/**`] : []))(require('path').relative(process.cwd(), require('path').resolve(__dirname, '..', '..')));

const a = L.args();
const s = L.requireState();
const d = s.decision || {};
if (!d.global) L.die('no global decision recorded — run experiment.js complete first');
const kept = new Set([d.global === 'control' ? s.control : d.global, ...(d.overrides || []).map((o) => (o.variant === 'control' ? s.control : o.variant))]);
const losing = [s.control, ...s.variants].filter((v) => !kept.has(v));

function grep(term) {
  try {
    const out = execFileSync('git', ['grep', '--untracked', '-n', '-I', '-F', '-w', term, '--', a.path || '.', ':!.flagsmith-*.json', ':!*.protocol.json', ...SELF, ':!**/node_modules/**', ':!*.jsonl', ':!*.md'], { encoding: 'utf8' });
    return out.trim().split('\n').filter(Boolean);
  } catch (e) {
    if (e.status === 1) return []; // no matches
    L.die(`git grep failed: ${String(e.stderr || e.message).trim().split('\n')[0]}`);
  }
}

const out = [`kept: ${[...kept].join(', ')} | losing: ${losing.join(', ') || 'none'}`];
for (const v of losing) {
  const hits = grep(v);
  out.push(`losing "${v}": ${hits.length} ref(s)${hits.length ? ' -> ' + hits.slice(0, 4).map((h) => h.split(':').slice(0, 2).join(':')).join(' ') : ''}`);
}
const refs = grep(s.feature);
out.push(`flag "${s.feature}": ${refs.length} ref(s)${refs.length ? ' -> ' + refs.slice(0, 5).map((h) => h.split(':').slice(0, 2).join(':')).join(' ') : ''}`);

const hasOverrides = (d.overrides || []).length > 0;
if (hasOverrides) {
  out.push(`KEEP FLAG: ${d.overrides.length} segment override(s) still target it; remove only losing branches, keep the variant switch.`);
} else if (refs.length) {
  out.push(`next: remove the flag lookup + losing branches (serve "${[...kept][0]}" unconditionally), drop trackEvent only if metric unused, re-run cleanup.js`);
} else if (!a.archive) {
  out.push(`zero refs. To archive: cleanup.js --archive --confirm "${s.experiment_name}"`);
}
console.log(out.join('\n'));

if (a.archive) {
  const ev = { refs: refs.length, overrides: (d.overrides || []).length, losing };
  if (hasOverrides || refs.length) L.refuse('archive', [refs.length ? `${refs.length} code ref(s) to ${s.feature}` : '', hasOverrides ? `${d.overrides.length} segment override(s) target it` : ''].filter(Boolean), ev);
  if (!L.gate(a, s, 'archive', ev)) process.exit(0);
  L.fs(['feature', 'update', s.feature, '--archive']);
  L.writeState({ cleaned: true, phase: 'DONE' });
  console.log(`OK archived ${s.feature}. phase=DONE`);
}
