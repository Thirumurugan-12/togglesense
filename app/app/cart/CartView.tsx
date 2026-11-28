"use client";

import Link from "next/link";
import { useCart } from "@/components/Cart";
import { Paywall } from "@/components/Paywall";
import { ProductArt } from "@/components/ProductArt";
import { ArrowRight, PlusBadge, QtyStepper, TrashIcon } from "@/components/ui";
import { FREE_SHIPPING_THRESHOLD, PRODUCTS, money, money2 } from "@/lib/products";

export function CartView() {
  const cart = useCart();
  const { lines, hydrated, membership } = cart;

  if (!hydrated) {
    return <div aria-hidden className="mt-8 h-64 animate-pulse rounded-3xl bg-zinc-100" />;
  }

  if (lines.length === 0) {
    return (
      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px]">
        <div className="rounded-3xl border border-dashed border-zinc-300 px-6 py-14 text-center">
          <p className="text-lg font-semibold">Your cart is empty</p>
          <p className="mt-1 text-sm text-zinc-500">Start with our most-loved headphones.</p>
          <Link
            href="/products/halo-anc"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-zinc-900 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            Shop Halo ANC <ArrowRight />
          </Link>
        </div>
        <aside aria-label="Membership">
          <Paywall placement="cart" />
        </aside>
      </div>
    );
  }

  const shippingProgress = Math.min(1, (cart.subtotal - cart.memberSavings) / FREE_SHIPPING_THRESHOLD);
  const suggestions = PRODUCTS.filter((p) => !lines.some((l) => l.slug === p.slug)).slice(0, 2);

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-12">
      <section aria-labelledby="cart-items">
        <h2 id="cart-items" className="sr-only">Items</h2>

        {!membership && (
          <div className="mb-6 rounded-2xl border border-zinc-200 p-4 text-sm">
            {cart.toFreeShipping > 0 ? (
              <p>
                Add <span className="font-semibold tabular-nums">{money2(cart.toFreeShipping)}</span> more for free 2-day shipping.
              </p>
            ) : (
              <p className="font-medium text-emerald-700">You&rsquo;ve unlocked free 2-day shipping.</p>
            )}
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100"
              role="progressbar"
              aria-label="Progress to free shipping"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(shippingProgress * 100)}
            >
              <div className="h-full rounded-full bg-zinc-900 transition-[width] duration-500" style={{ width: `${shippingProgress * 100}%` }} />
            </div>
          </div>
        )}

        <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
          {lines.map((l) => {
            const colorway = l.product.colorways.find((c) => c.id === l.colorId) ?? l.product.colorways[0];
            return (
              <li key={`${l.slug}-${l.colorId}`} className="flex gap-4 py-5">
                <Link
                  href={`/products/${l.slug}`}
                  className={`h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br sm:h-28 sm:w-28 ${colorway.bg}`}
                  aria-label={l.product.name}
                >
                  <ProductArt product={l.product} c={colorway} className="h-full w-full p-2" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/products/${l.slug}`} className="font-medium hover:underline">
                        {l.product.name}
                      </Link>
                      <p className="mt-0.5 text-sm text-zinc-500">{l.colorName}</p>
                    </div>
                    <div className="text-right tabular-nums">
                      {membership ? (
                        <>
                          <p className="font-semibold">{money2(l.lineTotal * 0.9)}</p>
                          <p className="text-xs text-zinc-400 line-through">{money2(l.lineTotal)}</p>
                        </>
                      ) : (
                        <p className="font-semibold">{money(l.lineTotal)}</p>
                      )}
                    </div>
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-3 pt-3">
                    <QtyStepper
                      size="sm"
                      qty={l.qty}
                      onChange={(q) => cart.setQty(l.slug, l.colorId, q)}
                      label={`Quantity for ${l.product.short}`}
                    />
                    <button
                      type="button"
                      onClick={() => cart.remove(l.slug, l.colorId)}
                      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm text-zinc-500 transition-colors hover:text-zinc-900"
                    >
                      <TrashIcon /> Remove<span className="sr-only"> {l.product.short}</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {suggestions.length > 0 && (
          <div className="mt-10">
            <h2 className="text-sm font-semibold">Pairs well with</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {suggestions.map((p) => (
                <li key={p.slug}>
                  <Link href={`/products/${p.slug}`} className="flex items-center gap-3 rounded-2xl border border-zinc-200 p-3 hover:border-zinc-400">
                    <span className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br ${p.colorways[0].bg}`}>
                      <ProductArt product={p} className="h-full w-full p-1" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.short}</span>
                      <span className="block text-sm tabular-nums text-zinc-500">{money(p.price)}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-zinc-400" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <aside aria-label="Order summary" className="space-y-6 lg:sticky lg:top-24 lg:self-start">
        <OrderSummary />
        <Link
          href="/checkout"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-zinc-900 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(24_24_27/0.45)] transition-colors hover:bg-zinc-800"
        >
          Checkout <ArrowRight />
        </Link>
        <Paywall placement="cart" />
      </aside>
    </div>
  );
}

export function OrderSummary({ compact = false }: { compact?: boolean }) {
  const cart = useCart();
  return (
    <div className="rounded-3xl border border-zinc-200 p-5">
      <h2 className="text-base font-semibold">Order summary</h2>
      {compact && (
        <ul className="mt-4 space-y-3">
          {cart.lines.map((l) => (
            <li key={`${l.slug}-${l.colorId}`} className="flex justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{l.product.short}</span>
                <span className="text-zinc-500">
                  {l.colorName} · Qty {l.qty}
                </span>
              </span>
              <span className="tabular-nums">{money2(l.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-4 space-y-2 border-t border-zinc-100 pt-4 text-sm">
        <div className="flex justify-between">
          <dt className="text-zinc-600">Subtotal</dt>
          <dd className="tabular-nums">{money2(cart.subtotal)}</dd>
        </div>
        {cart.memberSavings > 0 && (
          <div className="flex justify-between text-emerald-700">
            <dt>
              <PlusBadge /> members&rsquo; price (10%)
            </dt>
            <dd className="tabular-nums">−{money2(cart.memberSavings)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-zinc-600">Shipping{cart.membership ? " (Lumora+)" : ""}</dt>
          <dd className="tabular-nums">{cart.shipping === 0 ? "Free" : money2(cart.shipping)}</dd>
        </div>
        <div className="flex justify-between border-t border-zinc-100 pt-3 text-base font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{money2(cart.total)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-zinc-500">Taxes calculated at checkout. 30-day free returns.</p>
    </div>
  );
}
