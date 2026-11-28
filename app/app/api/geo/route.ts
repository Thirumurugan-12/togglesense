import { NextRequest, NextResponse } from "next/server";
import { normaliseCountry, regionFor } from "@/lib/experiment";

export const dynamic = "force-dynamic";

/**
 * Visitor country from Vercel's edge geo header. `?country=DE` overrides it
 * (handy for demos and local dev, where the header is absent).
 */
export function GET(req: NextRequest) {
  const override = normaliseCountry(req.nextUrl.searchParams.get("country"));
  const header = normaliseCountry(req.headers.get("x-vercel-ip-country"));
  const country = override ?? header ?? "US";
  return NextResponse.json(
    { country, region: regionFor(country), source: override ? "query" : header ? "vercel-header" : "default" },
    { headers: { "cache-control": "no-store" } },
  );
}
