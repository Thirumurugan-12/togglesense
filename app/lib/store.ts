import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { Redis } from "@upstash/redis";
import type { EventRecord } from "./experiment";

// Event log storage:
//  - Upstash Redis when UPSTASH_REDIS_REST_URL/TOKEN (or Vercel KV's KV_REST_API_URL/TOKEN) are set.
//  - Otherwise a local JSONL file (app/.data/events.jsonl) for development.

const REDIS_KEY = "togglewars:events";

const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = redisUrl && redisToken ? new Redis({ url: redisUrl, token: redisToken }) : null;

// Vercel's filesystem is read-only except /tmp (ephemeral) — only a last resort there.
const dataDir = process.env.VERCEL ? path.join(os.tmpdir(), "togglewars") : path.join(process.cwd(), ".data");
const dataFile = path.join(dataDir, "events.jsonl");

export const storageBackend = redis ? "upstash-redis" : process.env.VERCEL ? "tmp-file (ephemeral!)" : "local-file";

export async function appendEvents(records: EventRecord[]): Promise<void> {
  if (records.length === 0) return;
  const lines = records.map((r) => JSON.stringify(r));
  if (redis) {
    await redis.rpush(REDIS_KEY, ...lines);
    return;
  }
  await fs.mkdir(dataDir, { recursive: true });
  await fs.appendFile(dataFile, lines.join("\n") + "\n", "utf8");
}

export async function readEventLines(): Promise<string[]> {
  if (redis) {
    // Upstash auto-deserialises JSON; re-serialise so the export is always JSONL.
    const items = await redis.lrange<unknown>(REDIS_KEY, 0, -1);
    return items.map((i) => (typeof i === "string" ? i : JSON.stringify(i)));
  }
  try {
    const text = await fs.readFile(dataFile, "utf8");
    return text.split("\n").filter((l) => l.trim().length > 0);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
