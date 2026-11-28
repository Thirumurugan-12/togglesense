# ToggleSense

**Flagsmith experiments that catch the traps a single metric hides.**

ToggleSense is two Agent Skills that run Flagsmith A/B experiments end to end through the Flagsmith CLI, plus a demo store where we ran them live. A human approves every change.

Built for the WeMakeDevs **Toggle Wars** hackathon. Entered in Track 01 (Test Something Real), Track 02 (AI Agents and Feature Flags) and Track 04 (Flagsmith Agent Skills).

> **More subscribers. Less money.** Flagsmith's primary metric said "roll out the free trial" (+42.1% subscribers, >99% to win). ToggleSense read Flagsmith's revenue metric too, saw the trial **losing 42.1% of revenue** and **multiplying cancellations**, and shipped annual-first instead (+82.9% revenue).

🎬 **Demo video (narrated, 95 s):** [`demo/togglesense-demo.mp4`](demo/togglesense-demo.mp4)

## What we found and shipped (real Flagsmith Experimentation results)

Both experiments ran in Flagsmith Production on **29,001 identities** in total (14,501 + 14,500) and are now **Completed and shipped** through the skills. Traffic was simulated and reproducible (`app/scripts/simulate.ts --seed 42`), but every flag evaluation and event went through Flagsmith.

| Experiment | What Flagsmith's primary metric said | What ToggleSense added | Shipped |
|---|---|---|---|
| **AI label vs add-to-cart:** does labelling a review summary "AI-generated" cost sales? | Control (no label) wins, 88% chance to be best. The "AI-generated" label cut add-to-cart by **19.0%** (95% CI −28.7% to −9.2%). | **Guardrail breach:** the AI label also cut checkouts by **23.1%** (CI −38.1% to −8.0%). In the EU "verified by humans" was a coin flip (P = 50.3%), so the skill **refused to split traffic** by segment. | **no_label** to everyone |
| **Paywall: annual vs trial** (Lumora+ membership) | "> 99% Winner Probability Confirmed: consider rolling out **trial_7d**". Subscribers +42.1%. | Flagsmith's revenue metric (Sum) shows the trial at **−42.1% revenue** and annual-first at **+82.9%**. **Guardrail breach:** the trial raised cancellations by **+448%**. The skill flagged the **TRAP** and recommended annual-first. | **annual_first** to everyone |

SRM checks passed for both (p = 0.235 and 0.922). Every gate decision, refusal and ship is in [`.flagsmith-audit.jsonl`](.flagsmith-audit.jsonl).

| | |
|---|---|
| ![Both experiments completed in Flagsmith](docs/screenshots/01-experiments-completed.jpg) | ![Paywall: Flagsmith recommends trial_7d, annual_first rolled out](docs/screenshots/03-paywall-shipped-annual.jpg) |
| ![AI label results in Flagsmith](docs/screenshots/02-ai-label-results.jpg) | ![Metrics including Sum subscription_revenue](docs/screenshots/05-metrics-incl-revenue-sum.jpg) |

**Why the flags are not archived yet:** `cleanup.js` (dry run) lists the losing code paths, but we keep them so judges can still see all three versions in the demo store (`?variant=` / `?paywall=` in demo mode). Running the cleanup for real is one command.

## The pieces

| Path | What it is |
|---|---|
| [`skill/flagsmith-segment-rollout/`](skill/flagsmith-segment-rollout) | An Agent Skill for **segment-aware rollout** across the full lifecycle: protocol as code (`experiments/*.protocol.json`) linted against the source for Flagsmith's silent failures before traffic → create flag, variants, metric, experiment and **guardrail metrics** → start (human approval) → monitor (SRM + guardrails) → per-segment decision → ship globally or as a segment override (refused on a guardrail breach) → remove dead code and archive the flag. **Resumable** through a state file; every gate is written to `.flagsmith-audit.jsonl`. A whole read-only run costs about 2.4k tokens. |
| [`skill/flagsmith-paywall-experiment/`](skill/flagsmith-paywall-experiment) | The paywall and pricing specialist, built on the segment-rollout skill. It has 7 playbooks (annual-first, trial, decoy tiers, price point, and more), decides on **revenue per visitor rather than conversion**, models trial-to-paid, and adds pricing safety gates. |
| [`app/`](app) | Lumora Audio, a fictional Next.js store with a home page, 5 products, cart, checkout and the Lumora+ paywall. It is instrumented with the Flagsmith JS/React SDK (`useExperiment`, `trackEvent` with numeric `value`) and includes a traffic simulator built on the Flagsmith Node SDK. |
| [`demo/`](demo) | The narrated demo video. |
| [`docs/screenshots/`](docs/screenshots) | Flagsmith dashboard captures of both experiments. |
| [`experiments/`](experiments) | Protocol files (source of truth): arms, primary/secondary metrics, guardrails with `max_regression`, decision thresholds, locked prices. |
| [`Makefile`](Makefile) | `make test` (offline, all green), `make validate` (live read-only lint), `make results`, `make demo`. |
| [`CONTRACT.md`](CONTRACT.md) | The shared names (flags, variants, events, traits) used by the app and the skills. |

## How Flagsmith is used

- **Multivariate flags** `review_summary_label` and `paywall_layout`. The control is the flag's default value, and treatments are keyed variants.
- **Experimentation:** experiments are created and started with `flagsmith api` (`environments/{key}/experiments/…`). Metrics are Occurrence `add_to_cart` and `paywall_subscribe`, **Sum `subscription_revenue`**, and Count `paywall_view`. Bayesian results (lift, credible interval, win probability) are read back by the skills.
- **Flagsmith CLI v2:** used for `feature create`, `feature variant add --key`, `segment create`, `flag update --segment`, `evaluate --identity --trait` to verify a shipped override, and `feature update --archive`.
- **SDKs:** `@flagsmith/flagsmith` 12.6 in the browser (identity plus `country`/`region`/`device` traits, `useExperiment`, `trackEvent`) and `@flagsmith/nodejs` 9.5 in the simulator (`getExperimentFlag`, `trackEvent`, `flushEvents`).

## Safety (why a human stays in charge)

- Every mutating script is a dry run until a human types the experiment name (`--confirm "<name>"`). Production environments also need `--prod-ok`.
- `protocol.js validate` blocks `start` while event names, variant keys, identity, flushing, Sum `value`, prices or live metric definitions disagree with the protocol.
- Guardrails (`checkout_started`, `membership_cancel`) block `complete`/ship when they regress beyond `max_regression` with P>0.9, or are not measured; override only with `--override-guardrail "<reason>"`, which is audited.
- The skills won't ship a segment split below P ≥ 90% or below a minimum sample size, won't ship on sample-ratio mismatch or price drift, won't ship a trial arm without an acknowledged trial-to-paid assumption, and won't archive a flag while code still references it.
- We worked around two Flagsmith CLI 2.0.0 issues: errors can exit 0 (the skills detect `Error:` on stderr), and #126 (variants are always added with `--key`).

## Setup

```bash
# 1. App
cd app && npm install
cp .env.example .env.local          # NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID, FLAGSMITH_SERVER_KEY
npx next dev -p 4000                # without keys it runs in demo mode (?variant= / ?paywall=)

# 2. Flagsmith CLI + skills (needs an Organisation Master API key)
npm i -g @flagsmith/cli
export FLAGSMITH_API_KEY=… FLAGSMITH_PROJECT_ID=… FLAGSMITH_ENVIRONMENT_KEY=…
S=skill/flagsmith-segment-rollout/scripts
node $S/protocol.js init --from experiments/review_summary_label.protocol.json
node $S/preflight.js && node $S/create.js            # dry run, then --apply
node $S/guardrails.js                                # dry run, then --apply
node $S/protocol.js validate --path app
node $S/experiment.js start                          # dry run; then --confirm "AI label vs add-to-cart"

# 3. Traffic, results, decision
cd app && npx tsx scripts/simulate.ts --experiment both --seed 42 --users 10000 --base-url http://localhost:4000
node $S/results.js && node $S/segments.js
FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json node skill/flagsmith-paywall-experiment/scripts/revenue.js --flagsmith
```

Each skill's `README`/`SKILL.md` has the full workflow. Tests: `make test` (43 node tests across both skills + skills-ref validate + app typecheck + offline protocol lint; no keys needed).

## License

MIT
