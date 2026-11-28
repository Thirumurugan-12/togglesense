#!/usr/bin/env node
// SHIP a paywall decision with pricing-specific guards, then delegate to the lifecycle scripts
// (experiment.js complete / ship-segment.js), which add the --confirm "<name>" and --prod-ok gates.
// Refuses (even with --confirm) when: no fresh revenue.js analysis (<24h), SRM, price drift, a trial arm without
// --ack-trial-assumption, or shipping against the RPV leader without --against-rpv "<reason>".
// Usage: ship.js (--variant KEY | --control) [--segment region=EU] [--ack-trial-assumption] [--against-rpv "<reason>"]
//                [--confirm "<experiment name>"] [--prod-ok]
'use strict';
const { L, lifecycle } = require('./pw');

const a = L.args();
const s = L.requireState();
const p = s.paywall || L.die('no paywall config in state — run plan.js first');
const target = a.control ? s.control : a.variant;
if (!target || target === true) L.die('ship.js needs --variant KEY or --control');
const an = p.analysis;
const refuse = (m) => { console.log(`REFUSED: ${m}`); process.exit(4); };

if (!an || Date.now() - Date.parse(an.at) > 24 * 3600e3) refuse('no revenue.js analysis in the last 24h — run revenue.js first');
if (an.srm_p < 0.001) refuse(`sample ratio mismatch (p=${an.srm_p}). Results are untrustworthy; investigate bucketing`);
if (an.drift && an.drift.length) refuse(`revenue values outside locked prices (${an.drift.join(',')}). Never change prices mid-test; restart the test`);
if ((p.trial_variants || []).includes(target) && !a['ack-trial-assumption']) {
  const be = an.breakeven && an.breakeven[target];
  refuse(`${target} is a trial arm. Its revenue is modelled with trial->paid ${(an.trial_to_paid * 100).toFixed(0)}% (${p.trial_to_paid_source})${be != null ? `; it only beats the best paid arm above ${(be * 100).toFixed(0)}%` : ''}. The human must acknowledge -> --ack-trial-assumption`);
}
const seg = a.segment && String(a.segment).split('=');
const expected = seg ? (an.segments || []).find((x) => x.trait === seg[0] && x.value === seg[1])?.variant : an.rpv_best;
if (target !== expected && !a['against-rpv']) refuse(`${target} is not the RPV leader${seg ? ` for ${a.segment}` : ''} (${expected || 'none flagged'}). Pass --against-rpv "<reason>" if the human decides otherwise`);
if (an.verdict === 'INCONCLUSIVE' && !seg && !a['against-rpv']) refuse(`RPV result is inconclusive (P=${(an.p_rpv * 100).toFixed(1)}%). Keep running or pass --against-rpv "<reason>"`);

console.log(`paywall guards OK: ${target} | RPV leader ${an.rpv_best} P=${(an.p_rpv * 100).toFixed(1)}%${an.trap ? ` | note: conversion leader was ${an.conv_best}` : ''}${a['against-rpv'] ? ` | override: ${a['against-rpv']}` : ''}`);
const pass = [];
if (a.confirm) pass.push('--confirm', a.confirm);
if (a['prod-ok']) pass.push('--prod-ok');
const r = seg
  ? lifecycle('ship-segment.js', ['--trait', seg[0], '--value', seg[1], '--variant', target, ...pass])
  : lifecycle('experiment.js', ['complete', ...(target === s.control ? ['--control'] : ['--variant', target]), ...pass]);
console.log(r.out);
if (r.code === 0 && a.confirm === s.experiment_name) L.writeState({ paywall: { ...L.readState().paywall, shipped: { target, segment: a.segment || null, at: new Date().toISOString(), against_rpv: a['against-rpv'] || null } } });
process.exit(r.code || 0);
