// Shared helpers: env checks, Flagsmith CLI wrapper, state file, safety gates.
// Zero dependencies (Node >= 18). Every script prints a compact summary only.
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const STATE_FILE = process.env.FLAGSMITH_EXPERIMENT_STATE || path.join(process.cwd(), '.flagsmith-experiment.json');
const PHASES = ['PLAN', 'CREATE', 'INSTRUMENT', 'START', 'MONITOR', 'DECIDE', 'SHIP', 'CLEANUP', 'DONE'];
const BIN = process.env.FLAGSMITH_BIN || 'flagsmith';

function die(msg, code = 1) {
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(code);
}

function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

// Contract env names -> CLI env names (CLI reads FLAGSMITH_PROJECT / FLAGSMITH_ENVIRONMENT).
function env() {
  const e = process.env;
  const missing = [];
  if (!e.FLAGSMITH_API_KEY) missing.push('FLAGSMITH_API_KEY (Admin API key: Organisation settings > API Keys)');
  const project = e.FLAGSMITH_PROJECT_ID || e.FLAGSMITH_PROJECT;
  const envKey = e.FLAGSMITH_ENVIRONMENT_KEY || e.FLAGSMITH_ENVIRONMENT;
  if (!project) missing.push('FLAGSMITH_PROJECT_ID (numeric project id)');
  if (!envKey) missing.push('FLAGSMITH_ENVIRONMENT_KEY (client-side environment key, 22 chars)');
  if (envKey && envKey.startsWith('ser.')) missing.push('FLAGSMITH_ENVIRONMENT_KEY must be the client-side key, not a ser.* server key');
  if (missing.length) die(`missing/invalid env:\n  - ${missing.join('\n  - ')}`, 2);
  return { project, envKey };
}

function childEnv() {
  const { project, envKey } = env();
  return { ...process.env, FLAGSMITH_PROJECT: project, FLAGSMITH_ENVIRONMENT: envKey, FLAGSMITH_NO_INPUT: '1' };
}

// Run the Flagsmith CLI. Returns parsed JSON when --json/--jq output is JSON, else trimmed text.
function fs_(cliArgs, { input, allowFail = false } = {}) {
  const r = spawnSync(BIN, cliArgs, { env: childEnv(), input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  if (r.error && r.error.code === 'ENOENT') die(`'${BIN}' not found. Install CLI v2: brew install Flagsmith/tap/flagsmith (or set FLAGSMITH_BIN)`, 3);
  const out = String(r.stdout || '').trim();
  const errText = String(r.stderr || (r.error && r.error.message) || '').trim();
  // CLI v2.0.0 prints "Error: ..." to stderr but can still exit 0, so treat that as failure too.
  const failed = r.status !== 0 || r.error || (!out && /^Error:/m.test(errText));
  if (failed) {
    const msg = (errText || `exit ${r.status}`).split('\n').slice(0, 4).join(' | ');
    if (allowFail) return { __error: msg };
    die(`flagsmith ${cliArgs.slice(0, 3).join(' ')} failed: ${msg}`);
  }
  try { return JSON.parse(out); } catch { return out; }
}

// Admin API call through `flagsmith api` (credentials applied by the CLI).
function api(method, p, body, jq) {
  const a = ['api', p.replace(/^\//, ''), '-X', method];
  if (body !== undefined) a.push('--input', '-');
  if (jq) a.push('--jq', jq);
  return fs_(a, { input: body !== undefined ? JSON.stringify(body) : undefined });
}
const envPath = (rest) => `api/v1/environments/${env().envKey}/${rest}`;

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}
function writeState(patch) {
  const s = { ...(readState() || {}), ...patch, updated_at: new Date().toISOString() };
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2) + '\n');
  return s;
}
function requireState() {
  const s = readState();
  if (!s) die(`no ${path.basename(STATE_FILE)} — run: state.js init --feature <key> --metric-event <event> --variants a,b`);
  return s;
}

// Mutations require --confirm "<experiment name>" typed by the human, and --prod-ok for prod-looking envs.
function gate(a, s, action) {
  if (a.confirm !== s.experiment_name) {
    console.log(`DRY-RUN ${action}: nothing changed.`);
    console.log(`To apply, the human must approve and you re-run with --confirm "${s.experiment_name}"`);
    return false;
  }
  const envName = s.environment_name || '';
  if (/prod/i.test(envName) && !a['prod-ok']) die(`environment "${envName}" looks like production; re-run with --prod-ok after explicit human approval`);
  return true;
}

const pct = (x, d = 1) => (x == null || Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(d)}%`);
const signed = (x) => (x == null ? 'n/a' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);

module.exports = { die, args, env, fs: fs_, api, envPath, readState, writeState, requireState, gate, pct, signed, PHASES, STATE_FILE };
