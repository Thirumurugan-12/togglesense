#!/usr/bin/env node
// MONITOR/DECIDE: refresh (max once / 5 min, server-enforced too) + compact Bayesian summary from Flagsmith.
// Adds: SRM chi-square on exposures vs the planned split, and protocol guardrails (lift, CI, P(harm), ok/WARN/BREACH).
// Usage: results.js [--no-refresh] [--file results.json]   (--file: offline, a saved GET .../results/ body)
'use strict';
const fs = require('fs');
const L = require('./lib');
const G = require('./guard');
const { srmPValue, plannedShares } = require('./stats');

const a = L.args();
const s = a.file ? (L.readState() || { control: 'control', metric_event: '?', variants: [] }) : L.requireState();
const REFRESH_MS = 5 * 60 * 1000;
let note = '';
let res;

if (a.file) {
  res = JSON.parse(fs.readFileSync(a.file, 'utf8')).results;
} else {
  if (!s.experiment_id) L.die('no experiment_id in state');
  const base = L.envPath(`experiments/${s.experiment_id}/results/`);
  const age = s.last_refresh ? Date.now() - Date.parse(s.last_refresh) : Infinity;
  if (!a['no-refresh'] && s.status !== 'completed' && age > REFRESH_MS) {
    const r = L.fs(['api', base.replace(/\/$/, '') + '/refresh/', '-X', 'POST'], { allowFail: true });
    if (r && r.__error) note = `refresh skipped: ${r.__error.slice(0, 80)}`;
    else { L.writeState({ last_refresh: new Date().toISOString() }); note = 'refresh requested (results recompute async; re-run in ~1 min for fresh numbers)'; }
  } else if (age <= REFRESH_MS) note = `refresh throttled: next in ${Math.ceil((REFRESH_MS - age) / 60000)} min`;
  res = L.api('GET', base, undefined, '.results | if . == null then null else {as_of, is_final, last_error_at, payload: {srm_p_value: .payload.srm_p_value, metrics: [.payload.metrics[]? | {metric_id, variants, inference}]}} end');
}

if (!res || !res.payload) {
  console.log(`no results yet${note ? ` (${note})` : ''}. Need traffic + a refresh; Flagsmith shows inference from >=50 identities & >=5 conversions per variant.`);
  process.exit(0);
}

const ms = res.payload.metrics || [];
const m = ms.find((x) => x.metric_id === s.metric_id) || ms[0];
if (!m) { console.log('results computed but no metric attached to the experiment'); process.exit(0); }
const name = (k) => (k === 'control' ? `${s.control || 'control'}(ctl)` : k);
const out = [`as_of ${String(res.as_of).slice(0, 16)}Z${res.is_final ? ' FINAL' : ''} | metric ${s.metric_event} (id ${m.metric_id})${note ? ` | ${note}` : ''}`];

let best = null;
const keys = Object.keys(m.variants || {}).sort((x, y) => (x === 'control' ? -1 : y === 'control' ? 1 : x.localeCompare(y)));
for (const k of keys) {
  const v = m.variants[k];
  const inf = (m.inference || {})[k];
  let row = `${name(k).padEnd(22)} n=${String(v.n).padStart(6)} conv=${L.pct(v.n ? v.sum / v.n : null, 2).padStart(7)}`;
  if (k !== 'control') {
    if (inf) {
      row += `  lift=${L.signed(inf.lift)} [${L.signed(inf.ci_low)},${L.signed(inf.ci_high)}] win=${L.pct(inf.chance_to_win)}`;
      if (!best || inf.chance_to_win > best.ctw) best = { key: k, ctw: inf.chance_to_win, lift: inf.lift };
    } else row += '  collecting data';
  }
  out.push(row);
}

// SRM: Flagsmith's own p-value when present (often null: split lives on a segment override), else chi-square here.
const counts = keys.map((k) => m.variants[k].n);
const shares = plannedShares(keys, 'control', s.variants, s.split);
const srm = res.payload.srm_p_value != null ? res.payload.srm_p_value : srmPValue(counts, shares);
const srmBad = srm < 0.001;
out.push(`SRM p=${srmBad ? srm.toExponential(1) : srm.toFixed(3)} (${res.payload.srm_p_value != null ? 'Flagsmith' : 'chi-square'}, planned ${shares.map((x) => Math.round(x * 100)).join('/')})${srmBad ? ' !! BROKEN SPLIT — results untrustworthy, do not decide' : ' ok'}`);

const proto = L.findProtocol(s);
let gr = { lines: [], breaches: [] };
if (proto && (proto.p.guardrails || []).length) {
  const ids = s.guardrail_ids || {};
  const need = proto.p.guardrails.some((g) => !ids[g.event]);
  gr = G.evaluate(s, proto.p, { results: ms, attached: ms.map((x) => x.metric_id), ...(a.file && need ? { ids: Object.fromEntries(proto.p.guardrails.map((g) => [g.event, ids[g.event] || -1])) } : {}) });
  out.push(...gr.lines);
}

let verdict = 'INCONCLUSIVE — keep running';
const minN = Math.min(...keys.map((k) => m.variants[k].n));
const allLose = keys.filter((k) => k !== 'control').every((k) => (m.inference || {})[k] && m.inference[k].chance_to_win < 0.05);
if (best && best.ctw > 0.95) verdict = `WINNER ${best.key} (${L.pct(best.ctw)} to beat control, lift ${L.signed(best.lift)})`;
else if (allLose) verdict = 'CONTROL WINS — every variant <5% chance to beat control';
else if (minN >= (s.min_per_variant || 200) * 5) verdict = 'FLAT at large sample — consider stopping; check segments';
if (srmBad) verdict = `DO NOT DECIDE (SRM) — ${verdict}`;
if (gr.breaches.length) verdict += ` | GUARDRAIL BREACH: ${gr.breaches.map((b) => `${b.event}@${b.variant}`).join(', ')} (complete/ship refuse)`;
out.push(`verdict: ${verdict}`);
const ready = !verdict.startsWith('INCONCLUSIVE') && !srmBad;
if (!a.file) L.writeState({ last_results: { as_of: res.as_of, best: best && best.key, ctw: best && best.ctw, verdict, srm_p: +srm.toPrecision(3), guardrail_breaches: gr.breaches.map((b) => `${b.event}@${b.variant}`) }, decision_ready: ready || !!s.decision_ready });
out.push(ready ? 'next: DECIDE — run segments.js for the per-segment breakdown' : 'next: wait for more traffic, re-run results.js later');
console.log(out.join('\n'));
