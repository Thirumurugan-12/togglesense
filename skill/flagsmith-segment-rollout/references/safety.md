# Safety model

| Action | Default | Needs |
|---|---|---|
| create.js | dry-run plan | `--apply` after the human has seen the plan (`--prod-ok` in prod) |
| guardrails.js | dry-run plan | `--apply` (`--prod-ok` in prod); idempotent |
| experiment.js start | refuses while `protocol.js validate` FAILs | fix the code/protocol, never skip |
| experiment.js complete --variant / ship-segment.js / paywall ship.js | refuse if a guardrail regresses > `max_regression` with P > `decision.guardrail_p` (0.9) for that arm, or is not attached | `--override-guardrail "<human's reason>"` (audited as `guardrail-override`) |
| experiment.js start / pause / complete | dry-run plan | `--confirm "<experiment name>"` typed by the human |
| ship-segment.js | dry-run (prints the exact CLI commands) | `--confirm`; experiment must be `completed` |
| cleanup.js --archive | refuses if refs > 0 or segment overrides exist | `--confirm` |
| any mutation in an env whose name matches `/prod/i` | blocked | additionally `--prod-ok`, approved separately |

## Rules for the agent
- **Approval is per plan.** An earlier "yes" does not carry over to a new or changed plan. Re-show the plan and ask again.
- **Show before changing.** Show code diffs before you apply them, and show the CLI commands before you run them.
- **Starting locks the flag.** Starting an experiment locks the flag and turns on rollout. Completing one freezes the results permanently, and the experiment cannot be restarted. Say both of these in the approval prompt.
- **Verify every ship.** After a ship, `ship-segment.js` runs `flagsmith evaluate` for an identity inside the segment and one outside it. A FAIL means stop, report it, and offer a rollback:
  `flagsmith flag delete <flag> --segment <seg> --yes`
- **Data errors stop decisions.** If results show an SRM warning (p < 0.001), do not recommend shipping. Investigate the bucketing first.
- **Segment overrides need evidence.** Only propose one when segments.js marks it `** DIFFERS`, which means P(best) ≥ 90% and every arm has at least the minimum sample. Below that, call the segment exploratory.
- **Keep secrets out.** Never echo `FLAGSMITH_API_KEY`, and never write it into the repo or the state file. The state file holds ids and names only, so it is safe to commit.

## Audit trail
Every gate writes one line to `.flagsmith-audit.jsonl` (cwd): `{ts, experiment, action, decision: dry-run|allowed|refused, reasons[], actor: human|agent, evidence{}}`. `actor` is `human` when the human's `--confirm`/`--apply` was passed. Never edit, backfill or delete lines; commit the file with the repo.

## Guardrail math (verified in Flagsmith/flagsmith@main `api/experimentation/services.py`, `stats.py`)
Results return every attached metric in `results.payload.metrics[]` with `inference[variant] = {lift, ci_low, ci_high, chance_to_win}`; `lift` is relative to control, CI = lift ± 1.96·se, and `chance_to_win` is already flipped for `direction: down` metrics. guard.js uses se = (ci_high − ci_low)/3.92 and P(regression > max) = Φ((regression − max)/se). Flagsmith shows no inference below 50 identities (or 5 conversions for Occurrence) per arm → `n/a`, which does not block.
