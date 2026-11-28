# flagsmith-segment-rollout (Agent Skill)

This skill finds segment winners that Flagsmith's single global result hides and ships them as segment overrides. It runs the whole experiment from protocol to cleanup, and it can stop and resume between sessions:

PLAN (protocol) → CREATE (+guardrails) → INSTRUMENT (validate) → START → MONITOR → DECIDE → SHIP → CLEANUP

What sets it apart:
1. **Resumable.** The state lives in `.flagsmith-experiment.json` and is checked against the live Flagsmith status. Run it again days later and it picks up at the right phase.
2. **Segment-aware conclusions.** Flagsmith reports one global result. On top of that, the skill computes a Beta-Binomial P(best) for each region and device from the app's event log. If a segment has a different winner, it proposes a Flagsmith **segment override**, e.g. `ai_label_verified` for EU only.
3. **Full cleanup.** It removes the losing branches and archives the flag only when `git grep` finds no references left and no segment override still targets it.
4. **Protocol as code, linted before traffic.** `experiments/<flag>.protocol.json` is the source of truth. `protocol.js validate` checks it against the source code and the live flag/experiment (read-only) for the failures Flagsmith never reports: case-mismatched event names, unhandled variants, control added as a variant, unkeyed variants (CLI #126), anonymous exposures, unflushed server events, Sum metrics without `value`, missing guardrail events, price drift (paywall), and live metric definitions that differ from the protocol. `experiment.js start` refuses while it FAILs.
5. **Guardrails that block a ship.** `guardrails.js` attaches the protocol's guardrail metrics (idempotent, works on a running experiment). `results.js` prints `GUARDRAIL … ok|WARN|BREACH` with lift and 95% CI from Flagsmith's per-metric results. `experiment.js complete`, `ship-segment.js` and the paywall `ship.js` refuse when a guardrail regresses beyond `max_regression` with P>0.9 (or is not measured), unless the human gives `--override-guardrail "<reason>"`.
6. **Audit trail.** Every gate (dry-run, allowed, refused, override) appends one JSON line to `.flagsmith-audit.jsonl`. Only real invocations write to it.
7. **SRM check** on Flagsmith exposures vs the planned split (chi-square, shared with the paywall skill), because Flagsmith's own `srm_p_value` is often null.
8. **Safe and token-efficient.**
   - Every mutation is a dry-run until a human types the experiment name. Environments that look like production also need `--prod-ok`.
   - Every script prints 15 lines or fewer.
   - CLI calls use `--jq` so raw JSON never reaches the model.

## Install

```bash
# CLI v2 (any one)
brew install Flagsmith/tap/flagsmith      # or: npm i -g @flagsmith/cli
# skill: copy/symlink into your agent's skills dir
mkdir -p ~/.claude/skills && ln -s "$PWD/flagsmith-segment-rollout" ~/.claude/skills/
# or project-local: .claude/skills/flagsmith-segment-rollout
export FLAGSMITH_API_KEY=...           # Admin API key (never commit)
export FLAGSMITH_PROJECT_ID=12345
export FLAGSMITH_ENVIRONMENT_KEY=...   # client-side env key (22 chars), NOT ser.*
```

The scripts need nothing beyond Node 18+, git and the `flagsmith` CLI. If a variable is missing, they exit with code 2 and name it.

## Demo flow (with `../app`)

1. Ask the agent: *"Run an experiment: does labelling the review summary as AI-generated hurt add-to-cart?"*
2. The agent works through the phases:
   - **PLAN:** `protocol.js init --from experiments/review_summary_label.protocol.json` (flag `review_summary_label`, control `no_label` = the flag's default value, variants `ai_label,ai_label_verified`, guardrail `checkout_started`). `state.js init ...` still works.
   - **CREATE:** shows the `create.js` dry-run, then runs `create.js --apply` once you approve.
   - **CREATE (guardrails):** `guardrails.js` dry-run, then `--apply`.
   - **INSTRUMENT:** `protocol.js validate --path app`.
   - **START:** you type the experiment name to approve.
3. Generate traffic with the app's simulator. Then ask the agent to *"check the experiment"*. The router lands on MONITOR and runs `results.js`.
4. Ask the agent to *"decide"*. `segments.js --url http://localhost:3000/api/events/export` reports that control wins globally, but in EU `ai_label_verified` is best with P≈99%.
5. Approve the decision:
   - `experiment.js complete --control`
   - `ship-segment.js --trait region --value EU --variant ai_label_verified`, which also verifies with `flagsmith evaluate`.
6. `cleanup.js` lists the refs to `ai_label`. The agent removes that branch. The flag is kept because the EU override still targets it.

## Token footprint (Track 04)

Measured 2026-11-28 on a real **read-only** run against the two live Flagsmith Production experiments (ids 1632, 1643) and the live app log. Method: count the characters the model actually reads (the SKILL.md body after frontmatter + the verbatim stdout of every script in the run), then divide by 4 (≈ chars per token for English/code; no tokenizer was available offline, so treat it as an estimate). The frontmatter descriptions (~1.5k chars ≈ 380 tokens for both skills) sit in the system prompt either way.

| Run | Scripts (in order) | SKILL.md body | Script output | ≈ tokens |
|---|---|---|---|---|
| Review label | `state.js --live`, `protocol.js validate`, `guardrails.js`, `results.js`, `segments.js`, `experiment.js complete --control`, `experiment.js complete --variant ai_label_verified` (REFUSED: guardrail unmeasured) | 6,303 chars | 3,342 chars | **~2.4k** |
| Paywall | `state.js --live`, `protocol.js validate`, `guardrails.js`, `results.js`, `revenue.js --flagsmith`, `ship.js --variant annual_first` (REFUSED) | 5,540 chars (+6,303 if the agent also opens the rollout SKILL.md) | 3,673 chars | **~2.3k** (~3.9k with both bodies) |

For comparison, one raw `GET …/experiments/{id}/results/` body is ~3k chars per metric and a `feature get --json` ~1k; the scripts pass `--jq` so none of that reaches the model. v2 added protocol lint, guardrails, SRM and audit for about +300 tokens of SKILL.md and +5 output lines per run.
To reproduce: run the commands from `make demo` with output captured, then `wc -c`. For exact session numbers use `claude -p "<prompt>" --output-format json` (reports `usage`) or `/cost`.

## Tests

```bash
make test        # from the repo root: both skills' node tests, skills-ref validate, app tsc, protocol lint --offline
make validate    # live READ-ONLY protocol lint (flag variants + experiment metric definitions)
make results     # live: results + segments + revenue for both experiments
make demo        # prints the ordered demo command list
cd flagsmith-segment-rollout && node --test tests/*.test.js   # 31 tests: segments math, lifecycle vs fake CLI, v2 (protocol silent failures, guardrail refusal/override, audit, SRM)
node tests/make-fixture.js      # regenerate assets/fixture-events.jsonl
```

## Layout

- `SKILL.md`: the phase router and safety rules.
- `scripts/`:
  - `state.js`: phase detection and the state file. `protocol.js`: `init --from` a protocol, `validate` (preflight lint).
  - `preflight.js`, `create.js`, `guardrails.js` (attach guardrail metrics), `check-instrumentation.js` (legacy, superseded by `protocol.js validate`).
  - `experiment.js`: start, pause, complete.
  - `results.js`, `segments.js`, `ship-segment.js`, `cleanup.js`.
  - `lib.js`: shared helpers incl. `gate()` and `audit()`. `guard.js`: guardrail evaluation/enforcement. `stats.js`: SRM chi-square, normal CDF.
- `references/`: CLI cheatsheet, API endpoints with source paths, safety model, instrumentation guide.
- `assets/`: fixtures. `tests/`: node:test suites and the fake CLI.

---

# flagsmith-paywall-experiment (Agent Skill, builds on flagsmith-segment-rollout)

This skill specialises in paywall and pricing A/B tests. It **reuses** `flagsmith-segment-rollout` and does not duplicate it:
- It `require`s the lifecycle `lib.js`, which provides the CLI wrapper, the state file and the `--confirm`/`--prod-ok` gates.
- It reuses the Beta sampler from `segments.js`.
- It shells out to `state.js init`, `experiment.js complete` and `ship-segment.js`.
- It keeps its own state file, `.flagsmith-paywall.json`, so the review-label experiment is untouched. Export `FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json` before calling lifecycle scripts directly.

What it adds:
1. **Playbooks.** `plan.js --playbook annual_vs_trial|annual_first|free_trial|tiers_decoy|price_point|hard_vs_soft|placement` covers the hypothesis, the variant keys, the primary/revenue/guardrail metrics and the pitfalls. It also locks the plan prices in state.
2. **Revenue metrics.** `metrics.js` creates Sum(`subscription_revenue`) and the guardrails and attaches them to the experiment. It is a dry-run until `--apply`, it is idempotent, and it skips events that `git grep` can't find in the code.
3. **Decide on revenue per visitor.** `revenue.js` reports per arm:
   - RPV, and P(best RPV) from a Beta × Bayesian-bootstrap Monte Carlo
   - expected RPV for trial arms, using trial→paid as a labelled ASSUMPTION, plus the **break-even rate**
   - the **"conversion winner ≠ revenue winner" trap**
   - SRM, price drift and per-region winners

   It writes 15 lines or fewer.
4. **Pricing safety.** `ship.js` refuses (and audits) when the state prices differ from the protocol, a guardrail such as `membership_cancel` breaches, there is SRM, price drift, a stale analysis, a trial arm without `--ack-trial-assumption`, or an arm other than the RPV leader without `--against-rpv`. Otherwise it delegates to the lifecycle gates (`--confirm "<name>"`, `--prod-ok`).

Demo output on the fixture (`node scripts/revenue.js --file assets/fixture-paywall-events.jsonl`):
```
!! TRAP: trial_7d wins conversion (P=100.0%) but annual_first wins revenue/visitor (P=100.0%). Decide on RPV.
trial_7d: cannot win on RPV even at 100% trial->paid
region=EU n=1500 best RPV=monthly_first P=94.5% ** DIFFERS :: ...
WINNER on RPV: annual_first (P=100.0%). next: ship.js --variant annual_first (dry-run)
```

Install it next to the rollout skill. It finds `../flagsmith-segment-rollout`, or set `FLAGSMITH_SEGMENT_ROLLOUT_DIR` (the old `FLAGSMITH_LIFECYCLE_DIR` still works as an alias):
```bash
ln -s "$PWD/flagsmith-paywall-experiment" ~/.claude/skills/
cd flagsmith-paywall-experiment && node --test tests/*.test.js   # 12 tests: math + plan/metrics/ship vs fake CLI, protocol price drift, alias
node tests/make-fixture.js                                       # regenerate assets/fixture-paywall-events.jsonl
cd .. && npx -y skills-ref validate flagsmith-paywall-experiment
```
