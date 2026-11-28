// plan.js state writing, metrics.js (dry-run/apply/idempotent/prod gate/skip), ship.js guards — against a fake CLI.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const S = path.join(__dirname, '..', 'scripts');
const FAKE = path.join(__dirname, 'fake-flagsmith.js');
fs.chmodSync(FAKE, 0o755);
const FIX = path.join(__dirname, '..', 'assets', 'fixture-paywall-events.jsonl');
const NAME = 'paywall test';

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'paywall.js'), "track('paywall_view'); track('paywall_subscribe'); track('subscription_revenue', {value})\n");
  execFileSync('git', ['add', '.'], { cwd: dir });
  const env = { ...process.env, FLAGSMITH_BIN: FAKE, FAKE_DB: path.join(dir, '.fake.json'), FLAGSMITH_API_KEY: 'test', FLAGSMITH_PROJECT_ID: '1', FLAGSMITH_ENVIRONMENT_KEY: 'abcdefghijklmnopqrstuv' };
  delete env.FLAGSMITH_EXPERIMENT_STATE;
  const run = (script, args = [], extra = {}) => {
    const r = spawnSync('node', [path.join(S, script), ...args], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
    return { code: r.status, out: (r.stdout + r.stderr).trim() };
  };
  const file = path.join(dir, '.flagsmith-paywall.json');
  const state = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const patch = (p) => fs.writeFileSync(file, JSON.stringify({ ...state(), ...p }));
  const calls = () => (fs.existsSync(env.FAKE_DB) ? JSON.parse(fs.readFileSync(env.FAKE_DB, 'utf8')).calls : []);
  return { dir, run, state, patch, calls };
}

test('plan.js writes lifecycle state + paywall config to its own state file', () => {
  const t = sandbox();
  assert.match(t.run('plan.js', ['--list']).out, /annual_vs_trial/);
  assert.notStrictEqual(t.run('plan.js', ['--playbook', 'nope', '--feature', 'x']).code, 0);
  const r = t.run('plan.js', ['--playbook', 'annual_vs_trial', '--feature', 'paywall_layout', '--name', NAME, '--prices', 'monthly=4.99,annual=39.99']);
  assert.strictEqual(r.code, 0, r.out);
  assert.ok(r.out.split('\n').length <= 6);
  assert.ok(!fs.existsSync(path.join(t.dir, '.flagsmith-experiment.json')), 'must not clobber the default lifecycle state');
  const s = t.state();
  assert.strictEqual(s.experiment_name, NAME);
  assert.strictEqual(s.control, 'monthly_first');
  assert.deepStrictEqual(s.variants, ['annual_first', 'trial_7d']);
  assert.strictEqual(s.metric_event, 'paywall_subscribe');
  assert.strictEqual(s.phase, 'CREATE');
  assert.deepStrictEqual(s.paywall.prices, { monthly: 4.99, annual: 39.99 });
  assert.deepStrictEqual(s.paywall.trial_variants, ['trial_7d']);
  assert.strictEqual(s.paywall.revenue_event, 'subscription_revenue');
  assert.strictEqual(s.paywall.trial_to_paid, 0.4);
  assert.match(s.paywall.trial_to_paid_source, /ASSUMPTION/);
  assert.match(t.run('plan.js', ['--playbook', 'annual_first', '--feature', 'paywall_layout']).out, /exists/);
  t.run('plan.js', ['--playbook', 'free_trial', '--feature', 'f', '--trial-to-paid', '0.25', '--force']);
  assert.strictEqual(t.state().paywall.trial_to_paid, 0.25);
  assert.strictEqual(t.state().paywall.trial_to_paid_source, 'provided by human');
});

test('metrics.js: dry-run, apply, idempotent, skips uninstrumented events, prod gate', () => {
  const t = sandbox();
  t.run('plan.js', ['--playbook', 'annual_vs_trial', '--feature', 'paywall_layout', '--name', NAME]);
  t.patch({ experiment_id: 3, metric_id: 7 });
  const dry = t.run('metrics.js');
  assert.match(dry.out, /would create/);
  assert.match(dry.out, /DRY-RUN/);
  assert.ok(!t.calls().some((c) => c.includes('-X POST')), 'dry-run must not POST');
  const ap = t.run('metrics.js', ['--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  const posts = t.calls().filter((c) => c.includes('-X POST'));
  assert.strictEqual(posts.filter((c) => c.includes('experiment-metrics/')).length, 2); // Sum revenue + paywall_view count
  assert.strictEqual(posts.filter((c) => c.includes('experiments/3/metrics/')).length, 2);
  assert.strictEqual(t.state().paywall.metric_ids.revenue, 20);
  const n = t.calls().length;
  t.run('metrics.js', ['--apply']);
  assert.ok(!t.calls().slice(n).some((c) => c.includes('-X POST')), 'second apply is a no-op');

  const t2 = sandbox();
  t2.run('plan.js', ['--playbook', 'annual_first', '--feature', 'paywall_layout', '--name', NAME]);
  assert.match(t2.run('metrics.js').out, /subscription_refund\) down: SKIP/);
  t2.patch({ environment_name: 'Production' });
  const prod = t2.run('metrics.js', ['--apply']);
  assert.notStrictEqual(prod.code, 0);
  assert.match(prod.out, /--prod-ok/);
});

test('ship.js guards: analysis, SRM, trial ack, against-RPV, then delegates to lifecycle gates', () => {
  const t = sandbox();
  t.run('plan.js', ['--playbook', 'annual_vs_trial', '--feature', 'paywall_layout', '--name', NAME]);
  t.patch({ experiment_id: 3, feature_id: 10, variant_ids: { annual_first: 101, trial_7d: 102 }, instrumented: true, status: 'running', environment_name: 'Development' });
  assert.match(t.run('ship.js', ['--variant', 'annual_first']).out, /REFUSED paywall-ship: no revenue.js analysis/);
  const rev = t.run('revenue.js', ['--file', FIX]);
  assert.match(rev.out, /WINNER on RPV: annual_first/);
  assert.strictEqual(t.state().paywall.analysis.rpv_best, 'annual_first');

  const trial = t.run('ship.js', ['--variant', 'trial_7d', '--confirm', NAME]);
  assert.strictEqual(trial.code, 4);
  assert.match(trial.out, /trial arm.*--ack-trial-assumption/);
  assert.match(t.run('ship.js', ['--variant', 'trial_7d', '--ack-trial-assumption']).out, /not the RPV leader/);
  assert.match(t.run('ship.js', ['--control']).out, /not the RPV leader/);

  const dry = t.run('ship.js', ['--variant', 'annual_first']);
  assert.strictEqual(dry.code, 0, dry.out);
  assert.match(dry.out, /guards OK[\s\S]*DRY-RUN/);
  assert.ok(!t.calls().some((c) => c.includes('complete')));
  const ok = t.run('ship.js', ['--variant', 'annual_first', '--confirm', NAME]);
  assert.strictEqual(ok.code, 0, ok.out);
  assert.ok(t.calls().some((c) => c.includes('experiments/3/complete/')));
  assert.strictEqual(t.state().paywall.shipped.target, 'annual_first');

  t.patch({ paywall: { ...t.state().paywall, analysis: { ...t.state().paywall.analysis, srm_p: 1e-6 } } });
  assert.match(t.run('ship.js', ['--variant', 'annual_first', '--confirm', NAME]).out, /REFUSED paywall-ship: sample ratio mismatch/);
});

test('pw.js finds the renamed sibling; FLAGSMITH_LIFECYCLE_DIR still works as an alias', () => {
  const t = sandbox();
  const LC = path.join(__dirname, '..', '..', 'flagsmith-segment-rollout', 'scripts');
  assert.strictEqual(t.run('plan.js', ['--list'], { FLAGSMITH_LIFECYCLE_DIR: LC }).code, 0);
  assert.strictEqual(t.run('plan.js', ['--list'], { FLAGSMITH_SEGMENT_ROLLOUT_DIR: LC }).code, 0);
  const bad = t.run('plan.js', ['--list'], { FLAGSMITH_LIFECYCLE_DIR: '/nope' });
  assert.strictEqual(bad.code, 3);
  assert.match(bad.out, /flagsmith-segment-rollout skill not found/);
});

test('ship.js refuses (audited) when state prices drift from the protocol', () => {
  const t = sandbox();
  t.run('plan.js', ['--playbook', 'annual_vs_trial', '--feature', 'paywall_layout', '--name', NAME, '--prices', 'monthly=5.99,annual=39.99']);
  t.patch({ experiment_id: 3, status: 'running', paywall: { ...t.state().paywall, analysis: { at: new Date().toISOString(), srm_p: 0.5, drift: [], rpv_best: 'annual_first', p_rpv: 0.99, verdict: 'WINNER' } } });
  fs.mkdirSync(path.join(t.dir, 'experiments'));
  fs.writeFileSync(path.join(t.dir, 'experiments', 'paywall_layout.protocol.json'), JSON.stringify({ flag: 'paywall_layout', prices: { monthly: 4.99, annual: 39.99 } }));
  const r = t.run('ship.js', ['--variant', 'annual_first', '--confirm', NAME]);
  assert.strictEqual(r.code, 4);
  assert.match(r.out, /REFUSED paywall-ship: locked prices in state .* differ from protocol/);
  const last = JSON.parse(fs.readFileSync(path.join(t.dir, '.flagsmith-audit.jsonl'), 'utf8').trim().split('\n').pop());
  assert.deepStrictEqual([last.action, last.decision, last.actor], ['paywall-ship', 'refused', 'human']);
});
