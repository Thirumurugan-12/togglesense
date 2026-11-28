// Catalogue for the fictional Lumora Audio store. Plain data only (safe to import on server + client).
// NOTE: the Halo ANC review summary text is part of the running `review_summary_label` experiment —
// do not edit it mid-experiment.

export interface Colorway {
  id: string;
  name: string;
  shell: string;
  accent: string;
  cushion: string;
  /** Tailwind gradient classes for the art background. */
  bg: string;
}

export type ArtKind = "headphones" | "buds" | "speaker" | "studio" | "case";
export type Category = "headphones" | "earbuds" | "speakers" | "accessories";

export interface Review {
  name: string;
  where: string;
  rating: number;
  title: string;
  body: string;
  date: string;
}

export interface Product {
  slug: string;
  name: string;
  /** Short name for toasts, cart lines. */
  short: string;
  tagline: string;
  category: Category;
  art: ArtKind;
  price: number;
  compareAt?: number;
  badge?: string;
  rating: number;
  reviewCount: number;
  colorways: Colorway[];
  features: string[];
  breakdown: { stars: number; pct: number }[];
  summary: { short: string; more: string; pros: string[]; cons: string[] };
  reviews: Review[];
  delivery: string;
}

export const CATEGORIES: { id: Category; name: string; blurb: string; slug: string }[] = [
  { id: "headphones", name: "Headphones", blurb: "Over-ear, all-day quiet", slug: "halo-anc" },
  { id: "earbuds", name: "Earbuds", blurb: "Pocket-sized ANC", slug: "halo-buds" },
  { id: "speakers", name: "Speakers", blurb: "Room-filling, rain-proof", slug: "pulse" },
  { id: "accessories", name: "Accessories", blurb: "Cases and essentials", slug: "travel-case" },
];

const HALO_COLORWAYS: Colorway[] = [
  { id: "graphite", name: "Graphite", shell: "#2b2d31", accent: "#8b8f98", cushion: "#1a1b1e", bg: "from-zinc-100 to-zinc-200" },
  { id: "sand", name: "Sand", shell: "#d9cbb4", accent: "#a8916c", cushion: "#bfae92", bg: "from-amber-50 to-stone-200" },
  { id: "midnight", name: "Midnight Blue", shell: "#1f2c4a", accent: "#6f86b8", cushion: "#141d33", bg: "from-slate-100 to-indigo-100" },
];

export const PRODUCTS: Product[] = [
  {
    slug: "halo-anc",
    name: "Halo ANC Wireless Headphones",
    short: "Halo ANC",
    tagline: "Flight-grade quiet. All-week battery.",
    category: "headphones",
    art: "headphones",
    price: 249,
    compareAt: 299,
    badge: "New · 2026 edition",
    rating: 4.6,
    reviewCount: 2184,
    colorways: HALO_COLORWAYS,
    features: ["Adaptive ANC, up to −42 dB", "40-hour battery, 10 min charge = 5 h", "Multipoint Bluetooth 5.4", "2-year warranty"],
    breakdown: [
      { stars: 5, pct: 71 },
      { stars: 4, pct: 19 },
      { stars: 3, pct: 6 },
      { stars: 2, pct: 2 },
      { stars: 1, pct: 2 },
    ],
    summary: {
      short:
        "Customers consistently praise the Halo ANC's noise cancellation, calling it \"flight-grade\" and highlighting how well it handles engine drone, trains and open offices. Comfort is the second most-mentioned strength, including for glasses wearers.",
      more:
        "Battery life is described as \"a full work week\" by many reviewers, and fast charging is frequently called out. Sound is characterised as warm and detailed, with a slightly elevated bass that can be tuned in the app. The most common criticisms are occasional pairing hiccups with the companion app and a case that some find bulky. A small number of reviewers mention that the touch controls take a few days to get used to.",
      pros: ["Noise cancellation", "Comfort", "Battery life"],
      cons: ["App pairing", "Case size"],
    },
    reviews: [
      {
        name: "Priya S.",
        where: "Bengaluru",
        rating: 5,
        title: "Flights are finally quiet",
        body: "Used them on a 9-hour flight. Engine drone basically vanished and I forgot I was wearing them after the first hour. The case is compact enough for a backpack.",
        date: "2 weeks ago",
      },
      {
        name: "Jonas W.",
        where: "Hamburg",
        rating: 4,
        title: "Great sound, app could be better",
        body: "Warm, detailed sound and the ANC is excellent on the U-Bahn. The companion app took a couple of tries to pair, but it's been solid since.",
        date: "1 month ago",
      },
      {
        name: "Maya R.",
        where: "Austin",
        rating: 5,
        title: "All-day comfortable",
        body: "I wear glasses and these don't pinch. Battery easily lasts my work week. Calls sound clear even with the kids in the background.",
        date: "1 month ago",
      },
    ],
    delivery: "Arrives by Tuesday",
  },
  {
    slug: "halo-buds",
    name: "Halo Buds True Wireless Earbuds",
    short: "Halo Buds",
    tagline: "Halo-class ANC that fits in a coin pocket.",
    category: "earbuds",
    art: "buds",
    price: 149,
    compareAt: 179,
    badge: "Bestseller",
    rating: 4.4,
    reviewCount: 1312,
    colorways: [
      { id: "graphite", name: "Graphite", shell: "#2b2d31", accent: "#8b8f98", cushion: "#1a1b1e", bg: "from-zinc-100 to-zinc-200" },
      { id: "chalk", name: "Chalk", shell: "#f4f4f5", accent: "#a1a1aa", cushion: "#d4d4d8", bg: "from-stone-50 to-zinc-200" },
      { id: "sage", name: "Sage", shell: "#8fa391", accent: "#4f6b55", cushion: "#6d8471", bg: "from-emerald-50 to-stone-200" },
    ],
    features: ["Adaptive ANC, up to −36 dB", "8 h buds + 24 h case", "IPX5 sweat resistant", "Wireless charging case"],
    breakdown: [
      { stars: 5, pct: 62 },
      { stars: 4, pct: 24 },
      { stars: 3, pct: 8 },
      { stars: 2, pct: 3 },
      { stars: 1, pct: 3 },
    ],
    summary: {
      short:
        "Reviewers say the Halo Buds punch well above their size: noise cancellation is \"surprisingly close\" to the over-ear Halo, and the fit stays secure on runs and commutes. Call quality outdoors is frequently praised.",
      more:
        "Battery life is described as dependable, with the case giving roughly three full recharges. Many owners like the wireless charging case and the quick pairing with phones and laptops. The most common complaints are that the default ear tips run large for some ears and that transparency mode can sound slightly artificial. A few reviewers wish the touch controls were customisable without the app.",
      pros: ["Noise cancellation", "Secure fit", "Call quality"],
      cons: ["Ear tip sizing", "Transparency mode"],
    },
    reviews: [
      {
        name: "Aiko T.",
        where: "Osaka",
        rating: 5,
        title: "My daily commute companion",
        body: "Train announcements are still audible in transparency mode but the rumble is gone. They have not fallen out once on the stairs.",
        date: "3 weeks ago",
      },
      {
        name: "Lucas M.",
        where: "Lyon",
        rating: 4,
        title: "Great, swap the tips",
        body: "Sound and ANC are excellent once I switched to the small tips. The medium ones broke the seal for me.",
        date: "1 month ago",
      },
      {
        name: "Dana K.",
        where: "Toronto",
        rating: 4,
        title: "Clear calls outside",
        body: "Colleagues can't tell I'm walking next to traffic. Wish I could remap the double tap without opening the app.",
        date: "2 months ago",
      },
    ],
    delivery: "Arrives by Monday",
  },
  {
    slug: "pulse",
    name: "Pulse Portable Speaker",
    short: "Pulse",
    tagline: "360° sound, built for the outdoors.",
    category: "speakers",
    art: "speaker",
    price: 119,
    rating: 4.5,
    reviewCount: 864,
    colorways: [
      { id: "charcoal", name: "Charcoal", shell: "#27272a", accent: "#71717a", cushion: "#18181b", bg: "from-zinc-100 to-zinc-200" },
      { id: "clay", name: "Clay", shell: "#c2806a", accent: "#8a4f3d", cushion: "#a36752", bg: "from-orange-50 to-stone-200" },
      { id: "lagoon", name: "Lagoon", shell: "#2f6f7a", accent: "#8cc4cc", cushion: "#22545c", bg: "from-cyan-50 to-slate-200" },
    ],
    features: ["360° sound with passive bass radiator", "18-hour battery", "IP67 dust and waterproof", "Pair two for stereo"],
    breakdown: [
      { stars: 5, pct: 66 },
      { stars: 4, pct: 22 },
      { stars: 3, pct: 7 },
      { stars: 2, pct: 3 },
      { stars: 1, pct: 2 },
    ],
    summary: {
      short:
        "Owners describe the Pulse as \"loud enough for a backyard\" with fuller bass than its size suggests. Durability is the standout theme: reviewers report drops, sand and pool dunks without issues.",
      more:
        "Battery life comfortably covers a day out according to most reviews, and stereo pairing two units is called easy. Sound is described as balanced at moderate volume, with some compression noticeable at maximum. The most frequent criticisms are the weight for hiking and the lack of a built-in microphone for calls.",
      pros: ["Volume", "Durability", "Battery life"],
      cons: ["Weight", "No microphone"],
    },
    reviews: [
      {
        name: "Sofia G.",
        where: "Madrid",
        rating: 5,
        title: "Survived the pool",
        body: "Knocked it in the pool twice at a party. Fished it out, kept playing. Bass is great for the size.",
        date: "1 week ago",
      },
      {
        name: "Ethan B.",
        where: "Denver",
        rating: 4,
        title: "Great sound, a bit heavy",
        body: "Fills our patio easily. It's heavier than I expected for a day hike, but I'd still buy it again.",
        date: "1 month ago",
      },
      {
        name: "Rahul N.",
        where: "Pune",
        rating: 5,
        title: "Stereo pairing is easy",
        body: "Bought two for stereo. Pairing took seconds and the sound is really wide in a living room.",
        date: "2 months ago",
      },
    ],
    delivery: "Arrives by Tuesday",
  },
  {
    slug: "arc-studio",
    name: "Arc Studio Open-Back Headphones",
    short: "Arc Studio",
    tagline: "Reference sound for mixing and long listening.",
    category: "headphones",
    art: "studio",
    price: 329,
    badge: "Pro",
    rating: 4.8,
    reviewCount: 419,
    colorways: [
      { id: "walnut", name: "Walnut", shell: "#5b3a29", accent: "#c9a27e", cushion: "#2a2a2e", bg: "from-amber-50 to-stone-200" },
      { id: "obsidian", name: "Obsidian", shell: "#1c1c1f", accent: "#a1a1aa", cushion: "#0f0f11", bg: "from-zinc-100 to-zinc-300" },
    ],
    features: ["50 mm planar-magnetic drivers", "Open-back, wide soundstage", "Detachable 3 m and 1.2 m cables", "Replaceable velour pads"],
    breakdown: [
      { stars: 5, pct: 84 },
      { stars: 4, pct: 11 },
      { stars: 3, pct: 3 },
      { stars: 2, pct: 1 },
      { stars: 1, pct: 1 },
    ],
    summary: {
      short:
        "Producers and audiophiles call the Arc Studio's sound \"honest\" and \"wide\", praising accurate mids and a soundstage that makes long mixing sessions less fatiguing. The build quality and walnut cups get frequent compliments.",
      more:
        "Comfort is rated highly thanks to the velour pads and light clamp, even after several hours. Reviewers note that the open-back design leaks sound, so they are not suited to offices or commuting. Some mention that a dedicated headphone amplifier brings out the best in them, though phones can drive them adequately.",
      pros: ["Accuracy", "Soundstage", "Build quality"],
      cons: ["Sound leakage", "Benefits from an amp"],
    },
    reviews: [
      {
        name: "Marcus L.",
        where: "London",
        rating: 5,
        title: "My new reference",
        body: "Mixes translate to speakers much better than with my old closed-backs. I can work four hours without ear fatigue.",
        date: "3 weeks ago",
      },
      {
        name: "Elena P.",
        where: "Milan",
        rating: 5,
        title: "Beautiful and accurate",
        body: "The walnut finish is gorgeous and the detail is incredible with a small DAC. Not for the train, obviously.",
        date: "1 month ago",
      },
      {
        name: "Kenji O.",
        where: "Sydney",
        rating: 4,
        title: "Get an amp",
        body: "Fine from my laptop, but plugged into an amp they really open up. Pads are very comfortable.",
        date: "2 months ago",
      },
    ],
    delivery: "Arrives by Wednesday",
  },
  {
    slug: "travel-case",
    name: "Halo Hard-Shell Travel Case",
    short: "Travel Case",
    tagline: "Slim, crush-proof protection for Halo ANC.",
    category: "accessories",
    art: "case",
    price: 39,
    rating: 4.3,
    reviewCount: 276,
    colorways: [
      { id: "graphite", name: "Graphite", shell: "#3f3f46", accent: "#a1a1aa", cushion: "#27272a", bg: "from-zinc-100 to-zinc-200" },
      { id: "sand", name: "Sand", shell: "#d6c7ad", accent: "#a8916c", cushion: "#bba98a", bg: "from-amber-50 to-stone-200" },
    ],
    features: ["Fits Halo ANC folded", "Crush-resistant EVA shell", "Cable and adapter pocket", "Water-repellent finish"],
    breakdown: [
      { stars: 5, pct: 58 },
      { stars: 4, pct: 26 },
      { stars: 3, pct: 9 },
      { stars: 2, pct: 4 },
      { stars: 1, pct: 3 },
    ],
    summary: {
      short:
        "Buyers say the Travel Case feels sturdy and protective, with several reporting it survived being packed under heavy luggage. The slimmer profile compared with the in-box case is the most praised improvement.",
      more:
        "The inner pocket is called handy for the charging cable and flight adapter. Some reviewers note the zip is stiff at first and loosens with use. A few wish it had a carabiner loop or a second colour option for the lining.",
      pros: ["Protection", "Slim profile", "Inner pocket"],
      cons: ["Stiff zip", "No carabiner loop"],
    },
    reviews: [
      {
        name: "Hannah F.",
        where: "Berlin",
        rating: 5,
        title: "Much slimmer",
        body: "Takes up noticeably less room in my backpack than the original case. Feels solid.",
        date: "2 weeks ago",
      },
      {
        name: "Omar A.",
        where: "Dubai",
        rating: 4,
        title: "Protective, zip is stiff",
        body: "Survived the overhead bin with a heavy bag on top. Zip was stiff the first week.",
        date: "1 month ago",
      },
      {
        name: "Grace L.",
        where: "Singapore",
        rating: 4,
        title: "Handy pocket",
        body: "Cable and airplane adapter fit perfectly in the inner pocket. Would love a clip loop.",
        date: "2 months ago",
      },
    ],
    delivery: "Arrives by Monday",
  },
];

export const getProduct = (slug: string) => PRODUCTS.find((p) => p.slug === slug);

// ---------- pricing rules (cart + checkout) ----------

export const FREE_SHIPPING_THRESHOLD = 99;
export const STANDARD_SHIPPING = 7.99;
export const MEMBER_DISCOUNT = 0.1;

export const money = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;

export const money2 = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
