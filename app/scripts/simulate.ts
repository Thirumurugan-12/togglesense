/**
 * Traffic simulator for the `review_summary_label` and `paywall_layout` experiments.
 *
 *   npx tsx scripts/simulate.ts --users 500 --base-url https://your-app.vercel.app
 *   npx tsx scripts/simulate.ts --users 200 --dry-run        # no network at all
 *
 * Flags:
 *   --users N        number of simulated visitors (default 300)
 *   --base-url URL   app to mirror records into via POST /api/events
 *                    (default $APP_BASE_URL or http://localhost:4000)
 *   --no-app         don't POST to the app's local event log
 *   --dry-run        no Flagsmith, no HTTP — variants assigned locally, prints the summary
 *   --local-only     no Flagsmith; variants assigned locally but records ARE posted to the app
 *                    (populate the segment log for a UI demo before keys exist)
 *   --concurrency N  parallel identities (default 10)
 *   --experiment X   review | paywall | both (default review). With `both`, each visitor sees the
 *                    product page AND the Lumora+ paywall under the same identity.
 *
 * Env: FLAGSMITH_SERVER_KEY (server-side environment key), optional APP_BASE_URL.
 * Assumptions (conversion rates, traffic mix) live in scripts/simulation-config.ts.
 */
import { randomUUID } from "crypto";
import { Flagsmith } from "@flagsmith/nodejs";
import {
  EVENT_ADD_TO_CART,
  EVENT_PAYWALL_SUBSCRIBE,
  EVENT_PAYWALL_VIEW,
  EVENT_SUBSCRIPTION_REVENUE,
  EVENT_SUMMARY_EXPANDED,
  FEATURE_KEY,
  PAYWALL_FEATURE_KEY,
  PAYWALL_VARIANTS,
  type Device,
  type EventRecord,
  type EventType,
  type PaywallEventType,
  type PaywallVariant,
  type Variant,
  VARIANTS,
  regionFor,
  resolveVariant,
  resolveVariantFor,
} from "../lib/experiment";
import {
  ANNUAL_SHARE,
  COUNTRY_WEIGHTS,
  EXTRA_VIEW_PROB,
  FIRST_CHARGE,
  MOBILE_SHARE,
  SUMMARY_EXPANDED,
  addToCartRate,
  subscribeRate,
} from "./simulation-config";

const EXPERIMENT_CHOICES = ["review", "paywall", "both"] as const;
type ExperimentChoice = (typeof EXPERIMENT_CHOICES)[number];

// ---------- CLI ----------
function parseArgs(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const users = Number(get("--users") ?? 300);
  const concurrency = Number(get("--concurrency") ?? 10);
  if (!Number.isInteger(users) || users <= 0) fail("--users must be a positive integer");
  if (!Number.isInteger(concurrency) || concurrency <= 0) fail("--concurrency must be a positive integer");
  const experiment = (get("--experiment") ?? "review") as ExperimentChoice;
  if (!EXPERIMENT_CHOICES.includes(experiment)) fail(`--experiment must be one of: ${EXPERIMENT_CHOICES.join(", ")}`);
  return {
    experiment,
    users,
    concurrency,
    baseUrl: (get("--base-url") ?? process.env.APP_BASE_URL ?? "http://localhost:4000").replace(/\/$/, ""),
    dryRun: argv.includes("--dry-run"),
    localOnly: argv.includes("--local-only"),
    postToApp: !argv.includes("--no-app"),
  };
}

function fail(msg: string): never {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

// ---------- random visitor ----------
function pickCountry(): string {
  const entries = Object.entries(COUNTRY_WEIGHTS);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [c, w] of entries) if ((r -= w) <= 0) return c;
  return entries[0][0];
}

interface SimUser {
  identity: string;
  country: string;
  region: ReturnType<typeof regionFor>;
  device: Device;
}

function makeUser(): SimUser {
  const country = pickCountry();
  return {
    identity: `visitor_${randomUUID()}`,
    country,
    region: regionFor(country),
    device: Math.random() < MOBILE_SHARE ? "mobile" : "desktop",
  };
}

// ---------- stats ----------
type Stats = Record<string, { exposed: number; add_to_cart: number; summary_expanded: number }>;
const bump = (stats: Stats, key: string, field: keyof Stats[string]) => {
  stats[key] ??= { exposed: 0, add_to_cart: 0, summary_expanded: 0 };
  stats[key][field]++;
};

function printTable(title: string, stats: Stats) {
  console.log(`\n${title}`);
  const rows = Object.entries(stats)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, s]) => ({
      segment: k,
      exposed: s.exposed,
      add_to_cart: s.add_to_cart,
      "atc rate": s.exposed ? `${((s.add_to_cart / s.exposed) * 100).toFixed(1)}%` : "-",
      summary_expanded: s.summary_expanded,
    }));
  console.table(rows);
}

type PaywallStats = Record<string, { exposed: number; views: number; subscribe: number; revenue: number }>;
const bumpPw = (stats: PaywallStats, key: string, field: keyof PaywallStats[string], by = 1) => {
  stats[key] ??= { exposed: 0, views: 0, subscribe: 0, revenue: 0 };
  stats[key][field] += by;
};

function printPaywallTable(title: string, stats: PaywallStats) {
  console.log(`\n${title}`);
  const rows = Object.entries(stats)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, s]) => ({
      segment: k,
      exposed: s.exposed,
      paywall_view: s.views,
      paywall_subscribe: s.subscribe,
      "sub rate": s.exposed ? `${((s.subscribe / s.exposed) * 100).toFixed(1)}%` : "-",
      "revenue $": s.revenue.toFixed(2),
      "rev/visitor $": s.exposed ? (s.revenue / s.exposed).toFixed(3) : "-",
    }));
  console.table(rows);
}

// ---------- main ----------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const serverKey = process.env.FLAGSMITH_SERVER_KEY;

  if (!opts.dryRun && !opts.localOnly && !serverKey) {
    fail(
      "FLAGSMITH_SERVER_KEY is not set.\n" +
        "  Set it to your environment's server-side key (Environment settings → Keys), e.g.\n" +
        "    FLAGSMITH_SERVER_KEY=ser.xxxxx npx tsx scripts/simulate.ts --users 500 --base-url https://<app>.vercel.app\n" +
        "  or run with --dry-run to preview the simulation without any network calls.",
    );
  }

  const flagsmith = opts.dryRun || opts.localOnly
    ? null
    : new Flagsmith({ environmentKey: serverKey!, enableEvents: true, requestTimeoutSeconds: 15 });

  console.log(
    `Simulating ${opts.users} visitors [experiment: ${opts.experiment}] ${opts.dryRun ? "(DRY RUN — no network)" : opts.localOnly ? "(LOCAL ONLY — no Flagsmith)" : "against Flagsmith"}` +
      (!opts.dryRun && opts.postToApp ? `, mirroring to ${opts.baseUrl}/api/events` : ""),
  );

  const records: EventRecord[] = [];
  const byVariant: Stats = {};
  const byRegionVariant: Stats = {};
  const pwByVariant: PaywallStats = {};
  const pwByRegionVariant: PaywallStats = {};
  const notEnrolled: Record<string, number> = {};
  const noExperimentWarned = new Set<string>();
  let errors = 0;

  /** Evaluate a flag for the identity (records $flag_exposure if enrolled). null = outside the rollout. */
  async function evaluate(key: string, u: SimUser) {
    const traits = { country: u.country, region: u.region, device: u.device };
    const flag = await flagsmith!.getExperimentFlag(key, u.identity, traits);
    const experiment = "experiment" in flag ? flag.experiment : undefined;
    if (!experiment && !noExperimentWarned.has(key)) {
      noExperimentWarned.add(key);
      console.warn(
        `⚠ No running experiment reported for "${key}" — Flagsmith won't count these exposures. ` +
          "Start the experiment in the dashboard first (events are still logged locally).",
      );
    }
    if (experiment && !experiment.inExperiment) {
      notEnrolled[key] = (notEnrolled[key] ?? 0) + 1;
      return null;
    }
    return "variant" in flag ? flag : { value: flag.value };
  }

  async function simulateOne() {
    const u = makeUser();
    if (opts.experiment !== "paywall") await simulateReview(u);
    if (opts.experiment !== "review") await simulatePaywall(u);
  }

  async function simulatePaywall(u: SimUser) {
    let variant: PaywallVariant;
    if (flagsmith) {
      const flag = await evaluate(PAYWALL_FEATURE_KEY, u);
      if (!flag) return;
      variant = resolveVariantFor(PAYWALL_FEATURE_KEY, flag);
    } else {
      variant = PAYWALL_VARIANTS[Math.floor(Math.random() * PAYWALL_VARIANTS.length)];
    }
    const now = Date.now() + 20_000; // after the product-page visit when running `both`
    const rec = (type: PaywallEventType, offsetMs: number, value?: number): EventRecord => ({
      ts: new Date(now + offsetMs).toISOString(),
      ...u,
      type,
      variant,
      experiment: PAYWALL_FEATURE_KEY,
      ...(value !== undefined ? { value } : {}),
    });
    const seg = `${u.region} · ${variant}`;
    records.push(rec("exposure", 0));
    bumpPw(pwByVariant, variant, "exposed");
    bumpPw(pwByRegionVariant, seg, "exposed");

    let views = 1;
    while (views < 4 && Math.random() < EXTRA_VIEW_PROB) views++;
    for (let i = 0; i < views; i++) {
      flagsmith?.trackEvent(EVENT_PAYWALL_VIEW, { identifier: u.identity });
      records.push(rec(EVENT_PAYWALL_VIEW, 500 + i * 30_000));
    }
    bumpPw(pwByVariant, variant, "views", views);
    bumpPw(pwByRegionVariant, seg, "views", views);

    if (Math.random() < subscribeRate(u.region, u.device, variant)) {
      const annual = Math.random() < ANNUAL_SHARE[variant];
      const value = annual ? FIRST_CHARGE.annual : variant === "trial_7d" ? FIRST_CHARGE.trial : FIRST_CHARGE.monthly;
      // Numeric `value` feeds the Sum metric on subscription_revenue (Node SDK: trackEvent(event, { identifier, value })).
      flagsmith?.trackEvent(EVENT_SUBSCRIPTION_REVENUE, { identifier: u.identity, value });
      flagsmith?.trackEvent(EVENT_PAYWALL_SUBSCRIBE, { identifier: u.identity });
      records.push(rec(EVENT_SUBSCRIPTION_REVENUE, 15_000, value), rec(EVENT_PAYWALL_SUBSCRIBE, 15_000));
      bumpPw(pwByVariant, variant, "subscribe");
      bumpPw(pwByRegionVariant, seg, "subscribe");
      bumpPw(pwByVariant, variant, "revenue", value);
      bumpPw(pwByRegionVariant, seg, "revenue", value);
    }
  }

  async function simulateReview(u: SimUser) {
    let variant: Variant;

    if (flagsmith) {
      // Evaluates the flag for this identity (upserting traits) and records the
      // $flag_exposure event if the identity is enrolled in the running experiment.
      const flag = await evaluate(FEATURE_KEY, u);
      if (!flag) return;
      variant = resolveVariant(flag);
    } else {
      variant = VARIANTS[Math.floor(Math.random() * VARIANTS.length)];
    }

    const now = Date.now();
    const rec = (type: EventType, offsetMs: number): EventRecord => ({
      ts: new Date(now + offsetMs).toISOString(),
      ...u,
      type,
      variant,
    });
    records.push(rec("exposure", 0));
    bump(byVariant, variant, "exposed");
    bump(byRegionVariant, `${u.region} · ${variant}`, "exposed");

    if (Math.random() < SUMMARY_EXPANDED[variant]) {
      flagsmith?.trackEvent(EVENT_SUMMARY_EXPANDED, { identifier: u.identity });
      records.push(rec(EVENT_SUMMARY_EXPANDED, 4000));
      bump(byVariant, variant, "summary_expanded");
      bump(byRegionVariant, `${u.region} · ${variant}`, "summary_expanded");
    }
    if (Math.random() < addToCartRate(u.region, u.device, variant)) {
      flagsmith?.trackEvent(EVENT_ADD_TO_CART, { identifier: u.identity });
      records.push(rec(EVENT_ADD_TO_CART, 9000));
      bump(byVariant, variant, "add_to_cart");
      bump(byRegionVariant, `${u.region} · ${variant}`, "add_to_cart");
    }
  }

  // Run with bounded concurrency.
  let started = 0;
  let done = 0;
  async function worker() {
    while (started < opts.users) {
      started++;
      try {
        await simulateOne();
      } catch (err) {
        errors++;
        if (errors <= 3) console.error(`  identity failed: ${(err as Error).message}`);
      }
      done++;
      if (done % 100 === 0) process.stdout.write(`  ${done}/${opts.users}\n`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, opts.users) }, worker));

  if (flagsmith) {
    // Events are buffered (~10 s batches) — close() flushes everything before exit.
    process.stdout.write("Flushing buffered Flagsmith events… ");
    await flagsmith.flushEvents();
    await flagsmith.close();
    console.log("done.");
  }

  if (!opts.dryRun && opts.postToApp && records.length) {
    let posted = 0;
    for (let i = 0; i < records.length; i += 500) {
      const batch = records.slice(i, i + 500);
      try {
        const res = await fetch(`${opts.baseUrl}/api/events`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(batch),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        posted += batch.length;
      } catch (err) {
        console.error(`✖ Could not POST to ${opts.baseUrl}/api/events: ${(err as Error).message}`);
        break;
      }
    }
    console.log(`Mirrored ${posted}/${records.length} records to the app's event log.`);
  }

  if (opts.experiment !== "paywall") {
    printTable(`[${FEATURE_KEY}] By variant`, byVariant);
    printTable(`[${FEATURE_KEY}] By region × variant`, byRegionVariant);
  }
  if (opts.experiment !== "review") {
    printPaywallTable(`[${PAYWALL_FEATURE_KEY}] By variant`, pwByVariant);
    printPaywallTable(`[${PAYWALL_FEATURE_KEY}] By region × variant`, pwByRegionVariant);
  }
  for (const [key, n] of Object.entries(notEnrolled))
    console.log(`${n} identities were outside the "${key}" experiment rollout (skipped).`);
  if (errors) console.log(`${errors} identities failed (see errors above).`);
  console.log("\nNote: traffic is SIMULATED using the assumptions in scripts/simulation-config.ts.");
}

main().catch((err) => fail((err as Error).stack ?? String(err)));
