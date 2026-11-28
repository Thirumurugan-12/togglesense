"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { PaywallVariant, PlanId } from "@/lib/experiment";
import {
  FREE_SHIPPING_THRESHOLD,
  MEMBER_DISCOUNT,
  STANDARD_SHIPPING,
  type Product,
  getProduct,
} from "@/lib/products";

const CART_KEY = "lumora.cart.v1";
const MEMBERSHIP_KEY = "lumora.membership.v1";
const MAX_QTY = 9;

export interface CartLine {
  slug: string;
  colorId: string;
  qty: number;
}

export interface Membership {
  plan: PlanId;
  trial: boolean;
  since: string;
  /** paywall_layout variant the visitor joined under (attributes a later membership_cancel). */
  variant?: PaywallVariant;
}

export interface PricedLine extends CartLine {
  product: Product;
  colorName: string;
  unit: number;
  lineTotal: number;
}

export interface Totals {
  lines: PricedLine[];
  count: number;
  /** Before member discount. */
  subtotal: number;
  memberSavings: number;
  shipping: number;
  total: number;
  /** Amount still needed for free shipping (0 when already free). */
  toFreeShipping: number;
}

interface CartState extends Totals {
  hydrated: boolean;
  membership: Membership | null;
  add: (slug: string, colorId: string, qty: number) => void;
  setQty: (slug: string, colorId: string, qty: number) => void;
  remove: (slug: string, colorId: string) => void;
  clear: () => void;
  join: (plan: PlanId, trial: boolean, variant?: PaywallVariant) => void;
  cancelMembership: () => void;
}

const CartContext = createContext<CartState | null>(null);

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function sanitise(lines: unknown): CartLine[] {
  if (!Array.isArray(lines)) return [];
  return lines.flatMap((l) => {
    const line = l as Partial<CartLine>;
    if (typeof line?.slug !== "string" || !getProduct(line.slug)) return [];
    const qty = Math.max(1, Math.min(MAX_QTY, Math.floor(Number(line.qty) || 1)));
    return [{ slug: line.slug, colorId: String(line.colorId ?? ""), qty }];
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function priceCart(lines: CartLine[], member: boolean): Totals {
  const priced: PricedLine[] = lines.flatMap((l) => {
    const product = getProduct(l.slug);
    if (!product) return [];
    const colorway = product.colorways.find((c) => c.id === l.colorId) ?? product.colorways[0];
    return [{ ...l, product, colorName: colorway.name, unit: product.price, lineTotal: product.price * l.qty }];
  });
  const subtotal = round2(priced.reduce((s, l) => s + l.lineTotal, 0));
  const memberSavings = member ? round2(subtotal * MEMBER_DISCOUNT) : 0;
  const afterDiscount = round2(subtotal - memberSavings);
  const freeShipping = member || afterDiscount >= FREE_SHIPPING_THRESHOLD || priced.length === 0;
  const shipping = freeShipping ? 0 : STANDARD_SHIPPING;
  return {
    lines: priced,
    count: priced.reduce((s, l) => s + l.qty, 0),
    subtotal,
    memberSavings,
    shipping,
    total: round2(afterDiscount + shipping),
    toFreeShipping: freeShipping ? 0 : round2(FREE_SHIPPING_THRESHOLD - afterDiscount),
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setLines(sanitise(read(CART_KEY, [])));
    setMembership(read<Membership | null>(MEMBERSHIP_KEY, null));
    setHydrated(true);
    // Keep tabs in sync.
    const onStorage = (e: StorageEvent) => {
      if (e.key === CART_KEY) setLines(sanitise(read(CART_KEY, [])));
      if (e.key === MEMBERSHIP_KEY) setMembership(read<Membership | null>(MEMBERSHIP_KEY, null));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (hydrated) write(CART_KEY, lines);
  }, [lines, hydrated]);

  useEffect(() => {
    if (hydrated) write(MEMBERSHIP_KEY, membership);
  }, [membership, hydrated]);

  const add = useCallback((slug: string, colorId: string, qty: number) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.slug === slug && l.colorId === colorId);
      if (i < 0) return [...ls, { slug, colorId, qty: Math.min(MAX_QTY, qty) }];
      const next = [...ls];
      next[i] = { ...next[i], qty: Math.min(MAX_QTY, next[i].qty + qty) };
      return next;
    });
  }, []);

  const setQty = useCallback((slug: string, colorId: string, qty: number) => {
    setLines((ls) =>
      ls.map((l) => (l.slug === slug && l.colorId === colorId ? { ...l, qty: Math.max(1, Math.min(MAX_QTY, qty)) } : l)),
    );
  }, []);

  const remove = useCallback((slug: string, colorId: string) => {
    setLines((ls) => ls.filter((l) => !(l.slug === slug && l.colorId === colorId)));
  }, []);

  const clear = useCallback(() => setLines([]), []);
  const join = useCallback(
    (plan: PlanId, trial: boolean, variant?: PaywallVariant) =>
      setMembership({ plan, trial, since: new Date().toISOString(), ...(variant ? { variant } : {}) }),
    [],
  );
  const cancelMembership = useCallback(() => setMembership(null), []);

  const totals = useMemo(() => priceCart(lines, !!membership), [lines, membership]);

  const value = useMemo<CartState>(
    () => ({ ...totals, hydrated, membership, add, setQty, remove, clear, join, cancelMembership }),
    [totals, hydrated, membership, add, setQty, remove, clear, join, cancelMembership],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export { MAX_QTY };
