# Instrumenting an experiment

Source: `docs/docs/experimentation/run-an-experiment.mdx`.

**SDKs with event support.** Use these versions or newer; the old `flagsmith` and `flagsmith-nodejs` packages lack the experiment APIs.
- `@flagsmith/flagsmith` 12.4.0+ (browser and React). Current: 12.6.0.
- `@flagsmith/nodejs` 9.1.0+. Current: 9.5.0.
- Python `flagsmith` 6.3.0+.
- Java 8.2.0+, Go v5.3.0+, Flutter 6.2.0+.

## Checklist
1. **Identify every user before reading the flag.** Anonymous exposures are skipped. Use the same identifier for the flag and for events. Set the traits you want to analyse later, e.g. `region` and `device`.
2. **Read the flag with the experiment API.** This records the `$flag_exposure` event:
   - JS: `flagsmith.getExperimentFlag('review_summary_label')`
   - React: `useExperiment('review_summary_label')`
   - Node: `await flagsmith.getExperimentFlag('review_summary_label', identity, traits)`
3. **Render by variant.** Use `flag.variant`, which is the variant key; the control arm is reported as `control`. Fall back to `flag.value`, which is the flag default (e.g. `no_label`) for control.
4. **Track the conversion where success happens.** Call `flagsmith.trackEvent('add_to_cart')`. The name must match the metric exactly, because event names are case-sensitive and mismatches are silently dropped.
5. **Flush before exit.** JS: `await flushEvents()`. Node: `await close()`. Python: `EventProcessorConfig(max_buffer_items=1)`.
6. **For segment analysis, also log locally.** Each exposure and event goes to the app log as `{ts, identity, type, variant, country, region, device}` and is exported as JSON Lines.

Then run `node scripts/check-instrumentation.js --path <src dir>`.
