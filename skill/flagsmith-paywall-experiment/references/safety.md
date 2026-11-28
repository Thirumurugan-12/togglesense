# Pricing safety model

These rules sit on top of the lifecycle skill's `references/safety.md`, and all of those rules still apply.

| Action | Default | Needs |
|---|---|---|
| `plan.js` | writes local state only | `--force` to overwrite |
| `metrics.js` | dry-run | `--apply`, and `--prod-ok` if the environment name matches `/prod/i` |
| `ship.js` (global or `--segment`) | guards, then the lifecycle dry-run | `--confirm "<experiment name>"` typed by the human, and `--prod-ok` in prod |
| lifecycle create / start / complete / archive | dry-run | as in the lifecycle skill |

## ship.js refuses (exit 4), even with `--confirm`, when:
1. There is no `revenue.js` analysis from the last 24 hours. A decision must be based on fresh numbers.
2. The SRM p-value is below 0.001, meaning the traffic split is broken.
3. The analysis showed **price drift**: revenue values that are not among the prices locked at PLAN.
4. The target is a **trial arm** and `--ack-trial-assumption` is missing. Before the human acknowledges, show them the trial→paid rate, its source (ASSUMPTION or measured) and the break-even rate.
5. The target is not the RPV leader (global, or for that segment), or the global RPV verdict is INCONCLUSIVE. Override only with `--against-rpv "<reason>"`. The reason is recorded in state.

## Agent rules
- **Show before shipping.** Show the human the `revenue.js` output, including any TRAP line, before you propose a ship.
- **Never invent a trial→paid rate.** Use 40% (labelled ASSUMPTION) or a rate the human provides.
- **Never edit prices in code or in Flagsmith while an experiment runs.** If a price must change, complete the experiment first and start a new one.
- **Segment price overrides are pricing changes too.** A region override (e.g. EU → `monthly_first`) is a customer-facing pricing change, so it needs its own confirm. `ship-segment.js` verifies it with `flagsmith evaluate`.
- **Rollback.** Use `flagsmith flag delete <flag> --segment <seg> --yes` for overrides. For a global ship, complete a new decision only after the human approves it.

## Verified API facts
These were checked in `Flagsmith/flagsmith@main` on 2026-11-28 and are not covered by tests against live Flagsmith.

- **Sum uses the event `value`.** In `api/experimentation/results_query.py` (`unit_select`), SUM is `sum_if(float_or_zero(m.value), event matches AND timestamp >= first_exposure)` for each identity. The final select then aggregates `sum` and `sum_squares` per variant. A missing or non-numeric value counts as 0. MEAN averages the value, COUNT counts events, and OCCURRENCE is 0/1. Events accept `value` as JSON (`api/experimentation/sdk_events.py`).
- **Several metrics per experiment.**
  - On create, `ExperimentSerializer.metrics` is a list (`many=True`).
  - You can attach a metric later with `POST experiments/{id}/metrics/` `{metric, expected_direction}` (`experiment_urls.py`, nested `ExperimentMetricViewSet`).
  - A metric can be attached only once per experiment: the constraint `metric_attached_once_per_experiment` in `models.py`.
  - Attaching is rejected on a completed experiment (`ExperimentMetricSerializer.validate`).
  - There is no "primary" flag. Every attached metric gets its own inference (`results.payload.metrics[]`).
- `expected_direction` is one of `increase | decrease | not_increase | not_decrease`, and the metric `direction` is one of `up | down | informational`.
