// revenue.js math: RPV, expected value for trial arms, P(best), trap, SRM, price drift. Run: node --test tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { analyze, fmt, srmPValue, probBestRpv, drawRpv } = require('../scripts/revenue');

const FIX = path.join(__dirname, '..', 'assets', 'fixture-paywall-events.jsonl');
const records = fs.readFileSync(FIX, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const CFG = { feature: 'paywall_layout', control: 'monthly_first', variants: ['annual_first', 'trial_7d'], trial_variants: ['trial_7d'] };
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('fixture: RPV, subscribe rate, filtering and edge cases', () => {
  const r = analyze(records, CFG);
  assert.deepStrictEqual(r.variants, ['monthly_first', 'annual_first', 'trial_7d']);
  assert.strictEqual(r.mixed, 1);
  assert.strictEqual(r.identities, 3302); // experiment-1 record filtered out
  const g = r.global.arms;
  close(g.annual_first.rpv, (23 * 39.99 + 17 * 4.99) / 1100);
  close(g.monthly_first.rate, 86 / 1100);
  close(g.trial_7d.cashRpv, 0); // visitor_early's pre-view revenue is ignored
  close(g.trial_7d.rpv, (142 * 0.4 * 4.99) / 1101);
});

test('trap: conversion winner != revenue winner, and verdict', () => {
  const r = analyze(records, CFG);
  assert.strictEqual(r.global.convBest, 'trial_7d');
  assert.strictEqual(r.global.rpvBest, 'annual_first');
  assert.ok(r.trap);
  assert.strictEqual(r.verdict, 'WINNER');
  const eu = r.segments.find((s) => s.value === 'EU');
  assert.strictEqual(eu.rpvBest, 'monthly_first');
  assert.ok(eu.differs);
  const text = fmt(r);
  assert.ok(text.split('\n').length <= 15);
  assert.match(text, /TRAP/);
  assert.match(text, /ASSUMPTION/);
});

test('trial expected value scales with trial->paid rate and horizon; break-even rate', () => {
  const recs = [];
  for (let i = 0; i < 200; i++) {
    const v = i < 100 ? 'pay' : 'trial';
    const id = `u${i}`;
    recs.push({ ts: '2026-01-01T00:00:00Z', type: 'paywall_view', identity: id, variant: v });
    if (v === 'pay' && i < 10) recs.push({ ts: '2026-01-01T00:00:01Z', type: 'subscription_revenue', identity: id, variant: v, value: 4.99 });
    if (v === 'trial' && i < 130) recs.push({ ts: '2026-01-01T00:00:01Z', type: 'paywall_subscribe', identity: id, variant: v }); // no $0 event
  }
  const base = { control: 'pay', variants: ['trial'], trial_variants: ['trial'], min: 1, by: [] };
  const r = analyze(recs, { ...base, trial_to_paid: 0.4 });
  close(r.global.arms.trial.rpv, (30 * 0.4 * 4.99) / 100);
  close(r.global.arms.pay.rpv, (10 * 4.99) / 100);
  close(r.breakeven.trial, 10 / 30); // 30 trials must yield 10 payers
  const r3 = analyze(recs, { ...base, trial_to_paid: 0.4, months: 3 });
  close(r3.global.arms.trial.rpv, (30 * 0.4 * 4.99 * 3) / 100);
  close(r3.global.arms.pay.rpv, (10 * 4.99 * 3) / 100);
});

test('P(best RPV): equal arms ~50/50, clearly better arm ~1; draws are unbiased', () => {
  const { rng } = require('../../flagsmith-segment-rollout/scripts/segments');
  const arm = (n, k, v) => ({ n, payers: Array(k).fill(v) });
  const eq = probBestRpv({ a: arm(1000, 50, 10), b: arm(1000, 50, 10) }, 4000, rng(1));
  assert.ok(Math.abs(eq.a - 0.5) < 0.05, JSON.stringify(eq));
  const big = probBestRpv({ a: arm(1000, 50, 10), b: arm(1000, 50, 30) }, 4000, rng(2));
  assert.ok(big.b > 0.99);
  const R = rng(3);
  let s = 0; for (let i = 0; i < 5000; i++) s += drawRpv(arm(1000, 100, 5), R);
  assert.ok(Math.abs(s / 5000 - (101 / 1002) * 5) < 0.01);
});

test('SRM p-value matches chi-square tail', () => {
  close(srmPValue([1100, 1000, 900], [1 / 3, 1 / 3, 1 / 3]), Math.exp(-10), 1e-9); // df=2: exp(-chi/2)
  close(srmPValue([1031, 969], [0.5, 0.5]), 0.16566, 1e-4); // chi=1.922, df=1
  assert.ok(srmPValue([1000, 1000], [0.5, 0.5]) > 0.99);
  const bad = records.filter((r) => !(r.variant === 'trial_7d' && r.region === 'EU'));
  const r = analyze(bad, CFG);
  assert.strictEqual(r.verdict, 'DO_NOT_DECIDE_SRM');
});

test('price drift (price changed mid-test) blocks the decision', () => {
  const extra = { ts: '2026-11-28T09:00:00Z', experiment: 'paywall_layout', identity: 'visitor_5', type: 'subscription_revenue', value: 5.99, variant: 'monthly_first' };
  const r = analyze([...records, extra], CFG);
  assert.deepStrictEqual(r.drift, [5.99]);
  assert.strictEqual(r.verdict, 'DO_NOT_DECIDE_PRICE_DRIFT');
});

test('shared event log: review_summary_label records (untagged) never enter paywall analysis', () => {
  const review = Array.from({ length: 300 }, (_, i) => ({ ts: '2026-11-28T00:00:00Z', identity: `visitor_${i}`, type: 'exposure', variant: 'ai_label', region: 'EU' }));
  const r = analyze([...records, ...review, ...review.map((x) => ({ ...x, type: 'checkout_started' }))], CFG);
  assert.strictEqual(r.identities, 3302);
  assert.ok(!r.variants.includes('ai_label'));
});
