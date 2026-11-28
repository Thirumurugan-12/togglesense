"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  EVENT_MEMBERSHIP_CANCEL,
  EVENT_PAYWALL_SUBSCRIBE,
  EVENT_PAYWALL_VIEW,
  EVENT_SUBSCRIPTION_REVENUE,
  PAYWALL_FEATURE_KEY,
  PLANS,
  type PaywallVariant,
  type PlanId,
} from "@/lib/experiment";
import { money2 } from "@/lib/products";
import { type Membership, useCart } from "./Cart";
import { type ExperimentFlagState, useExperimentFlag, useGuardrails } from "./Experiment";
import { BoltIcon, Check, LockIcon, PlusBadge, ShieldIcon, TagIcon, TruckIcon } from "./ui";

// Experiment 2 (`paywall_layout`) — see CONTRACT.md. Plan prices and per-variant copy are fixed
// for the duration of the experiment; don't edit them while it is running.

export type Placement = "page" | "cart";
type PaywallState = ExperimentFlagState<typeof PAYWALL_FEATURE_KEY>;

const BENEFITS = [
  { icon: TruckIcon, title: "Free 2-day shipping", body: "On everything, with no minimum order." },
  { icon: TagIcon, title: "Members' prices", body: "10% off every Lumora product, always." },
  { icon: ShieldIcon, title: "3-year warranty", body: "One extra year on top of the standard two." },
  { icon: BoltIcon, title: "Early access", body: "Shop new releases 48 hours before everyone else." },
];

/** First charge sent as `value` with `subscription_revenue`: monthly 4.99, annual 39.99, trial 0. */
function firstCharge(plan: PlanId, trial: boolean) {
  return trial ? 0 : PLANS[plan].price;
}

export function Paywall({ placement }: { placement: Placement }) {
  const { membership, hydrated } = useCart();
  const [joined, setJoined] = useState<Membership | null>(null);
  const [cancelled, setCancelled] = useState(false);

  if (!hydrated) return <PaywallSkeleton placement={placement} />;
  if (joined) return <Welcome placement={placement} membership={joined} />;
  // Members never see the offer, so they are never exposed to the experiment.
  if (membership)
    return <MemberCard placement={placement} membership={membership} onCancelled={() => setCancelled(true)} />;
  if (cancelled && placement === "page") return <Cancelled onShowPlans={() => setCancelled(false)} />;
  return <PaywallOffer placement={placement} onJoined={setJoined} />;
}

// ---------- offer (the experiment surface) ----------

function PaywallOffer({ placement, onJoined }: { placement: Placement; onJoined: (m: Membership) => void }) {
  // Calling the hook here (only for non-members viewing the offer) records the exposure.
  const exp = useExperimentFlag(PAYWALL_FEATURE_KEY);
  if (!exp.ready) return <PaywallSkeleton placement={placement} />;
  // Re-key on variant so the preselected plan follows the served variant.
  return <PaywallLayout key={exp.variant} placement={placement} exp={exp} onJoined={onJoined} />;
}

function PaywallLayout({
  placement,
  exp,
  onJoined,
}: {
  placement: Placement;
  exp: PaywallState;
  onJoined: (m: Membership) => void;
}) {
  const { variant, track } = exp;
  const { join, subtotal, shipping, lines } = useCart();
  const [plan, setPlan] = useState<PlanId>(variant === "annual_first" ? "annual" : "monthly");
  const [step, setStep] = useState<"choose" | "confirm">("choose");
  const [processing, setProcessing] = useState(false);
  const [debug, setDebug] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);

  // paywall_view: once per placement view (mount).
  useEffect(() => {
    setDebug(new URLSearchParams(window.location.search).has("debug"));
    if (viewed.current) return;
    // Deferred a tick so the parent's exposure record is written first.
    const t = setTimeout(() => {
      viewed.current = true;
      track(EVENT_PAYWALL_VIEW);
    }, 0);
    return () => clearTimeout(t);
  }, [track]);

  useEffect(() => {
    if (step === "confirm") confirmRef.current?.focus();
  }, [step]);

  const trial = variant === "trial_7d" && plan === "monthly";
  const due = firstCharge(plan, trial);
  const order: PlanId[] = variant === "annual_first" ? ["annual", "monthly"] : ["monthly", "annual"];

  const confirm = () => {
    if (processing) return;
    setProcessing(true);
    // Mock payment latency — no real payment is taken.
    setTimeout(() => {
      // Revenue first, then the primary event (which flushes the Flagsmith buffer, sending both).
      track(EVENT_SUBSCRIPTION_REVENUE, due);
      track(EVENT_PAYWALL_SUBSCRIBE);
      join(plan, trial, variant);
      onJoined({ plan, trial, since: new Date().toISOString(), variant });
    }, 700);
  };

  const cartSavings = Math.round((subtotal * 0.1 + shipping) * 100) / 100;
  const isCart = placement === "cart";

  const plans = (
    <fieldset disabled={step === "confirm"}>
      <legend className="sr-only">Choose a plan</legend>
      <div className="grid gap-3">
        {order.map((id) => (
          <PlanOption key={id} id={id} variant={variant} selected={plan === id} onSelect={() => setPlan(id)} compact={isCart} />
        ))}
      </div>
    </fieldset>
  );

  const cta =
    trial ? "Start 7-day free trial" : plan === "annual" ? `Join Lumora+ · ${money2(PLANS.annual.price)}/yr` : `Join Lumora+ · ${money2(PLANS.monthly.price)}/mo`;

  const action =
    step === "choose" ? (
      <div className="mt-4">
        <button
          type="button"
          onClick={() => setStep("confirm")}
          className="h-12 w-full rounded-full bg-zinc-900 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(24_24_27/0.45)] transition-[background-color,transform] duration-200 hover:bg-zinc-800 active:scale-[0.985]"
        >
          {cta}
        </button>
        <p className="mt-2 text-center text-xs text-zinc-500">
          {trial ? `Free for 7 days, then ${money2(PLANS.monthly.price)}/mo. ` : ""}Cancel anytime.
        </p>
      </div>
    ) : (
      <div
        ref={confirmRef}
        tabIndex={-1}
        role="region"
        aria-label="Confirm your membership"
        className="mt-4 rounded-2xl border border-zinc-200 bg-white p-4 outline-none animate-[fade_300ms_cubic-bezier(0.16,1,0.3,1)]"
      >
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-zinc-600">Lumora+ {PLANS[plan].name}{trial ? " · 7-day trial" : ""}</dt>
            <dd className="tabular-nums">{money2(PLANS[plan].price)}/{PLANS[plan].period}</dd>
          </div>
          {trial && (
            <div className="flex justify-between text-zinc-500">
              <dt>First charge</dt>
              <dd className="tabular-nums">{trialEndDate()}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-zinc-100 pt-2 font-semibold">
            <dt>Due today</dt>
            <dd className="tabular-nums">{money2(due)}</dd>
          </div>
        </dl>
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2.5 text-sm">
          <CardMark />
          <span className="flex-1">
            Demo card <span className="tabular-nums text-zinc-500">•••• 4242</span>
          </span>
          <LockIcon className="h-4 w-4 text-zinc-400" />
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => setStep("choose")}
            disabled={processing}
            className="h-11 rounded-full border border-zinc-300 px-4 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-900 hover:text-zinc-900 disabled:opacity-40"
          >
            Back
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={processing}
            aria-busy={processing}
            className="h-11 flex-1 rounded-full bg-zinc-900 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:bg-zinc-700"
          >
            {processing ? "Confirming…" : trial ? "Confirm free trial" : `Confirm and pay ${money2(due)}`}
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-zinc-500">Demo checkout: no real payment is taken.</p>
      </div>
    );

  const debugLine = debug && (
    <p className="mt-3 rounded-lg bg-black/85 px-2 py-1 font-mono text-[11px] text-zinc-100">
      paywall_layout: <b>{variant}</b> · mode: {exp.mode} · enrolled: {String(exp.enrolled)}
    </p>
  );

  if (isCart) {
    return (
      <section
        aria-labelledby="plus-cart-title"
        data-variant={variant}
        className="rounded-3xl border border-zinc-200 bg-gradient-to-b from-zinc-50 to-white p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="plus-cart-title" className="text-base font-semibold">
              Join <PlusBadge /> and save on this order
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {lines.length > 0 && cartSavings > 0 ? (
                <>
                  Members save <span className="font-semibold tabular-nums text-zinc-900">{money2(cartSavings)}</span> on this cart today.
                </>
              ) : (
                "Free 2-day shipping and 10% off everything."
              )}
            </p>
          </div>
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-zinc-600">
          {BENEFITS.map((b) => (
            <li key={b.title} className="flex items-center gap-1.5">
              <Check className="h-4 w-4 shrink-0 text-emerald-600" /> {b.title}
            </li>
          ))}
        </ul>
        <div className="mt-4">{plans}</div>
        {action}
        {debugLine}
      </section>
    );
  }

  return (
    <section aria-labelledby="plus-title" data-variant={variant} className="grid gap-8 lg:grid-cols-[1fr_420px] lg:gap-x-14 lg:gap-y-0">
      <div className="lg:col-start-1 lg:row-start-1">
        <h1 id="plus-title" className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          <PlusBadge /> pays for itself on your first order.
        </h1>
        <p className="mt-4 max-w-prose text-lg text-pretty text-zinc-600">
          Free 2-day shipping on everything, members&rsquo; prices and a longer warranty on every Lumora product.
        </p>
      </div>
      <div className="rounded-3xl border border-zinc-200 bg-zinc-50/60 p-5 sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
        <h2 className="text-base font-semibold">Choose your plan</h2>
        <div className="mt-4">{plans}</div>
        {action}
        {debugLine}
      </div>
      <div className="lg:col-start-1 lg:row-start-2">
        <ul className="grid lg:mt-8 gap-5 sm:grid-cols-2">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-900">
                <Icon />
              </span>
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="mt-0.5 block text-sm text-zinc-600">{body}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-zinc-500">
          Example: Halo ANC at $249 costs <span className="font-medium text-zinc-900 tabular-nums">$224.10</span> for members,
          shipped free in 2 days.
        </p>
      </div>
    </section>
  );
}

function PlanOption({
  id,
  variant,
  selected,
  onSelect,
  compact,
}: {
  id: PlanId;
  variant: PaywallVariant;
  selected: boolean;
  onSelect: () => void;
  compact: boolean;
}) {
  const p = PLANS[id];
  const showSave = variant === "annual_first" && id === "annual";
  const perMonth = variant === "annual_first" && id === "annual";
  const trial = variant === "trial_7d" && id === "monthly";

  let price: React.ReactNode;
  let sub: string;
  if (perMonth) {
    price = <>{money2(PLANS.annual.perMonth)}<span className="text-sm font-normal text-zinc-500">/mo</span></>;
    sub = `${money2(p.price)} billed yearly`;
  } else if (id === "annual") {
    price = <>{money2(p.price)}<span className="text-sm font-normal text-zinc-500">/yr</span></>;
    sub = "Billed yearly";
  } else if (trial) {
    price = <>{money2(p.price)}<span className="text-sm font-normal text-zinc-500">/mo</span></>;
    sub = "7 days free, then billed monthly";
  } else {
    price = <>{money2(p.price)}<span className="text-sm font-normal text-zinc-500">/mo</span></>;
    sub = "Billed monthly";
  }

  return (
    <label
      className={`relative flex cursor-pointer items-center gap-3 rounded-2xl border bg-white transition-[border-color,box-shadow] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-zinc-900 has-[:focus-visible]:ring-offset-2 ${
        compact ? "p-3" : "p-4"
      } ${selected ? "border-zinc-900 shadow-[0_0_0_1px_rgb(24_24_27)]" : "border-zinc-200 hover:border-zinc-400"}`}
    >
      <input type="radio" name="lumora-plan" value={id} checked={selected} onChange={onSelect} className="peer sr-only" />
      <span
        aria-hidden
        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${selected ? "border-zinc-900" : "border-zinc-300"}`}
      >
        {selected && <span className="h-2.5 w-2.5 rounded-full bg-zinc-900" />}
      </span>
      <span className="flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {p.name}
          {showSave && (
            <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">Save {PLANS.annual.savePct}%</span>
          )}
          {trial && <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 text-xs font-semibold text-white">7-day free trial</span>}
        </span>
        <span className="mt-0.5 block text-xs text-zinc-500">{sub}</span>
      </span>
      <span className="text-right text-lg font-semibold tabular-nums">{price}</span>
    </label>
  );
}

// ---------- non-experiment states ----------

function trialEndDate() {
  const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Welcome({ placement, membership }: { placement: Placement; membership: Membership }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const charged = firstCharge(membership.plan, membership.trial);
  const H = placement === "page" ? "h1" : "h2";
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      className={`rounded-3xl border border-emerald-200 bg-emerald-50/60 outline-none ${placement === "page" ? "p-8 sm:p-10" : "p-5"}`}
    >
      <span className="grid h-10 w-10 place-items-center rounded-full bg-emerald-500">
        <Check className="h-5 w-5 text-white" />
      </span>
      <H className={`mt-4 font-semibold tracking-tight ${placement === "page" ? "text-3xl" : "text-lg"}`}>
        Welcome to <PlusBadge />
      </H>
      <p className="mt-2 text-sm text-zinc-700">
        {membership.trial
          ? `Your 7-day free trial has started. ${money2(0)} charged today; ${money2(PLANS.monthly.price)}/mo from ${trialEndDate()}.`
          : `${money2(charged)} charged to your demo card. Member prices and free shipping now apply.`}
      </p>
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        {placement === "page" ? (
          <>
            <Link href="/" className="rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white hover:bg-zinc-800">
              Shop with member prices
            </Link>
            <Link href="/cart" className="rounded-full border border-zinc-300 px-5 py-2.5 font-medium hover:border-zinc-900">
              View cart
            </Link>
          </>
        ) : (
          <span className="font-medium text-emerald-800">Your cart has been updated.</span>
        )}
      </div>
    </div>
  );
}

function MemberCard({
  placement,
  membership,
  onCancelled,
}: {
  placement: Placement;
  membership: Membership;
  onCancelled?: () => void;
}) {
  const { cancelMembership } = useCart();
  const guard = useGuardrails();
  const [step, setStep] = useState<"idle" | "manage" | "confirm">("idle");
  const [cancelling, setCancelling] = useState(false);
  const stepRef = useRef<HTMLDivElement>(null);
  const H = placement === "page" ? "h1" : "h2";

  useEffect(() => {
    if (step !== "idle") stepRef.current?.focus();
  }, [step]);

  const confirmCancel = () => {
    if (cancelling) return;
    setCancelling(true);
    // Guardrail `membership_cancel` (CONTRACT v2): attributed to the variant the member joined under.
    // Memberships from before that was stored fall back to the current (non-exposing) assignment.
    const peeked = guard.peek(PAYWALL_FEATURE_KEY);
    const variant = membership.variant ?? peeked.variant;
    const log = !!membership.variant || peeked.enrolled;
    guard.send(EVENT_MEMBERSHIP_CANCEL, log ? [{ experiment: PAYWALL_FEATURE_KEY, variant }] : []);
    cancelMembership();
    onCancelled?.();
  };

  return (
    <section
      aria-label="Your membership"
      data-joined-variant={membership.variant}
      className={`rounded-3xl border border-zinc-200 bg-zinc-50/60 ${placement === "page" ? "p-6 sm:p-10" : "p-5"}`}
    >
      <p className="text-sm font-medium text-zinc-500">Your membership</p>
      <H className={`mt-1 font-semibold tracking-tight ${placement === "page" ? "text-3xl" : "text-lg"}`}>
        You&rsquo;re a <PlusBadge /> member
      </H>
      <p className="mt-2 text-sm text-zinc-600">
        {PLANS[membership.plan].name} plan{membership.trial ? " (free trial)" : ""} · free 2-day shipping and 10% off are applied
        automatically.
      </p>
      {placement === "page" && step === "idle" && (
        <button
          type="button"
          onClick={() => setStep("manage")}
          className="mt-5 h-11 rounded-full border border-zinc-300 bg-white px-5 text-sm font-medium text-zinc-800 transition-colors hover:border-zinc-900 hover:text-zinc-900"
        >
          Manage membership
        </button>
      )}
      {placement === "page" && step === "manage" && (
        <div
          ref={stepRef}
          tabIndex={-1}
          role="region"
          aria-label="Manage membership"
          className="mt-5 max-w-md rounded-2xl border border-zinc-200 bg-white p-4 outline-none animate-[fade_300ms_cubic-bezier(0.16,1,0.3,1)]"
        >
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-600">Plan</dt>
              <dd className="tabular-nums">
                {PLANS[membership.plan].name} · {money2(PLANS[membership.plan].price)}/{PLANS[membership.plan].period}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-600">Member since</dt>
              <dd className="tabular-nums">{formatDate(membership.since)}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStep("idle")}
              className="h-11 rounded-full border border-zinc-300 px-4 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-900 hover:text-zinc-900"
            >
              Done
            </button>
            <button
              type="button"
              onClick={() => setStep("confirm")}
              className="h-11 rounded-full px-4 text-sm font-medium text-red-700 underline decoration-red-200 underline-offset-4 transition-colors hover:decoration-red-700"
            >
              Cancel membership
            </button>
          </div>
        </div>
      )}
      {placement === "page" && step === "confirm" && (
        <div
          ref={stepRef}
          tabIndex={-1}
          role="alertdialog"
          aria-label="Confirm cancellation"
          aria-describedby="cancel-desc"
          className="mt-5 max-w-md rounded-2xl border border-red-200 bg-white p-4 outline-none animate-[fade_300ms_cubic-bezier(0.16,1,0.3,1)]"
        >
          <p className="text-sm font-semibold">Cancel your Lumora+ membership?</p>
          <p id="cancel-desc" className="mt-1 text-sm text-zinc-600">
            Free 2-day shipping and members&rsquo; prices stop right away{membership.trial ? " and your free trial ends" : ""}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStep("manage")}
              disabled={cancelling}
              className="h-11 flex-1 rounded-full bg-zinc-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-zinc-800"
            >
              Keep membership
            </button>
            <button
              type="button"
              onClick={confirmCancel}
              disabled={cancelling || !guard.ready}
              aria-busy={cancelling}
              className="h-11 flex-1 rounded-full border border-red-300 px-4 text-sm font-semibold text-red-700 transition-colors hover:border-red-700 disabled:opacity-50"
            >
              Yes, cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function Cancelled({ onShowPlans }: { onShowPlans: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="status" className="rounded-3xl border border-zinc-200 bg-zinc-50/60 p-6 outline-none sm:p-10">
      <h1 className="text-3xl font-semibold tracking-tight">
        Your <PlusBadge /> membership is cancelled
      </h1>
      <p className="mt-2 text-sm text-zinc-600">Nothing more will be charged to your demo card. You can rejoin anytime.</p>
      <div className="mt-5 flex flex-wrap gap-3 text-sm">
        <Link href="/" className="rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white hover:bg-zinc-800">
          Continue shopping
        </Link>
        <button type="button" onClick={onShowPlans} className="rounded-full border border-zinc-300 px-5 py-2.5 font-medium hover:border-zinc-900">
          See plans
        </button>
      </div>
    </div>
  );
}

function PaywallSkeleton({ placement }: { placement: Placement }) {
  return (
    <div aria-hidden className={`animate-pulse rounded-3xl border border-zinc-200 p-5 ${placement === "page" ? "min-h-[420px]" : "min-h-[260px]"}`}>
      <div className="h-5 w-2/3 rounded bg-zinc-200/70" />
      <div className="mt-3 h-4 w-1/2 rounded bg-zinc-200/60" />
      <div className="mt-6 h-16 rounded-2xl bg-zinc-200/50" />
      <div className="mt-3 h-16 rounded-2xl bg-zinc-200/50" />
      <div className="mt-4 h-12 rounded-full bg-zinc-200/70" />
    </div>
  );
}

function CardMark() {
  return (
    <svg viewBox="0 0 32 22" className="h-5 w-7 shrink-0" aria-hidden>
      <rect width="32" height="22" rx="4" fill="#18181b" />
      <rect x="4" y="6" width="7" height="5" rx="1" fill="#d4d4d8" />
      <rect x="4" y="15" width="12" height="2" rx="1" fill="#71717a" />
    </svg>
  );
}
