# Paywall playbooks

These are the machine-readable keys in `assets/playbooks.json`. `plan.js --playbook <key>` writes them to the state file.

All playbooks share one event convention:

| Role | Metric | Event | Created by |
|---|---|---|---|
| Primary | Occurrence | `paywall_subscribe` | lifecycle `create.js` |
| Revenue | Sum of `value` (first charge in USD; trial = 0) | `subscription_revenue` | `metrics.js` |
| Exposure context | Count, informational | `paywall_view` | `metrics.js` when it is a guardrail |
| Guardrail | per playbook (see below) | | `metrics.js` |

**Decide on revenue per visitor (RPV) from `revenue.js`.** The subscribe rate is a diagnostic, not the decision.

## Universal pitfalls
- **Never change prices, plans, currency or tax display mid-test.** A change mixes price points and invalidates the RPV comparison. `revenue.js` flags `PRICE DRIFT`.
- **Novelty effect.** A new paywall often spikes in week 1. Run whole weeks (at least 2) before you decide.
- **Trial-to-paid lag.** Trial revenue lands after 7 to 30 days. Until it does, RPV for a trial arm is *modelled* (`trial_to_paid`, labelled ASSUMPTION). Replace it with your measured rate, or wait for the cohort to convert.
- **First-charge bias.** Annual plans collect 12 months of cash up front. Compare with `revenue.js --months 12`, which counts 12 monthly charges and ignores churn, so it is an upper bound for monthly.
- **Price-display rules.** In the EU (Omnibus Directive / Price Indication Directive) and the UK (DMCC Act), show the total price including VAT. Claim a "save X%" against a price that was really charged. A per-month equivalent of an annual plan must also show the billed total ($39.99/yr). In the US (FTC negative-option rule, CA/NY auto-renewal laws), disclose clearly that a trial converts to paid, and make cancellation as easy as sign-up.
- **Same visitor, same price.** Bucket by identity, not by session. Showing two prices to one person causes support tickets and legal risk.

## annual_vs_trial — demo default (CONTRACT.md "Experiment 2")
- **Arms:** control `monthly_first`; variants `annual_first` (annual preselected, "Save 33%", $3.33/mo equivalent) and `trial_7d` (monthly with "Start 7-day free trial").
- **Hypothesis:** annual-first raises RPV. A trial raises subscribe clicks but may lower RPV.
- **Guardrail:** `paywall_view` Count (informational, also a sanity check on exposure).
- **Expect** the classic trap: `trial_7d` wins on conversion and `annual_first` wins on RPV. Read the trial break-even line.

## annual_first
- **Arms:** `monthly_first` (ctl) vs `annual_first`.
- **Guardrail:** `subscription_refund` Occurrence, direction down. Annual buyers who regret it ask for refunds.
- **Pitfall:** the "save X%" badge must use real prices. EU traffic is often more price sensitive, so check the region rows.

## free_trial
- **Arms:** `no_trial` (ctl) vs `trial_7d`. The trial arm is set in `trial_variants`, and shipping it needs `--ack-trial-assumption`.
- **Guardrail:** `trial_cancel` Occurrence, direction down.
- **Pitfall:** don't declare a winner before one trial length plus the billing retry window has passed, unless you accept the modelled rate.

## tiers_decoy
- **Arms:** `two_tiers` (ctl) vs `three_tiers_decoy` (an expensive anchor that makes the middle tier look good).
- **Guardrail:** `paywall_dismiss` Occurrence, direction down. Choice overload can raise exits.
- **Pitfall:** add the new tier's price to `--prices` (e.g. `--prices monthly=4.99,annual=39.99,pro=9.99`). Otherwise its revenue reads as price drift.

## price_point
- **Arms:** `price_499` (ctl) vs `price_599`. Pass both prices: `--prices monthly=4.99,monthly_hi=5.99`.
- **Guardrail:** `subscription_refund` Occurrence, direction down.
- **Pitfall:** this is the most legally sensitive test. Some regions prohibit or restrict showing different prices to different people for the same product. Check with legal, and consider testing on new markets or new plans only.

## hard_vs_soft
- **Arms:** `soft` (dismissible or metered, ctl) vs `hard`.
- **Guardrail:** `session_engaged` Occurrence, expected `not_decrease`. A hard wall can kill top-of-funnel engagement and SEO.
- **Pitfall:** revenue gains can hide long-term audience loss. Watch the guardrail before you ship.

## placement
- **Arms:** `page_only` (ctl) vs `cart_panel` (membership upsell in the cart).
- **Guardrail:** `checkout_complete` Occurrence, expected `not_decrease`. An upsell must not cannibalise the main purchase.
- **Pitfall:** count RPV including order revenue if the cart upsell can distract from checkout. Add an order-revenue event as an extra Sum metric if needed.
