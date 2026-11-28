#!/usr/bin/env node
// DECIDE: per-segment breakdown from the app's event log (JSON Lines, see CONTRACT.md).
// Beta-Binomial (uniform prior) Monte Carlo: P(variant is best) per segment; flags segments whose
// best variant differs from the global best, guarded by a minimum sample per variant.
// Usage: segments.js (--url http://localhost:3000/api/events/export | --file events.jsonl)
//          [--feature review_summary_label] [--metric add_to_cart] [--by region,device] [--min 100] [--threshold 0.9] [--draws 20000] [--seed 42]
'use strict';
const fs = require('fs');

function rng(seed) { // mulberry32
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function normal(R) { // Box-Muller
  let u = 0;
  while (u === 0) u = R();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R());
}
function gamma(k, R) { // Marsaglia-Tsang, k >= 1 here (Beta(1+c, 1+n-c))
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = normal(R); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = R();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function beta(a, b, R) { const x = gamma(a, R); return x / (x + gamma(b, R)); }

// P(best) for each arm: {variant: {n, c}} -> {variant: prob}
function probBest(arms, draws, R) {
  const keys = Object.keys(arms);
  const wins = Object.fromEntries(keys.map((k) => [k, 0]));
  for (let i = 0; i < draws; i++) {
    let bk = null, bv = -1;
    for (const k of keys) {
      const { n, c } = arms[k];
      const s = beta(1 + c, 1 + n - c, R);
      if (s > bv) { bv = s; bk = k; }
    }
    wins[bk]++;
  }
  return Object.fromEntries(keys.map((k) => [k, wins[k] / draws]));
}

function analyze(records, opts = {}) {
  const metric = opts.metric || 'add_to_cart';
  const dims = opts.by || ['region', 'device'];
  const min = opts.min ?? 100;
  const threshold = opts.threshold ?? 0.9;
  const draws = opts.draws ?? 20000;
  const R = rng(opts.seed ?? 42);

  const ids = new Map(); // identity -> {variant, ts, attrs, conv, mixed}
  // Shared event log: paywall records carry experiment:"paywall_layout"; untagged records belong to the
  // default experiment (review_summary_label, CONTRACT.md). Keep only this experiment's records.
  const feature = opts.feature || 'review_summary_label';
  const anyTagged = records.some((r) => r && r.experiment);
  const mine = (r) => (r.experiment ? r.experiment === feature : feature === 'review_summary_label' || !anyTagged);
  const sorted = records.filter((r) => r && r.identity && mine(r)).sort((x, y) => String(x.ts).localeCompare(String(y.ts)));
  for (const r of sorted) {
    if (r.type === 'exposure') {
      const cur = ids.get(r.identity);
      if (!cur) ids.set(r.identity, { variant: r.variant, ts: r.ts, attrs: r, conv: false, mixed: false });
      else if (cur.variant !== r.variant) cur.mixed = true;
    } else if (r.type === metric) {
      const cur = ids.get(r.identity);
      if (cur && String(r.ts) >= String(cur.ts)) cur.conv = true; // only conversions after first exposure
    }
  }
  const users = [...ids.values()];
  const mixed = users.filter((u) => u.mixed).length;
  const clean = users.filter((u) => !u.mixed);
  const variants = [...new Set(clean.map((u) => u.variant))].sort();

  const group = (list) => {
    const arms = Object.fromEntries(variants.map((v) => [v, { n: 0, c: 0 }]));
    for (const u of list) { arms[u.variant].n++; if (u.conv) arms[u.variant].c++; }
    const p = probBest(arms, draws, R);
    const best = variants.reduce((b, v) => (p[v] > p[b] ? v : b), variants[0]);
    const enough = variants.every((v) => arms[v].n >= min);
    return { arms, p, best, pBest: p[best], enough, n: list.length };
  };

  const global = group(clean);
  const segments = [];
  for (const d of dims) {
    const values = [...new Set(clean.map((u) => u.attrs[d]).filter((x) => x != null))].sort();
    for (const val of values) {
      const g = group(clean.filter((u) => u.attrs[d] === val));
      g.dim = d; g.value = val;
      g.differs = g.enough && g.pBest >= threshold && g.best !== global.best;
      segments.push(g);
    }
  }
  return { metric, identities: users.length, mixed, variants, global, segments, min, threshold };
}

function fmt(r) {
  const pc = (x) => `${(x * 100).toFixed(1)}%`;
  const rates = (g) => r.variants.map((v) => `${v} ${g.arms[v].n ? pc(g.arms[v].c / g.arms[v].n) : '-'}`).join(' | ');
  const out = [`identities ${r.identities} (mixed-variant excluded: ${r.mixed}) | metric ${r.metric} | min ${r.min}/variant`];
  out.push(`GLOBAL best=${r.global.best} P(best)=${pc(r.global.pBest)} :: ${rates(r.global)}`);
  for (const g of r.segments) {
    const tag = !g.enough ? ' (low sample)' : g.differs ? ' ** DIFFERS' : '';
    out.push(`${g.dim}=${g.value} n=${g.n} best=${g.best} P=${pc(g.pBest)}${tag} :: ${rates(g)}`);
  }
  const diff = r.segments.filter((g) => g.differs);
  if (diff.length) {
    out.push(`RECOMMEND: global=${r.global.best}; segment override(s): ${diff.map((g) => `${g.dim}=${g.value} -> ${g.best}`).join(', ')}`);
    out.push('next: show to human; ship-segment.js --trait <dim> --value <val> --variant <key> (dry-run first)');
  } else out.push(`RECOMMEND: ship ${r.global.best} globally (no segment beats it with P>=${pc(r.threshold)} and enough sample)`);
  return out.slice(0, 18).join('\n');
}

async function main() {
  const L = require('./lib');
  const a = L.args();
  const st = L.readState() || {};
  let text;
  if (a.file) text = fs.readFileSync(a.file, 'utf8');
  else {
    const url = a.url || (st.app_url && `${st.app_url.replace(/\/$/, '')}/api/events/export`);
    if (!url) L.die('pass --file events.jsonl or --url <app>/api/events/export');
    const res = await fetch(url);
    if (!res.ok) L.die(`GET ${url} -> HTTP ${res.status}`);
    text = await res.text();
  }
  const records = text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
  const r = analyze(records, {
    metric: a.metric || st.metric_event,
    feature: a.feature || st.feature,
    by: a.by ? String(a.by).split(',') : undefined,
    min: a.min != null ? Number(a.min) : undefined,
    threshold: a.threshold != null ? Number(a.threshold) : undefined,
    draws: a.draws != null ? Number(a.draws) : undefined,
    seed: a.seed != null ? Number(a.seed) : undefined,
  });
  if (!r.variants.length) L.die(`no exposures for ${a.feature || st.feature || 'review_summary_label'} in the event log`);
  console.log(fmt(r));
  if (L.readState()) {
    L.writeState({ segment_analysis: { at: new Date().toISOString(), global: r.global.best, overrides: r.segments.filter((g) => g.differs).map((g) => ({ trait: g.dim, value: g.value, variant: g.best, p: +g.pBest.toFixed(3) })) } });
  }
}

module.exports = { analyze, fmt, probBest, rng };
if (require.main === module) main();
