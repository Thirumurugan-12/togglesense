"use client";

import { useState } from "react";
import type { Variant } from "@/lib/experiment";
import type { Product } from "@/lib/products";
import { useReviewExperiment } from "./Experiment";

function Sparkle() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden>
      <path d="M8 1.5c.3 2.9 1.6 4.2 4.5 4.5-2.9.3-4.2 1.6-4.5 4.5C7.7 7.6 6.4 6.3 3.5 6 6.4 5.7 7.7 4.4 8 1.5zM12.5 10c.15 1.4.85 2.1 2.25 2.25-1.4.15-2.1.85-2.25 2.25-.15-1.4-.85-2.1-2.25-2.25 1.4-.15 2.1-.85 2.25-2.25z" />
    </svg>
  );
}

function Tick() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The experiment treatment. Wording is fixed per variant; do not edit mid-experiment.
function Label({ variant }: { variant: Variant }) {
  if (variant === "no_label") return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
      <Sparkle /> AI-generated{variant === "ai_label" ? " summary" : ""}
      {variant === "ai_label_verified" && (
        <>
          <span className="text-violet-300" aria-hidden>·</span>
          <span className="inline-flex items-center gap-1 text-emerald-700">
            <Tick /> verified by humans
          </span>
        </>
      )}
    </span>
  );
}

export function ReviewSummary({ product }: { product: Product }) {
  const { short, more, pros, cons } = product.summary;
  const { ready, variant, track } = useReviewExperiment();
  const [expanded, setExpanded] = useState(false);

  const expand = () => {
    if (!expanded && ready) track("summary_expanded");
    setExpanded(true);
  };

  return (
    <section
      aria-labelledby="review-summary-title"
      className="mt-6 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-5"
      data-variant={ready ? variant : "loading"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="review-summary-title" className="text-base font-semibold">What customers say</h2>
        {ready ? <Label variant={variant} /> : <span className="h-6 w-40 animate-pulse rounded-full bg-zinc-200/70" aria-hidden />}
      </div>
      <p className="mt-3 max-w-prose text-sm leading-relaxed text-pretty text-zinc-700">
        {short}
        {expanded && <> {more}</>}
      </p>
      {!expanded && (
        <button onClick={expand} className="mt-2 text-sm font-semibold text-zinc-900 underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900" aria-expanded={expanded}>
          Read more
        </button>
      )}
      <dl className="mt-4 grid gap-2 text-xs sm:grid-cols-[auto_1fr] sm:items-center sm:gap-x-3">
        <dt className="font-medium text-zinc-500">Loved</dt>
        <dd className="flex flex-wrap gap-1.5">
          {pros.map((p) => (
            <span key={p} className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800 ring-1 ring-inset ring-emerald-100">{p}</span>
          ))}
        </dd>
        <dt className="mt-1 font-medium text-zinc-500 sm:mt-0">Mixed</dt>
        <dd className="flex flex-wrap gap-1.5">
          {cons.map((c) => (
            <span key={c} className="rounded-full bg-white px-2.5 py-1 font-medium text-zinc-700 ring-1 ring-inset ring-zinc-200">{c}</span>
          ))}
        </dd>
      </dl>
      <p className="mt-4 text-xs tabular-nums text-zinc-500">Based on {product.reviewCount.toLocaleString("en-US")} reviews</p>
    </section>
  );
}
