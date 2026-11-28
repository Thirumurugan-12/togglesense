"use client";

import flagsmith from "@flagsmith/flagsmith";
import type { IFlagsmith } from "@flagsmith/flagsmith/types";
import { FlagsmithProvider, useExperiment, useFlagsmith, useFlagsmithLoading } from "@flagsmith/flagsmith/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  type AnyVariant,
  type Device,
  EVENT_ADD_TO_CART,
  EVENT_CHECKOUT_STARTED,
  EVENT_MEMBERSHIP_CANCEL,
  EVENT_PAYWALL_SUBSCRIBE,
  EXPERIMENTS,
  type EventOf,
  type EventRecord,
  type ExperimentKey,
  FEATURE_KEY,
  PAYWALL_FEATURE_KEY,
  type Region,
  type VariantOf,
  isVariantOf,
  normaliseCountry,
  regionFor,
  resolveVariantFor,
} from "@/lib/experiment";

const ENVIRONMENT_ID = process.env.NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID;
const VISITOR_KEY = "togglewars.visitor_id";
const FLAG_TIMEOUT_MS = 4000;

/** Demo-mode-only URL overrides, e.g. `?variant=ai_label` or `?paywall=annual_first`. */
const DEMO_OVERRIDE_PARAM: Record<ExperimentKey, string> = {
  [FEATURE_KEY]: "variant",
  [PAYWALL_FEATURE_KEY]: "paywall",
};

/** Events after which we flush the Flagsmith buffer immediately (conversions). */
const FLUSH_ON = new Set<string>([EVENT_ADD_TO_CART, EVENT_PAYWALL_SUBSCRIBE]);

/** Guardrail events (CONTRACT v2). Not tied to a rendered treatment, so they never record an exposure. */
export type GuardrailEvent = typeof EVENT_CHECKOUT_STARTED | typeof EVENT_MEMBERSHIP_CANCEL;

export interface Visitor {
  identity: string;
  country: string;
  region: Region;
  device: Device;
}

// ---------- runtime context (one per app: identity, traits, SDK readiness) ----------

interface Runtime {
  visitor: Visitor | null;
  mode: "flagsmith" | "demo";
  /** Flags are known (from the server, or we gave up waiting). */
  ready: boolean;
  /** Flags came from the Flagsmith API (not defaults/cache) — required to count as enrolled. */
  fromServer: boolean;
  fs: IFlagsmith | null;
}

const RuntimeContext = createContext<Runtime>({
  visitor: null,
  mode: ENVIRONMENT_ID ? "flagsmith" : "demo",
  ready: false,
  fromServer: false,
  fs: null,
});

export const useVisitor = () => useContext(RuntimeContext);

// ---------- visitor identity & traits ----------

function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && existing.startsWith("visitor_")) return existing;
    const id = `visitor_${crypto.randomUUID()}`;
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    // Private mode / storage blocked: per-page-load identity.
    return `visitor_${crypto.randomUUID()}`;
  }
}

function detectDevice(): Device {
  const ua = navigator.userAgent;
  if (/Mobi|Android|iPhone|iPod|IEMobile|Opera Mini/i.test(ua)) return "mobile";
  return window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop";
}

async function detectCountry(): Promise<string> {
  const override = normaliseCountry(new URLSearchParams(window.location.search).get("country"));
  if (override) return override;
  try {
    const res = await fetch("/api/geo", { cache: "no-store" });
    const data = (await res.json()) as { country?: string };
    return normaliseCountry(data.country) ?? "US";
  } catch {
    return "US";
  }
}

// ---------- local event log ----------

function logLocal(
  visitor: Visitor,
  experiment: ExperimentKey,
  type: EventRecord["type"],
  variant: EventRecord["variant"],
  value?: number,
) {
  const record: EventRecord = { ts: new Date().toISOString(), ...visitor, type, variant };
  // Experiment-1 records keep their original shape (no `experiment` field) — see CONTRACT.md.
  if (experiment !== FEATURE_KEY) record.experiment = experiment;
  if (typeof value === "number") record.value = value;
  // keepalive so conversion beacons survive navigation.
  fetch("/api/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(record),
    keepalive: true,
  }).catch(() => {});
}

function exposureStorageKey(experiment: ExperimentKey, identity: string, variant: string) {
  // Experiment 1 keeps its original key so already-exposed sessions aren't logged twice.
  return experiment === FEATURE_KEY
    ? `togglewars.exposed.${identity}.${variant}`
    : `togglewars.exposed.${experiment}.${identity}.${variant}`;
}

function hashToVariant<K extends ExperimentKey>(key: K, id: string): VariantOf<K> {
  const variants = EXPERIMENTS[key].variants as readonly VariantOf<K>[];
  // Experiment 1 hashes the bare identity (unchanged); others salt with the flag key so arms are independent.
  const input = key === FEATURE_KEY ? id : `${key}:${id}`;
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) >>> 0;
  return variants[h % variants.length];
}

// ---------- per-flag hook ----------

export interface ExperimentFlagState<K extends ExperimentKey> {
  ready: boolean;
  variant: VariantOf<K>;
  visitor: Visitor | null;
  mode: "flagsmith" | "demo";
  enrolled: boolean;
  /** Track a conversion for this experiment. `value` is sent to Flagsmith (Sum metrics) and logged locally. */
  track: (type: Exclude<EventOf<K>, "exposure">, value?: number) => void;
}

/**
 * Evaluate one experiment flag for the current visitor, record the exposure (Flagsmith
 * `$flag_exposure` via `useExperiment`, plus our local log), and return a typed `track()`.
 * Only call it in components that actually render the treatment — calling it IS the exposure.
 */
export function useExperimentFlag<K extends ExperimentKey>(key: K): ExperimentFlagState<K> {
  const rt = useContext(RuntimeContext);
  const { visitor, mode, fs } = rt;
  // Safe without a provider (demo mode / before identify): returns null and records nothing.
  const flag = useExperiment(key);

  const demoVariant = useMemo(() => {
    if (mode !== "demo" || !visitor) return null;
    // URL overrides exist ONLY in demo mode, so they can never pollute real results.
    const forced = new URLSearchParams(window.location.search).get(DEMO_OVERRIDE_PARAM[key]);
    return isVariantOf(key, forced) ? forced : hashToVariant(key, visitor.identity);
  }, [mode, visitor, key]);

  let variant: VariantOf<K>;
  let ready: boolean;
  let enrolled: boolean;
  if (mode === "demo") {
    variant = demoVariant ?? (EXPERIMENTS[key].control as VariantOf<K>);
    ready = !!visitor;
    enrolled = !!visitor;
  } else {
    variant = resolveVariantFor(key, flag);
    ready = rt.ready;
    // If an experiment is running but this identity is outside its rollout, Flagsmith won't count it,
    // so we don't log it locally either. No experiment metadata (e.g. not started yet) → still log.
    enrolled = rt.fromServer && (flag?.experiment ? flag.experiment.inExperiment : true);
  }

  // Local exposure: once per session per identity × variant.
  useEffect(() => {
    if (!ready || !enrolled || !visitor) return;
    const storageKey = exposureStorageKey(key, visitor.identity, variant);
    try {
      if (sessionStorage.getItem(storageKey)) return;
      sessionStorage.setItem(storageKey, "1");
    } catch {}
    logLocal(visitor, key, "exposure", variant);
  }, [ready, enrolled, visitor, variant, key]);

  const latest = useRef({ variant, enrolled });
  latest.current = { variant, enrolled };

  const track = useCallback(
    (type: Exclude<EventOf<K>, "exposure">, value?: number) => {
      if (!visitor) return;
      if (fs) {
        // Verified: browser SDK 12.6 types.d.ts — trackEvent(event, { value?: string | number | boolean | null }).
        // Flagsmith Sum/Mean metrics add up this `value` (docs: experimentation/create-metrics).
        fs.trackEvent(type, typeof value === "number" ? { value } : undefined);
        if (FLUSH_ON.has(type)) fs.flushEvents().catch(() => {});
      }
      if (latest.current.enrolled) logLocal(visitor, key, type, latest.current.variant, value);
    },
    [fs, visitor, key],
  );

  return useMemo(
    () => ({ ready, variant, visitor, mode, enrolled, track }),
    [ready, variant, visitor, mode, enrolled, track],
  );
}

// ---------- guardrails (no exposure) ----------

export interface PeekedVariant<K extends ExperimentKey> {
  variant: VariantOf<K>;
  /** The identity is counted by this experiment (same rule as useExperimentFlag). */
  enrolled: boolean;
}

export interface GuardrailRecord {
  experiment: ExperimentKey;
  variant: AnyVariant;
}

/**
 * Guardrail tracking for pages that do NOT render a treatment (/checkout, member panel on /plus).
 * `peek()` reads the visitor's current variant WITHOUT recording a `$flag_exposure` (it uses
 * `getAllFlags()`, not `useExperiment`/`getExperimentFlag`). `send()` fires ONE Flagsmith
 * `trackEvent` (events are per identity, so every experiment the identity is in sees it) and
 * writes one local record per experiment so the skills can attribute it to a variant.
 */
export function useGuardrails() {
  const rt = useContext(RuntimeContext);
  const { visitor, mode, fs, fromServer } = rt;
  const ready = !!visitor && (mode === "demo" || rt.ready);

  const peek = useCallback(
    <K extends ExperimentKey>(key: K): PeekedVariant<K> => {
      const control = EXPERIMENTS[key].control as VariantOf<K>;
      if (!visitor) return { variant: control, enrolled: false };
      if (mode === "demo") {
        const forced = new URLSearchParams(window.location.search).get(DEMO_OVERRIDE_PARAM[key]);
        return { variant: isVariantOf(key, forced) ? forced : hashToVariant(key, visitor.identity), enrolled: true };
      }
      const flag = fs?.getAllFlags()?.[key] ?? null;
      return {
        variant: resolveVariantFor(key, flag),
        enrolled: fromServer && !!flag && (flag.experiment ? flag.experiment.inExperiment : true),
      };
    },
    [visitor, mode, fs, fromServer],
  );

  const send = useCallback(
    (event: GuardrailEvent, records: GuardrailRecord[]) => {
      if (!visitor) return false;
      if (fs) {
        // Same call shape as conversions: browser SDK 12.6 trackEvent(event, opts?). Flushed right away.
        fs.trackEvent(event);
        fs.flushEvents().catch(() => {});
      }
      for (const r of records) logLocal(visitor, r.experiment, event, r.variant);
      return true;
    },
    [visitor, fs],
  );

  return useMemo(() => ({ ready, mode, visitor, peek, send }), [ready, mode, visitor, peek, send]);
}

// ---------- Experiment 1 convenience provider (one exposure per product page) ----------

type ReviewState = ExperimentFlagState<typeof FEATURE_KEY>;

const ReviewContext = createContext<ReviewState>({
  ready: false,
  variant: EXPERIMENTS[FEATURE_KEY].control,
  visitor: null,
  mode: "demo",
  enrolled: false,
  track: () => {},
});

export function ReviewExperiment({ children }: { children: React.ReactNode }) {
  const state = useExperimentFlag(FEATURE_KEY);
  return <ReviewContext.Provider value={state}>{children}</ReviewContext.Provider>;
}

export const useReviewExperiment = () => useContext(ReviewContext);

// ---------- Flagsmith runtime ----------

function FlagsmithRuntime({ visitor, children }: { visitor: Visitor; children: React.ReactNode }) {
  const fs = useFlagsmith();
  const loading = useFlagsmithLoading();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), FLAG_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, []);

  // Events are buffered (~10s) — flush when the tab is hidden / closed.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") fs.flushEvents().catch(() => {});
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [fs]);

  const fromServer = String(loading?.source) === "SERVER";
  const ready = fromServer || !!loading?.error || timedOut;

  const value = useMemo<Runtime>(
    () => ({ visitor, mode: "flagsmith", ready, fromServer, fs: fs as unknown as IFlagsmith }),
    [visitor, ready, fromServer, fs],
  );
  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

function DemoRuntime({ visitor, children }: { visitor: Visitor; children: React.ReactNode }) {
  useEffect(() => {
    console.info("[togglewars] NEXT_PUBLIC_FLAGSMITH_ENVIRONMENT_ID not set — running in demo mode (local log only).");
  }, []);
  const value = useMemo<Runtime>(
    () => ({ visitor, mode: "demo", ready: true, fromServer: false, fs: null }),
    [visitor],
  );
  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

// ---------- Root ----------

export function ExperimentRoot({ children }: { children: React.ReactNode }) {
  const [visitor, setVisitor] = useState<Visitor | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const identity = getVisitorId();
      const device = detectDevice();
      const country = await detectCountry();
      if (!cancelled) setVisitor({ identity, country, region: regionFor(country), device });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Default context (ready: false) until identity + traits are known.
  if (!visitor) return <>{children}</>;

  if (!ENVIRONMENT_ID) return <DemoRuntime visitor={visitor}>{children}</DemoRuntime>;

  return (
    <FlagsmithProvider
      flagsmith={flagsmith}
      options={{
        environmentID: ENVIRONMENT_ID,
        identity: visitor.identity,
        traits: { country: visitor.country, region: visitor.region, device: visitor.device },
        enableEvents: true,
      }}
    >
      <FlagsmithRuntime visitor={visitor}>{children}</FlagsmithRuntime>
    </FlagsmithProvider>
  );
}
