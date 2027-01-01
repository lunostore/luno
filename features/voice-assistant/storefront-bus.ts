import type { Product } from "@/types/product";

export interface StorefrontFilterPayload {
  query?: string;
  category?: string;
  size?: string;
  color?: string;
  maxPrice?: number;
  minPrice?: number;
  label?: string;
  clear?: boolean;
}

export interface SelectVariantPayload {
  productId?: string;
  colorName?: string;
  size?: string;
}

export interface BodyProfile {
  heightCm?: number;
  weightKg?: number;
  preferredFit?: "regular" | "oversized" | "slim";
}

export const FILTER_PRODUCTS_EVENT = "luno:voice:filter-products";
export const SELECT_VARIANT_EVENT = "luno:voice:select-variant";
const BODY_PROFILE_KEY = "luno_voice_body_profile_v1";

export function dispatchFilterProducts(payload: StorefrontFilterPayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<StorefrontFilterPayload>(FILTER_PRODUCTS_EVENT, { detail: payload }));
}

export function dispatchSelectVariant(payload: SelectVariantPayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SelectVariantPayload>(SELECT_VARIANT_EVENT, { detail: payload }));
}

export function getStoredBodyProfile(): BodyProfile {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(BODY_PROFILE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as BodyProfile;
  } catch {
    return {};
  }
}

export function saveStoredBodyProfile(patch: BodyProfile): BodyProfile {
  const merged: BodyProfile = { ...getStoredBodyProfile(), ...patch };
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(BODY_PROFILE_KEY, JSON.stringify(merged));
    } catch {
      // ignore storage errors
    }
  }
  return merged;
}

export function normalizeArabicText(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ًٌٍَُِّْ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalize clothing sizes so 2XL === XXL, 3XL === XXXL, etc. */
export function normalizeSizeCode(raw: string): string {
  const s = (raw || "").trim().toUpperCase().replace(/\s+/g, "");
  if (s === "2XL" || s === "XXL" || s === "2X") return "XXL";
  if (s === "3XL" || s === "XXXL" || s === "3X") return "3XL";
  if (s === "4XL" || s === "XXXXL" || s === "4X") return "4XL";
  return s;
}

/** Check if a product has a specific size in stock (handles 2XL <-> XXL seamlessly!) */
export function productHasSizeInStock(
  product: Pick<Product, "variants">,
  requestedSize: string
): { available: boolean; matchedSize?: string } {
  const target = normalizeSizeCode(requestedSize);
  if (!target) return { available: true };
  for (const v of product.variants || []) {
    for (const sz of v.sizes || []) {
      if (normalizeSizeCode(sz.size) === target && (sz.stock ?? 0) > 0) {
        return { available: true, matchedSize: sz.size };
      }
    }
  }
  return { available: false };
}

/** Bilingual Arabic <-> English fashion synonym groups for accurate storefront search */
export const BILINGUAL_FASHION_GROUPS: string[][] = [
  ["تيشيرت", "تيشرت", "تيشيرتات", "تيشرتات", "تي شيرت", "t-shirt", "tshirt", "t shirt", "tee", "tees", "shirt"],
  ["هودي", "هوديز", "سويت شيرت", "سويتشيرت", "hoodie", "hoodies", "sweatshirt"],
  ["بنطلون", "بناطيل", "كارجو", "جينز", "باجي", "pants", "cargo", "jeans", "trouser", "jogger", "baggy"],
  ["جاكيت", "جاكيتات", "جواكت", "jacket", "jackets", "bomber"],
  ["شورت", "شورتات", "short", "shorts"],
  ["اسود", "أسود", "بلاك", "black"],
  ["ابيض", "أبيض", "وايت", "white"],
  ["بيبي بلو", "ازرق", "أزرق", "سماوي", "كحلي", "baby blue", "blue", "navy"],
  ["رمادي", "رصاصي", "جراي", "gray", "grey"],
  ["بيج", "كريمي", "beige", "cream", "off white", "اوف وايت"],
  ["يقين", "ياكين", "ياقين", "yaqeen"],
  ["مصر", "ايجيبت", "ايجبت", "egypt"],
  ["لونو", "لونه", "luno"],
  ["بلوبيري", "توت", "blueberry"],
];

export function expandBilingualTerms(token: string): string[] {
  const norm = normalizeArabicText(token);
  if (!norm) return [];
  const stem = norm.replace(/(ات|يز|ين|ون)$/g, "");
  const expanded = new Set<string>([norm]);
  if (stem.length >= 2) expanded.add(stem);

  for (const group of BILINGUAL_FASHION_GROUPS) {
    const normGroup = group.map((g) => normalizeArabicText(g));
    if (normGroup.some((g) => g === norm || (stem.length >= 2 && g === stem))) {
      for (const g of normGroup) expanded.add(g);
    }
  }
  return Array.from(expanded);
}

/**
 * Egyptian Arabic + English Code-Switching Transcript Repair Engine.
 * Strictly idempotent & natural — repairs spoken sizes (2XL / تو اكس ال / دبل اكس),
 * brand names, colors, and clothing terms from both Google Speech and Whisper.
 */
export function repairMixedArabicEnglish(raw: string): string {
  if (!raw) return "";
  let s = raw.trim();

  // Convert Eastern Arabic numerals to Western digits
  const arDigits = "٠١٢٣٤٥٦٧٨٩";
  const faDigits = "۰۱۲۳۴۵۶۷۸۹";
  s = s
    .replace(/[٠-٩]/g, (d) => String(arDigits.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(faDigits.indexOf(d)));

  const replacements: Array<[RegExp, string]> = [
    // Brand & Product phonetic repairs (strictly idempotent)
    [/(?:الاونو|الأونو|لونه|لونو)\s*(?:ستور|سطور|ستورز)?/gi, "Luno Store"],
    [/(?:ياكين|ياقين|يا قين|ياقيين|ريتيكين|دفتكين|دفتي\s*كين)/gi, "يقين"],
    [/(?:ايجيبت|إيجيبت|ايجبت|إيجبت)/gi, "Egypt"],
    [/(?:بلوبيري|بلو بيري|بلوبري)/gi, "Blueberry"],

    // Clothing items phonetic repairs
    [/(?:تي\s*شيرتات|تيشيرتات|تيشرتات|تي\s*شرتات)/gi, "تيشيرتات"],
    [/(?:تي\s*شيرت|تيشرت|تي\s*شرت|تیشرت)/gi, "تيشيرت"],
    [/(?:هوديز|هوديس|هودز|هودى)/gi, "هودي"],
    [/(?:كارغو|كرجو)/gi, "كارجو"],
    [/(?:اوفر\s*سايز|أوفر\s*سايز|اوفر\s*سيز|اوفرسايز)/gi, "oversized"],

    // Colors phonetic repairs
    [/(?:بيبي\s*بلوا|ببي\s*بلو|بيبي\s*بلوما)/gi, "بيبي بلو"],
    [/(?:بلاك|بلك)(?=\s|$)/gi, "أسود"],
    [/(?:وايت|ويت)(?=\s|$)/gi, "أبيض"],
    [/(?:جراي|غراي|جري|غري)(?=\s|$)/gi, "رمادي"],

    // Spoken Sizes & Measurements (CRITICAL: handles ALL Egyptian ways of saying 2XL/3XL/XL!)
    [/(?:ميت\s*كيلو|متكيلو|مية\s*كيلو|مائة\s*كيلو)/gi, "100 كيلو"],
    [/(?:تمانين|ثمانين)\s*كيلو/gi, "80 كيلو"],
    [/(?:تسعين)\s*كيلو/gi, "90 كيلو"],
    [/(?:سبعين)\s*كيلو/gi, "70 كيلو"],
    [/(?:ستين)\s*كيلو/gi, "60 كيلو"],
    [/(?:ثري\s*اكس\s*ال|ثري\s*إكس\s*إل|ثري\s*اكس\s*لارج|تريبل\s*اكس|3\s*اكس\s*ال|3\s*إكس\s*إل|3\s*اكس\s*لارج|تلاتة\s*اكس|ثلاثة\s*اكس|\b3\s*xl\b|\bxxxl\b)/gi, "3XL"],
    [/(?:تو\s*اكس\s*ال|تو\s*إكس\s*إل|تو\s*اكس\s*لارج|تو\s*إكس\s*لارج|2\s*اكس\s*ال|2\s*إكس\s*إل|2\s*اكس\s*لارج|2\s*إكس\s*لارج|اتنين\s*اكس\s*لارج|اتنين\s*اكس|اثنين\s*اكس|إكس\s*إكس\s*لارج|اكس\s*اكس\s*لارج|دبل\s*إكس\s*لارج|دبل\s*اكس\s*لارج|دبل\s*اكس|دبل\s*إكس|اكسين\s*لارج|\b2\s*xl\b|\bxxl\b)/gi, "2XL"],
    [/(?:إكس\s*لارج|اكس\s*لارج|إكس\s*إل|اكس\s*ال|إكسل|اكسل|\bexcel\b|\bxl\b)/gi, "XL"],
    [/(?:ميديام|ميديم)(?=\s|$)/gi, "M"],
    [/(?:سمول|اسمول)(?=\s|$)/gi, "S"],
    [/(?:لارج)(?=\s|$)/gi, "L"],

    // Cart & Checkout phonetic repairs
    [/(?:شوبينج\s*باج|شوبنج\s*باج|الكارت|كارت|الباج)/gi, "السلة"],
    [/(?:تشيك\s*اوت|تشك\s*اوت|شيك\s*اوت|الشيك\s*اوت)/gi, "checkout"],
  ];

  for (const [pattern, target] of replacements) {
    s = s.replace(pattern, target);
  }

  return s.replace(/\s+/g, " ").trim();
}

/**
 * Smart sizing calculator for tops (XS-3XL) and bottoms/pants (28-42),
 * always matching the actual available/in-stock sizes of the target product.
 */
export function recommendSizeForProduct(
  profile: BodyProfile,
  product?: Pick<Product, "name" | "category" | "fit" | "variants"> | null
): string | null {
  const weight = profile.weightKg;
  const height = profile.heightCm;
  if (!weight && !height) return null;

  // Gather all sizes on the product (preferring in-stock sizes)
  const inStockSizes: string[] = [];
  const allSizes: string[] = [];
  if (product?.variants) {
    for (const v of product.variants) {
      for (const s of v.sizes || []) {
        const clean = String(s.size).trim().toUpperCase();
        if (!allSizes.includes(clean)) allSizes.push(clean);
        if (s.stock > 0 && !inStockSizes.includes(clean)) inStockSizes.push(clean);
      }
    }
  }
  const availableSizes = inStockSizes.length > 0 ? inStockSizes : allSizes;

  // Detect if product uses numeric waist sizes (pants/jeans/cargo)
  const numericSizes = availableSizes
    .map((s) => Number(s))
    .filter((n) => !Number.isNaN(n) && n >= 26 && n <= 48)
    .sort((a, b) => a - b);

  const combinedMeta = normalizeArabicText(`${product?.name || ""} ${product?.category || ""}`);
  const isPants =
    numericSizes.length >= 2 ||
    /بنطلون|بناطيل|كارجو|جينز|شورت|pants|cargo|jeans|trouser|jogger/.test(combinedMeta);

  const effectiveWeight = weight || (height ? Math.round((height - 100) * 0.95) : 75);
  const heightBonus = height && height >= 184 ? 4 : height && height <= 165 ? -3 : 0;
  const scoreWeight = effectiveWeight + heightBonus;

  if (isPants) {
    let targetWaist = 32;
    if (scoreWeight < 62) targetWaist = 28;
    else if (scoreWeight < 70) targetWaist = 30;
    else if (scoreWeight < 78) targetWaist = 32;
    else if (scoreWeight < 86) targetWaist = 34;
    else if (scoreWeight < 95) targetWaist = 36;
    else if (scoreWeight < 106) targetWaist = 38;
    else if (scoreWeight < 118) targetWaist = 40;
    else targetWaist = 42;

    if (numericSizes.length > 0) {
      // Pick closest available numeric size
      let best = numericSizes[0];
      let minDiff = Math.abs(best - targetWaist);
      for (const n of numericSizes) {
        const diff = Math.abs(n - targetWaist);
        if (diff < minDiff) {
          best = n;
          minDiff = diff;
        }
      }
      return String(best);
    }
    return String(targetWaist);
  }

  // Tops / Hoodies / T-Shirts letter sizing
  const isOversized = /oversiz|اوفرسايز|اوفر سايز|boxy|بوكسي/.test(
    normalizeArabicText(`${product?.fit || ""} ${product?.name || ""}`)
  );
  const adjusted = isOversized ? scoreWeight - 4 : scoreWeight;

  const letterScale = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
  let targetIdx = 2; // M
  if (adjusted < 56) targetIdx = 0; // XS
  else if (adjusted < 66) targetIdx = 1; // S
  else if (adjusted < 77) targetIdx = 2; // M
  else if (adjusted < 88) targetIdx = 3; // L
  else if (adjusted < 98) targetIdx = 4; // XL
  else if (adjusted < 112) targetIdx = 5; // XXL
  else targetIdx = 6; // 3XL

  if (availableSizes.length > 0) {
    // Normalize aliases like 2XL <-> XXL
    const normalizeSize = (s: string) => (s === "2XL" ? "XXL" : s === "XXXL" ? "3XL" : s);
    const desired = letterScale[targetIdx];
    const direct = availableSizes.find((s) => normalizeSize(s) === desired);
    if (direct) return direct;

    // Pick closest available size in scale
    const rankedAvailable = availableSizes
      .map((orig) => ({ orig, idx: letterScale.indexOf(normalizeSize(orig)) }))
      .filter((x) => x.idx !== -1);

    if (rankedAvailable.length > 0) {
      rankedAvailable.sort((a, b) => Math.abs(a.idx - targetIdx) - Math.abs(b.idx - targetIdx));
      return rankedAvailable[0].orig;
    }
    return availableSizes[0];
  }

  return letterScale[targetIdx];
}

