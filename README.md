# ToggleSense

**Flagsmith experiments that catch the traps a single metric hides.**

ToggleSense is two Agent Skills that run Flagsmith A/B experiments end to end through the Flagsmith CLI, plus a demo store where we ran them live. A human approves every change.

Built for the WeMakeDevs **Toggle Wars** hackathon. Entered in Track 01 (Test Something Real), Track 02 (AI Agents and Feature Flags) and Track 04 (Flagsmith Agent Skills).

🎬 **Demo video (narrated, 84 s):** [`demo/togglewars-demo-narrated.mp4`](demo/togglewars-demo-narrated.mp4)

## What we found (real Flagsmith Experimentation results)

Both experiments ran in Flagsmith Production with 4,500 shoppers each. Traffic was simulated by `app/scripts/simulate.ts`, but every evaluation and event went through Flagsmith.

| Experiment | What Flagsmith's primary metric said | What ToggleSense added |
|---|---|---|
| **AI label vs add-to-cart:** does labelling a review summary "AI-generated" cost sales? | Control (no label) wins with an 84% chance to be best. The "AI-generated" label cut add-to-cart by **20.1%** (95% CI −37.7% to −2.4%). | In the EU, "verified by humans" leads at 84%, which is below the 90% bar, so the skill **refuses to split traffic** until the data is sure. |
| **Paywall: annual vs trial** (Lumora+ membership) | "96% Winner Probability Confirmed: consider rolling out trial_7d". Subscribers rose **+34.7%**. | Flagsmith's revenue metric (Sum) shows the trial **losing 31.8% of revenue**, while annual-first earns **+69.0%**. The skill flags the **TRAP** and recommends annual-first. |

## The pieces

| Path | What it is |
|---|---|
| [`skill/flagsmith-experiment-lifecycle/`](skill/flagsmith-experiment-lifecycle) | An Agent Skill covering plan → create flag, variants, metric and experiment → check instrumentation → start (human approval) → monitor → per-segment decision → ship globally or as a segment override → remove dead code and archive the flag. It is **resumable** across sessions through a state file. A whole run costs about 2.4k tokens. |
| [`skill/flagsmith-paywall-experiment/`](skill/flagsmith-paywall-experiment) | The paywall and pricing specialist, built on the lifecycle skill. It has 7 playbooks (annual-first, trial, decoy tiers, price point, and more), decides on **revenue per visitor rather than conversion**, models trial-to-paid, and adds pricing safety gates. |
| [`app/`](app) | Lumora Audio, a fictional Next.js store with a home page, 5 products, cart, checkout and the Lumora+ paywall. It is instrumented with the Flagsmith JS/React SDK (`useExperiment`, `trackEvent` with numeric `value`) and includes a traffic simulator built on the Flagsmith Node SDK. |
| [`demo/`](demo) | Demo videos. |
| [`CONTRACT.md`](CONTRACT.md) | The shared names (flags, variants, events, traits) used by the app and the skills. |

## How Flagsmith is used

- **Multivariate flags** `review_summary_label` and `paywall_layout`. The control is the flag's default value, and treatments are keyed variants.
- **Experimentation:** experiments are created and started with `flagsmith api` (`environments/{key}/experiments/…`). Metrics are Occurrence `add_to_cart` and `paywall_subscribe`, **Sum `subscription_revenue`**, and Count `paywall_view`. Bayesian results (lift, credible interval, win probability) are read back by the skills.
- **Flagsmith CLI v2:** used for `feature create`, `feature variant add --key`, `segment create`, `flag update --segment`, `evaluate --identity --trait` to verify a shipped override, and `feature update --archive`.
- **SDKs:** `@flagsmith/flagsmith` 12.6 in the browser (identity plus `country`/`region`/`device` traits, `useExperiment`, `trackEvent`) and `@flagsmith/nodejs` 9.5 in the simulator (`getExperimentFlag`, `trackEvent`, `flushEvents`).

## Safety (why a human stays in charge)

- Every mutating script is a dry run until a human types the experiment name (`--confirm "<name>"`). Production environments also need `--prod-ok`.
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
S=skill/flagsmith-experiment-lifecycle/scripts
node $S/state.js init --feature review_summary_label --control no_label \
  --variants ai_label,ai_label_verified --metric-event add_to_cart --name "AI label vs add-to-cart"
node $S/preflight.js && node $S/create.js            # dry run, then --apply
node $S/check-instrumentation.js --path app
node $S/experiment.js start                          # dry run; then --confirm "AI label vs add-to-cart"

# 3. Traffic, results, decision
cd app && npx tsx scripts/simulate.ts --experiment both --users 3000 --base-url http://localhost:4000
node $S/results.js && node $S/segments.js
FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json node skill/flagsmith-paywall-experiment/scripts/revenue.js --flagsmith
```

Each skill's `README`/`SKILL.md` has the full workflow. Tests: `node --test tests/*.test.js` inside each skill (9/9 each, no keys needed).

## License

MIT
