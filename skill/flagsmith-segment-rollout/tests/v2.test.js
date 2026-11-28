// v2: protocol validate (each silent failure), guardrail refusal + override, audit trail, SRM, protocol init.
// Run: node --test tests/*.test.js   (no keys, fake CLI)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { srmPValue, plannedShares, normCdf } = require('../scripts/stats');
const { judge } = require('../scripts/guard');

const S = path.join(__dirname, '..', 'scripts');
const FAKE = path.join(__dirname, 'fake-v2.js');
fs.chmodSync(FAKE, 0o755);
const NAME = 'review label test';

const PROTO = {
  name: NAME, flag: 'review_summary_label', control: 'no_label', variants: ['ai_label', 'ai_label_verified'],
  primary: { event: 'add_to_cart', aggregation: 'occurrence', direction: 'up' },
  secondary: [],
  guardrails: [{ event: 'checkout_started', aggregation: 'occurrence', direction: 'up', max_regression: 0.1 }],
  segments: ['region'], min_per_variant: 200, decision: { min_p_best: 0.95, segment_min_p: 0.9, guardrail_p: 0.9 },
};
const GOOD = {
  'app/lib.ts': 'export const EVENT_ATC = "add_to_cart";\nexport const EVENT_CHECKOUT = "checkout_started";\n',
  'app/client.tsx': "<FlagsmithProvider options={{ identity: visitor.id }} />\nconst flag = useExperiment('review_summary_label');\nconst v = flag.variant === 'ai_label' ? 'AI' : flag.variant === 'ai_label_verified' ? 'AIV' : 'no_label';\ntrack(EVENT_ATC);\n",
  'app/sim.ts': "import Flagsmith from 'flagsmith-nodejs';\nconst f = await flagsmith.getExperimentFlag(key, id, traits);\nflagsmith.trackEvent('add_to_cart', { identifier: id });\nawait flagsmith.close();\n",
};

function sandbox(files = GOOD, proto = PROTO, db = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), c); }
  fs.mkdirSync(path.join(dir, 'experiments'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'experiments', `${proto.flag}.protocol.json`), JSON.stringify(proto));
  const dbFile = path.join(dir, '.fake.json');
  fs.writeFileSync(dbFile, JSON.stringify({
    calls: [],
    feature: { default_value: 'no_label', variants: [{ key: 'ai_label', value: 'ai_label' }, { key: 'ai_label_verified', value: 'ai_label_verified' }] },
    metrics: [{ id: 7, name: 'add_to_cart', aggregation: 'occurrence', direction: 'up', event: 'add_to_cart' }],
    experiment: { status: 'running', metrics: [{ metric: 7, aggregation: 'occurrence', direction: 'up' }] },
    results: [],
    ...db,
  }));
  const env = { ...process.env, FLAGSMITH_BIN: FAKE, FAKE_DB: dbFile, FLAGSMITH_API_KEY: 'test', FLAGSMITH_PROJECT_ID: '1', FLAGSMITH_ENVIRONMENT_KEY: 'abcdefghijklmnopqrstuv' };
  delete env.FLAGSMITH_EXPERIMENT_STATE; delete env.FLAGSMITH_AUDIT_FILE;
  const run = (script, args = []) => { const r = spawnSync('node', [path.join(S, script), ...args], { cwd: dir, env, encoding: 'utf8' }); return { code: r.status, out: (r.stdout + r.stderr).trim() }; };
  const stateFile = path.join(dir, '.flagsmith-experiment.json');
  const state = (p) => { if (p) fs.writeFileSync(stateFile, JSON.stringify({ ...(fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {}), ...p })); return JSON.parse(fs.readFileSync(stateFile, 'utf8')); };
  const audit = () => (fs.existsSync(path.join(dir, '.flagsmith-audit.jsonl')) ? fs.readFileSync(path.join(dir, '.flagsmith-audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const fake = () => JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  const validate = (...extra) => run('protocol.js', ['validate', `experiments/${proto.flag}.protocol.json`, '--path', 'app', ...extra]);
  return { dir, run, state, audit, fake, validate };
}
const withFile = (f, c) => ({ ...GOOD, [f]: c });

// ---- protocol validate: one fixture per silent failure ----
test('validate PASS on correct instrumentation (<=15 lines)', () => {
  const r = sandbox().validate('--offline');
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /validate: PASS/);
  assert.ok(r.out.split('\n').length <= 15);
});

test('validate FAIL: event name case mismatch is caught (Flagsmith drops it silently)', () => {
  const r = sandbox(withFile('app/lib.ts', 'export const EVENT_ATC = "Add_To_Cart";\nexport const EVENT_CHECKOUT = "checkout_started";\n')).validate('--offline');
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /\[FAIL\] event-names: .*Add_To_Cart vs add_to_cart/);
});

test('validate FAIL: guardrail event never fired', () => {
  const r = sandbox(withFile('app/lib.ts', 'export const EVENT_ATC = "add_to_cart";\n')).validate('--offline');
  assert.match(r.out, /\[FAIL\] events: .*guardrail checkout_started/);
});

test('validate FAIL: variant key without a code branch', () => {
  const r = sandbox(withFile('app/client.tsx', GOOD['app/client.tsx'].replace("'ai_label_verified'", "'ai_verified'"))).validate('--offline');
  assert.match(r.out, /\[FAIL\] variants: no code branch for: ai_label_verified/);
});

test('validate FAIL: anonymous getExperimentFlag (no identify first)', () => {
  const r = sandbox(withFile('app/sim.ts', "const f = await flagsmith.getExperimentFlag('review_summary_label');\nflagsmith.trackEvent('add_to_cart');\nawait flagsmith.close();\n")).validate('--offline');
  assert.match(r.out, /\[FAIL\] exposure: anonymous exposures are dropped: sim.ts:1/);
  const ok = sandbox(withFile('app/sim.ts', "flagsmith.identify(id);\nconst f = await flagsmith.getExperimentFlag('review_summary_label');\n")).validate('--offline');
  assert.match(ok.out, /\[PASS\] exposure/);
});

test('validate FAIL: server code never flushes buffered events', () => {
  const r = sandbox(withFile('app/sim.ts', GOOD['app/sim.ts'].replace('await flagsmith.close();\n', ''))).validate('--offline');
  assert.match(r.out, /\[FAIL\] flush: .*sim.ts/);
});

test('validate FAIL: Sum metric event tracked without value; PASS with value', () => {
  const proto = { ...PROTO, secondary: [{ event: 'subscription_revenue', aggregation: 'sum', direction: 'up' }] };
  const lib = GOOD['app/lib.ts'] + 'export const EVENT_REV = "subscription_revenue";\n';
  const bad = sandbox({ ...GOOD, 'app/lib.ts': lib, 'app/pay.tsx': 'track(EVENT_REV);\n' }, proto).validate('--offline');
  assert.match(bad.out, /\[FAIL\] value\(subscription_revenue\): sum metric but no value passed at pay.tsx:1/);
  const good = sandbox({ ...GOOD, 'app/lib.ts': lib, 'app/pay.tsx': 'track(EVENT_REV, due);\n' }, proto).validate('--offline');
  assert.match(good.out, /\[PASS\] value\(subscription_revenue\)/);
});

test('validate FAIL: plan price constant differs from protocol (paywall)', () => {
  const proto = { ...PROTO, prices: { monthly: 4.99, annual: 39.99 } };
  const r = sandbox({ ...GOOD, 'app/plans.ts': 'monthly: { price: 5.99 },\nannual: { price: 39.99 },\nproduct: { price: 249 },\n' }, proto).validate('--offline');
  assert.match(r.out, /\[FAIL\] prices: price drift vs protocol: 4.99 missing, 5.99 not in protocol/);
  assert.doesNotMatch(r.out, /249/);
});

test('validate FAIL: control also listed as a variant / reserved key', () => {
  const r = sandbox(GOOD, { ...PROTO, variants: ['no_label', 'control'] }).validate('--offline');
  assert.match(r.out, /\[FAIL\] protocol: .*reserved.*also a variant/);
});

test('validate live (read-only): unkeyed variant (#126), missing key, guardrail metric not attached', () => {
  const t = sandbox(GOOD, PROTO, { feature: { default_value: 'no_label', variants: [{ key: 'ai_label', value: 'ai_label' }, { key: null, value: 'ai_label_verified' }] } });
  t.state({ feature: 'review_summary_label', experiment_name: NAME, experiment_id: 3 });
  const r = t.validate();
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /\[FAIL\] live-flag: 1 unkeyed variant.*#126.*missing keys ai_label_verified/);
  assert.match(r.out, /\[FAIL\] live-metrics: exp 3 \(running\): checkout_started not attached \(guardrails.js --apply\)/);
  assert.ok(!t.fake().calls.some((c) => / -X (POST|PUT|PATCH|DELETE)/.test(c)), 'validate is read-only');
});

// ---- guardrails ----
test('judge: breach / warn / ok, direction-aware', () => {
  const g = { direction: 'up', max_regression: 0.1 };
  assert.strictEqual(judge(g, { lift: -0.25, ci_low: -0.35, ci_high: -0.15, chance_to_win: 0.001 }, 0.9).status, 'BREACH');
  assert.strictEqual(judge(g, { lift: -0.05, ci_low: -0.09, ci_high: -0.01, chance_to_win: 0.01 }, 0.9).status, 'WARN');
  assert.strictEqual(judge(g, { lift: 0.02, ci_low: -0.05, ci_high: 0.09, chance_to_win: 0.7 }, 0.9).status, 'ok');
  // direction down (lower is better): a +25% rise is the regression; Flagsmith already flipped chance_to_win
  assert.strictEqual(judge({ direction: 'down', max_regression: 0.1 }, { lift: 0.25, ci_low: 0.15, ci_high: 0.35, chance_to_win: 0.001 }, 0.9).status, 'BREACH');
  assert.strictEqual(judge(g, undefined, 0.9).status, 'n/a');
});

const BREACH_DB = {
  metrics: [{ id: 7, name: 'add_to_cart', aggregation: 'occurrence', direction: 'up', event: 'add_to_cart' }, { id: 8, name: 'checkout_started', aggregation: 'occurrence', direction: 'up', event: 'checkout_started' }],
  experiment: { status: 'running', metrics: [{ metric: 7, aggregation: 'occurrence', direction: 'up' }, { metric: 8, aggregation: 'occurrence', direction: 'up' }] },
  results: [{ metric_id: 8, inference: { ai_label: { lift: -0.3, ci_low: -0.4, ci_high: -0.2, chance_to_win: 0.0001 }, ai_label_verified: { lift: 0.01, ci_low: -0.05, ci_high: 0.07, chance_to_win: 0.6 } } }],
};
const ST = { experiment_name: NAME, feature: 'review_summary_label', control: 'no_label', variants: ['ai_label', 'ai_label_verified'], experiment_id: 3, variant_ids: { ai_label: 101, ai_label_verified: 102 }, status: 'running', instrumented: true, environment_name: 'Development' };

test('complete REFUSES on guardrail breach even with --confirm; refusal is audited', () => {
  const t = sandbox(GOOD, PROTO, BREACH_DB);
  t.state(ST);
  const r = t.run('experiment.js', ['complete', '--variant', 'ai_label', '--confirm', NAME]);
  assert.strictEqual(r.code, 4, r.out);
  assert.match(r.out, /GUARDRAIL checkout_started \(down=bad, max 10%\): ai_label -30.0% \[-40.0%,-20.0%\] P\(harm\) 100% BREACH/);
  assert.match(r.out, /REFUSED complete: checkout_started regresses beyond max for ai_label/);
  assert.ok(!t.fake().calls.some((c) => c.includes('complete/')), 'never called complete');
  const last = t.audit().pop();
  assert.deepStrictEqual([last.action, last.decision, last.experiment], ['complete', 'refused', NAME]);
  assert.strictEqual(last.evidence.guardrails[0].status, 'BREACH');
});

test('complete with --override-guardrail "<reason>" proceeds and logs the override', () => {
  const t = sandbox(GOOD, PROTO, BREACH_DB);
  t.state(ST);
  const r = t.run('experiment.js', ['complete', '--variant', 'ai_label', '--override-guardrail', 'checkout drop is a tracking bug, see #42', '--confirm', NAME]);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /OK status=completed/);
  const acts = t.audit().map((x) => `${x.action}:${x.decision}`);
  assert.deepStrictEqual(acts.slice(-2), ['complete:allowed', 'guardrail-override:allowed']);
  assert.strictEqual(t.audit().pop().reasons[0], 'checkout drop is a tracking bug, see #42');
});

test('complete allowed for a healthy arm; unmeasured guardrail refuses', () => {
  const t = sandbox(GOOD, PROTO, BREACH_DB);
  t.state(ST);
  assert.match(t.run('experiment.js', ['complete', '--variant', 'ai_label_verified']).out, /ai_label_verified \+1.0% .* ok[\s\S]*DRY-RUN/);
  const u = sandbox(GOOD, PROTO);
  u.state(ST);
  const r = u.run('experiment.js', ['complete', '--variant', 'ai_label_verified', '--confirm', NAME]);
  assert.strictEqual(r.code, 4);
  assert.match(r.out, /NOT ATTACHED[\s\S]*REFUSED complete: checkout_started not measured/);
});

test('ship-segment REFUSES on guardrail breach for the override arm', () => {
  const t = sandbox(GOOD, PROTO, { ...BREACH_DB, experiment: { ...BREACH_DB.experiment, status: 'completed' } });
  t.state({ ...ST, status: 'completed', decision: { global: 'control' } });
  const r = t.run('ship-segment.js', ['--trait', 'region', '--value', 'EU', '--variant', 'ai_label', '--confirm', NAME]);
  assert.strictEqual(r.code, 4, r.out);
  assert.match(r.out, /REFUSED ship-segment/);
  assert.strictEqual(t.audit().pop().decision, 'refused');
});

test('guardrails.js: dry-run, apply (prod needs --prod-ok), idempotent', () => {
  const t = sandbox(GOOD, PROTO);
  t.state({ ...ST, environment_name: 'Production' });
  const dry = t.run('guardrails.js');
  assert.match(dry.out, /would create "checkout_started"[\s\S]*would attach \(expected not_decrease\)[\s\S]*DRY-RUN/);
  assert.notStrictEqual(t.run('guardrails.js', ['--apply']).code, 0);
  assert.strictEqual(t.audit().pop().decision, 'refused');
  const ap = t.run('guardrails.js', ['--apply', '--prod-ok']);
  assert.strictEqual(ap.code, 0, ap.out);
  assert.strictEqual(t.state().guardrail_ids.checkout_started, 501);
  const n = t.fake().calls.length;
  assert.match(t.run('guardrails.js', ['--apply', '--prod-ok']).out, /exists id 501[\s\S]*attached/);
  assert.ok(!t.fake().calls.slice(n).some((c) => c.includes('-X POST')), 'second apply is a no-op');
});

// ---- audit trail ----
test('audit: every gate outcome appends one JSON line with the CONTRACT fields', () => {
  const t = sandbox(GOOD, PROTO);
  t.state({ ...ST, environment_name: 'Production' });
  t.run('experiment.js', ['pause']);
  t.run('experiment.js', ['pause', '--confirm', NAME]);
  t.run('experiment.js', ['pause', '--confirm', NAME, '--prod-ok']);
  const a = t.audit();
  assert.deepStrictEqual(a.map((x) => x.decision), ['dry-run', 'refused', 'allowed']);
  for (const x of a) for (const k of ['ts', 'experiment', 'action', 'decision', 'reasons', 'actor', 'evidence']) assert.ok(k in x, k);
  assert.deepStrictEqual(a.map((x) => x.actor), ['agent', 'human', 'human']);
  assert.match(a[1].reasons[0], /production/);
});

test('start REFUSES when the protocol fails validate (audited)', () => {
  const t = sandbox(withFile('app/lib.ts', 'export const EVENT_ATC = "addToCart";\n'), PROTO, { experiment: { status: 'created', metrics: [] } });
  t.state({ ...ST, status: 'created' });
  const r = t.run('experiment.js', ['start', '--confirm', NAME]);
  assert.strictEqual(r.code, 4, r.out);
  assert.match(r.out, /REFUSED start: protocol validate failed/);
  assert.ok(!t.fake().calls.some((c) => c.includes('start/')));
  assert.strictEqual(t.audit().pop().action, 'start');
});

// ---- protocol init ----
test('protocol.js init --from writes state compatible with state.js; refuses overwrite', () => {
  const t = sandbox(GOOD, { ...PROTO, prices: { monthly: 4.99, annual: 39.99 }, trial_variants: [] });
  const r = t.run('protocol.js', ['init', '--from', 'experiments/review_summary_label.protocol.json']);
  assert.strictEqual(r.code, 0, r.out);
  const s = t.state();
  assert.deepStrictEqual([s.feature, s.control, s.metric_event, s.experiment_name, s.protocol], ['review_summary_label', 'no_label', 'add_to_cart', NAME, path.join('experiments', 'review_summary_label.protocol.json')]);
  assert.deepStrictEqual(s.paywall.prices, { monthly: 4.99, annual: 39.99 });
  assert.match(t.run('state.js').out, /phase: CREATE/);
  assert.match(t.run('protocol.js', ['init', '--from', 'experiments/review_summary_label.protocol.json']).out, /exists; pass --force/);
});

// ---- SRM ----
test('SRM: chi-square p-value and planned shares', () => {
  assert.ok(srmPValue([1000, 1000, 1000], [1 / 3, 1 / 3, 1 / 3]) > 0.99);
  assert.ok(srmPValue([1000, 1000, 800], [1 / 3, 1 / 3, 1 / 3]) < 0.001);
  const sh = plannedShares(['control', 'a', 'b'], 'control', ['a', 'b'], [25, 25]);
  assert.deepStrictEqual(sh.map((x) => +x.toFixed(2)), [0.5, 0.25, 0.25]);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
});

test('results.js flags SRM from exposures and prints guardrail status (offline file)', () => {
  const t = sandbox(GOOD, PROTO);
  t.state({ ...ST, metric_id: 7, split: [33.33, 33.33], guardrail_ids: { checkout_started: 8 } });
  const body = { results: { as_of: '2026-11-28T12:00:00Z', payload: { srm_p_value: null, metrics: [
    { metric_id: 7, variants: { control: { n: 1000, sum: 100 }, ai_label: { n: 1000, sum: 90 }, ai_label_verified: { n: 780, sum: 80 } }, inference: { ai_label: { lift: -0.1, ci_low: -0.3, ci_high: 0.1, chance_to_win: 0.2 }, ai_label_verified: { lift: 0.03, ci_low: -0.2, ci_high: 0.25, chance_to_win: 0.6 } } },
    BREACH_DB.results[0] ] } } };
  fs.writeFileSync(path.join(t.dir, 'r.json'), JSON.stringify(body));
  const r = t.run('results.js', ['--file', 'r.json']);
  assert.match(r.out, /SRM p=.*chi-square, planned 33\/33\/33\) !! BROKEN SPLIT/);
  assert.match(r.out, /GUARDRAIL checkout_started .*ai_label -30.0% .*BREACH/);
  assert.match(r.out, /verdict: DO NOT DECIDE \(SRM\).*GUARDRAIL BREACH: checkout_started@ai_label/);
  assert.ok(r.out.split('\n').length <= 15);
});
