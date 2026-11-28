// Guardrail evaluation from Flagsmith's per-metric results (read-only).
// Source of truth for semantics: Flagsmith/flagsmith api/experimentation/services.py + stats.py
//   results.payload.metrics[] = {metric_id, variants{key:{n,sum,sum_squares}}, inference{key:{lift,ci_low,ci_high,chance_to_win}}}
//   lift is relative to control; CI is lift +/- 1.96*se; chance_to_win is already flipped for direction "down" metrics.
// A guardrail BREACHES for an arm when P(regression > max_regression) > decision.guardrail_p (default 0.9),
// with regression = -lift (direction up) or +lift (direction down) and se = (ci_high - ci_low) / 3.92.
'use strict';
const L = require('./lib');
const { normCdf } = require('./stats');

function judge(g, inf, pMin) {
  if (!inf) return { status: 'n/a' };
  const reg = g.direction === 'down' ? inf.lift : -inf.lift;
  const se = Math.max(0, (inf.ci_high - inf.ci_low) / 3.92);
  const max = g.max_regression ?? 0.1;
  const pBeyond = se > 0 ? normCdf((reg - max) / se) : reg > max ? 1 : 0;
  const pHarm = 1 - inf.chance_to_win;
  const status = pBeyond > pMin ? 'BREACH' : pHarm > pMin ? 'WARN' : 'ok';
  return { status, lift: inf.lift, ci_low: inf.ci_low, ci_high: inf.ci_high, pHarm, pBeyond };
}

// opts: {variants: [keys to check], results: [{metric_id, inference}], attached: [metric ids], ids: {event: id}}
function evaluate(s, proto, opts = {}) {
  const gs = (proto && proto.guardrails) || [];
  const out = { rows: [], lines: [], breaches: [], unmeasured: [] };
  if (!gs.length) return out;
  const pMin = (proto.decision && proto.decision.guardrail_p) || 0.9;
  const variants = opts.variants || s.variants || [];
  let ids = { ...(s.guardrail_ids || {}), ...(opts.ids || {}) };
  if (gs.some((g) => !ids[g.event])) {
    const list = L.api('GET', L.envPath('experiment-metrics/?page_size=100'), undefined, '[.results[]? | {id, event: .definition.event, aggregation}]') || [];
    for (const g of gs) if (!ids[g.event]) { const m = list.find((x) => x.event === g.event && x.aggregation === g.aggregation); if (m) ids[g.event] = m.id; }
  }
  const attached = new Set(opts.attached || (s.experiment_id ? L.api('GET', L.envPath(`experiments/${s.experiment_id}/`), undefined, '[.metrics[]?.metric]') || [] : []));
  const results = opts.results !== undefined ? opts.results : (s.experiment_id
    ? L.api('GET', L.envPath(`experiments/${s.experiment_id}/results/`), undefined, '.results | if . == null then [] else [.payload.metrics[]? | {metric_id, inference}] end') || []
    : []);
  for (const g of gs) {
    const bad = g.direction === 'down' ? 'up' : 'down';
    const head = `GUARDRAIL ${g.event} (${bad}=bad, max ${Math.round((g.max_regression ?? 0.1) * 100)}%)`;
    const id = ids[g.event];
    if (!id || !attached.has(id)) {
      out.unmeasured.push(g.event);
      out.lines.push(`${head}: NOT ATTACHED to experiment -> guardrails.js --apply (cannot verify)`);
      continue;
    }
    const m = results.find((x) => x.metric_id === id);
    const parts = [];
    for (const v of variants) {
      const r = { event: g.event, variant: v, ...judge(g, m && m.inference && m.inference[v], pMin) };
      out.rows.push(r);
      if (r.status === 'BREACH') out.breaches.push(r);
      parts.push(r.status === 'n/a' ? `${v} n/a (insufficient data)` : `${v} ${L.signed(r.lift)} [${L.signed(r.ci_low)},${L.signed(r.ci_high)}] P(harm) ${L.pct(r.pHarm, 0)} ${r.status}`);
    }
    out.lines.push(`${head}: ${parts.join(' | ')}`);
  }
  return out;
}

// Gate helper for complete / ship: refuses (exit 4, audited) on BREACH or unmeasured guardrail for `variant`,
// unless --override-guardrail "<reason>". Returns evidence for the caller's audit entry.
function enforce(a, s, action, variant) {
  const found = L.findProtocol(s);
  if (!found || !(found.p.guardrails || []).length || !variant) return { guardrails: 'none' };
  const r = evaluate(s, found.p, { variants: [variant] });
  for (const l of r.lines) console.log(l);
  const reasons = [...r.breaches.map((b) => `${b.event} regresses beyond max for ${b.variant} (P=${(b.pBeyond * 100).toFixed(0)}%)`), ...r.unmeasured.map((e) => `${e} not measured`)];
  const evidence = { variant, guardrails: r.rows.map((x) => ({ event: x.event, status: x.status, lift: x.lift, p_beyond: x.pBeyond })), unmeasured: r.unmeasured };
  if (!reasons.length) return evidence;
  const why = a['override-guardrail'];
  if (!why || why === true) L.refuse(action, [...reasons, 'override only with --override-guardrail "<reason>"'], evidence);
  console.log(`GUARDRAIL OVERRIDE: ${why}`);
  return { ...evidence, override: why, override_reasons: reasons };
}

module.exports = { evaluate, enforce, judge };
