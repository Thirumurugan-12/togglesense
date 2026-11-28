---
name: flagsmith-experiment-lifecycle
description: Runs a Flagsmith A/B experiment end to end and picks up where it left off across sessions. It plans the test, creates the multivariate flag, metric and experiment, checks the instrumentation, starts the experiment once a human approves, monitors Bayesian results and reads a per-segment breakdown. It then ships the winner globally or as a segment override (e.g. EU only) and finally removes the losing code and archives the flag. Use when the user wants to set up, check on, decide, ship or clean up a Flagsmith experiment or feature-flag A/B test, or mentions .flagsmith-experiment.json.
license: MIT
compatibility: Requires Node.js 18+, git, and the Flagsmith CLI v2 (`flagsmith`); env FLAGSMITH_API_KEY, FLAGSMITH_PROJECT_ID, FLAGSMITH_ENVIRONMENT_KEY.
metadata:
  version: "1.0.0"
  flagsmith-cli: "2.0.0"
---

# Flagsmith experiment lifecycle

Experiments run for days. **Always start by running the router** and continue from the phase it prints.
Do not re-derive state by hand. The router reads `.flagsmith-experiment.json` in the repo root, plus the live status with `--live`.

```bash
S=<this skill dir>/scripts
node $S/state.js --live      # prints: phase, ids, next step (<=6 lines)
```

All scripts print compact summaries (≤15 lines). Keep their output as is and don't re-fetch raw JSON.
Only reach for `flagsmith ... --json --jq '<filter>'` when a script doesn't cover the case. See [references/cli-cheatsheet.md](references/cli-cheatsheet.md).

## Safety rules (non-negotiable)

1. **Dry-run first.** Every mutating script is a dry-run unless it gets `--apply` (create.js) or `--confirm "<experiment name>"` (all other scripts). Show the human the dry-run plan verbatim.
2. **Human approval gates.** For START, DECIDE→SHIP and archive, the human must explicitly approve. Only pass `--confirm "<name>"` after the human has typed the experiment name or an explicit "yes" for *that* plan. Never pass `--confirm` on your own initiative.
3. **Production.** If the environment name looks like production, the scripts also require `--prod-ok`. Ask for it separately. Never switch environments without asking.
4. Never print or commit `FLAGSMITH_API_KEY`. Never use `flagsmith feature variant update` (CLI bug #125 returns a 500). Never create variants with `feature create --variants` (bug #126 drops the keys).
5. If anything fails, stop and show the one-line error. Don't work around it.

Details: [references/safety.md](references/safety.md).

## Phases

**PLAN.** Agree on a hypothesis, a primary metric event, the control value and the variant keys. Rough sample size: about `16·p(1−p)/δ²` per arm, where p is the baseline rate and δ the absolute lift. For example, p=10% and δ=3pp needs about 1,600 per arm. Then:
`node $S/state.js init --feature <flag> --control <default value> --variants a,b --metric-event <event> --name "<name>" --hypothesis "<text>" [--app-url http://localhost:3000]`
`control` is reserved by Flagsmith. The control arm is the flag's **own default value**, so do not also add it as a variant.

**CREATE.** Run `node $S/preflight.js`, then `node $S/create.js`, which is a dry-run. Show the plan, then run `node $S/create.js --apply`.
It is idempotent: it creates whatever is missing among the flag, the keyed variants, the metric and the experiment (left in status `created`).

**INSTRUMENT.** Edit the code following [references/instrument.md](references/instrument.md): identify the user, call `getExperimentFlag`, render by variant, and `trackEvent('<metric event>')`. Show the diff and get approval.
Then run `node $S/check-instrumentation.js [--path app]`. It verifies the flag, every variant and the *exact* event name, which is case-sensitive. It sets `instrumented=true`.

**START.** Run `node $S/experiment.js start`, which is a dry-run and prints the plan. Ask: *"Start experiment '<name>' in <env>? Type the name to confirm."*
Then run `node $S/experiment.js start --confirm "<name>"`. Starting locks the flag.

**MONITOR.** Run `node $S/results.js`. It requests a refresh at most once every 5 minutes (the server enforces the same limit) and prints per-variant conversion, lift with 95% CI, chance to win, an SRM warning and a verdict.
If the verdict is INCONCLUSIVE, tell the user to come back later and stop. Do not poll in a loop.

**DECIDE.** Run `node $S/segments.js` (uses `--url <app>/api/events/export`, or the `app_url` from state). It prints per-region and per-device P(best) and flags segments whose winner differs from the global winner (with a minimum-sample guard).
Present both: the Flagsmith global verdict and the segment proposal. Recommend one of:
- global ship: `experiment.js complete --variant <key>` (or `--control`, or `--disable`)
- segment-aware ship: complete with the global choice, then add a segment override for each flagged segment

Require the human to type the experiment name before you run anything.

**SHIP.** Run `node $S/experiment.js complete --variant <key>|--control --confirm "<name>"`. Then, for each approved segment, run
`node $S/ship-segment.js --trait region --value EU --variant <key>` (dry-run), then add `--confirm "<name>"`.
It creates the segment and the override, then verifies with `flagsmith evaluate --identity … --trait …`. Any FAIL means stop.

**CLEANUP.** Run `node $S/cleanup.js`. It lists references to each losing variant and to the flag.
- Remove the losing branches. If there are no segment overrides, also remove the flag lookup and serve the winner unconditionally. Show the diff.
- Re-run cleanup.js until the flag has 0 refs, then run `node $S/cleanup.js --archive --confirm "<name>"`.

It refuses to archive while code still references the flag or while segment overrides still target it.

## Gotchas
- Flagsmith only infers results from ≥50 identities **and** ≥5 conversions per variant. Anonymous users record no exposures.
- Flagsmith reports the control arm under the key `control`. The scripts show it as `<control value>(ctl)`.
- Results are global only. Segment analysis comes from the app's own event log (`GET /api/events/export`, JSON Lines).
- Endpoint and body reference, with source paths: [references/api-endpoints.md](references/api-endpoints.md).
