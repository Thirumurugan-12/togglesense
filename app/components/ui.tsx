// Small shared presentational pieces (no state).

export function Check({ className = "h-5 w-5 shrink-0 text-emerald-600" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="currentColor" aria-hidden>
      <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-8 8a1 1 0 01-1.4 0l-4-4a1 1 0 111.4-1.4L8 12.6l7.3-7.3a1 1 0 011.4 0z" clipRule="evenodd" />
    </svg>
  );
}

export function Stars({ rating, size = "h-4 w-4", idPrefix = "s" }: { rating: number; size?: string; idPrefix?: string }) {
  return (
    <span className="inline-flex" role="img" aria-label={`${rating} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, rating - i));
        const id = `${idPrefix}-${i}-${fill}`;
        return (
          <svg key={i} viewBox="0 0 20 20" className={size} aria-hidden>
            <defs>
              <linearGradient id={id}>
                <stop offset={fill} stopColor="#f59e0b" />
                <stop offset={fill} stopColor="#e4e4e7" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id})`} d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z" />
          </svg>
        );
      })}
    </span>
  );
}

type IconProps = { className?: string };
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const BagIcon = ({ className = "h-6 w-6" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M6 7h12l-1 13H7L6 7zM9 7a3 3 0 016 0" />
  </svg>
);
export const TruckIcon = ({ className = "h-5 w-5" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" />
    <circle cx="7" cy="18" r="1.8" />
    <circle cx="17" cy="18" r="1.8" />
  </svg>
);
export const ShieldIcon = ({ className = "h-5 w-5" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);
export const TagIcon = ({ className = "h-5 w-5" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M3 12V4h8l10 10-8 8L3 12z" />
    <circle cx="7.5" cy="8.5" r="1.3" />
  </svg>
);
export const BoltIcon = ({ className = "h-5 w-5" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" />
  </svg>
);
export const LockIcon = ({ className = "h-4 w-4" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </svg>
);
export const TrashIcon = ({ className = "h-4 w-4" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
export const ArrowRight = ({ className = "h-4 w-4" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} {...stroke} aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const PlusMark = ({ className = "h-4 w-4" }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** Lumora+ wordmark used across the store. */
export function PlusBadge({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 font-semibold tracking-tight ${className}`}>
      Lumora<PlusMark className="h-[0.8em] w-[0.8em]" />
      <span className="sr-only">plus</span>
    </span>
  );
}

export function QtyStepper({
  qty,
  onChange,
  max = 9,
  size = "lg",
  label,
}: {
  qty: number;
  onChange: (q: number) => void;
  max?: number;
  size?: "lg" | "sm";
  label: string;
}) {
  const h = size === "lg" ? "h-12 w-11 text-lg" : "h-9 w-9 text-base";
  return (
    <div className="flex items-center rounded-full border border-zinc-300" role="group" aria-label={label}>
      <button
        type="button"
        className={`${h} rounded-l-full text-zinc-600 transition-colors hover:text-zinc-900 disabled:opacity-30 disabled:hover:text-zinc-600`}
        onClick={() => onChange(Math.max(1, qty - 1))}
        disabled={qty <= 1}
        aria-label="Decrease quantity"
      >
        −
      </button>
      <span className="w-6 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        className={`${h} rounded-r-full text-zinc-600 transition-colors hover:text-zinc-900 disabled:opacity-30`}
        onClick={() => onChange(Math.min(max, qty + 1))}
        disabled={qty >= max}
        aria-label="Increase quantity"
      >
        +
      </button>
    </div>
  );
}
