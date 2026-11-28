# Safety model

| Action | Default | Needs |
|---|---|---|
| create.js | dry-run plan | `--apply` after the human has seen the plan |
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
