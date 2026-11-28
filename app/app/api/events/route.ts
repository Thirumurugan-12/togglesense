import { NextRequest, NextResponse } from "next/server";
import {
  FEATURE_KEY,
  type EventRecord,
  type ExperimentKey,
  isEventOf,
  isExperimentKey,
  isVariantOf,
  normaliseCountry,
  regionFor,
} from "@/lib/experiment";
import { appendEvents, storageBackend } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH = 1000;

function parseRecord(input: unknown): EventRecord | string {
  if (!input || typeof input !== "object") return "record must be an object";
  const r = input as Record<string, unknown>;
  if (typeof r.identity !== "string" || !/^visitor_[A-Za-z0-9_-]{1,64}$/.test(r.identity)) return "identity must be visitor_<id>";
  // `experiment` is optional: records without it belong to experiment 1 (review_summary_label).
  let experiment: ExperimentKey = FEATURE_KEY;
  if (r.experiment !== undefined) {
    if (!isExperimentKey(r.experiment)) return "invalid experiment";
    experiment = r.experiment;
  }
  if (!isEventOf(experiment, r.type)) return "invalid type";
  if (!isVariantOf(experiment, r.variant)) return "invalid variant";
  if (r.value !== undefined && (typeof r.value !== "number" || !Number.isFinite(r.value) || r.value < 0 || r.value > 1e6))
    return "value must be a non-negative finite number";
  const country = normaliseCountry(typeof r.country === "string" ? r.country : null) ?? "XX";
  const device = r.device === "mobile" ? "mobile" : "desktop";
  let ts = new Date().toISOString();
  if (typeof r.ts === "string" && !Number.isNaN(Date.parse(r.ts))) ts = new Date(r.ts).toISOString();
  const record: EventRecord = {
    ts,
    identity: r.identity,
    type: r.type,
    variant: r.variant,
    country,
    region: country === "XX" ? "OTHER" : regionFor(country),
    device,
  };
  // Only written when present, so experiment-1 records keep their original shape.
  if (r.experiment !== undefined) record.experiment = experiment;
  if (typeof r.value === "number") record.value = Math.round(r.value * 100) / 100;
  return record;
}

/** Accepts a single record or an array of records (simulator batches). */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const items = Array.isArray(body) ? body : [body];
  if (items.length > MAX_BATCH) return NextResponse.json({ error: `max ${MAX_BATCH} records per request` }, { status: 413 });

  const records: EventRecord[] = [];
  for (const [i, item] of items.entries()) {
    const parsed = parseRecord(item);
    if (typeof parsed === "string") return NextResponse.json({ error: `record ${i}: ${parsed}` }, { status: 400 });
    records.push(parsed);
  }
  await appendEvents(records);
  return NextResponse.json({ ok: true, stored: records.length, backend: storageBackend });
}
