import { readEventLines } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** JSON Lines export of every exposure and event (see CONTRACT.md). */
export async function GET() {
  const lines = await readEventLines();
  return new Response(lines.length ? lines.join("\n") + "\n" : "", {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
