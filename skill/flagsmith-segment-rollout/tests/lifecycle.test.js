// End-to-end phase walk against a fake Flagsmith CLI. Run: node --test tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const S = path.join(__dirname, '..', 'scripts');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsx-'));
const FAKE = path.join(__dirname, 'fake-flagsmith.js');
fs.chmodSync(FAKE, 0o755);
const env = {
  ...process.env,
  FLAGSMITH_BIN: FAKE,
  FAKE_DB: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fsxdb-')), 'db.json'),
  FLAGSMITH_API_KEY: 'test',
  FLAGSMITH_PROJECT_ID: '1',
  FLAGSMITH_ENVIRONMENT_KEY: 'abcdefghijklmnopqrstuv',
};
const run = (script, args = [], e = env) => {
  const r = spawnSync('node', [path.join(S, script), ...args], { cwd: dir, env: e, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout + r.stderr).trim() };
};
const state = () => JSON.parse(fs.readFileSync(path.join(dir, '.flagsmith-experiment.json'), 'utf8'));
const calls = () => JSON.parse(fs.readFileSync(env.FAKE_DB, 'utf8')).calls;
const NAME = 'review label test';

test('missing env vars fail with a clear message', () => {
  const r = run('preflight.js', [], { PATH: process.env.PATH, FLAGSMITH_BIN: FAKE });
  assert.strictEqual(r.code, 2);
  assert.match(r.out, /FLAGSMITH_API_KEY/);
  assert.match(r.out, /FLAGSMITH_ENVIRONMENT_KEY/);
});

test('full lifecycle with approval gates', () => {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  assert.strictEqual(run('state.js').out.split('\n')[0], 'phase: PLAN (no state file)');
  assert.match(run('state.js', ['init', '--feature', 'review_summary_label', '--control', 'no_label', '--variants', 'ai_label,ai_label_verified', '--metric-event', 'add_to_cart', '--name', NAME]).out, /variants=ai_label,ai_label_verified/);
  assert.match(run('state.js', ['init', '--feature', 'x', '--control', 'a', '--variants', 'control', '--metric-event', 'e', '--force']).out, /reserved/);
  assert.strictEqual(run('preflight.js').code, 0);

  const dry = run('create.js');
  assert.match(dry.out, /DRY-RUN/);
  assert.ok(!calls().some((c) => c.startsWith('feature create')), 'dry-run must not create');

  const ap = run('create.js', ['--apply']);
  assert.strictEqual(ap.code, 0, ap.out);
  assert.ok(ap.out.split('\n').length <= 15);
  const adds = calls().filter((c) => c.startsWith('feature variant add'));
  assert.strictEqual(adds.length, 2);
  assert.ok(adds.every((c) => c.includes('--key')), 'every variant added with --key (#126)');
  assert.ok(!calls().some((c) => c.includes('variant update')), 'never variant update (#125)');
  let s = state();
  assert.deepStrictEqual([s.feature_id, s.metric_id, s.experiment_id], [10, 7, 3]);

  assert.match(run('state.js').out, /phase: INSTRUMENT/);
  assert.notStrictEqual(run('experiment.js', ['start', '--confirm', NAME]).code, 0, 'start blocked until instrumented');
  run('state.js', ['set', 'instrumented=true']);
  assert.match(run('state.js').out, /phase: START/);

  assert.match(run('experiment.js', ['start']).out, /DRY-RUN/);
  assert.match(run('experiment.js', ['start', '--confirm', 'wrong']).out, /DRY-RUN/);
  assert.match(run('experiment.js', ['start', '--confirm', NAME]).out, /OK status=running/);
  assert.match(run('state.js').out, /phase: MONITOR/);

  const res = run('results.js', ['--file', path.join(__dirname, '..', 'assets', 'fixture-results.json')]);
  assert.match(res.out, /no_label\(ctl\)/);
  assert.match(res.out, /verdict: INCONCLUSIVE/);
  assert.ok(res.out.split('\n').length <= 10);

  assert.match(run('ship-segment.js', ['--trait', 'region', '--value', 'EU', '--variant', 'ai_label_verified']).out, /complete it first/);
  assert.match(run('experiment.js', ['complete', '--control', '--confirm', NAME]).out, /OK status=completed/);
  assert.match(run('state.js').out, /phase: SHIP/);

  assert.match(run('ship-segment.js', ['--trait', 'region', '--value', 'EU', '--variant', 'ai_label_verified']).out, /DRY-RUN/);
  const ship = run('ship-segment.js', ['--trait', 'region', '--value', 'EU', '--variant', 'ai_label_verified', '--confirm', NAME]);
  assert.strictEqual(ship.code, 0, ship.out);
  assert.match(ship.out, /verify region=EU: got "ai_label_verified" want "ai_label_verified" OK/);
  assert.ok(calls().some((c) => c.includes('flag update review_summary_label --segment review_summary_label-region-eu --enable --weight ai_label=0,ai_label_verified=100 --yes')));
  assert.match(run('state.js').out, /phase: CLEANUP/);

  fs.writeFileSync(path.join(dir, 'app.js'), "const v = flags.getValue('review_summary_label');\nif (v === 'ai_label') show('AI');\n");
  execFileSync('git', ['add', 'app.js'], { cwd: dir });
  const cl = run('cleanup.js', ['--archive', '--confirm', NAME]);
  assert.notStrictEqual(cl.code, 0);
  assert.match(cl.out, /losing "ai_label": 1 ref/);
  assert.match(cl.out, /KEEP FLAG/);
  assert.ok(!calls().some((c) => c.includes('--archive')), 'never archive while referenced / targeted');
});
