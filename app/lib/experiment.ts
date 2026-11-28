// Shared experiment constants. Names MUST match /CONTRACT.md exactly —
// Flagsmith event names are case-sensitive and mismatches are silently dropped.

export const FEATURE_KEY = "review_summary_label" as const;

export const VARIANTS = ["no_label", "ai_label", "ai_label_verified"] as const;
export type Variant = (typeof VARIANTS)[number];
export const CONTROL_VARIANT: Variant = "no_label";

export const EVENT_ADD_TO_CART = "add_to_cart" as const;
export const EVENT_SUMMARY_EXPANDED = "summary_expanded" as const;
/** Guardrail (CONTRACT v2): Occurrence, direction down = bad. Fired once per visit on /checkout with items. */
export const EVENT_CHECKOUT_STARTED = "checkout_started" as const;

export const EVENT_TYPES = ["exposure", EVENT_ADD_TO_CART, EVENT_SUMMARY_EXPANDED, EVENT_CHECKOUT_STARTED] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// ---------- Experiment 2: Lumora+ paywall (see CONTRACT.md) ----------

export const PAYWALL_FEATURE_KEY = "paywall_layout" as const;
export const PAYWALL_VARIANTS = ["monthly_first", "annual_first", "trial_7d"] as const;
export type PaywallVariant = (typeof PAYWALL_VARIANTS)[number];
export const PAYWALL_CONTROL: PaywallVariant = "monthly_first";

export const EVENT_PAYWALL_VIEW = "paywall_view" as const;
export const EVENT_PAYWALL_SUBSCRIBE = "paywall_subscribe" as const;
export const EVENT_SUBSCRIPTION_REVENUE = "subscription_revenue" as const;
/** Guardrail (CONTRACT v2): Occurrence, direction up = bad. Fired from "Cancel membership" on /plus. */
export const EVENT_MEMBERSHIP_CANCEL = "membership_cancel" as const;
// checkout_started is also logged against paywall_layout (second local record) so the paywall
// skill can check that the membership offer doesn't hurt checkout either.
export const PAYWALL_EVENT_TYPES = [
  "exposure",
  EVENT_PAYWALL_VIEW,
  EVENT_PAYWALL_SUBSCRIBE,
  EVENT_SUBSCRIPTION_REVENUE,
  EVENT_MEMBERSHIP_CANCEL,
  EVENT_CHECKOUT_STARTED,
] as const;
export type PaywallEventType = (typeof PAYWALL_EVENT_TYPES)[number];

/** Fixed plan prices (never change mid-experiment). `value` sent with subscription_revenue = first charge. */
export const PLANS = {
  monthly: { id: "monthly", name: "Monthly", price: 4.99, period: "mo" },
  annual: { id: "annual", name: "Annual", price: 39.99, period: "yr", perMonth: 3.33, savePct: 33 },
} as const;
export type PlanId = keyof typeof PLANS;

// ---------- Generic experiment registry ----------

export const EXPERIMENTS = {
  [FEATURE_KEY]: { variants: VARIANTS, control: CONTROL_VARIANT, events: EVENT_TYPES },
  [PAYWALL_FEATURE_KEY]: { variants: PAYWALL_VARIANTS, control: PAYWALL_CONTROL, events: PAYWALL_EVENT_TYPES },
} as const;
export type ExperimentKey = keyof typeof EXPERIMENTS;
export type VariantOf<K extends ExperimentKey> = (typeof EXPERIMENTS)[K]["variants"][number];
export type EventOf<K extends ExperimentKey> = (typeof EXPERIMENTS)[K]["events"][number];
export type AnyVariant = Variant | PaywallVariant;
export type AnyEventType = EventType | PaywallEventType;

export function isExperimentKey(k: unknown): k is ExperimentKey {
  return typeof k === "string" && Object.prototype.hasOwnProperty.call(EXPERIMENTS, k);
}

export function isVariantOf<K extends ExperimentKey>(key: K, v: unknown): v is VariantOf<K> {
  return typeof v === "string" && (EXPERIMENTS[key].variants as readonly string[]).includes(v);
}

export function isEventOf<K extends ExperimentKey>(key: K, t: unknown): t is EventOf<K> {
  return typeof t === "string" && (EXPERIMENTS[key].events as readonly string[]).includes(t);
}

/** Generic version of resolveVariant for any registered experiment. */
export function resolveVariantFor<K extends ExperimentKey>(
  key: K,
  flag: { variant?: string; value?: unknown } | null | undefined,
): VariantOf<K> {
  const control = EXPERIMENTS[key].control as VariantOf<K>;
  if (!flag) return control;
  if (isVariantOf(key, flag.variant)) return flag.variant;
  if (isVariantOf(key, flag.value)) return flag.value;
  return control;
}

export type Region = "EU" | "NA" | "APAC" | "OTHER";
export type Device = "mobile" | "desktop";

/**
 * One line of the local event log (GET /api/events/export).
 * Experiment 1 records omit `experiment` (treated as `review_summary_label`) and `value`.
 */
export interface EventRecord {
  ts: string;
  identity: string;
  type: AnyEventType;
  variant: AnyVariant;
  country: string;
  region: Region;
  device: Device;
  experiment?: ExperimentKey;
  value?: number;
}

export function isVariant(v: unknown): v is Variant {
  return typeof v === "string" && (VARIANTS as readonly string[]).includes(v);
}

/**
 * Resolve the variant key from a Flagsmith flag. Identity evaluation sets
 * `flag.variant` to the variant key; we fall back to the flag value in case
 * the variant values were set to the same strings as the keys.
 */
export function resolveVariant(flag: { variant?: string; value?: unknown } | null | undefined): Variant {
  if (!flag) return CONTROL_VARIANT;
  if (isVariant(flag.variant)) return flag.variant;
  if (isVariant(flag.value)) return flag.value;
  return CONTROL_VARIANT;
}

const EU = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV",
  "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  // Wider Europe / EEA — grouped with EU for this experiment's segment analysis.
  "GB", "NO", "IS", "LI", "CH",
]);
const NA = new Set(["US", "CA", "MX"]);
const APAC = new Set([
  "IN", "JP", "CN", "KR", "SG", "AU", "NZ", "ID", "MY", "TH", "VN", "PH", "HK", "TW", "PK", "BD", "LK",
]);

export function regionFor(country: string): Region {
  const c = country.toUpperCase();
  if (EU.has(c)) return "EU";
  if (NA.has(c)) return "NA";
  if (APAC.has(c)) return "APAC";
  return "OTHER";
}

export function normaliseCountry(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const c = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : null;
}
