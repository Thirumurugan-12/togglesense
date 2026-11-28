#!/usr/bin/env node
// Preflight: CLI present + v2, env vars, credentials work, environment name (prod guard). <=6 lines.
'use strict';
const L = require('./lib');

const { project, envKey } = L.env();
const ver = L.fs(['--version']);
const m = String(ver).match(/(\d+)\.(\d+)\.(\d+)/);
if (!m || Number(m[1]) < 2) L.die(`Flagsmith CLI v2+ required, got "${ver}". brew install Flagsmith/tap/flagsmith`);
const e = L.fs(['environment', 'get', envKey, '--json', '--jq', '{name, project}']);
if (!e || typeof e !== 'object') L.die(`could not read environment ${envKey}: ${String(e).split('\n')[0] || 'no output (check FLAGSMITH_API_KEY is an Organisation Master API key, not a user token)'}`);
if (String(e.project) !== String(project) && !Number.isNaN(Number(project))) L.die(`environment ${envKey} belongs to project ${e.project}, not ${project}`);
const prod = /prod/i.test(e.name);
if (L.readState()) L.writeState({ environment_name: e.name });
console.log(`cli ${m[0]} | project ${project} | env "${e.name}"${prod ? ' !! PRODUCTION: every mutation needs explicit approval + --prod-ok' : ''}`);
console.log('preflight OK');
