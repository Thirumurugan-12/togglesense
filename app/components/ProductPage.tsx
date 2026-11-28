"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CATEGORIES, type Product, getProduct, money } from "@/lib/products";
import { useCart } from "./Cart";
import { useReviewExperiment } from "./Experiment";
import { ProductArt } from "./ProductArt";
import { ReviewSummary } from "./ReviewSummary";
import { Check, QtyStepper, Stars } from "./ui";

export function ProductPage({ slug }: { slug: string }) {
  const product = getProduct(slug) as Product;
  const COLORWAYS = product.colorways;
  const { add } = useCart();
  const { track, ready, variant, visitor, mode, enrolled } = useReviewExperiment();
  const [colorIdx, setColorIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [toast, setToast] = useState(false);
  const [debug, setDebug] = useState(false);
  const color = COLORWAYS[colorIdx];

  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const addToCart = () => {
    add(product.slug, color.id, qty);
    setToast(true);
    if (ready) track("add_to_cart");
  };

  const category = CATEGORIES.find((c) => c.id === product.category)!;
  const savePct = product.compareAt ? Math.round((1 - product.price / product.compareAt) * 100) : 0;

  return (
    <>
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6">
        <nav className="mb-4 text-sm text-zinc-500 sm:mb-6" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-zinc-800">Home</Link> <span className="mx-1" aria-hidden>/</span>
          <Link href={`/products/${category.slug}`} className="hover:text-zinc-800">{category.name}</Link> <span className="mx-1" aria-hidden>/</span>
          <span className="text-zinc-800" aria-current="page">{product.short}</span>
        </nav>

        <div className="grid gap-10 lg:grid-cols-2 lg:gap-14">
          {/* Gallery */}
          <section aria-label="Product images">
            <div className={`relative aspect-[5/4] overflow-hidden rounded-3xl bg-gradient-to-br sm:aspect-square ${color.bg}`}>
              {product.badge && (
                <span className="absolute left-4 top-4 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-zinc-800 shadow-sm">
                  {product.badge}
                </span>
              )}
              <ProductArt key={color.id} product={product} c={color} className="h-full w-full p-4 animate-[fade_400ms_cubic-bezier(0.16,1,0.3,1)] sm:p-6" />
            </div>
            <div className="mt-4 hidden grid-cols-3 gap-3 sm:grid">
              {COLORWAYS.map((c, i) => (
                <button
                  key={c.id}
                  onClick={() => setColorIdx(i)}
                  className={`aspect-square overflow-hidden rounded-2xl bg-gradient-to-br ${c.bg} ring-offset-2 transition ${
                    i === colorIdx ? "ring-2 ring-zinc-900" : "opacity-80 hover:opacity-100"
                  }`}
                  aria-label={`Show ${c.name}`}
                  aria-pressed={i === colorIdx}
                >
                  <ProductArt product={product} c={c} className="h-full w-full p-3" />
                </button>
              ))}
            </div>
          </section>

          {/* Buy box */}
          <section aria-label="Product details" className="flex flex-col">
            <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{product.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-zinc-600">
              <Stars rating={product.rating} idPrefix="buy" />
              <span className="font-medium text-zinc-900">{product.rating}</span>
              <a href="#reviews" className="underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900">{product.reviewCount.toLocaleString("en-US")} reviews</a>
            </div>

            <div className="mt-5 flex items-baseline gap-3 tabular-nums">
              <span className="text-3xl font-semibold">{money(product.price)}</span>
              {product.compareAt && (
                <>
                  <span className="text-lg text-zinc-400 line-through">{money(product.compareAt)}</span>
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-sm font-semibold text-emerald-700">Save {savePct}%</span>
                </>
              )}
            </div>
            <p className="mt-1 text-sm tabular-nums text-zinc-500">or 4 interest-free payments of ${(product.price / 4).toFixed(2)}</p>

            <div className="mt-6">
              <p className="text-sm font-medium">
                Colour: <span className="text-zinc-600">{color.name}</span>
              </p>
              <div className="mt-2 flex gap-3">
                {COLORWAYS.map((c, i) => (
                  <button
                    key={c.id}
                    onClick={() => setColorIdx(i)}
                    aria-label={c.name}
                    aria-pressed={i === colorIdx}
                    className={`h-10 w-10 rounded-full border border-black/10 ring-offset-2 transition-transform duration-200 ${
                      i === colorIdx ? "ring-2 ring-zinc-900" : "hover:scale-105"
                    }`}
                    style={{ background: c.shell }}
                  />
                ))}
              </div>
            </div>

            <ReviewSummary product={product} />

            <div className="mt-6 flex gap-3">
              <QtyStepper qty={qty} onChange={setQty} label="Quantity" />
              <button
                onClick={addToCart}
                className="relative h-12 flex-1 overflow-hidden rounded-full bg-zinc-900 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(24_24_27/0.45)] transition-[background-color,transform] duration-200 hover:bg-zinc-800 active:scale-[0.985]"
              >
                <span className={`flex items-center justify-center transition-[opacity,transform] duration-300 ${toast ? "-translate-y-full opacity-0" : ""}`}>
                  Add to cart · <span className="tabular-nums">{money(product.price * qty)}</span>
                </span>
                <span aria-hidden className={`absolute inset-0 flex items-center justify-center gap-2 transition-[opacity,transform] duration-300 ${toast ? "" : "translate-y-full opacity-0"}`}>
                  <Check className="h-5 w-5 text-emerald-400" /> Added
                </span>
              </button>
            </div>

            <ul className="mt-6 grid gap-3 text-sm text-zinc-600 sm:grid-cols-2">
              {product.features.map((f) => (
                <li key={f} className="flex gap-2"><Check /> {f}</li>
              ))}
            </ul>

            <div className="mt-6 rounded-2xl border border-zinc-200 p-4 text-sm">
              <p className="font-medium">{product.delivery}</p>
              <p className="mt-0.5 text-zinc-500">Order within 3 h 12 min · Free returns for 30 days after delivery</p>
            </div>
          </section>
        </div>

        {/* Reviews */}
        <section id="reviews" className="mt-16 grid scroll-mt-24 sm:mt-20 gap-10 border-t border-zinc-200 pt-12 lg:grid-cols-[280px_1fr]">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Customer reviews</h2>
            <div className="mt-3 flex items-center gap-2">
              <Stars rating={product.rating} size="h-5 w-5" idPrefix="rv" />
              <span className="text-sm text-zinc-600">{product.rating} out of 5</span>
            </div>
            <p className="mt-1 text-sm text-zinc-500">{product.reviewCount.toLocaleString("en-US")} global ratings</p>
            <div className="mt-5 space-y-2">
              {product.breakdown.map((b) => (
                <div key={b.stars} className="flex items-center gap-3 text-sm">
                  <span className="w-10 text-zinc-600">{b.stars} star</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full rounded-full bg-amber-400" style={{ width: `${b.pct}%` }} />
                  </div>
                  <span className="w-9 text-right tabular-nums text-zinc-500">{b.pct}%</span>
                </div>
              ))}
            </div>
          </div>
          <div className="divide-y divide-zinc-100">
            {product.reviews.map((r) => (
              <article key={r.name} className="py-6 first:pt-0">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-zinc-100 text-sm font-semibold text-zinc-700">
                    {r.name[0]}
                  </span>
                  <div>
                    <p className="text-sm font-medium">{r.name} <span className="font-normal text-zinc-500">· {r.where}</span></p>
                    <p className="text-xs text-emerald-700">Verified purchase · {r.date}</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Stars rating={r.rating} idPrefix={`r-${r.name}`} />
                  <h3 className="text-sm font-semibold">{r.title}</h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600">{r.body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Toast */}
      <div
        role="status"
        className={`fixed inset-x-4 bottom-6 z-40 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-2xl transition-all duration-300 ${
          toast ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
        }`}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-500"><Check className="h-4 w-4 text-white" /></span>
        Added to cart — {product.short}, {color.name}
        <Link href="/cart" className="ml-auto shrink-0 font-semibold underline underline-offset-4">View cart</Link>
      </div>

      {debug && (
        <div className="fixed bottom-3 left-3 z-50 max-w-[calc(100vw-1.5rem)] rounded-xl bg-black/85 px-3 py-2 font-mono text-[11px] leading-5 text-zinc-100 shadow-lg">
          <div>mode: {mode} · ready: {String(ready)} · enrolled: {String(enrolled)}</div>
          <div>variant: <b>{variant}</b></div>
          {visitor && <div>{visitor.identity.slice(0, 20)}… · {visitor.country}/{visitor.region}/{visitor.device}</div>}
        </div>
      )}
    </>
  );
}
