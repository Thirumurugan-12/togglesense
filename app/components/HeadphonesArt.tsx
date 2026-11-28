import { type Colorway, PRODUCTS } from "@/lib/products";

export type { Colorway };
export const COLORWAYS: Colorway[] = PRODUCTS[0].colorways;

export function HeadphonesArt({ c, className = "" }: { c: Colorway; className?: string }) {
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={`Halo ANC headphones in ${c.name}`}>
      <defs>
        <linearGradient id={`band-${c.id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </linearGradient>
        <radialGradient id={`cup-${c.id}`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor={c.accent} stopOpacity="0.55" />
          <stop offset="0.45" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </radialGradient>
        <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="14" stdDeviation="14" floodOpacity="0.22" />
        </filter>
      </defs>
      <ellipse cx="200" cy="350" rx="130" ry="14" fill="#000" opacity="0.08" />
      <g filter="url(#soft)">
        {/* headband */}
        <path d="M92 230 C 92 95, 308 95, 308 230" fill="none" stroke={`url(#band-${c.id})`} strokeWidth="26" strokeLinecap="round" />
        <path d="M110 205 C 118 118, 282 118, 290 205" fill="none" stroke={c.cushion} strokeWidth="10" strokeLinecap="round" opacity="0.7" />
        {/* sliders */}
        <rect x="80" y="210" width="20" height="46" rx="8" fill={c.accent} />
        <rect x="300" y="210" width="20" height="46" rx="8" fill={c.accent} />
        {/* left cup */}
        <ellipse cx="96" cy="282" rx="52" ry="66" fill={c.cushion} />
        <ellipse cx="102" cy="282" rx="48" ry="62" fill={`url(#cup-${c.id})`} />
        <ellipse cx="102" cy="282" rx="22" ry="28" fill="none" stroke={c.accent} strokeWidth="2" opacity="0.6" />
        {/* right cup */}
        <ellipse cx="304" cy="282" rx="52" ry="66" fill={c.cushion} />
        <ellipse cx="298" cy="282" rx="48" ry="62" fill={`url(#cup-${c.id})`} />
        <ellipse cx="298" cy="282" rx="22" ry="28" fill="none" stroke={c.accent} strokeWidth="2" opacity="0.6" />
        <circle cx="318" cy="318" r="3.5" fill="#4ade80" />
      </g>
    </svg>
  );
}
