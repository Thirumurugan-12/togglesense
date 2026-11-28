#!/usr/bin/env node
// Protocol as code (experiments/<flag>.protocol.json is the source of truth).
//   protocol.js init --from <protocol.json> [--app-url URL] [--force]   write the state file from the protocol
//   protocol.js validate [<protocol.json>] [--path app] [--offline]     preflight lint, <=15 lines, exit 1 on FAIL
// validate catches Flagsmith's SILENT failures before traffic: event-name mismatch (case-sensitive, dropped),
// unhandled variant keys, control-as-variant, unkeyed/missing live variants (CLI bug #126), anonymous exposures
// (getExperimentFlag before identify), unflushed server events, Sum metrics without `value`, missing guardrail
// events, price drift (paywall), live metric definitions that differ from the protocol. --offline skips live calls.
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const L = require('./lib');

const AGG = ['occurrence', 'count', 'sum', 'mean'];
const DIR = ['up', 'down', 'informational'];
const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const metricsOf = (p) => [
  ...(p.primary ? [{ ...p.primary, role: 'primary' }] : []),
  ...(p.secondary || []).map((m) => ({ ...m, role: 'secondary' })),
  ...(p.guardrails || []).map((m) => ({ ...m, role: 'guardrail' })),
];

function schema(p) {
  const errs = [];
  for (const k of ['name', 'flag', 'control', 'variants', 'primary', 'min_per_variant', 'decision']) if (p[k] == null) errs.push(`missing ${k}`);
  const vs = p.variants || [];
  if (!vs.length) errs.push('no variants');
  if (vs.includes('control')) errs.push('"control" is reserved by Flagsmith');
  if (vs.includes(p.control)) errs.push(`control "${p.control}" is also a variant (control = flag default value)`);
  if (new Set(vs).size !== vs.length) errs.push('duplicate variant keys');
  for (const m of metricsOf(p)) {
    if (!m.event) errs.push(`${m.role} metric without event`);
    if (!AGG.includes(m.aggregation)) errs.push(`${m.event}: aggregation "${m.aggregation}"`);
    if (!DIR.includes(m.direction)) errs.push(`${m.event}: direction "${m.direction}"`);
    if (m.role === 'guardrail' && !(m.max_regression >= 0)) errs.push(`${m.event}: guardrail needs max_regression`);
    if (m.role === 'guardrail' && m.direction === 'informational') errs.push(`${m.event}: guardrail cannot be informational`);
  }
  return errs;
}

// git grep over app code (tracked + untracked), never the skills, docs, logs, state or protocol files.
function grepper(opts) {
  const skillsRel = path.relative(process.cwd(), path.resolve(__dirname, '..', '..'));
  const ex = [':!**/node_modules/**', ':!*.md', ':!*.jsonl', ':!.flagsmith-*.json', ':!**/.flagsmith-*.json', ':!experiments/*.json', ':!**/.next/**', ':!**/*.protocol.json'];
  if (skillsRel && !skillsRel.startsWith('..')) ex.push(`:!${skillsRel}/**`);
  return (args) => {
    const r = spawnSync('git', ['grep', '--untracked', '-n', '-I', ...args, '--', opts.path || '.', ...ex], { encoding: 'utf8' });
    if (r.status > 1) L.die(`git grep failed: ${String(r.stderr).split('\n')[0]}`);
    return String(r.stdout || '').split('\n').filter(Boolean).map((h) => {
      const m = h.match(/^(.*?):(\d+):(.*)$/);
      return m ? { file: m[1], line: Number(m[2]), text: m[3] } : { file: h, line: 0, text: '' };
    });
  };
}
const loc = (hits, n = 2) => hits.slice(0, n).map((h) => `${path.basename(h.file)}:${h.line}`).join(' ');

function validate(p, opts = {}) {
  const g = grepper(opts);
  const lines = [];
  const fails = [];
  const warns = [];
  const add = (st, label, msg) => { lines.push(`[${st}] ${label}: ${msg}`); if (st === 'FAIL') fails.push(label); if (st === 'WARN') warns.push(label); };

  const se = schema(p);
  add(se.length ? 'FAIL' : 'PASS', 'protocol', se.length ? se.join('; ') : `${p.flag}: ${p.control}(ctl) vs ${(p.variants || []).join(',')} | primary ${p.primary.aggregation}(${p.primary.event}) | ${(p.guardrails || []).length} guardrail(s)`);
  if (se.length) return { lines, fails, warns };
  const ms = metricsOf(p);

  // 1. exact, case-sensitive event literals; near-misses (case / separator) are silently dropped by Flagsmith.
  const missing = [], near = [];
  for (const m of ms) {
    if (!g(['-E', `['"\`]${esc(m.event)}['"\`]`]).length) missing.push(`${m.role === 'guardrail' ? 'guardrail ' : ''}${m.event}`);
    const fuzzy = m.event.split(/[-_ ]+|(?=[A-Z])/).filter(Boolean).map((x) => esc(x.replace(/[^A-Za-z0-9]/g, ''))).join('[-_]?');
    const nm = [...new Set(g(['-o', '-i', '-E', `['"\`]${fuzzy}['"\`]`]).map((h) => h.text.slice(1, -1)))].filter((x) => x !== m.event);
    if (nm.length) near.push(`${nm.join('/')} vs ${m.event}`);
  }
  add(missing.length ? 'FAIL' : 'PASS', 'events', missing.length ? `not in code (never reach Flagsmith): ${missing.join(', ')}` : `all ${ms.length} exact (case-sensitive)`);
  if (near.length) add('FAIL', 'event-names', `near-miss literals are dropped silently: ${near.join('; ')}`);

  // 2. every arm handled
  const unhandled = [p.control, ...p.variants].filter((v) => !g(['-E', `['"\`]${esc(v)}['"\`]`]).length);
  add(unhandled.length ? 'FAIL' : 'PASS', 'variants', unhandled.length ? `no code branch for: ${unhandled.join(', ')}` : `${p.variants.length + 1} arms handled in code`);

  // 3. exposures: identified experiment-flag calls only (anonymous exposures are dropped)
  const calls = g(['-E', '(getExperimentFlag|get_experiment_flag|GetExperimentFlag|useExperiment)\\(']);
  // identity evidence: identify(...) anywhere, or an `identity:` option in a file that initialises the SDK/provider.
  const sdkFiles = new Set(g(['-l', '-E', '(FlagsmithProvider|flagsmith\\.init\\(|createFlagsmithInstance)']).map((h) => h.file));
  const ids = g(['-E', '(^|[^A-Za-z0-9_])(identify\\(|identity[[:space:]]*:)']).filter((h) => /identify\(/.test(h.text) || (sdkFiles.has(h.file) && !/identity\??\s*:\s*(string|number|any)\b/.test(h.text)));
  if (!calls.length) add('FAIL', 'exposure', 'no getExperimentFlag()/useExperiment() call: Flagsmith records no exposures');
  else {
    const bad = [];
    for (const c of calls) {
      const single = /getExperimentFlag\(\s*[^,()]+\s*\)/i.test(c.text) || /get_experiment_flag\(\s*[^,()]+\s*\)/.test(c.text);
      const hook = /useExperiment\(/.test(c.text);
      const before = ids.some((h) => h.file === c.file && h.line < c.line);
      if (single && !before) bad.push(`${path.basename(c.file)}:${c.line} getExperimentFlag without identity`);
      if (hook && !ids.length) bad.push(`${path.basename(c.file)}:${c.line} useExperiment with no identify()/identity`);
    }
    add(bad.length ? 'FAIL' : 'PASS', 'exposure', bad.length ? `anonymous exposures are dropped: ${bad.slice(0, 2).join('; ')}` : `${calls.length} identified call(s) ${loc(calls)}${ids.length ? ` | identity at ${loc(ids, 1)}` : ''}`);
  }

  // 4. server/simulator code must flush buffered events before exit
  const server = [...new Set([...g(['-l', '-E', "flagsmith-nodejs|getExperimentFlag\\([^)]*,"]).map((h) => h.file)])].filter((f) => !/\.tsx$/.test(f));
  const unflushed = server.filter((f) => !g(['-E', '(flushEvents\\(|\\.close\\()']).some((h) => h.file === f));
  if (server.length) add(unflushed.length ? 'FAIL' : 'PASS', 'flush', unflushed.length ? `events buffered ~10s are lost on exit, add flushEvents()/close(): ${unflushed.map((f) => path.basename(f)).join(', ')}` : `${server.length} server file(s) flush on exit`);

  // 5. Sum/Mean metrics need a numeric value on the tracked event
  for (const m of ms.filter((x) => x.aggregation === 'sum' || x.aggregation === 'mean')) {
    const consts = [...new Set(g(['-E', `[A-Za-z_][A-Za-z0-9_]*[[:space:]]*[:=][[:space:]]*['"\`]${esc(m.event)}['"\`]`]).map((h) => (h.text.match(new RegExp(`([A-Za-z_]\\w*)\\s*[:=]\\s*['"\`]${esc(m.event)}`)) || [])[1]).filter(Boolean))];
    const tok = [`['"\`]${esc(m.event)}['"\`]`, ...consts.map(esc)].join('|');
    const sites = g(['-E', `(trackEvent|track_event|track)\\([[:space:]]*(${tok})`]);
    const noVal = sites.filter((h) => {
      const rest = h.text.slice(h.text.search(new RegExp(`(${tok})`)));
      const after = rest.replace(new RegExp(`^(${tok})`), '').trim();
      return !after.startsWith(',') || (/^,\s*\{/.test(after) && !/value/.test(after));
    });
    if (!sites.length) add('WARN', `value(${m.event})`, `${m.aggregation} metric: no direct track call found to check for a numeric value`);
    else add(noVal.length ? 'FAIL' : 'PASS', `value(${m.event})`, noVal.length ? `${m.aggregation} metric but no value passed at ${loc(noVal)} (counts as 0)` : `value passed at ${loc(sites)}`);
  }

  // 6. paywall: locked prices must be the prices in code
  if (p.prices) {
    const want = Object.values(p.prices).map(Number);
    const absent = want.filter((v) => !g(['-E', `(^|[^0-9.])${esc(v.toFixed(2))}([^0-9]|$)`]).length);
    // Plan price constants = `price: N` on a line that names a plan key (monthly/annual/...); product prices are ignored.
    const keyRe = new RegExp(Object.keys(p.prices).map(esc).join('|'), 'i');
    const found = g(['-i', '-E', 'price[[:space:]]*[:=][[:space:]]*[0-9]']).filter((h) => keyRe.test(h.text))
      .map((h) => Number((h.text.match(/price\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i) || [])[1]));
    const drift = [...new Set(found.filter((v) => !want.some((w) => Math.abs(w - v) < 0.005)))];
    const bad = [...absent.map((v) => `${v} missing`), ...drift.map((v) => `${v} not in protocol`)];
    add(bad.length ? 'FAIL' : 'PASS', 'prices', bad.length ? `price drift vs protocol: ${bad.join(', ')}` : `${want.join(', ')} match code`);
  }

  // 7. live (read-only): keyed variants on the flag, metric definitions on the running experiment
  if (opts.offline) lines.push('[SKIP] live: --offline (flag variants + experiment metrics not checked)');
  else {
    const feat = L.fs(['feature', 'get', p.flag, '--json', '--jq', '{default_value, variants: [.variants[]? | {key, value}]}'], { allowFail: true });
    if (!feat || feat.__error || typeof feat !== 'object') add('FAIL', 'live-flag', `flag ${p.flag} not readable: ${(feat && feat.__error) || 'no output'}`);
    else {
      const keys = (feat.variants || []).map((v) => v.key).filter(Boolean);
      const unkeyed = (feat.variants || []).filter((v) => !v.key).length;
      const bad = [];
      if (unkeyed) bad.push(`${unkeyed} unkeyed variant(s) record no exposures (bug #126: re-add with --key)`);
      const miss = p.variants.filter((v) => !keys.includes(v));
      if (miss.length) bad.push(`missing keys ${miss.join(',')}`);
      if (keys.includes(p.control)) bad.push(`control ${p.control} is a live variant`);
      if (feat.default_value != null && String(feat.default_value) !== p.control) bad.push(`default value "${feat.default_value}" != control "${p.control}"`);
      const extra = keys.filter((k) => !p.variants.includes(k));
      add(bad.length ? 'FAIL' : extra.length ? 'WARN' : 'PASS', 'live-flag', bad.length ? bad.join('; ') : `keys ${keys.join(',')} | default ${feat.default_value}${extra.length ? ` | extra live keys ${extra.join(',')}` : ''}`);
    }
    const st = (opts.state && opts.state.feature === p.flag ? opts.state : (L.findStateFor(p.flag) || {}).s) || {};
    if (!st.experiment_id) lines.push('[SKIP] live-metrics: no experiment_id in state yet');
    else {
      const e = L.api('GET', L.envPath(`experiments/${st.experiment_id}/`), undefined, '{status, metrics: [.metrics[]? | {metric, aggregation, direction}]}') || {};
      const defs = L.api('GET', L.envPath('experiment-metrics/?page_size=100'), undefined, '[.results[]? | {id, event: .definition.event}]') || [];
      const att = (e.metrics || []).map((x) => ({ ...x, event: (defs.find((d) => d.id === x.metric) || {}).event }));
      const bad = [], soft = [];
      for (const m of ms) {
        const a = att.find((x) => x.event === m.event);
        if (!a) (m.role === 'secondary' ? soft : bad).push(`${m.event} not attached${m.role === 'guardrail' ? ' (guardrails.js --apply)' : ''}`);
        else if (a.aggregation !== m.aggregation || a.direction !== m.direction) bad.push(`${m.event} is ${a.aggregation}/${a.direction}, protocol ${m.aggregation}/${m.direction}`);
      }
      add(bad.length ? 'FAIL' : soft.length ? 'WARN' : 'PASS', 'live-metrics', `exp ${st.experiment_id} (${e.status}): ${[...bad, ...soft].join('; ') || `${att.length} attached, all match protocol`}`);
    }
  }
  lines.push(fails.length ? `validate: FAIL (${fails.join(', ')}) — fix before sending traffic` : `validate: PASS${warns.length ? ` with ${warns.length} warning(s)` : ''}`);
  return { lines, fails, warns };
}

function main() {
  const a = L.args();
  const cmd = a._[0];
  if (cmd === 'init') {
    const found = L.findProtocol(null, a.from || a._[1] || L.die('init needs --from <protocol.json>'));
    const p = found.p;
    const se = schema(p);
    if (se.length) L.die(`protocol invalid: ${se.join('; ')}`);
    if (L.readState() && !a.force) L.die(`state file ${path.basename(L.STATE_FILE)} exists; pass --force to overwrite`);
    const patch = {
      experiment_name: p.name, hypothesis: p.hypothesis || '', feature: p.flag, control: p.control, variants: p.variants,
      metric_event: p.primary.event, metric_name: p.primary.event, app_url: a['app-url'] || p.app_url || '',
      min_per_variant: p.min_per_variant, phase: 'CREATE', created_at: new Date().toISOString(),
      protocol: path.relative(process.cwd(), found.path),
    };
    if (p.prices) {
      const sum = (p.secondary || []).find((m) => m.aggregation === 'sum');
      const view = (p.secondary || []).find((m) => m.aggregation === 'count');
      patch.paywall = {
        view_event: view ? view.event : 'paywall_view', subscribe_event: p.primary.event, revenue_event: sum ? sum.event : 'subscription_revenue',
        prices: p.prices, prices_locked_at: new Date().toISOString(), trial_to_paid: p.trial_to_paid ?? 0.4,
        trial_to_paid_source: p.trial_to_paid != null ? 'protocol' : 'ASSUMPTION (industry rule of thumb; replace with your measured rate)',
        months: 1, trial_variants: p.trial_variants || [], guardrails: [],
      };
    }
    const s = L.writeState(patch);
    console.log(`state: ${L.STATE_FILE} <- ${patch.protocol}`);
    console.log(`"${s.experiment_name}" | ${s.feature}: ${s.control}(ctl) vs ${s.variants.join(',')} | primary ${p.primary.aggregation}(${p.primary.event}) | guardrails ${(p.guardrails || []).map((x) => x.event).join(',') || 'none'}`);
    console.log('next: protocol.js validate --offline, preflight.js, create.js (dry-run)');
    return;
  }
  if (cmd === 'validate') {
    const s = L.readState();
    const found = L.findProtocol(s, a._[1] || a.protocol);
    if (!found) L.die('no protocol: pass experiments/<flag>.protocol.json (or protocol.js init --from it)');
    const r = validate(found.p, { path: a.path, offline: !!a.offline });
    console.log(r.lines.slice(0, 15).join('\n'));
    if (!r.fails.length && !a.offline && s && s.feature === found.p.flag && !s.instrumented) L.writeState({ instrumented: true });
    process.exit(r.fails.length ? 1 : 0);
  }
  L.die('usage: protocol.js init --from <protocol.json> | validate [<protocol.json>] [--path app] [--offline]');
}

module.exports = { validate, schema, metricsOf };
if (require.main === module) main();
