"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useCart } from "./Cart";
import { BagIcon, PlusBadge } from "./ui";

const NAV = [
  { href: "/products/halo-anc", label: "Headphones", match: ["/products/halo-anc", "/products/arc-studio"] },
  { href: "/products/halo-buds", label: "Earbuds", match: ["/products/halo-buds"] },
  { href: "/products/pulse", label: "Speakers", match: ["/products/pulse"] },
  { href: "/products/travel-case", label: "Accessories", match: ["/products/travel-case"] },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { count, hydrated, membership } = useCart();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    // Close the mobile menu on navigation.
    setLastPath(pathname);
    setOpen(false);
  }
  const shown = hydrated ? count : 0;

  return (
    <>
      <div className="bg-zinc-900 px-4 py-2 text-center text-xs font-medium tracking-wide text-zinc-100">
        {membership ? (
          <>Lumora+ member · free 2-day shipping on everything</>
        ) : (
          <>
            Free 2-day shipping over $99<span className="hidden sm:inline"> · 30-day no-questions returns</span>
          </>
        )}
      </div>

      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="-ml-2 rounded-full p-2 hover:bg-zinc-100 md:hidden"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              aria-controls="mobile-nav"
              onClick={() => setOpen((o) => !o)}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
                {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-zinc-900 text-sm text-white">L</span>
              Lumora
            </Link>
          </div>

          <nav className="hidden gap-8 text-sm text-zinc-600 md:flex" aria-label="Main">
            {NAV.map((n) => {
              const active = n.match.includes(pathname);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={active ? "font-medium text-zinc-900" : "hover:text-zinc-900"}
                >
                  {n.label}
                </Link>
              );
            })}
            <Link
              href="/plus"
              aria-current={pathname === "/plus" ? "page" : undefined}
              className={pathname === "/plus" ? "text-zinc-900" : "text-zinc-900 hover:text-zinc-600"}
            >
              <PlusBadge />
            </Link>
          </nav>

          <Link
            href="/cart"
            className="relative rounded-full p-2 hover:bg-zinc-100"
            aria-label={`Cart, ${shown} ${shown === 1 ? "item" : "items"}`}
          >
            <BagIcon />
            {shown > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-zinc-900 px-1 text-[11px] font-semibold tabular-nums text-white ring-2 ring-white">
                {shown}
              </span>
            )}
          </Link>
        </div>

        {open && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-zinc-200 bg-white px-4 pb-4 pt-2 md:hidden">
            <ul className="divide-y divide-zinc-100">
              {[{ href: "/", label: "Shop all" }, ...NAV].map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className="flex py-3 text-base font-medium text-zinc-800">
                    {n.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/plus" className="flex py-3 text-base text-zinc-900">
                  <PlusBadge />
                </Link>
              </li>
            </ul>
          </nav>
        )}
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-zinc-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:grid-cols-3">
        <div>
          <p className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-zinc-900 text-xs text-white">L</span>
            Lumora Audio
          </p>
          <p className="mt-2 max-w-xs text-zinc-500">Quiet, comfortable audio for long days and longer flights.</p>
        </div>
        <nav aria-label="Shop" className="grid gap-2 text-zinc-600">
          <p className="font-medium text-zinc-900">Shop</p>
          <Link className="hover:text-zinc-900" href="/products/halo-anc">Halo ANC</Link>
          <Link className="hover:text-zinc-900" href="/products/halo-buds">Halo Buds</Link>
          <Link className="hover:text-zinc-900" href="/products/pulse">Pulse speaker</Link>
          <Link className="hover:text-zinc-900" href="/products/arc-studio">Arc Studio</Link>
        </nav>
        <nav aria-label="Account" className="grid gap-2 text-zinc-600">
          <p className="font-medium text-zinc-900">Account</p>
          <Link className="hover:text-zinc-900" href="/plus">Lumora+ membership</Link>
          <Link className="hover:text-zinc-900" href="/cart">Cart</Link>
          <Link className="hover:text-zinc-900" href="/checkout">Checkout</Link>
        </nav>
      </div>
      <p className="border-t border-zinc-100 px-4 py-6 text-center text-xs text-zinc-500">
        Lumora Audio is a fictional brand. This store is a live A/B test demo built with Flagsmith Experimentation. No real
        payments are taken.
      </p>
    </footer>
  );
}
