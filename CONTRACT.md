# Shared contract: demo app ↔ experiment skill

Both `app/` (demo product page + traffic simulator) and `skill/` (Agent Skill) must use these exact names. Event names are case-sensitive in Flagsmith; mismatches are silently dropped.

## Experiment
- Hypothesis: Labelling an AI-written review summary as "AI-generated" lowers add-to-cart; adding "verified by humans" recovers trust.
- Flagsmith feature (multivariate) key: `review_summary_label`
- Arms (treatment variants MUST have a `key` — CLI bug #126: add with `flagsmith feature variant add --key`):
  - `no_label` — control = the flag's default value (served as variant `control`; NOT added as a variant)
  - `ai_label`
  - `ai_label_verified`
- Primary metric: Occurrence of event `add_to_cart`
- Secondary (informational): Count of event `summary_expanded`

## Identity & traits
- Every visitor is identified (anonymous exposures are skipped by Flagsmith). Identifier: `visitor_<uuid>` persisted in localStorage (browser) / generated per simulated user.
- Traits set on identify:
  - `country`: ISO-2 code (e.g. `US`, `IN`, `DE`, `FR`, `GB`)
  - `region`: `EU` | `NA` | `APAC` | `OTHER` (derived from country)
  - `device`: `mobile` | `desktop`

## Local event log (for segment analysis)
Flagsmith results are global only. The app ALSO records every exposure and event to its own log so the skill can break results down by segment.
- Endpoint: `GET /api/events/export` → JSON Lines, one object per line:
  `{"ts": ISO8601, "identity": "visitor_...", "type": "exposure"|"add_to_cart"|"summary_expanded", "variant": "no_label"|"ai_label"|"ai_label_verified", "country": "US", "region": "NA", "device": "desktop"}`
- Simulator writes the same records (POST `/api/events` or directly to the same store).

## Env vars
- `NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID` — client-side environment key
- `FLAGSMITH_SERVER_KEY` — server-side environment key (simulator)
- `FLAGSMITH_API_KEY` — Admin API / CLI key (skill)
- `FLAGSMITH_PROJECT_ID`, `FLAGSMITH_ENVIRONMENT_KEY` — used by skill

---

# Experiment 2: Paywall (Lumora+ membership)

- Hypothesis: Defaulting to the annual plan (with "save X%") raises revenue per visitor vs monthly-first; a 7-day free trial raises subscribe clicks but may lower revenue per visitor.
- Flagsmith multivariate feature key: `paywall_layout`
  - control = flag default value `monthly_first` (served as variant `control`; NOT added as a variant)
  - variant `annual_first` — annual plan preselected, "Save 33%" badge, price shown as per-month equivalent
  - variant `trial_7d` — monthly plan with "Start 7-day free trial" CTA
- Plans (fixed, never change mid-experiment): Monthly $4.99/mo; Annual $39.99/yr (= $3.33/mo, save 33%).
- Events (case-sensitive):
  - `paywall_view` (Count, informational) — paywall rendered
  - `paywall_subscribe` (Occurrence, PRIMARY) — subscribe/trial CTA clicked and mock payment confirmed
  - `subscription_revenue` (Sum, uses numeric `value` = first-charge USD: monthly 4.99, annual 39.99, trial 0 → the skill models expected value separately) — fired together with `paywall_subscribe`
- Local event log (same store/endpoint as experiment 1) adds optional fields: `"experiment": "paywall_layout"`, `"value": number`. Records from experiment 1 omit `experiment` (treated as `review_summary_label`).
- Paywall placements: `/plus` page and a membership upsell panel in `/cart`. Same visitor identity + traits as experiment 1.
