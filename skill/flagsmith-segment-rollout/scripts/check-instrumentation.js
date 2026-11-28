#!/usr/bin/env node
// INSTRUMENT check: are the flag, every variant, and the EXACT metric event name present in tracked code?
// Event names are case-sensitive in Flagsmith; a mismatch is silently dropped. Marks instrumented=true on success.
// Usage: check-instrumentation.js [--path app]
'use strict';
const { execFileSync } = require('child_process');
const L = require('./lib');
// Never count the skills' own files (docs/tests name the flag); only the app code matters.
const SELF = ((r) => (r && !r.startsWith('..') ? [`:!${r}/**`] : []))(require('path').relative(process.cwd(), require('path').resolve(__dirname, '..', '..')));

const a = L.args();
const s = L.requireState();
const grep = (args) => {
  try {
    return execFileSync('git', ['grep', '--untracked', '-n', '-I', ...args, '--', a.path || '.', ':!.flagsmith-*.json', ':!*.protocol.json', ...SELF, ':!*.jsonl', ':!*.md', ':!**/node_modules/**'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  } catch (e) { return e.status === 1 ? [] : L.die(`git grep failed: ${String(e.stderr).split('\n')[0]}`); }
};
const loc = (hits) => hits.slice(0, 3).map((h) => h.split(':').slice(0, 2).join(':')).join(' ');
const out = [];
let ok = true;

const flagHits = grep(['-F', s.feature]);
const expHits = grep(['-E', '(getExperimentFlag|get_experiment_flag|useExperiment|GetExperimentFlag)\\(']);
out.push(`flag ${s.feature}: ${flagHits.length} ref(s)${expHits.length ? `, experiment-flag call at ${loc(expHits)}` : ' — WARN no getExperimentFlag(...) call (exposures may not be recorded)'}`);
if (!flagHits.length) ok = false;
for (const v of s.variants) {
  const h = grep(['-F', '-w', v]);
  out.push(`variant ${v}: ${h.length ? `handled at ${loc(h)}` : 'NOT referenced — no branch renders it'}`);
  if (!h.length) ok = false;
}
const ev = s.metric_event;
const exactHits = grep(['-E', `['"\`]${ev.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`]);
const fuzzy = ev.split(/[-_ ]+|(?=[A-Z])/).filter(Boolean).map((x) => x.replace(/[^A-Za-z0-9]/g, '')).join('[-_ ]?');
const near = [...new Set(grep(['-o', '-i', '-E', `['"\`]${fuzzy}['"\`]`]).map((h) => h.replace(/^.*?:\d+:/, '').slice(1, -1)))].filter((n) => n !== ev);
const exact = exactHits.length > 0;
const trackers = grep(['-E', '(trackEvent|track_event|TrackEvent)\\(']);
out.push(`metric event "${ev}": ${exact ? `EXACT literal at ${loc(exactHits)}` : 'NOT found as a literal'}${near.length ? ` | !! near-miss names: ${near.join(', ')} (case/sep mismatch is dropped)` : ''}`);
out.push(`trackEvent call sites: ${trackers.length ? loc(trackers) : 'NONE — conversions never reach Flagsmith'}`);
if (!trackers.length) ok = false;
if (!exact || near.length) ok = false;
if (ok) L.writeState({ instrumented: true });
out.push(ok ? 'instrumentation OK -> state instrumented=true; next: START (needs human approval)' : 'FIX the items above, then re-run');
console.log(out.join('\n'));
process.exit(ok ? 0 : 1);
