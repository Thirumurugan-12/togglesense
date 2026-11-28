import type { ArtKind, Colorway, Product } from "@/lib/products";
import { HeadphonesArt } from "./HeadphonesArt";

type ArtProps = { c: Colorway; className?: string; label: string };

function Shadow() {
  return (
    <defs>
      <filter id="soft-art" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="14" stdDeviation="14" floodOpacity="0.22" />
      </filter>
    </defs>
  );
}

function BudsArt({ c, className, label }: ArtProps) {
  const g = `buds-${c.id}`;
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={label}>
      <Shadow />
      <defs>
        <linearGradient id={`${g}-case`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </linearGradient>
        <radialGradient id={`${g}-bud`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor={c.accent} stopOpacity="0.5" />
          <stop offset="0.5" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </radialGradient>
      </defs>
      <ellipse cx="200" cy="345" rx="125" ry="13" fill="#000" opacity="0.08" />
      <g filter="url(#soft-art)">
        {/* open case */}
        <path d="M110 230 h180 v62 a48 48 0 0 1 -48 48 h-84 a48 48 0 0 1 -48 -48z" fill={`url(#${g}-case)`} />
        <path d="M110 222 h180 v-24 a40 40 0 0 0 -40 -40 h-100 a40 40 0 0 0 -40 40z" fill={c.cushion} opacity="0.85" />
        <rect x="110" y="222" width="180" height="10" fill={c.accent} opacity="0.5" />
        <circle cx="200" cy="300" r="4" fill="#4ade80" />
        {/* left bud */}
        <g transform="translate(150 214) rotate(-14)">
          <rect x="-9" y="-6" width="18" height="70" rx="9" fill={c.shell} />
          <ellipse cx="0" cy="-12" rx="30" ry="28" fill={`url(#${g}-bud)`} />
          <ellipse cx="-14" cy="-20" rx="10" ry="9" fill={c.cushion} opacity="0.55" />
        </g>
        {/* right bud */}
        <g transform="translate(250 214) rotate(14)">
          <rect x="-9" y="-6" width="18" height="70" rx="9" fill={c.shell} />
          <ellipse cx="0" cy="-12" rx="30" ry="28" fill={`url(#${g}-bud)`} />
          <ellipse cx="14" cy="-20" rx="10" ry="9" fill={c.cushion} opacity="0.55" />
        </g>
      </g>
    </svg>
  );
}

function SpeakerArt({ c, className, label }: ArtProps) {
  const g = `spk-${c.id}`;
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={label}>
      <Shadow />
      <defs>
        <linearGradient id={`${g}-body`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={c.cushion} />
          <stop offset="0.45" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </linearGradient>
        <pattern id={`${g}-mesh`} width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1.3" fill={c.cushion} opacity="0.55" />
        </pattern>
      </defs>
      <ellipse cx="200" cy="350" rx="95" ry="13" fill="#000" opacity="0.09" />
      <g filter="url(#soft-art)">
        <rect x="128" y="78" width="144" height="262" rx="64" fill={`url(#${g}-body)`} />
        <rect x="128" y="118" width="144" height="182" fill={`url(#${g}-mesh)`} />
        <rect x="140" y="64" width="120" height="30" rx="15" fill={c.accent} />
        <rect x="186" y="40" width="28" height="34" rx="10" fill="none" stroke={c.accent} strokeWidth="7" />
        <circle cx="200" cy="79" r="5" fill={c.cushion} />
        <path d="M184 196 h32 M200 180 v32" stroke={c.accent} strokeWidth="6" strokeLinecap="round" opacity="0.9" />
        <path d="M180 256 h40" stroke={c.accent} strokeWidth="6" strokeLinecap="round" opacity="0.9" />
        <circle cx="200" cy="318" r="3.5" fill="#4ade80" />
      </g>
    </svg>
  );
}

function StudioArt({ c, className, label }: ArtProps) {
  const g = `studio-${c.id}`;
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={label}>
      <Shadow />
      <defs>
        <radialGradient id={`${g}-cup`} cx="0.4" cy="0.35" r="0.85">
          <stop offset="0" stopColor={c.accent} stopOpacity="0.6" />
          <stop offset="0.5" stopColor={c.shell} />
          <stop offset="1" stopColor={c.shell} />
        </radialGradient>
        <pattern id={`${g}-grille`} width="7" height="7" patternUnits="userSpaceOnUse">
          <rect width="7" height="7" fill={c.cushion} />
          <circle cx="3.5" cy="3.5" r="1.6" fill={c.accent} opacity="0.55" />
        </pattern>
      </defs>
      <ellipse cx="200" cy="352" rx="135" ry="14" fill="#000" opacity="0.08" />
      <g filter="url(#soft-art)">
        {/* dual headband */}
        <path d="M88 236 C 88 80, 312 80, 312 236" fill="none" stroke={c.accent} strokeWidth="8" strokeLinecap="round" />
        <path d="M112 196 C 128 122, 272 122, 288 196" fill="none" stroke={c.cushion} strokeWidth="20" strokeLinecap="round" />
        {/* yokes */}
        <path d="M70 230 v-16 a20 20 0 0 1 40 0 v16" fill="none" stroke={c.accent} strokeWidth="6" />
        <path d="M290 230 v-16 a20 20 0 0 1 40 0 v16" fill="none" stroke={c.accent} strokeWidth="6" />
        {/* cups */}
        {[90, 310].map((x) => (
          <g key={x}>
            <circle cx={x} cy="290" r="64" fill={c.cushion} />
            <circle cx={x} cy="290" r="56" fill={`url(#${g}-cup)`} />
            <circle cx={x} cy="290" r="40" fill={`url(#${g}-grille)`} />
            <circle cx={x} cy="290" r="40" fill="none" stroke={c.accent} strokeWidth="3" />
          </g>
        ))}
        {/* cable */}
        <path d="M90 354 C 90 380, 160 380, 170 392" fill="none" stroke={c.cushion} strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function CaseArt({ c, className, label }: ArtProps) {
  const g = `case-${c.id}`;
  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label={label}>
      <Shadow />
      <defs>
        <radialGradient id={`${g}-shell`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor={c.accent} stopOpacity="0.45" />
          <stop offset="0.5" stopColor={c.shell} />
          <stop offset="1" stopColor={c.cushion} />
        </radialGradient>
      </defs>
      <ellipse cx="200" cy="335" rx="140" ry="14" fill="#000" opacity="0.08" />
      <g filter="url(#soft-art)">
        <path d="M70 200 C 70 120, 140 92, 200 92 C 260 92, 330 120, 330 200 C 330 280, 270 312, 200 312 C 130 312, 70 280, 70 200z" fill={`url(#${g}-shell)`} />
        {/* zip line */}
        <path d="M78 214 C 100 290, 300 290, 322 214" fill="none" stroke={c.cushion} strokeWidth="9" strokeLinecap="round" />
        <path d="M78 214 C 100 290, 300 290, 322 214" fill="none" stroke={c.accent} strokeWidth="2" strokeDasharray="3 5" strokeLinecap="round" />
        {/* puller */}
        <rect x="300" y="208" width="16" height="36" rx="6" fill={c.accent} transform="rotate(-24 308 226)" />
        {/* embossed logo */}
        <circle cx="200" cy="170" r="24" fill="none" stroke={c.accent} strokeWidth="3" opacity="0.7" />
        <path d="M193 158 v24 h16" fill="none" stroke={c.accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.7" />
        {/* handle loop */}
        <path d="M168 96 C 168 66, 232 66, 232 96" fill="none" stroke={c.cushion} strokeWidth="9" strokeLinecap="round" />
      </g>
    </svg>
  );
}

const ARTS: Record<Exclude<ArtKind, "headphones">, (p: ArtProps) => React.ReactElement> = {
  buds: BudsArt,
  speaker: SpeakerArt,
  studio: StudioArt,
  case: CaseArt,
};

export function ProductArt({ product, c, className = "" }: { product: Product; c?: Colorway; className?: string }) {
  const colorway = c ?? product.colorways[0];
  if (product.art === "headphones") return <HeadphonesArt c={colorway} className={className} />;
  const Art = ARTS[product.art];
  return <Art c={colorway} className={className} label={`${product.short} in ${colorway.name}`} />;
}
