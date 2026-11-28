"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { type Totals, useCart } from "@/components/Cart";
import { type GuardrailRecord, useGuardrails } from "@/components/Experiment";
import { EVENT_CHECKOUT_STARTED, FEATURE_KEY, PAYWALL_FEATURE_KEY } from "@/lib/experiment";
import { ArrowRight, Check, LockIcon, PlusBadge } from "@/components/ui";
import { money2 } from "@/lib/products";
import { OrderSummary } from "../cart/CartView";

const COUNTRIES = [
  ["US", "United States"],
  ["CA", "Canada"],
  ["GB", "United Kingdom"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["NL", "Netherlands"],
  ["IN", "India"],
  ["JP", "Japan"],
  ["AU", "Australia"],
] as const;

interface Placed {
  id: string;
  email: string;
  name: string;
  total: number;
  count: number;
}

function Field({
  label,
  name,
  type = "text",
  autoComplete,
  className = "",
  ...rest
}: { label: string; name: string; type?: string; autoComplete?: string; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <label htmlFor={name} className="block text-sm font-medium text-zinc-700">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required
        className="mt-1.5 block h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-base text-zinc-900 outline-none transition-[border-color,box-shadow] placeholder:text-zinc-400 focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 sm:text-sm"
        {...rest}
      />
    </div>
  );
}

/**
 * Guardrail `checkout_started` (CONTRACT v2): once per visit (browser session) when a visitor with
 * items lands on /checkout. One Flagsmith trackEvent; local records for review_summary_label (no
 * `experiment` field, like all experiment-1 records) and, if the visitor is in it, paywall_layout.
 * Reads variants without recording an exposure — /checkout renders neither treatment.
 */
function useCheckoutStarted(hasItems: boolean) {
  const guard = useGuardrails();
  const { ready, visitor, peek, send } = guard;
  useEffect(() => {
    if (!ready || !visitor || !hasItems) return;
    const key = `togglewars.guardrail.${EVENT_CHECKOUT_STARTED}.${visitor.identity}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    const records: GuardrailRecord[] = [];
    const review = peek(FEATURE_KEY);
    if (review.enrolled) records.push({ experiment: FEATURE_KEY, variant: review.variant });
    const paywall = peek(PAYWALL_FEATURE_KEY);
    if (paywall.enrolled) records.push({ experiment: PAYWALL_FEATURE_KEY, variant: paywall.variant });
    send(EVENT_CHECKOUT_STARTED, records);
  }, [ready, visitor, hasItems, peek, send]);
}

export function CheckoutView() {
  const cart = useCart();
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [submitting, setSubmitting] = useState(false);
  useCheckoutStarted(cart.hydrated && cart.lines.length > 0 && !placed);

  if (placed) return <Confirmation order={placed} />;

  if (!cart.hydrated) return <div aria-hidden className="mt-8 h-96 animate-pulse rounded-3xl bg-zinc-100" />;

  if (cart.lines.length === 0) {
    return (
      <div className="mt-8 rounded-3xl border border-dashed border-zinc-300 px-6 py-14 text-center">
        <p className="text-lg font-semibold">Nothing to check out yet</p>
        <p className="mt-1 text-sm text-zinc-500">Your cart is empty.</p>
        <Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-full bg-zinc-900 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800">
          Continue shopping <ArrowRight />
        </Link>
      </div>
    );
  }

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    const data = new FormData(e.currentTarget);
    const snapshot: Totals = cart;
    setSubmitting(true);
    // Mock order placement — no payment, nothing is sent anywhere.
    setTimeout(() => {
      setPlaced({
        id: `LUM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        email: String(data.get("email") ?? ""),
        name: String(data.get("firstName") ?? ""),
        total: snapshot.total,
        count: snapshot.count,
      });
      cart.clear();
      window.scrollTo({ top: 0 });
    }, 800);
  };

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-12">
      <form onSubmit={onSubmit} className="space-y-8" aria-label="Checkout">
        <fieldset className="space-y-4">
          <legend className="text-lg font-semibold">Contact</legend>
          <Field label="Email" name="email" type="email" autoComplete="email" placeholder="you@example.com" />
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="text-lg font-semibold">Shipping address</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" name="firstName" autoComplete="given-name" />
            <Field label="Last name" name="lastName" autoComplete="family-name" />
            <Field label="Address" name="address" autoComplete="street-address" className="sm:col-span-2" />
            <Field label="City" name="city" autoComplete="address-level2" />
            <Field label="Postcode" name="postcode" autoComplete="postal-code" />
            <div className="sm:col-span-2">
              <label htmlFor="country" className="block text-sm font-medium text-zinc-700">
                Country
              </label>
              <select
                id="country"
                name="country"
                autoComplete="country"
                defaultValue="US"
                className="mt-1.5 block h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-base outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 sm:text-sm"
              >
                {COUNTRIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">Delivery</legend>
          <div className="flex items-center justify-between rounded-2xl border border-zinc-900 p-4 text-sm shadow-[0_0_0_1px_rgb(24_24_27)]">
            <div>
              <p className="font-medium">{cart.shipping === 0 ? "Free 2-day shipping" : "Standard 2-day shipping"}</p>
              <p className="text-zinc-500">
                {cart.membership ? (
                  <>
                    Included with <PlusBadge />
                  </>
                ) : cart.shipping === 0 ? (
                  "Your order is over $99"
                ) : (
                  "Free on orders over $99 or with Lumora+"
                )}
              </p>
            </div>
            <span className="font-semibold tabular-nums">{cart.shipping === 0 ? "Free" : money2(cart.shipping)}</span>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">Payment</legend>
          <div className="flex items-start gap-3 rounded-2xl bg-zinc-50 p-4 text-sm text-zinc-600">
            <LockIcon className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
            <p>
              This is a demo store, so there&rsquo;s nothing to enter here. No card details are collected and no payment is taken.
            </p>
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className="h-12 w-full rounded-full bg-zinc-900 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(24_24_27/0.45)] transition-colors hover:bg-zinc-800 disabled:bg-zinc-700"
        >
          {submitting ? "Placing order…" : `Place order · ${money2(cart.total)}`}
        </button>
      </form>

      <aside aria-label="Order summary" className="lg:sticky lg:top-24 lg:self-start">
        <OrderSummary compact />
        {!cart.membership && (
          <p className="mt-4 text-sm text-zinc-600">
            Members pay <span className="font-semibold tabular-nums text-zinc-900">{money2(cart.subtotal * 0.9)}</span> with free
            shipping.{" "}
            <Link href="/cart" className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900">
              Join Lumora+ in your cart
            </Link>
          </p>
        )}
      </aside>
    </div>
  );
}

function Confirmation({ order }: { order: Placed }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="mx-auto mt-8 max-w-xl rounded-3xl border border-zinc-200 p-8 text-center sm:p-10">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-500">
        <Check className="h-6 w-6 text-white" />
      </span>
      <h2 ref={ref} tabIndex={-1} className="mt-5 text-2xl font-semibold tracking-tight outline-none">
        Thanks{order.name ? `, ${order.name}` : ""}! Your order is confirmed.
      </h2>
      <p className="mt-2 text-sm text-zinc-600">
        Order <span className="font-mono font-medium text-zinc-900">{order.id}</span> · {order.count} {order.count === 1 ? "item" : "items"} ·{" "}
        <span className="tabular-nums">{money2(order.total)}</span>
      </p>
      <p className="mt-1 text-sm text-zinc-500">A (pretend) confirmation is on its way to {order.email}.</p>
      <Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-full bg-zinc-900 px-5 py-3 text-sm font-semibold text-white hover:bg-zinc-800">
        Continue shopping <ArrowRight />
      </Link>
    </div>
  );
}
