// Run: node --test tests/   (from the skill folder)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { analyze, probBest, rng } = require('../scripts/segments');

const fixture = path.join(__dirname, '..', 'assets', 'fixture-events.jsonl');
const records = fs.readFileSync(fixture, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const r = analyze(records, { metric: 'add_to_cart', min: 100, threshold: 0.9, draws: 20000, seed: 7 });
const seg = (d, v) => r.segments.find((g) => g.dim === d && g.value === v);

test('global best is control (no_label)', () => {
  assert.strictEqual(r.global.best, 'no_label');
});

test('EU flagged: ai_label_verified differs from global with high P(best)', () => {
  const eu = seg('region', 'EU');
  assert.strictEqual(eu.best, 'ai_label_verified');
  assert.ok(eu.pBest > 0.9, `pBest ${eu.pBest}`);
  assert.strictEqual(eu.differs, true);
});

test('NA and device segments are not flagged', () => {
  assert.strictEqual(seg('region', 'NA').differs, false);
  assert.strictEqual(seg('device', 'mobile').differs, false);
  assert.strictEqual(seg('device', 'desktop').differs, false);
});

test('mixed-variant identity excluded; pre-exposure conversion ignored', () => {
  assert.strictEqual(r.mixed, 1);
  const eu = seg('region', 'EU');
  assert.strictEqual(eu.arms.ai_label.n, 151); // 150 + visitor_early
  assert.strictEqual(eu.arms.ai_label.c, 5); // visitor_early's earlier add_to_cart not counted
});

test('minimum-sample guard suppresses recommendation', () => {
  const strict = analyze(records, { min: 200, draws: 5000, seed: 1 });
  assert.strictEqual(strict.segments.find((g) => g.value === 'EU').differs, false);
});

test('probBest sane: identical arms ~ even, clear winner ~ 1', () => {
  const even = probBest({ a: { n: 1000, c: 100 }, b: { n: 1000, c: 100 } }, 20000, rng(3));
  assert.ok(Math.abs(even.a - 0.5) < 0.03);
  const clear = probBest({ a: { n: 1000, c: 50 }, b: { n: 1000, c: 150 } }, 5000, rng(3));
  assert.ok(clear.b > 0.999);
});

test('CLI output is compact (<= 15 lines) and recommends EU override', () => {
  const out = execFileSync('node', [path.join(__dirname, '..', 'scripts', 'segments.js'), '--file', fixture, '--metric', 'add_to_cart'], {
    encoding: 'utf8',
    env: { ...process.env, FLAGSMITH_EXPERIMENT_STATE: path.join(__dirname, 'no-such-state.json') },
  });
  const lines = out.trim().split('\n');
  assert.ok(lines.length <= 15, `${lines.length} lines`);
  assert.match(out, /RECOMMEND: global=no_label; segment override\(s\): region=EU -> ai_label_verified/);
});

test('shared event log: paywall_layout records are ignored (no false "mixed" identities)', () => {
  // Same identities also see the paywall experiment (tagged experiment:"paywall_layout"), as in the live app log.
  const pw = records.filter((x) => x.type === 'exposure').map((x) => ({ ...x, experiment: 'paywall_layout', variant: 'annual_first', type: 'exposure' }));
  const mixedLog = [...records, ...pw, ...pw.slice(0, 50).map((x) => ({ ...x, type: 'add_to_cart' }))];
  const m = analyze(mixedLog, { metric: 'add_to_cart', min: 100, draws: 5000, seed: 7 });
  assert.strictEqual(m.mixed, 1);
  assert.deepStrictEqual(m.variants, ['ai_label', 'ai_label_verified', 'no_label']);
  assert.strictEqual(m.global.best, 'no_label');
  const p = analyze(mixedLog, { feature: 'paywall_layout', metric: 'add_to_cart', min: 1, draws: 1000 });
  assert.deepStrictEqual(p.variants, ['annual_first']);
});
