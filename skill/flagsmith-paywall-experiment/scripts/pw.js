// Glue to the flagsmith-experiment-lifecycle skill (required sibling dependency).
// - Points the lifecycle state file at .flagsmith-paywall.json (unless FLAGSMITH_EXPERIMENT_STATE is set),
//   so a paywall test never clobbers another experiment's .flagsmith-experiment.json.
// - Re-exports the lifecycle lib.js (CLI wrapper, state, gates) and runs lifecycle scripts as children.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

if (!process.env.FLAGSMITH_EXPERIMENT_STATE) {
  process.env.FLAGSMITH_EXPERIMENT_STATE = path.join(process.cwd(), '.flagsmith-paywall.json');
}
const LIFE = process.env.FLAGSMITH_LIFECYCLE_DIR || path.join(__dirname, '..', '..', 'flagsmith-experiment-lifecycle', 'scripts');
if (!fs.existsSync(path.join(LIFE, 'lib.js'))) {
  process.stderr.write(`ERROR: flagsmith-experiment-lifecycle skill not found at ${LIFE} (install it next to this skill or set FLAGSMITH_LIFECYCLE_DIR)\n`);
  process.exit(3);
}
const L = require(path.join(LIFE, 'lib.js'));

// Run a lifecycle script with the same env (state file included). Returns {code, out}.
function lifecycle(script, argv = []) {
  const r = spawnSync(process.execPath, [path.join(LIFE, script), ...argv], { env: process.env, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

const PLAYBOOKS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'playbooks.json'), 'utf8'));
delete PLAYBOOKS._events;

const DEFAULT_PAYWALL = {
  view_event: 'paywall_view',
  subscribe_event: 'paywall_subscribe',
  revenue_event: 'subscription_revenue',
  prices: { monthly: 4.99, annual: 39.99 },
  trial_to_paid: 0.4,
  trial_to_paid_source: 'ASSUMPTION (industry rule of thumb; replace with your measured rate)',
  months: 1,
};

module.exports = { L, lifecycle, LIFE, PLAYBOOKS, DEFAULT_PAYWALL };
