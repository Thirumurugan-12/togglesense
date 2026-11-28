# Experimentation API (verified against source)

Sources: `Flagsmith/flagsmith@main` (checked 2026-11-28):
- `api/environments/urls.py` (L192-212)
- `api/experimentation/{views,serializers,models,constants,services,stats,metric_definitions}.py`
- `docs/docs/experimentation/set-up-with-a-coding-agent.mdx`

Call these with `flagsmith api <path> -X <METHOD> [--input -] [--jq <expr>]`; the CLI applies the Admin credentials.
Base: `api/v1/environments/{ENV_KEY}/`, where `{ENV_KEY}` is the client-side environment key.

| Purpose | Method + path | Source |
|---|---|---|
| Warehouse check | `GET warehouse-connections/` | urls.py → `experimentation.urls` |
| List metrics | `GET experiment-metrics/` (paginated: `.results[]`) | `metric_urls.py`, `MetricViewSet` |
| Create metric | `POST experiment-metrics/` | `MetricSerializer` |
| List experiments | `GET experiments/?status=running&q=<text>` | `ExperimentViewSet.get_queryset` |
| Create experiment | `POST experiments/` | `ExperimentSerializer.create` |
| Get experiment | `GET experiments/{id}/` (includes `experiment_rollout`) | `ExperimentDetailSerializer` |
| Start | `POST experiments/{id}/start/` (enables rollout, locks flag) | `views.py` `start` |
| Pause | `POST experiments/{id}/pause/` | `pause` |
| Complete | `POST experiments/{id}/complete/` | `complete` + `ExperimentRolloutDecisionSerializer` |
| Change rollout | `PATCH experiments/{id}/rollout/` | `ExperimentRolloutSerializer` |
| Results | `GET experiments/{id}/results/` → `{"results": null \| {...}}` | `results` |
| Refresh results | `POST experiments/{id}/results/refresh/` → 202 (429 if <5 min) | `RESULTS_REFRESH_MIN_INTERVAL` |
| Exposures | `GET experiments/{id}/exposures/`, `POST .../exposures/refresh/` | `exposures` |
| Attach metric later | `POST experiments/{id}/metrics/` `{"metric": id, "expected_direction": "..."}` | `ExperimentMetricViewSet` |

## Bodies

Create metric. `aggregation` is one of `count|sum|mean|occurrence`. `direction` is one of `up|down|informational`. `definition` must be `{version:1, event:<non-empty>}` (`metric_definitions.py`).
```json
{"name":"add_to_cart","aggregation":"occurrence","direction":"up","definition":{"version":1,"event":"add_to_cart"}}
```

Create experiment. `experiment_rollout` is **required** on create. The feature must be MULTIVARIATE. Only one non-completed experiment is allowed per feature+env, otherwise you get a 409.
```json
{"feature": 10, "name": "review label test", "hypothesis": "...",
 "metrics": [{"metric": 7, "expected_direction": "increase"}],
 "experiment_rollout": {"enabled": true, "rollout_percentage": 100,
   "feature_state_value": {"type": "string", "value": "no_label"},
   "multivariate_feature_state_values": [
     {"multivariate_feature_option": 101, "percentage_allocation": 33.33},
     {"multivariate_feature_option": 102, "percentage_allocation": 33.33}]}}
```
- `expected_direction` is one of `increase|decrease|not_increase|not_decrease`.
- Control gets `100 - sum(percentage_allocation)`.
- An optional `audience` field takes `{"match":"any","segment_ids":[<one id>]}`. It is capped at 1 segment (`MAX_AUDIENCE_SEGMENTS`).

Complete. `rollout_decision` is one of `control|variant|disable`. `rollout_variant` (an MV option id) is required only when the decision is `variant`.
```json
{"rollout_decision":"variant","rollout_variant":102}
```

## Results payload (`asdict(ResultsSummary)`, `dataclasses.py`)
```
results: {as_of, is_final, last_error_at, refresh_requested_at,
  payload: {srm_p_value, exposures_timeseries,
    metrics: [{metric_id, variants: {<key>: {n, sum, sum_squares}},
               inference: {<treatment key>: {lift, ci_low, ci_high, chance_to_win} | null},
               conversions_timeseries}]}}
```
- The control arm's key is the reserved `control` (`constants.py` `CONTROL_VARIANT_KEY`). Variant keys come from `$flag_exposure.value`.
- `inference` is null until both control and the treatment have ≥50 identities. Occurrence metrics also need ≥5 conversions per arm.
- Verdict thresholds: "winning" means `chance_to_win` > 0.95, and "losing" means < 0.05 (`docs/.../statistics.md`). An SRM p-value < 0.001 means the split is broken.
- `chance_to_win` is a normal approximation via the delta method (`stats.py`).
