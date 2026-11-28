import Link from "next/link";
import { HeadphonesArt } from "@/components/HeadphonesArt";
import { ProductArt } from "@/components/ProductArt";
import { ArrowRight, BoltIcon, PlusBadge, ShieldIcon, Stars, TagIcon, TruckIcon } from "@/components/ui";
import { CATEGORIES, PRODUCTS, getProduct, money } from "@/lib/products";

export default function Home() {
  const halo = getProduct("halo-anc")!;

  return (
    <main className="pb-24">
      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 pt-6 sm:pt-10">
        <div className="grid items-center gap-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-zinc-100 to-zinc-200 px-6 py-10 sm:px-10 lg:grid-cols-2 lg:py-14">
          <div>
            <p className="inline-flex rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-zinc-800 shadow-sm">New · 2026 edition</p>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">Halo ANC. Hear only what you choose.</h1>
            <p className="mt-4 max-w-md text-lg text-pretty text-zinc-600">
              Adaptive noise cancellation down to −42 dB, a 40-hour battery and cushions you forget you&rsquo;re wearing.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/products/halo-anc"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-zinc-900 px-6 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(24_24_27/0.45)] transition-colors hover:bg-zinc-800"
              >
                Shop Halo ANC <ArrowRight />
              </Link>
              <span className="text-sm tabular-nums text-zinc-600">
                From <span className="font-semibold text-zinc-900">{money(halo.price)}</span>{" "}
                <span className="text-zinc-400 line-through">{money(halo.compareAt!)}</span>
              </span>
            </div>
            <div className="mt-6 flex items-center gap-2 text-sm text-zinc-600">
              <Stars rating={halo.rating} idPrefix="hero" />
              <span className="font-medium text-zinc-900">{halo.rating}</span>
              <span>· {halo.reviewCount.toLocaleString("en-US")} reviews</span>
            </div>
          </div>
          <HeadphonesArt c={halo.colorways[0]} className="mx-auto w-full max-w-md" />
        </div>
      </section>

      {/* Categories */}
      <section aria-labelledby="cat-title" className="mx-auto mt-14 max-w-6xl px-4">
        <h2 id="cat-title" className="text-xl font-semibold tracking-tight">Shop by category</h2>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CATEGORIES.map((c) => {
            const p = getProduct(c.slug)!;
            return (
              <li key={c.id}>
                <Link
                  href={`/products/${c.slug}`}
                  className="group flex items-center gap-3 rounded-2xl border border-zinc-200 p-3 transition-colors hover:border-zinc-400"
                >
                  <span className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br ${p.colorways[0].bg}`}>
                    <ProductArt product={p} className="h-full w-full p-1 transition-transform duration-300 group-hover:scale-105" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{c.name}</span>
                    <span className="block truncate text-xs text-zinc-500">{c.blurb}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Featured */}
      <section aria-labelledby="featured-title" className="mx-auto mt-14 max-w-6xl px-4">
        <div className="flex items-end justify-between">
          <h2 id="featured-title" className="text-xl font-semibold tracking-tight">Featured</h2>
          <p className="text-sm text-zinc-500">{PRODUCTS.length} products</p>
        </div>
        <ul className="mt-4 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {PRODUCTS.map((p) => (
            <li key={p.slug}>
              <Link href={`/products/${p.slug}`} className="group block">
                <div className={`relative aspect-[5/4] overflow-hidden rounded-3xl bg-gradient-to-br ${p.colorways[0].bg}`}>
                  {p.badge && (
                    <span className="absolute left-3 top-3 z-10 rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-zinc-800 shadow-sm">
                      {p.badge}
                    </span>
                  )}
                  <ProductArt product={p} className="h-full w-full p-4 transition-transform duration-500 group-hover:scale-[1.03]" />
                </div>
                <div className="mt-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-medium group-hover:underline">{p.name}</h3>
                    <p className="mt-0.5 text-sm text-zinc-500">{p.tagline}</p>
                  </div>
                  <p className="shrink-0 text-right tabular-nums">
                    <span className="font-semibold">{money(p.price)}</span>
                    {p.compareAt && <span className="block text-xs text-zinc-400 line-through">{money(p.compareAt)}</span>}
                  </p>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-zinc-500">
                  <Stars rating={p.rating} size="h-3.5 w-3.5" idPrefix={`f-${p.slug}`} />
                  <span className="tabular-nums">
                    {p.rating} ({p.reviewCount.toLocaleString("en-US")})
                  </span>
                  <span className="ml-1 flex gap-1" aria-label={`${p.colorways.length} colours`}>
                    {p.colorways.map((c) => (
                      <span key={c.id} className="h-3 w-3 rounded-full border border-black/10" style={{ background: c.shell }} />
                    ))}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Lumora+ teaser (static: the experiment surface lives on /plus and in /cart) */}
      <section aria-labelledby="plus-teaser" className="mx-auto mt-16 max-w-6xl px-4">
        <div className="on-dark grid gap-8 rounded-[2rem] bg-zinc-900 px-6 py-10 text-white sm:px-10 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <h2 id="plus-teaser" className="text-3xl font-semibold tracking-tight">
              <PlusBadge /> membership
            </h2>
            <p className="mt-2 max-w-lg text-zinc-300">Members get more out of every Lumora product.</p>
            <ul className="mt-6 grid gap-3 text-sm text-zinc-200 sm:grid-cols-2">
              <li className="flex items-center gap-2"><TruckIcon /> Free 2-day shipping on everything</li>
              <li className="flex items-center gap-2"><TagIcon /> Members&rsquo; prices, 10% off</li>
              <li className="flex items-center gap-2"><ShieldIcon /> 3-year warranty</li>
              <li className="flex items-center gap-2"><BoltIcon /> Early access to new releases</li>
            </ul>
          </div>
          <Link
            href="/plus"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-zinc-900 transition-colors hover:bg-zinc-200"
          >
            See membership plans <ArrowRight />
          </Link>
        </div>
      </section>
    </main>
  );
}
