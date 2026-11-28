/**
 * Traffic simulator for the `review_summary_label` and `paywall_layout` experiments.
 *
 *   npx tsx scripts/simulate.ts --users 500 --base-url https://your-app.vercel.app
 *   npx tsx scripts/simulate.ts --users 200 --dry-run        # no network at all
 *   npx tsx scripts/simulate.ts --users 20000 --experiment both --seed 42 --batch 500 --concurrency 25
 *
 * Flags:
 *   --users N        number of simulated visitors (default 300)
 *   --base-url URL   app to mirror records into via POST /api/events
 *                    (default $APP_BASE_URL or http://localhost:4000)
 *   --no-app         don't POST to the app's local event log
 *   --dry-run        no Flagsmith, no HTTP — variants assigned locally, prints the summary
 *   --local-only     no Flagsmith; variants assigned locally but records ARE posted to the app
 *                    (populate the segment log for a UI demo before keys exist)
 *   --concurrency N  parallel identities within a batch (default 10)
 *   --experiment X   review | paywall | both (default review). With `both`, each visitor sees the
 *                    product page AND the Lumora+ paywall under the same identity.
 *   --seed N         reproducible run: identities are `visitor_sim_<N>_<i>` and every random draw
 *                    (traits, local variant assignment, behaviour) comes from a PRNG seeded with
 *                    (N, i), so the result doesn't depend on concurrency or ordering. Without it,
 *                    identities are `visitor_<uuid>` and Math.random() is used (previous behaviour).
 *   --start ISO      base timestamp for records (default: now). Use with --seed for byte-identical logs.
 *   --batch N        visitors per batch (default 1000). After each batch the Flagsmith event buffer
 *                    is flushed (awaited) and the batch's records are POSTed to the app, so memory
 *                    and the SDK buffer stay bounded for large runs (10k+ users) and no event is
 *                    dropped. Throughput is printed per batch and at the end.
 *
 * Guardrails (CONTRACT v2): `checkout_started` (review; also logged against paywall_layout with
 * `both`) and `membership_cancel` (paywall) are simulated too.
 *
 * Env: FLAGSMITH_SERVER_KEY (server-side environment key), optional APP_BASE_URL.
 * Assumptions (conversion rates, traffic mix) live in scripts/simulation-config.ts.
 */
import { randomUUID } from "crypto";
import { Flagsmith } from "@flagsmith/nodejs";
import {
  EVENT_ADD_TO_CART,
  EVENT_CHECKOUT_STARTED,
  EVENT_MEMBERSHIP_CANCEL,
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
  CANCEL_GIVEN_SUBSCRIBE,
  CHECKOUT_GIVEN_ATC,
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

/** Max records per POST /api/events (the route accepts up to 1000). */
const POST_CHUNK = 500;

// ---------- CLI ----------
function parseArgs(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const users = Number(get("--users") ?? 300);
  const concurrency = Number(get("--concurrency") ?? 10);
  const batch = Number(get("--batch") ?? 1000);
  if (!Number.isInteger(users) || users <= 0) fail("--users must be a positive integer");
  if (!Number.isInteger(concurrency) || concurrency <= 0) fail("--concurrency must be a positive integer");
  if (!Number.isInteger(batch) || batch <= 0) fail("--batch must be a positive integer");
  const experiment = (get("--experiment") ?? "review") as ExperimentChoice;
  if (!EXPERIMENT_CHOICES.includes(experiment)) fail(`--experiment must be one of: ${EXPERIMENT_CHOICES.join(", ")}`);
  const seedRaw = get("--seed");
  const seed = seedRaw === undefined ? undefined : Number(seedRaw);
  if (seed !== undefined && (!Number.isSafeInteger(seed) || seed < 0)) fail("--seed must be a non-negative integer");
  const startRaw = get("--start");
  const start = startRaw === undefined ? Date.now() : Date.parse(startRaw);
  if (Number.isNaN(start)) fail("--start must be an ISO 8601 timestamp");
  return {
    experiment,
    users,
    concurrency,
    batch,
    seed,
    start,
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

// ---------- randomness ----------
type Rng = () => number;

/** FNV-1a 32-bit hash. */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: small, fast, good-enough PRNG for simulation. */
function mulberry32(a: number): Rng {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One independent stream per visitor, so results don't depend on concurrency/order. */
function rngFor(seed: number | undefined, index: number): Rng {
  return seed === undefined ? Math.random : mulberry32(hash32(`togglewars:${seed}:${index}`));
}

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];

// ---------- random visitor ----------
function pickCountry(rng: Rng): string {
  const entries = Object.entries(COUNTRY_WEIGHTS);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [c, w] of entries) if ((r -= w) <= 0) return c;
  return entries[0][0];
}

interface SimUser {
  identity: string;
  country: string;
  region: ReturnType<typeof regionFor>;
  device: Device;
}

function makeUser(index: number, seed: number | undefined, rng: Rng): SimUser {
  const country = pickCountry(rng);
  return {
    // Keep the `visitor_` prefix (CONTRACT); underscores are allowed by POST /api/events.
    identity: seed === undefined ? `visitor_${randomUUID()}` : `visitor_sim_${seed}_${index}`,
    country,
    region: regionFor(country),
    device: rng() < MOBILE_SHARE ? "mobile" : "desktop",
  };
}

// ---------- stats ----------
type Stats = Record<string, { exposed: number; add_to_cart: number; summary_expanded: number; checkout_started: number }>;
const bump = (stats: Stats, key: string, field: keyof Stats[string]) => {
  stats[key] ??= { exposed: 0, add_to_cart: 0, summary_expanded: 0, checkout_started: 0 };
  stats[key][field]++;
};

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "-");

function printTable(title: string, stats: Stats) {
  console.log(`\n${title}`);
  const rows = Object.entries(stats)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, s]) => ({
      segment: k,
      exposed: s.exposed,
      add_to_cart: s.add_to_cart,
      "atc rate": pct(s.add_to_cart, s.exposed),
      summary_expanded: s.summary_expanded,
      checkout_started: s.checkout_started,
      "checkout rate": pct(s.checkout_started, s.exposed),
    }));
  console.table(rows);
}

type PaywallStats = Record<string, { exposed: number; views: number; subscribe: number; revenue: number; cancel: number }>;
const bumpPw = (stats: PaywallStats, key: string, field: keyof PaywallStats[string], by = 1) => {
  stats[key] ??= { exposed: 0, views: 0, subscribe: 0, revenue: 0, cancel: 0 };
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
      "sub rate": pct(s.subscribe, s.exposed),
      "revenue $": s.revenue.toFixed(2),
      "rev/visitor $": s.exposed ? (s.revenue / s.exposed).toFixed(3) : "-",
      membership_cancel: s.cancel,
      "cancel rate": pct(s.cancel, s.exposed),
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

  const batchSize = Math.min(opts.batch, opts.users);
  const flagsmith =
    opts.dryRun || opts.localOnly
      ? null
      : new Flagsmith({
          environmentKey: serverKey!,
          enableEvents: true,
          requestTimeoutSeconds: 15,
          // A visitor produces at most ~14 SDK events; size the buffer so a whole batch fits
          // between our awaited flushes and the SDK never has to drop its oldest event.
          eventProcessorConfig: { maxBuffer: Math.max(1000, batchSize * 16) },
        });
  const postToApp = !opts.dryRun && opts.postToApp;

  console.log(
    `Simulating ${opts.users} visitors [experiment: ${opts.experiment}] ${opts.dryRun ? "(DRY RUN — no network)" : opts.localOnly ? "(LOCAL ONLY — no Flagsmith)" : "against Flagsmith"}` +
      (postToApp ? `, mirroring to ${opts.baseUrl}/api/events` : "") +
      (opts.seed !== undefined ? ` · seed ${opts.seed}` : "") +
      ` · batch ${batchSize} × concurrency ${opts.concurrency}`,
  );

  const byVariant: Stats = {};
  const byRegionVariant: Stats = {};
  const pwByVariant: PaywallStats = {};
  const pwByRegionVariant: PaywallStats = {};
  const notEnrolled: Record<string, number> = {};
  const noExperimentWarned = new Set<string>();
  let errors = 0;
  let sdkEvents = 0; // trackEvent calls + exposures recorded by getExperimentFlag
  let recordsTotal = 0;
  let posted = 0;
  let postFailed = false;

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
    if (experiment) sdkEvents++;
    return "variant" in flag ? flag : { value: flag.value };
  }

  const track = (event: string, identifier: string, value?: number) => {
    if (!flagsmith) return;
    sdkEvents++;
    flagsmith.trackEvent(event, value === undefined ? { identifier } : { identifier, value });
  };

  /** Simulate one visitor; returns its local-log records (in a deterministic order). */
  async function simulateOne(index: number): Promise<EventRecord[]> {
    const rng = rngFor(opts.seed, index);
    const u = makeUser(index, opts.seed, rng);
    const out: EventRecord[] = [];
    const t0 = opts.start + index; // 1 ms apart keeps log ordering stable
    let checkedOut = false;
    if (opts.experiment !== "paywall") checkedOut = await simulateReview(u, rng, t0, out);
    if (opts.experiment !== "review") await simulatePaywall(u, rng, t0 + 20_000, checkedOut, out);
    return out;
  }

  async function simulatePaywall(u: SimUser, rng: Rng, now: number, checkedOut: boolean, out: EventRecord[]) {
    let variant: PaywallVariant;
    if (flagsmith) {
      const flag = await evaluate(PAYWALL_FEATURE_KEY, u);
      if (!flag) return;
      variant = resolveVariantFor(PAYWALL_FEATURE_KEY, flag);
    } else {
      variant = pick(rng, PAYWALL_VARIANTS);
    }
    const rec = (type: PaywallEventType, offsetMs: number, value?: number): EventRecord => ({
      ts: new Date(now + offsetMs).toISOString(),
      ...u,
      type,
      variant,
      experiment: PAYWALL_FEATURE_KEY,
      ...(value !== undefined ? { value } : {}),
    });
    const seg = `${u.region} · ${variant}`;
    out.push(rec("exposure", 0));
    bumpPw(pwByVariant, variant, "exposed");
    bumpPw(pwByRegionVariant, seg, "exposed");

    let views = 1;
    while (views < 4 && rng() < EXTRA_VIEW_PROB) views++;
    for (let i = 0; i < views; i++) {
      track(EVENT_PAYWALL_VIEW, u.identity);
      out.push(rec(EVENT_PAYWALL_VIEW, 500 + i * 30_000));
    }
    bumpPw(pwByVariant, variant, "views", views);
    bumpPw(pwByRegionVariant, seg, "views", views);

    // checkout_started was already sent to Flagsmith once (review step); this is the second
    // local record, attributed to the visitor's paywall variant (CONTRACT v2).
    if (checkedOut) out.push(rec(EVENT_CHECKOUT_STARTED, 1000));

    if (rng() < subscribeRate(u.region, u.device, variant)) {
      const annual = rng() < ANNUAL_SHARE[variant];
      const value = annual ? FIRST_CHARGE.annual : variant === "trial_7d" ? FIRST_CHARGE.trial : FIRST_CHARGE.monthly;
      // Numeric `value` feeds the Sum metric on subscription_revenue (Node SDK: trackEvent(event, { identifier, value })).
      track(EVENT_SUBSCRIPTION_REVENUE, u.identity, value);
      track(EVENT_PAYWALL_SUBSCRIBE, u.identity);
      out.push(rec(EVENT_SUBSCRIPTION_REVENUE, 15_000, value), rec(EVENT_PAYWALL_SUBSCRIBE, 15_000));
      bumpPw(pwByVariant, variant, "subscribe");
      bumpPw(pwByRegionVariant, seg, "subscribe");
      bumpPw(pwByVariant, variant, "revenue", value);
      bumpPw(pwByRegionVariant, seg, "revenue", value);

      // Guardrail: some subscribers cancel from /plus → Manage → Cancel membership.
      if (rng() < CANCEL_GIVEN_SUBSCRIBE[variant]) {
        track(EVENT_MEMBERSHIP_CANCEL, u.identity);
        out.push(rec(EVENT_MEMBERSHIP_CANCEL, 120_000));
        bumpPw(pwByVariant, variant, "cancel");
        bumpPw(pwByRegionVariant, seg, "cancel");
      }
    }
  }

  /** Returns whether the visitor started checkout (for the paywall's second guardrail record). */
  async function simulateReview(u: SimUser, rng: Rng, now: number, out: EventRecord[]): Promise<boolean> {
    let variant: Variant;

    if (flagsmith) {
      // Evaluates the flag for this identity (upserting traits) and records the
      // $flag_exposure event if the identity is enrolled in the running experiment.
      const flag = await evaluate(FEATURE_KEY, u);
      if (!flag) return false;
      variant = resolveVariant(flag);
    } else {
      variant = pick(rng, VARIANTS);
    }

    const rec = (type: EventType, offsetMs: number): EventRecord => ({
      ts: new Date(now + offsetMs).toISOString(),
      ...u,
      type,
      variant,
    });
    const seg = `${u.region} · ${variant}`;
    out.push(rec("exposure", 0));
    bump(byVariant, variant, "exposed");
    bump(byRegionVariant, seg, "exposed");

    if (rng() < SUMMARY_EXPANDED[variant]) {
      track(EVENT_SUMMARY_EXPANDED, u.identity);
      out.push(rec(EVENT_SUMMARY_EXPANDED, 4000));
      bump(byVariant, variant, "summary_expanded");
      bump(byRegionVariant, seg, "summary_expanded");
    }
    if (rng() < addToCartRate(u.region, u.device, variant)) {
      track(EVENT_ADD_TO_CART, u.identity);
      out.push(rec(EVENT_ADD_TO_CART, 9000));
      bump(byVariant, variant, "add_to_cart");
      bump(byRegionVariant, seg, "add_to_cart");

      // Guardrail: checkout requires items, so it is ~proportional to add_to_cart.
      if (rng() < CHECKOUT_GIVEN_ATC[variant]) {
        track(EVENT_CHECKOUT_STARTED, u.identity);
        out.push(rec(EVENT_CHECKOUT_STARTED, 14_000));
        bump(byVariant, variant, "checkout_started");
        bump(byRegionVariant, seg, "checkout_started");
        return true;
      }
    }
    return false;
  }

  async function postRecords(records: EventRecord[]) {
    if (!postToApp || postFailed) return;
    for (let i = 0; i < records.length; i += POST_CHUNK) {
      const chunk = records.slice(i, i + POST_CHUNK);
      try {
        const res = await fetch(`${opts.baseUrl}/api/events`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(chunk),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        posted += chunk.length;
      } catch (err) {
        console.error(`✖ Could not POST to ${opts.baseUrl}/api/events: ${(err as Error).message} (further posts skipped)`);
        postFailed = true;
        return;
      }
    }
  }

  // Ctrl-C: finish the current batch, flush and post it, then print the summary.
  let stopRequested = false;
  process.on("SIGINT", () => {
    if (stopRequested) process.exit(130);
    stopRequested = true;
    console.warn("\n⚠ Interrupted — finishing the current batch and flushing (Ctrl-C again to abort).");
  });

  const t0 = performance.now();
  let done = 0;
  for (let from = 0; from < opts.users && !stopRequested; from += batchSize) {
    const to = Math.min(opts.users, from + batchSize);
    const results: EventRecord[][] = new Array(to - from);
    let next = from;
    // Bounded concurrency; `next++` is atomic in single-threaded JS, so each index runs exactly once.
    async function worker() {
      while (next < to && !stopRequested) {
        const i = next++;
        try {
          results[i - from] = await simulateOne(i);
        } catch (err) {
          errors++;
          if (errors <= 3) console.error(`  identity ${i} failed: ${(err as Error).message}`);
        }
        done++;
      }
    }
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, to - from) }, worker));

    // Index order → identical record order for the same seed, whatever the concurrency.
    const records = results.flatMap((r) => r ?? []);
    recordsTotal += records.length;
    if (flagsmith) await flagsmith.flushEvents();
    await postRecords(records);

    const secs = (performance.now() - t0) / 1000;
    console.log(
      `  ${done}/${opts.users} visitors · ${(done / secs).toFixed(0)} visitors/s · ${(recordsTotal / secs).toFixed(0)} records/s` +
        (flagsmith ? ` · ${sdkEvents} Flagsmith events` : ""),
    );
  }

  if (flagsmith) {
    // Events are buffered (~10 s batches) — flush and close before exit so nothing is lost.
    process.stdout.write("Flushing buffered Flagsmith events… ");
    await flagsmith.flushEvents();
    await flagsmith.close();
    console.log("done.");
  }
  const elapsed = (performance.now() - t0) / 1000;

  if (postToApp) console.log(`Mirrored ${posted}/${recordsTotal} records to the app's event log.`);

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
  console.log(
    `\nThroughput: ${done} visitors in ${elapsed.toFixed(1)} s (${(done / elapsed).toFixed(0)} visitors/s, ` +
      `${(recordsTotal / elapsed).toFixed(0)} local records/s${flagsmith ? `, ${sdkEvents} Flagsmith events` : ""}).`,
  );
  if (opts.seed !== undefined) console.log(`Seed ${opts.seed}: re-run with the same flags to reproduce this traffic exactly.`);
  console.log("Note: traffic is SIMULATED using the assumptions in scripts/simulation-config.ts.");
}

main().catch((err) => fail((err as Error).stack ?? String(err)));
