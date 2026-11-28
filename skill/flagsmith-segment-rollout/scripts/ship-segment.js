#!/usr/bin/env node
// SHIP (segment-aware): create a trait segment + a segment override serving one variant at 100%,
// then verify with `flagsmith evaluate`. DRY-RUN unless --confirm "<experiment name>".
// Run AFTER `experiment.js complete` (the flag is locked while the experiment runs).
// Usage: ship-segment.js --trait region --value EU --variant ai_label_verified [--name seg] [--confirm NAME] [--prod-ok]
//        ship-segment.js --verify-only --trait region --value EU --variant ai_label_verified
// Refuses (audited) if a protocol guardrail breaches for the shipped arm, unless --override-guardrail "<reason>".
'use strict';
const L = require('./lib');
const G = require('./guard');

const a = L.args();
const s = L.requireState();
for (const k of ['trait', 'value', 'variant']) if (!a[k]) L.die(`need --${k}`);
const isControl = a.variant === s.control || a.variant === 'control';
if (!isControl && !s.variants.includes(a.variant)) L.die(`unknown variant "${a.variant}" (variants: ${s.variants.join(',')}, control: ${s.control})`);
const seg = a.name || `${s.feature}-${a.trait}-${a.value}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
const rules = { type: 'ALL', rules: [{ type: 'ANY', conditions: [{ property: a.trait, operator: 'EQUAL', value: String(a.value) }] }] };
const weights = s.variants.map((v) => `${v}=${!isControl && v === a.variant ? 100 : 0}`).join(',');
const expected = isControl ? s.control : a.variant;
const globalKey = (s.decision && s.decision.global) || null;
const globalVal = globalKey === 'control' ? s.control : globalKey;

function verify() {
  const id = `verify_${Date.now().toString(36)}`;
  const inSeg = L.fs(['evaluate', s.feature, '--identity', `${id}_in`, '--trait', `${a.trait}=${a.value}`, '--jq', '.value']);
  const outSeg = L.fs(['evaluate', s.feature, '--identity', `${id}_out`, '--trait', `${a.trait}=__none__`, '--jq', '.value']);
  const ok1 = inSeg === expected;
  const ok2 = !globalVal || outSeg === globalVal;
  console.log(`verify ${a.trait}=${a.value}: got "${inSeg}" want "${expected}" ${ok1 ? 'OK' : 'FAIL'}`);
  console.log(`verify ${a.trait}=other: got "${outSeg}"${globalVal ? ` want "${globalVal}" ${ok2 ? 'OK' : 'FAIL'}` : ''}`);
  if (!ok1 || !ok2) process.exit(1);
}

if (a['verify-only']) { verify(); process.exit(0); }

if (s.status !== 'completed') L.refuse('ship-segment', [`experiment status is "${s.status}" — complete it first (experiment.js complete ...); the flag is locked while running`]);
const evidence = { segment: seg, trait: a.trait, value: a.value, ...(isControl ? {} : G.enforce(a, s, 'ship-segment', a.variant)) };
console.log(`PLAN segment "${seg}": ${a.trait} == ${a.value}`);
console.log(`  flagsmith segment create ${seg} --rules '${JSON.stringify(rules)}'`);
console.log(`  flagsmith flag update ${s.feature} --segment ${seg} --enable --weight ${weights} --yes   (env ${s.environment_name || '?'})`);
console.log(`  everyone else keeps: ${globalVal || '(global decision not recorded)'}`);
if (!L.gate(a, s, 'ship-segment', evidence)) process.exit(0);
if (evidence.override) L.audit('guardrail-override', 'allowed', [evidence.override, ...evidence.override_reasons], evidence, { actor: 'human' });

const existing = L.fs(['segment', 'get', seg, '--json', '--jq', '.id'], { allowFail: true });
if (existing && existing.__error) L.fs(['segment', 'create', seg, '--rules', JSON.stringify(rules), '--description', `${s.experiment_name}: ${a.trait}=${a.value} -> ${expected}`]);
L.fs(['flag', 'update', s.feature, '--segment', seg, '--enable', '--weight', weights, '--yes']);
const overrides = (s.decision && s.decision.overrides) || [];
L.writeState({ decision: { ...(s.decision || {}), overrides: [...overrides.filter((o) => o.segment !== seg), { segment: seg, trait: a.trait, value: a.value, variant: a.variant }] }, shipped: true });
console.log(`OK override ${seg} -> ${expected}`);
verify();
