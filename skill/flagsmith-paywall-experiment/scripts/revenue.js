#!/usr/bin/env node
// DECIDE on revenue per visitor (RPV), not conversion. Reads the app's event log (JSON Lines) and prints <=15 lines:
// per-arm visitors, subscribe rate, cash RPV, expected RPV (trial arms: trial->paid ASSUMPTION x monthly price),
// P(best RPV) via Beta(conversion) x Bayesian-bootstrap(payer value) Monte Carlo, P(best conversion), SRM,
// price-drift check, trial break-even rate, per-region winners and the "conversion winner != revenue winner" trap.
// Usage: revenue.js (--url <app>/api/events/export | --file events.jsonl) [--trial-to-paid 0.4] [--months 1]
//          [--by region] [--min 200] [--draws 4000] [--seed 42] [--flagsmith]   (--flagsmith: add Flagsmith's Sum metric line)
'use strict';
const fs = require('fs');
const { L, DEFAULT_PAYWALL, LIFE } = require('./pw');
const { rng, probBest } = require(require('path').join(LIFE, 'segments.js'));

function normal(R) { let u = 0; while (u === 0) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); }
function gamma(k, R) { // Marsaglia-Tsang (k >= 1)
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = normal(R); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = R();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
const beta = (a, b, R) => { const x = gamma(a, R); return x / (x + gamma(b, R)); };

// One posterior draw of RPV: P(pay) ~ Beta(1+k, 1+n-k) times a Dirichlet(1..1)-weighted mean of payer values.
function drawRpv(arm, R) {
  const { n, payers } = arm;
  const k = payers.length;
  if (!k) return 0;
  let ws = 0, wv = 0;
  for (const v of payers) { const w = -Math.log(R() || 1e-12); ws += w; wv += w * v; }
  return beta(1 + k, 1 + n - k, R) * (wv / ws);
}
function probBestRpv(arms, draws, R) {
  const keys = Object.keys(arms);
  const wins = Object.fromEntries(keys.map((k) => [k, 0]));
  for (let i = 0; i < draws; i++) {
    let bk = keys[0], bv = -Infinity;
    for (const k of keys) { const v = drawRpv(arms[k], R); if (v > bv) { bv = v; bk = k; } }
    wins[bk]++;
  }
  return Object.fromEntries(keys.map((k) => [k, wins[k] / draws]));
}

// Chi-square upper tail via regularized incomplete gamma (series / continued fraction).
function lnGamma(z) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
  let s = 1.000000000190015; for (const c of g) s += c / ++y;
  return -t + Math.log(2.5066282746310005 * s / x);
}
function gammaQ(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) { let sum = 1 / a, d = sum, ap = a; for (let i = 0; i < 200; i++) { d *= x / ++ap; sum += d; if (Math.abs(d) < Math.abs(sum) * 1e-12) break; } return 1 - sum * Math.exp(-x + a * Math.log(x) - lnGamma(a)); }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 200; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-12) break; }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}
function srmPValue(counts, props) {
  const N = counts.reduce((x, y) => x + y, 0);
  if (!N || counts.length < 2) return 1;
  const chi = counts.reduce((acc, c, i) => acc + (c - N * props[i]) ** 2 / (N * props[i]), 0);
  return gammaQ((counts.length - 1) / 2, chi / 2);
}

function analyze(records, cfg = {}) {
  const c = { ...DEFAULT_PAYWALL, by: ['region'], min: 200, draws: 4000, seed: 42, threshold: 0.95, ...cfg };
  const R = rng(c.seed);
  const prices = Object.values(c.prices);
  const isMonthly = (v) => Math.abs(v - c.prices.monthly) < 0.005;
  const drift = new Set();
  const ids = new Map();
  const recs = records.filter((r) => r && r.identity && (!c.feature || r.experiment === c.feature))
    .sort((x, y) => String(x.ts).localeCompare(String(y.ts)));
  for (const r of recs) {
    const u = ids.get(r.identity);
    if (r.type === c.view_event || r.type === 'exposure') {
      if (!u) ids.set(r.identity, { variant: r.variant, ts: r.ts, attrs: r, sub: false, cash: 0, trials: 0, mixed: false });
      else if (u.variant !== r.variant) u.mixed = true;
    } else if (u && String(r.ts) >= String(u.ts)) {
      if (r.type === c.subscribe_event) u.sub = true;
      else if (r.type === c.revenue_event) {
        const v = Number(r.value) || 0;
        if (v > 0) {
          if (!prices.some((p) => Math.abs(p - v) < 0.005)) drift.add(v);
          u.cash += isMonthly(v) ? v * c.months : v;
        } else u.trials++;
      }
    }
  }
  const trialArms = new Set(c.trial_variants || []);
  const users = [...ids.values()];
  const clean = users.filter((u) => !u.mixed);
  for (const u of clean) {
    if (u.sub && !u.cash && !u.trials && trialArms.has(u.variant)) u.trials = 1; // trial start without a $0 revenue event
    u.exp = u.cash + u.trials * c.trial_to_paid * c.prices.monthly * c.months;
  }
  const seen = [...new Set(clean.map((u) => u.variant))];
  const order = [c.control, ...(c.variants || [])].filter((v) => seen.includes(v));
  const variants = [...order, ...seen.filter((v) => !order.includes(v)).sort()];

  const group = (list, draws) => {
    const arms = Object.fromEntries(variants.map((v) => [v, { n: 0, subs: 0, cash: 0, exp: 0, trials: 0, payers: [] }]));
    for (const u of list) {
      const a = arms[u.variant];
      a.n++; a.cash += u.cash; a.exp += u.exp; a.trials += u.trials;
      if (u.sub) a.subs++;
      if (u.exp > 0) a.payers.push(u.exp);
    }
    for (const a of Object.values(arms)) { a.rate = a.n ? a.subs / a.n : 0; a.cashRpv = a.n ? a.cash / a.n : 0; a.rpv = a.n ? a.exp / a.n : 0; }
    const pRpv = probBestRpv(arms, draws, R);
    const pConv = probBest(Object.fromEntries(variants.map((v) => [v, { n: arms[v].n, c: arms[v].subs }])), draws, R);
    const argmax = (p) => variants.reduce((b, v) => (p[v] > p[b] ? v : b), variants[0]);
    return { arms, pRpv, pConv, rpvBest: argmax(pRpv), convBest: argmax(pConv), n: list.length, enough: variants.every((v) => arms[v].n >= c.min) };
  };
  const global = group(clean, c.draws);
  const trap = global.convBest !== global.rpvBest && global.pConv[global.convBest] >= 0.8;

  // Trial break-even: trial->paid rate at which a trial arm's expected RPV matches the best non-trial arm.
  const breakeven = {};
  const others = variants.filter((v) => !trialArms.has(v));
  for (const t of variants.filter((v) => trialArms.has(v))) {
    const a = global.arms[t];
    const bestOther = Math.max(0, ...others.map((v) => global.arms[v].rpv));
    const perRate = a.n ? (a.trials * c.prices.monthly * c.months) / a.n : 0;
    breakeven[t] = perRate ? (bestOther - a.cashRpv) / perRate : null;
  }

  const split = Array.isArray(c.split) && c.split.length === (c.variants || []).length ? c.split : null;
  const props = variants.map((v) => {
    if (!split) return 1 / variants.length;
    const i = c.variants.indexOf(v);
    return (i >= 0 ? split[i] : 100 - split.reduce((x, y) => x + y, 0)) / 100;
  });
  const srm = srmPValue(variants.map((v) => global.arms[v].n), props);

  const segments = [];
  for (const d of c.by) {
    for (const val of [...new Set(clean.map((u) => u.attrs[d]).filter((x) => x != null))].sort()) {
      const g = group(clean.filter((u) => u.attrs[d] === val), Math.min(c.draws, 2000));
      g.dim = d; g.value = val;
      g.differs = g.enough && g.pRpv[g.rpvBest] >= 0.9 && g.rpvBest !== global.rpvBest;
      segments.push(g);
    }
  }
  const pW = global.pRpv[global.rpvBest];
  let verdict;
  if (srm < 0.001) verdict = 'DO_NOT_DECIDE_SRM';
  else if (drift.size) verdict = 'DO_NOT_DECIDE_PRICE_DRIFT';
  else if (pW >= c.threshold && global.enough) verdict = 'WINNER';
  else verdict = 'INCONCLUSIVE';
  return { cfg: c, identities: users.length, mixed: users.length - clean.length, variants, global, trap, breakeven, srm, drift: [...drift], segments, verdict };
}

function fmt(r) {
  const c = r.cfg;
  const pc = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
  const $ = (x) => `$${x.toFixed(2)}`;
  const name = (v) => (v === c.control ? `${v}(ctl)` : v);
  const g = r.global;
  const hasTrial = Object.keys(r.breakeven).length > 0;
  const out = [`${c.feature || 'paywall'} | visitors ${r.identities} (mixed excl ${r.mixed}) | horizon ${c.months > 1 ? `${c.months} mo for monthly` : 'first charge'} | min ${c.min}/arm`];
  out.push(`SRM p=${r.srm < 0.001 ? r.srm.toExponential(1) + ' !! BROKEN SPLIT' : r.srm.toFixed(3) + ' ok'} | prices ${r.drift.length ? `!! DRIFT seen ${r.drift.map($).join(',')}` : 'ok'}${hasTrial ? ` | trial->paid ${pc(c.trial_to_paid, 0)} ${/ASSUMPTION/.test(c.trial_to_paid_source) ? 'ASSUMPTION' : '(given)'}` : ''}`);
  for (const v of r.variants) {
    const a = g.arms[v];
    out.push(`${name(v).padEnd(20)} n=${String(a.n).padStart(5)} sub=${pc(a.rate).padStart(6)} RPV cash ${$(a.cashRpv)} exp ${$(a.rpv)} | P(best RPV) ${pc(g.pRpv[v]).padStart(6)} P(best conv) ${pc(g.pConv[v]).padStart(6)}`);
  }
  if (r.trap) out.push(`!! TRAP: ${g.convBest} wins conversion (P=${pc(g.pConv[g.convBest])}) but ${g.rpvBest} wins revenue/visitor (P=${pc(g.pRpv[g.rpvBest])}). Decide on RPV.`);
  for (const [t, be] of Object.entries(r.breakeven)) {
    out.push(be == null ? `${t}: no trial starts yet` : be > 1 ? `${t}: cannot win on RPV even at 100% trial->paid` : `${t}: beats best paid arm only if trial->paid > ${pc(Math.max(0, be), 0)}`);
  }
  for (const s of r.segments.slice(0, 4)) {
    out.push(`${s.dim}=${s.value} n=${s.n} best RPV=${s.rpvBest} P=${pc(s.pRpv[s.rpvBest])}${!s.enough ? ' (low sample)' : s.differs ? ' ** DIFFERS' : ''} :: ${r.variants.map((v) => `${v} ${$(s.arms[v].rpv)}`).join(' | ')}`);
  }
  const W = g.rpvBest;
  const msg = {
    DO_NOT_DECIDE_SRM: 'DO NOT DECIDE: sample ratio mismatch. Fix bucketing first (ship.js will refuse).',
    DO_NOT_DECIDE_PRICE_DRIFT: 'DO NOT DECIDE: revenue values outside the locked prices (price changed mid-test?). ship.js will refuse.',
    WINNER: `WINNER on RPV: ${W} (P=${pc(g.pRpv[W])})${r.cfg.trial_variants?.includes(W) ? ' — trial arm: ship needs --ack-trial-assumption' : ''}. next: ship.js --${W === c.control ? 'control' : `variant ${W}`} (dry-run)`,
    INCONCLUSIVE: `INCONCLUSIVE on RPV (leader ${W} P=${pc(g.pRpv[W])}${g.enough ? '' : ', below min sample'}). Keep running; do not decide on conversion alone.`,
  };
  out.push(msg[r.verdict]);
  return out.slice(0, 15).join('\n');
}

function flagsmithLine(s) {
  const id = s.paywall && s.paywall.metric_ids && s.paywall.metric_ids.revenue;
  if (!s.experiment_id || !id) return 'Flagsmith: revenue metric not attached (metrics.js --apply)';
  const jq = `.results.payload.metrics[]? | select(.metric_id == ${id}) | .inference`;
  const inf = L.fs(['api', L.envPath(`experiments/${s.experiment_id}/results/`), '-X', 'GET', '--jq', jq], { allowFail: true });
  if (!inf || inf.__error || typeof inf !== 'object') return 'Flagsmith: no Sum(revenue) inference yet (lifecycle results.js refreshes; needs >=50 identities/arm)';
  return `Flagsmith Sum(${s.paywall.revenue_event}): ${Object.entries(inf).map(([k, v]) => (v ? `${k} lift ${L.signed(v.lift)} win ${L.pct(v.chance_to_win)}` : `${k} n/a`)).join(' | ')}`;
}

async function main() {
  const a = L.args();
  const s = L.readState() || {};
  const p = s.paywall || {};
  let text;
  if (a.file) text = fs.readFileSync(a.file, 'utf8');
  else {
    const url = a.url || (s.app_url && `${s.app_url.replace(/\/$/, '')}/api/events/export`);
    if (!url) L.die('pass --file events.jsonl or --url <app>/api/events/export');
    const res = await fetch(url);
    if (!res.ok) L.die(`GET ${url} -> HTTP ${res.status}`);
    text = await res.text();
  }
  const records = text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
  const num = (k) => (a[k] != null ? Number(a[k]) : undefined);
  const cfg = { ...p, feature: a.feature || s.feature || 'paywall_layout', control: a.control || s.control || 'monthly_first', variants: s.variants, split: s.split };
  if (!cfg.trial_variants) cfg.trial_variants = [...new Set(records.filter((r) => r && /trial/i.test(r.variant || '')).map((r) => r.variant))];
  if (a['trial-to-paid'] != null) { cfg.trial_to_paid = num('trial-to-paid'); cfg.trial_to_paid_source = 'given via --trial-to-paid'; }
  for (const k of ['months', 'min', 'draws', 'seed']) if (a[k] != null) cfg[k] = num(k);
  if (a.by) cfg.by = String(a.by).split(',');
  for (const k of Object.keys(cfg)) if (cfg[k] === undefined) delete cfg[k];
  const r = analyze(records, cfg);
  if (!r.variants.length) L.die(`no ${cfg.view_event || 'paywall_view'} records with experiment "${cfg.feature}" in the event log`);
  let text2 = fmt(r);
  if (a.flagsmith) text2 = text2.split('\n').slice(0, 14).concat(flagsmithLine(s)).join('\n');
  console.log(text2);
  if (s.paywall) {
    const g = r.global;
    L.writeState({ paywall: { ...s.paywall, analysis: { at: new Date().toISOString(), verdict: r.verdict, srm_p: +r.srm.toPrecision(3), drift: r.drift,
      rpv_best: g.rpvBest, p_rpv: +g.pRpv[g.rpvBest].toFixed(3), conv_best: g.convBest, trap: r.trap, trial_to_paid: r.cfg.trial_to_paid,
      breakeven: r.breakeven, segments: r.segments.filter((x) => x.differs).map((x) => ({ trait: x.dim, value: x.value, variant: x.rpvBest, p: +x.pRpv[x.rpvBest].toFixed(3) })) } } });
  }
}

module.exports = { analyze, fmt, srmPValue, probBestRpv, drawRpv };
if (require.main === module) main();
