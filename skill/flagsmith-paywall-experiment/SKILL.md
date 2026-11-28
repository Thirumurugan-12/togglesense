---
name: flagsmith-paywall-experiment
description: Specialist for paywall and pricing A/B tests on Flagsmith (annual-first default, free trial vs none, 2 vs 3 tiers/decoy, price points, hard vs soft paywall, upsell placement). Plans from ready playbooks, adds a revenue Sum metric and guardrails next to the primary subscribe metric, and decides on revenue per visitor (not conversion), with expected value for trial arms, per-region breakdown, SRM and price-drift checks. Ships only behind pricing safety gates. Builds on the flagsmith-segment-rollout skill for create/start/monitor/ship/cleanup. Use when the user wants to test or decide a paywall, pricing page, plan layout, free trial, subscription upsell or price change, or mentions .flagsmith-paywall.json.
license: MIT
compatibility: Requires the sibling skill flagsmith-segment-rollout (../flagsmith-segment-rollout, or FLAGSMITH_SEGMENT_ROLLOUT_DIR / legacy FLAGSMITH_LIFECYCLE_DIR), Node.js 18+, git, Flagsmith CLI v2; env FLAGSMITH_API_KEY, FLAGSMITH_PROJECT_ID, FLAGSMITH_ENVIRONMENT_KEY.
metadata:
  version: "2.0.0"
  depends-on: flagsmith-segment-rollout
---

# Flagsmith paywall experiment

A layer on top of **flagsmith-segment-rollout** (`$LC` below). That skill owns state, create, start, results, segment ship and cleanup. This skill adds the paywall playbooks, revenue metrics, the revenue-per-visitor decision and the pricing safety gates.

```bash
P=<this skill dir>/scripts; LC=<lifecycle skill dir>/scripts
export FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json   # REQUIRED before any $LC script (P scripts default to it)
node $LC/state.js --live     # router: prints phase + next step. Always start here
```

Every script prints 15 lines or fewer. Use what they print and don't fetch raw JSON.

## Rules (on top of the lifecycle safety rules)
1. **Money is customer-facing.** Every mutation is a dry-run first. Ship only with `--confirm "<experiment name>"` typed by the human, plus `--prod-ok` for prod-looking environments.
2. **Decide on revenue per visitor (RPV), not subscribe rate.** If revenue.js prints `TRAP`, say so explicitly.
3. **Trial arms are modelled.** Their RPV uses an assumed trial→paid rate (default 40%, labelled ASSUMPTION). Shipping a trial arm needs `--ack-trial-assumption`, after you show the break-even rate to the human.
4. **Prices are locked at PLAN.** Never change a price, plan or currency display mid-test. revenue.js flags `PRICE DRIFT` and ship.js refuses.
5. **SRM, a stale analysis (>24h) or an inconclusive RPV means no ship.** ship.js enforces all of these.
Details: [references/safety.md](references/safety.md).

## Phases

**PLAN.** Pick a playbook with the human. Run `node $P/plan.js --list` (one line each). Hypotheses, metrics and pitfalls: [references/playbooks.md](references/playbooks.md). Then:
`node $P/plan.js --playbook annual_vs_trial --feature paywall_layout --name "<name>" [--app-url http://localhost:3000] [--prices monthly=4.99,annual=39.99] [--trial-to-paid 0.4]`
This writes the lifecycle state (control = the flag's default value, primary = Occurrence `paywall_subscribe`) and a `paywall` block (prices, revenue event, guardrails, trial assumption).
Sample size: RPV is noisier than conversion. Plan for at least 2× the lifecycle conversion estimate, and run full weeks.

**CREATE.** Run `node $LC/preflight.js`, then `node $LC/create.js` (dry-run), then `--apply`. That creates the flag, keyed variants, the primary metric and the experiment.
Then `node $P/metrics.js [--path app]` (dry-run), then `--apply`, and `node $LC/guardrails.js` (dry-run → `--apply`) for the protocol guardrails. It creates Sum(`subscription_revenue`) and the guardrail metrics and attaches them to the experiment. It is idempotent.
It skips any event that `git grep` can't find in the code. Instrument first, or pass `--include-missing`.

**INSTRUMENT.** Follow `$LC/../references/instrument.md`. Also fire `subscription_revenue` with numeric `value` = the first charge in USD (trial = 0) together with `paywall_subscribe`. Log the same events to the app's event log with `"experiment":"<flag>"`.
Then run `node $LC/protocol.js validate experiments/<flag>.protocol.json --path app`. Besides the lifecycle checks it FAILs when the locked `prices` in the protocol differ from the plan prices in code, or when `subscription_revenue` is tracked without a `value`.

**START.** Run `node $LC/experiment.js start`, which is a dry-run. Show the plan. After the human types the name, run it with `--confirm "<name>"`.

**MONITOR.** Run `node $LC/results.js`. It gives the Flagsmith primary metric and refreshes at most once every 5 minutes. Then run `node $P/revenue.js --flagsmith` (uses `app_url` from state, or `--url`/`--file`).
If the verdict is INCONCLUSIVE, stop and come back later. Do not poll.

**DECIDE.** Present the revenue.js output as is:
- RPV winner and its P(best)
- any `TRAP` line
- the trial break-even line
- region rows marked `** DIFFERS`
Optionally re-run with `--months 12` to see a longer horizon for monthly plans. First-charge cash favours annual plans.
Ask the human to choose.

**SHIP.** Run `node $P/ship.js --variant <key>|--control`. This dry-run passes the paywall guards, then shows the lifecycle `experiment.js complete` plan. After the human approves, run it with `--confirm "<name>"`.
For a region override after the global complete, run `node $P/ship.js --variant <key> --segment region=EU [--confirm "<name>"]`. This delegates to `$LC/ship-segment.js`, which verifies with `flagsmith evaluate`.
If the human wants to ship a different arm from the RPV leader, they need `--against-rpv "<reason>"`. A protocol guardrail breach (e.g. `membership_cancel` up) refuses the ship unless the human gives `--override-guardrail "<reason>"`. All refusals land in `.flagsmith-audit.jsonl`.

**CLEANUP.** Run `node $LC/cleanup.js` as in the lifecycle skill. Keep the flag while a segment override targets it.

## Gotchas
- **Control is the flag default.** Flagsmith reports it as `control`. Never add it as a variant, never use `variant update` (#125), and add variants only with `--key` (#126).
- **Sum is per identity.** A Sum metric adds up the numeric `value` of the event per identity, after first exposure. Missing or non-numeric values count as 0.
- **Multiple metrics are fine.** An experiment can attach any number of metrics, but each only once. Metrics can't be changed after completion. Source: [references/safety.md#verified-api-facts](references/safety.md#verified-api-facts).
- **No trial→paid in Flagsmith.** Flagsmith's Sum of a trial arm is 0 at the first charge. Only revenue.js models trial→paid.
