# flagsmith-experiment-lifecycle (Agent Skill)

This skill runs a Flagsmith A/B experiment from idea to cleanup, and it can stop and resume between sessions:

PLAN → CREATE → INSTRUMENT → START → MONITOR → DECIDE → SHIP → CLEANUP

What sets it apart:
1. **Resumable.** The state lives in `.flagsmith-experiment.json` and is checked against the live Flagsmith status. Run it again days later and it picks up at the right phase.
2. **Segment-aware conclusions.** Flagsmith reports one global result. On top of that, the skill computes a Beta-Binomial P(best) for each region and device from the app's event log. If a segment has a different winner, it proposes a Flagsmith **segment override**, e.g. `ai_label_verified` for EU only.
3. **Full cleanup.** It removes the losing branches and archives the flag only when `git grep` finds no references left and no segment override still targets it.
4. **Safe and token-efficient.**
   - Every mutation is a dry-run until a human types the experiment name. Environments that look like production also need `--prod-ok`.
   - Every script prints 15 lines or fewer.
   - CLI calls use `--jq` so raw JSON never reaches the model.

## Install

```bash
# CLI v2 (any one)
brew install Flagsmith/tap/flagsmith      # or: npm i -g @flagsmith/cli
# skill: copy/symlink into your agent's skills dir
mkdir -p ~/.claude/skills && ln -s "$PWD/flagsmith-experiment-lifecycle" ~/.claude/skills/
# or project-local: .claude/skills/flagsmith-experiment-lifecycle
export FLAGSMITH_API_KEY=...           # Admin API key (never commit)
export FLAGSMITH_PROJECT_ID=12345
export FLAGSMITH_ENVIRONMENT_KEY=...   # client-side env key (22 chars), NOT ser.*
```

The scripts need nothing beyond Node 18+, git and the `flagsmith` CLI. If a variable is missing, they exit with code 2 and name it.

## Demo flow (with `../app`)

1. Ask the agent: *"Run an experiment: does labelling the review summary as AI-generated hurt add-to-cart?"*
2. The agent works through the phases:
   - **PLAN:** `state.js init` with flag `review_summary_label`, control `no_label` (the flag's default value) and variants `ai_label,ai_label_verified`.
   - **CREATE:** shows the `create.js` dry-run, then runs `create.js --apply` once you approve.
   - **INSTRUMENT:** `check-instrumentation.js --path app`.
   - **START:** you type the experiment name to approve.
3. Generate traffic with the app's simulator. Then ask the agent to *"check the experiment"*. The router lands on MONITOR and runs `results.js`.
4. Ask the agent to *"decide"*. `segments.js --url http://localhost:3000/api/events/export` reports that control wins globally, but in EU `ai_label_verified` is best with P≈99%.
5. Approve the decision:
   - `experiment.js complete --control`
   - `ship-segment.js --trait region --value EU --variant ai_label_verified`, which also verifies with `flagsmith evaluate`.
6. `cleanup.js` lists the refs to `ai_label`. The agent removes that branch. The flag is kept because the EU override still targets it.

## Recording the token count (Track 04)

- In Claude Code, run `/cost` (or check the status line) before and after the demo session, and record the delta in the submission.
- For a per-phase breakdown, start each phase in a fresh session (`claude -p "<prompt>" --output-format json` reports `usage`). Sum the `input_tokens` and `output_tokens`.
- Tips for a low count:
  - Keep using the scripts. Their output is under 15 lines, compared with roughly 3 to 10k tokens for a raw results or feature JSON.
  - Let the router decide the phase instead of re-reading files.

## Tests

```bash
cd flagsmith-experiment-lifecycle
node --test tests/*.test.js     # segments.js stats + full lifecycle against a fake CLI (no keys needed)
node tests/make-fixture.js      # regenerate assets/fixture-events.jsonl
cd .. && npx -y skills-ref validate flagsmith-experiment-lifecycle   # -> Valid skill
```

## Layout

- `SKILL.md`: the phase router and safety rules.
- `scripts/`:
  - `state.js`: phase detection and the state file.
  - `preflight.js`, `create.js`, `check-instrumentation.js`.
  - `experiment.js`: start, pause, complete.
  - `results.js`, `segments.js`, `ship-segment.js`, `cleanup.js`.
  - `lib.js`: shared helpers.
- `references/`: CLI cheatsheet, API endpoints with source paths, safety model, instrumentation guide.
- `assets/`: fixtures. `tests/`: node:test suites and the fake CLI.

---

# flagsmith-paywall-experiment (Agent Skill, builds on the lifecycle skill)

This skill specialises in paywall and pricing A/B tests. It **reuses** `flagsmith-experiment-lifecycle` and does not duplicate it:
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
4. **Pricing safety.** `ship.js` refuses when there is SRM, price drift, a stale analysis, a trial arm without `--ack-trial-assumption`, or an arm other than the RPV leader without `--against-rpv`. Otherwise it delegates to the lifecycle gates (`--confirm "<name>"`, `--prod-ok`).

Demo output on the fixture (`node scripts/revenue.js --file assets/fixture-paywall-events.jsonl`):
```
!! TRAP: trial_7d wins conversion (P=100.0%) but annual_first wins revenue/visitor (P=100.0%). Decide on RPV.
trial_7d: cannot win on RPV even at 100% trial->paid
region=EU n=1500 best RPV=monthly_first P=94.5% ** DIFFERS :: ...
WINNER on RPV: annual_first (P=100.0%). next: ship.js --variant annual_first (dry-run)
```

Install it next to the lifecycle skill. It finds `../flagsmith-experiment-lifecycle`, or you can set `FLAGSMITH_LIFECYCLE_DIR`:
```bash
ln -s "$PWD/flagsmith-paywall-experiment" ~/.claude/skills/
cd flagsmith-paywall-experiment && node --test tests/*.test.js   # math + plan/metrics/ship vs fake CLI
node tests/make-fixture.js                                       # regenerate assets/fixture-paywall-events.jsonl
cd .. && npx -y skills-ref validate flagsmith-paywall-experiment
```
