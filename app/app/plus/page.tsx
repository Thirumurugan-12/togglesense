import type { Metadata } from "next";
import { Paywall } from "@/components/Paywall";

export const metadata: Metadata = {
  title: "Lumora+ membership",
  description: "Free 2-day shipping on everything, 10% members' prices, 3-year warranty and early access.",
};

export default function PlusPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-10 sm:pt-14">
      <Paywall placement="page" />
      <section aria-labelledby="plus-faq" className="mt-20 border-t border-zinc-200 pt-12">
        <h2 id="plus-faq" className="text-2xl font-semibold tracking-tight">Questions</h2>
        <dl className="mt-6 grid gap-8 sm:grid-cols-2">
          {[
            ["Can I cancel anytime?", "Yes. Monthly plans stop at the end of the current month; annual plans are refunded pro rata in the first 30 days."],
            ["Does the 10% apply to sale prices?", "Yes, members' prices stack with Lumora sale prices on every product we sell."],
            ["How does the warranty extension work?", "Every Lumora product bought while you're a member gets a 3-year warranty instead of 2, even if you cancel later."],
            ["Is this a real subscription?", "No. Lumora Audio is a fictional store for a Flagsmith A/B test demo, and no payment is ever taken."],
          ].map(([q, a]) => (
            <div key={q}>
              <dt className="text-sm font-semibold">{q}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-zinc-600">{a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
