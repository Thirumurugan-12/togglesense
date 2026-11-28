# Lumora Audio: two live A/B tests on a demo store

A small store for the fictional brand **Lumora Audio** that runs real A/B tests with **Flagsmith Experimentation (beta)**:

1. **`review_summary_label`**: does an "AI-generated" label on the review summary cost add-to-carts? This one runs on every product page.
2. **`paywall_layout`**: which Lumora+ membership paywall layout earns the most revenue per visitor? This one runs on `/plus` and in `/cart`.

## Routes

| Route | What it is |
|---|---|
| `/` | Store home: Halo ANC hero, category strip, featured products, Lumora+ teaser (static, so it records no paywall exposure) |
| `/products/[slug]` | Product detail for `halo-anc`, `halo-buds`, `pulse`, `arc-studio` and `travel-case`. Every product page runs experiment 1. `/products/halo-anc` is the canonical page for it. |
| `/cart` | The real cart (React context + localStorage): edit quantities, remove items, see the subtotal. Shipping is free over $99 or for Lumora+ members, otherwise $7.99. Includes the Lumora+ upsell paywall (`placement="cart"`). |
| `/checkout` | Mock checkout form and order summary. "Place order" shows a confirmation. No payment details are collected. |
| `/plus` | The full Lumora+ membership paywall (`placement="page"`) |

Product data lives in `lib/products.ts` and cart/membership state in `components/Cart.tsx`. Each product has its own simple SVG illustration in `components/ProductArt.tsx`, and no external images are used. Members get 10% off and free shipping in the cart and at checkout. A member can reset their membership from `/plus` with "Cancel membership (demo reset)".

## Experiment 1: `review_summary_label`

The page shows an AI-written review summary. The multivariate flag `review_summary_label` decides how that summary is labelled:

| Variant (key) | What the shopper sees |
|---|---|
| `no_label` (control) | No badge |
| `ai_label` | ✨ AI-generated summary |
| `ai_label_verified` | ✨ AI-generated · ✓ verified by humans |

- **Primary metric:** occurrence of the `add_to_cart` event (fired by the Add to cart button)
- **Secondary metric:** count of the `summary_expanded` event (fired by "Read more")

All names follow [`../CONTRACT.md`](../CONTRACT.md).

## Experiment 2: `paywall_layout` (Lumora+ membership)

Hypothesis: making the annual plan the default (with "Save 33%") raises revenue per visitor compared with putting monthly first. A 7-day free trial should get more subscribe clicks but may lower revenue per visitor.

| Variant (key) | What the shopper sees |
|---|---|
| `monthly_first` (control = flag default value) | Monthly is listed first and preselected; annual shows $39.99/yr |
| `annual_first` | Annual is listed first and preselected, with a "Save 33%" badge and the price shown as $3.33/mo |
| `trial_7d` | Monthly is preselected, with a "Start 7-day free trial" button ($0 today) |

The plans are fixed: **Monthly $4.99/mo** and **Annual $39.99/yr** (= $3.33/mo, save 33%). Benefits: free 2-day shipping on everything, a 3-year warranty, 10% off with members' prices, and early access.

Events, all case-sensitive:

- `paywall_view` (Count, informational) fires once each time the paywall is shown (on `/plus` or in the cart).
- `paywall_subscribe` (Occurrence, **primary**) fires when the shopper clicks the subscribe button and then confirms on the inline mock payment step.
- `subscription_revenue` (Sum) fires together with `paywall_subscribe`. Its numeric `value` is the first charge: `4.99`, `39.99`, or `0` for a trial.

How the value reaches Flagsmith: the app calls `flagsmith.trackEvent("subscription_revenue", { value })` in the browser, and the simulator calls `flagsmith.trackEvent("subscription_revenue", { identifier, value })` in Node. This is the documented form for Sum and Mean metrics (["Sum adds up the `value` field sent with each event"](https://docs.flagsmith.com/experimentation/create-metrics)). It also matches the SDK typings: `trackEvent(event, { value?: string | number | boolean | null })` in `@flagsmith/flagsmith` 12.6 and `@flagsmith/nodejs` 9.5. Both SDKs serialise the value as a string on the wire. Flagsmith's docs show numeric values being summed.

Members never see the offer, so they are never exposed. Instead `/plus` shows them a small "You're a Lumora+ member" panel with **Manage membership → Cancel membership → Yes, cancel** (a confirm step). The variant a visitor joined under is saved in the membership (`lumora.membership.v1` → `variant`).

## Guardrails (CONTRACT v2)

| Experiment | Guardrail event | Aggregation | Bad direction | When it fires |
|---|---|---|---|---|
| `review_summary_label` | `checkout_started` | Occurrence | down | Once per visit (browser session) when a visitor with items in the cart lands on `/checkout` |
| `paywall_layout` | `membership_cancel` | Occurrence | up | A member confirms "Cancel membership" on `/plus` |

How they are sent (`useGuardrails()` in `components/Experiment.tsx`):

- **Flagsmith:** one `flagsmith.trackEvent(event)` per action, flushed immediately (same SDK call as the conversions). Flagsmith events belong to the identity, so every experiment the identity is enrolled in sees them.
- **No extra exposure:** `/checkout` and the member panel render no treatment, so the variant is read with `flagsmith.getAllFlags()` (never `useExperiment` / `getExperimentFlag`), which records no `$flag_exposure`.
- **Local log:** `checkout_started` writes one record with the visitor's `review_summary_label` variant (no `experiment` field, like every experiment-1 record) and, if the visitor is enrolled in `paywall_layout`, a second record with `"experiment": "paywall_layout"` and their paywall variant. `membership_cancel` writes one `paywall_layout` record with the variant the member **joined under** (older memberships without a stored variant fall back to the current assignment). Identities outside an experiment's rollout get no local record for it.

## How it works

- `components/Experiment.tsx` gives every visitor an identity of the form `visitor_<uuid>`, kept in localStorage. It also sets three traits: `country`, `region` and `device`.
  - `country` comes from Vercel's `x-vercel-ip-country` header via `/api/geo`. Add `?country=DE` to the URL to override it for demos.
  - `region` is one of `EU`, `NA`, `APAC` or `OTHER`. The UK, Norway, Iceland, Liechtenstein and Switzerland count as `EU`.
  - `device` is `mobile` or `desktop`, worked out from the user agent and viewport.
- It uses the Flagsmith React SDK (`@flagsmith/flagsmith` ≥ 12.4):
  - `<FlagsmithProvider options={{ environmentID, identity, traits, enableEvents: true }}>` sets up the client once, in the root layout.
  - `useExperimentFlag(key)` is our wrapper around the SDK's `useExperiment(key)`. It evaluates one flag, records the exposure (Flagsmith `$flag_exposure` plus the local log), and returns `{ ready, variant, enrolled, track(type, value?) }`. It is called only by components that render the treatment: `<ReviewExperiment>` on product pages and `<Paywall>` for non-members.
  - `trackEvent(type, { value })` records conversions.
  - `flushEvents()` runs right after `add_to_cart` and `paywall_subscribe`, and when the page is hidden, because events are buffered for about 10 seconds.
- **Local event log, used for segment analysis:** Flagsmith reports results globally only, so the app also logs every exposure and event itself.
  - `POST /api/events` accepts one record or an array of them.
  - `GET /api/events/export` returns everything as JSON Lines.
  - Paywall records add `"experiment": "paywall_layout"` and, on `subscription_revenue`, `"value": <number>`. Experiment 1 records keep their original shape with no `experiment` field.
  - Records are stored in Upstash Redis when it is configured. Otherwise they go to `app/.data/events.jsonl`.
- **Demo mode:** if `NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID` is not set, the page still works. It picks a variant locally from a hash of the visitor ID and writes to the local log only. In this mode only, `?variant=ai_label` forces the review variant and `?paywall=annual_first` (or `monthly_first`, `trial_7d`) forces the paywall variant.
- **Debug overlay:** add `?debug=1` to show the identity, traits, variant and enrolment status. Product pages show the review experiment, and the paywall shows its own line.

## Setup

```bash
cd app
npm install
cp .env.example .env.local   # fill in the keys
npm run dev -- -p 4000       # http://localhost:4000  (try /products/halo-anc?debug=1&country=DE)
```

### Environment variables

| Var | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID` | browser | Client-side environment key |
| `FLAGSMITH_SERVER_KEY` | simulator | Server-side environment key (`ser.…`). Keep it secret. |
| `APP_BASE_URL` | simulator | Where the simulator sends its records. `--base-url` overrides it. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | API routes | Event log store. Vercel's KV/Upstash integration names (`KV_REST_API_URL` / `KV_REST_API_TOKEN`) also work. |
| `FLAGSMITH_API_KEY`, `FLAGSMITH_PROJECT_ID`, `FLAGSMITH_ENVIRONMENT_KEY` | `../skill` | Not used by the app |

## Create the flag and the experiment

Use the Flagsmith CLI (`npm i -g @flagsmith/cli`, v2), then run `flagsmith login` and `flagsmith init`.

> ⚠️ **CLI bug #126:** variants created without a key can't be used in experiments. Always add variants with `flagsmith feature variant add --key …`, not the inline `--variants` option of `feature create`.

```bash
# The flag's own default value IS the control arm (Flagsmith reserves the key `control` for it).
flagsmith feature create review_summary_label --value no_label --enabled \
  --description "Label on the AI review summary (experiment)"
# Add ONLY the two treatments as variants — never add `no_label` as a variant, or control gets 0% traffic
# and every win probability stays null.
flagsmith feature variant add review_summary_label --key ai_label          --value ai_label
flagsmith feature variant add review_summary_label --key ai_label_verified --value ai_label_verified
```

Each variant's value is the same as its key. Control is served as `variant: "control"` with value `no_label`; the app resolves it via the `flag.value` fallback.

Next, set up the experiment — either with the skill (`../skill`, recommended: it creates metrics + experiment through `flagsmith api` with an approval gate) or in the Flagsmith dashboard (see the [Flagsmith experimentation docs](https://docs.flagsmith.com/experimentation)):

1. **Create metrics** for the events `add_to_cart` (Occurrence) and `summary_expanded` (Count). Event names are case-sensitive.
2. **Create an experiment** on `review_summary_label`: allocate 33.33% to each of `ai_label` and `ai_label_verified` (control gets the remainder), `add_to_cart` as the primary metric, `summary_expanded` as secondary.
3. **Start** the experiment. Exposures only count once it is running. If an identity is outside the rollout, `flag.experiment.inExperiment` is false, and the app leaves that identity out of its local log too.

### Paywall flag + experiment

```bash
# Default value = control arm `monthly_first` (served as variant "control"). Do NOT add it as a variant.
flagsmith feature create paywall_layout --value monthly_first --enabled \
  --description "Lumora+ paywall layout (experiment)"
flagsmith feature variant add paywall_layout --key annual_first --value annual_first
flagsmith feature variant add paywall_layout --key trial_7d     --value trial_7d
```

Metrics, with case-sensitive event names:

| Metric | Aggregation | Role |
|---|---|---|
| `paywall_subscribe` | Occurrence | **Primary** |
| `subscription_revenue` | Sum (of `value`) | Secondary: revenue per visitor |
| `paywall_view` | Count | Informational |

Create the experiment on `paywall_layout` with 33.33% each for `annual_first` and `trial_7d` (control gets the rest), then start it. Trial sign-ups add $0 to `subscription_revenue`, so model their expected value (trial-to-paid conversion × $4.99 × months retained) separately.

## Deploy to Vercel

1. Import the repository and set the **Root Directory** to `app`.
2. Add `NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID`.
3. Add an Upstash Redis database from the Vercel Marketplace. It injects the Redis env vars for you. Without Redis, the log falls back to ephemeral `/tmp` storage on Vercel, so add Redis before running a real test.
4. Deploy. `x-vercel-ip-country` is then filled in automatically.

## Traffic simulator

`scripts/simulate.ts` uses the Flagsmith Node SDK (`@flagsmith/nodejs` ≥ 9.1) with the server key. Choose which experiment to drive with `--experiment review|paywall|both`. The default is `review`, which keeps the original behaviour. With `both`, each visitor sees the product page and then the paywall under the same identity. For each simulated visitor in the review experiment it:

1. Creates a `visitor_<uuid>` identity (or `visitor_sim_<seed>_<i>` with `--seed`) with a realistic country and device mix.
2. Calls `getExperimentFlag('review_summary_label', identity, traits)` to get the variant. This also records the exposure.
3. Fires `trackEvent('add_to_cart' | 'summary_expanded', { identifier })`, using the conversion rates in the config file.

4. Guardrail: visitors who added to cart fire `checkout_started` with the configured probability (so it is roughly proportional to add-to-cart; slightly lower for `ai_label`).

For the paywall it calls `getExperimentFlag('paywall_layout', …)`, fires 1–4 `paywall_view` events, and with the configured probability fires `subscription_revenue` (with `value`) followed by `paywall_subscribe`. Guardrail: some subscribers then fire `membership_cancel` (trial users most, annual least). With `--experiment both`, a visitor who started checkout also gets a second local `checkout_started` record attributed to their paywall variant (Flagsmith gets the event once).

Visitors run in batches (`--batch`, default 1000). After each batch it awaits `flushEvents()` on the Flagsmith SDK (whose buffer is sized to hold a whole batch, so nothing is dropped) and POSTs that batch's records to `<base-url>/api/events` in chunks of 500. At the end it runs `flushEvents()` and `close()`. Ctrl-C finishes the current batch, flushes and posts it, then prints the summary. Throughput (visitors/s, records/s, Flagsmith events) is printed per batch and at the end.

**Reproducible runs:** `--seed N` names identities `visitor_sim_<N>_<i>` and draws every random choice (traits, local variant assignment, behaviour) from a PRNG seeded with `(N, i)`, so the result does not depend on concurrency or batch size. Add `--start <ISO>` to fix timestamps as well: two runs with the same flags produce a byte-identical event log (checked with 12,000 visitors at different `--batch`/`--concurrency`). Against live Flagsmith, variants are Flagsmith's own (deterministic per identity). Re-using a seed re-sends the same identities, so pick a new seed for new traffic.

```bash
npx tsx scripts/simulate.ts --users 200 --dry-run                     # preview, no network
npx tsx scripts/simulate.ts --users 300 --local-only --base-url http://localhost:4000   # local log only, no Flagsmith
npx tsx scripts/simulate.ts --users 600 --dry-run --experiment paywall                 # preview the paywall test
FLAGSMITH_SERVER_KEY=ser.xxx npx tsx scripts/simulate.ts --users 1000 --base-url https://<app>.vercel.app
FLAGSMITH_SERVER_KEY=ser.xxx npx tsx scripts/simulate.ts --users 1000 --experiment both --base-url https://<app>.vercel.app
npx tsx scripts/simulate.ts --users 20000 --experiment both --seed 42 --start 2026-11-28T00:00:00Z \
  --batch 1000 --concurrency 25 --local-only --base-url http://localhost:4000             # large, reproducible
```

Flags: `--users N`, `--experiment review|paywall|both`, `--base-url URL` (default `$APP_BASE_URL` or `http://localhost:4000`), `--dry-run`, `--local-only`, `--no-app`, `--concurrency N`, `--seed N`, `--start ISO`, `--batch N`. If `FLAGSMITH_SERVER_KEY` is missing, the script exits with a clear message instead of crashing.

### Transparency: the traffic is simulated

The conversion data from the simulator is **synthetic**. Every assumption is in [`scripts/simulation-config.ts`](scripts/simulation-config.ts):

- **Baseline add-to-cart rate for the control on desktop:** NA 12%, EU 11.5%, APAC 10%, OTHER 9%.
- **Variant effect on add-to-cart, as a multiplier on the baseline:**

  | Region | `ai_label` | `ai_label_verified` |
  |---|---|---|
  | EU | 0.70 | 0.94 |
  | NA | 0.90 | 0.98 |
  | APAC | 0.96 | 1.00 |
  | OTHER | 0.93 | 0.98 |

  EU shoppers penalise the bare AI label most strongly, and "verified by humans" recovers most of that loss.
- **Mobile:** a 0.85× multiplier on add-to-cart. 58% of traffic is mobile.
- **`summary_expanded` rate:** 16% for `no_label`, 23% for `ai_label`, 21% for `ai_label_verified`.

- **Paywall (`paywall_layout`):**
  - **Base subscribe rate for the control on desktop:** NA 6%, EU 4.5%, APAC 5%, OTHER 4%. EU visitors are more price-sensitive.
  - **Multiplier on the subscribe rate:**

    | Region | `annual_first` | `trial_7d` |
    |---|---|---|
    | EU | 0.82 | 1.65 |
    | NA | 0.92 | 1.45 |
    | APAC | 0.88 | 1.50 |
    | OTHER | 0.86 | 1.50 |

  - **Mobile:** a 0.9× multiplier.
  - **Share of subscribers who choose annual:** `monthly_first` 22%, `annual_first` 68%, `trial_7d` 12%.
  - **Result:** `annual_first` gets a slightly lower subscribe rate but much higher revenue per visitor. `trial_7d` gets the highest subscribe rate but has a $0 first charge.

- **Guardrails:**
  - **`checkout_started` given add-to-cart:** `no_label` 62%, `ai_label` 57%, `ai_label_verified` 61%.
  - **`membership_cancel` given subscribe:** `monthly_first` 14%, `annual_first` 6%, `trial_7d` 38%.

Real visitors to the deployed page go through exactly the same code paths, and their events are real.
