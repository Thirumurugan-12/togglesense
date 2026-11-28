# ToggleSense — one-command checks for both Agent Skills + the demo app.
#   make test      offline: node tests (both skills), skills-ref validate, app typecheck, protocol lint (--offline)
#   make validate  live, READ-ONLY: protocol lint incl. live flag variants + experiment metric definitions
#   make results   live, read-only: Flagsmith results + segments + revenue for both experiments
#   make demo      print the ordered command list (nothing runs)
# Live targets need: set -a; . ./.env; set +a   and the flagsmith CLI v2 on PATH.

SR  := skill/flagsmith-segment-rollout/scripts
PW  := skill/flagsmith-paywall-experiment/scripts
APP ?= http://localhost:4000
EXPORT := $(APP)/api/events/export
PROTOS := experiments/review_summary_label.protocol.json experiments/paywall_layout.protocol.json

.PHONY: test test-skills skills-ref typecheck lint-offline validate results demo

test: test-skills skills-ref typecheck lint-offline
	@echo "make test: all green"

test-skills:
	cd skill/flagsmith-segment-rollout && node --test tests/*.test.js
	cd skill/flagsmith-paywall-experiment && node --test tests/*.test.js

skills-ref:
	cd skill && npx -y skills-ref validate flagsmith-segment-rollout && npx -y skills-ref validate flagsmith-paywall-experiment

typecheck:
	cd app && npx tsc --noEmit

lint-offline:
	@for p in $(PROTOS); do echo "== $$p"; node $(SR)/protocol.js validate $$p --path app --offline || exit 1; done

validate:
	@rc=0; for p in $(PROTOS); do echo "== $$p"; node $(SR)/protocol.js validate $$p --path app || rc=1; done; exit $$rc

results:
	@echo "== review_summary_label"; node $(SR)/results.js --no-refresh; node $(SR)/segments.js --url $(EXPORT)
	@echo "== paywall_layout"; FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json node $(SR)/results.js --no-refresh; \
	  FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json node $(PW)/revenue.js --url $(EXPORT) --flagsmith

demo:
	@echo "Ordered demo (dry-runs are safe; anything with --apply/--confirm/--prod-ok needs the human):"
	@echo " 1  node $(SR)/state.js --live                                   # router: phase + next step"
	@echo " 2  node $(SR)/protocol.js validate experiments/review_summary_label.protocol.json --path app"
	@echo " 3  node $(SR)/guardrails.js                                      # dry-run: guardrail metric attach plan"
	@echo " 4  node $(SR)/results.js                                         # primary + SRM + guardrails"
	@echo " 5  node $(SR)/segments.js --url $(EXPORT)                        # per-region/device P(best)"
	@echo " 6  node $(SR)/experiment.js complete --variant ai_label          # guardrail gate -> dry-run or REFUSED"
	@echo " 7  export FLAGSMITH_EXPERIMENT_STATE=.flagsmith-paywall.json"
	@echo " 8  node $(SR)/protocol.js validate experiments/paywall_layout.protocol.json --path app   # incl. prices"
	@echo " 9  node $(PW)/revenue.js --url $(EXPORT) --flagsmith             # RPV, TRAP, break-even, SRM"
	@echo "10  node $(PW)/ship.js --variant annual_first                     # pricing + guardrail gates, dry-run"
	@echo "11  tail -n 5 .flagsmith-audit.jsonl                              # every gate decision"
