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

// Append-only audit trail: one JSON line per gate decision (.flagsmith-audit.jsonl in cwd, see CONTRACT.md).
// Only real invocations write here; never edit or backfill it by hand.
const AUDIT_FILE = process.env.FLAGSMITH_AUDIT_FILE || path.join(process.cwd(), '.flagsmith-audit.jsonl');
function audit(action, decision, reasons = [], evidence = {}, opts = {}) {
  const s = readState() || {};
  const rec = {
    ts: new Date().toISOString(),
    experiment: opts.experiment || s.experiment_name || s.feature || null,
    action,
    decision,
    reasons: (Array.isArray(reasons) ? reasons : [reasons]).filter(Boolean),
    actor: opts.actor || 'agent',
    evidence: { flag: s.feature, experiment_id: s.experiment_id, env: s.environment_name, ...evidence },
  };
  try { fs.appendFileSync(AUDIT_FILE, JSON.stringify(rec) + '\n'); } catch (e) { process.stderr.write(`WARN audit not written: ${e.message}\n`); }
  return rec;
}
// Print REFUSED, audit it, exit 4 (refusals are distinct from errors).
function refuse(action, reasons, evidence = {}, opts = {}) {
  const r = Array.isArray(reasons) ? reasons : [reasons];
  audit(action, 'refused', r, evidence, opts);
  console.log(`REFUSED ${action}: ${r.join('; ')}`);
  process.exit(4);
}

// Mutations require --confirm "<experiment name>" typed by the human, and --prod-ok for prod-looking envs.
// Every outcome (dry-run / refused / allowed) is written to the audit trail.
function gate(a, s, action, evidence = {}) {
  if (a.confirm !== s.experiment_name) {
    audit(action, 'dry-run', [a.confirm ? 'confirm text did not match experiment name' : 'no --confirm'], evidence);
    console.log(`DRY-RUN ${action}: nothing changed.`);
    console.log(`To apply, the human must approve and you re-run with --confirm "${s.experiment_name}"`);
    return false;
  }
  const envName = s.environment_name || '';
  if (/prod/i.test(envName) && !a['prod-ok']) {
    audit(action, 'refused', [`production env "${envName}" without --prod-ok`], evidence, { actor: 'human' });
    die(`environment "${envName}" looks like production; re-run with --prod-ok after explicit human approval`);
  }
  audit(action, 'allowed', ['human typed experiment name', ...(a['prod-ok'] ? ['--prod-ok'] : [])], evidence, { actor: 'human' });
  return true;
}

// Protocol-as-code: experiments/<flag>.protocol.json (or state.protocol). Returns {path, p} or null.
function findProtocol(s, explicit) {
  const cands = [explicit, s && s.protocol, s && s.feature && path.join('experiments', `${s.feature}.protocol.json`)].filter((x) => typeof x === 'string');
  for (const c of cands) {
    const full = path.resolve(process.cwd(), c);
    if (fs.existsSync(full)) {
      try { return { path: full, p: JSON.parse(fs.readFileSync(full, 'utf8')) }; } catch (e) { die(`protocol ${c} is not valid JSON: ${e.message}`); }
    }
  }
  if (explicit) die(`protocol not found: ${explicit}`);
  return null;
}
// Find the state file (in cwd) that tracks a given flag: .flagsmith-*.json with feature === flag.
function findStateFor(flag) {
  const cur = readState();
  if (cur && cur.feature === flag) return { file: STATE_FILE, s: cur };
  for (const f of fs.readdirSync(process.cwd()).filter((x) => /^\.flagsmith-.*\.json$/.test(x))) {
    try { const s = JSON.parse(fs.readFileSync(path.join(process.cwd(), f), 'utf8')); if (s.feature === flag) return { file: path.join(process.cwd(), f), s }; } catch { /* skip */ }
  }
  return null;
}

const pct = (x, d = 1) => (x == null || Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(d)}%`);
const signed = (x) => (x == null ? 'n/a' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);

module.exports = { die, args, env, fs: fs_, api, envPath, readState, writeState, requireState, gate, audit, refuse, findProtocol, findStateFor, pct, signed, PHASES, STATE_FILE, AUDIT_FILE };
