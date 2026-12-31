import { NextResponse } from "next/server";
import {
  getProducts,
  getCategories,
  getShippingRates,
  getSiteSettings,
} from "@/lib/firebase/firestore";
import {
  normalizeArabicText,
  repairMixedArabicEnglish,
  recommendSizeForProduct,
  type BodyProfile,
} from "@/features/voice-assistant/storefront-bus";
import type { Product } from "@/types/product";

export const dynamic = "force-dynamic";

const VAL_TOWN_LLM_ENDPOINT =
  process.env.NEXT_PUBLIC_CHATBOT_API_URL ||
  "https://luno--d775de94945311f1a7231607ee4eb77e.web.val.run/";

// ── Fast 60-second in-memory store cache ──
interface CachedStoreData {
  products: Product[];
  categories: Array<{ name: string }>;
  shippingSummary: string;
  vodafoneCashEnabled: boolean;
  instapayEnabled: boolean;
  expiresAt: number;
}
let storeCache: CachedStoreData | null = null;

async function getCachedStoreData(): Promise<CachedStoreData> {
  if (storeCache && Date.now() < storeCache.expiresAt) {
    return storeCache;
  }
  const [products, categories, shippingRates, siteSettings] = await Promise.all([
    getProducts().catch(() => [] as Product[]),
    getCategories().catch(() => []),
    getShippingRates().catch(() => []),
    getSiteSettings().catch(() => null),
  ]);
  const shippingSummary = shippingRates
    .filter((r) => r.active)
    .slice(0, 10)
    .map((r) => `${r.nameAr} ${r.price} جنيه`)
    .join("، ");
  storeCache = {
    products,
    categories,
    shippingSummary,
    vodafoneCashEnabled: siteSettings?.vodafoneCashEnabled !== false,
    instapayEnabled: siteSettings?.instapayEnabled !== false,
    expiresAt: Date.now() + 60_000,
  };
  return storeCache;
}

export type VoiceAction =
  | {
      type: "filter_products";
      query?: string;
      category?: string;
      maxPrice?: number;
      minPrice?: number;
      label?: string;
      clear?: boolean;
    }
  | {
      type: "open_product";
      productId: string;
      colorName?: string;
      size?: string;
    }
  | {
      type: "select_variant";
      productId?: string;
      colorName?: string;
      size?: string;
    }
  | {
      type: "save_body_profile";
      heightCm?: number;
      weightKg?: number;
    }
  | {
      type: "add_to_cart";
      productId: string;
      colorName?: string;
      size?: string;
      quantity?: number;
    }
  | { type: "open_cart" }
  | { type: "go_to_checkout" }
  | { type: "open_page"; path: string }
  | { type: "play_dance"; style?: "dance" | "backflip" | "party" }
  | { type: "pause_listening" };

export interface VoiceAgentResponse {
  reply: string;
  mood: "happy" | "excited" | "thinking" | "calm";
  actions: VoiceAction[];
  provider?: string;
  latencyMs?: number;
}

interface IncomingContext {
  currentPath?: string;
  activeProductId?: string | null;
  cartItems?: Array<{
    productId: string;
    name: string;
    price: number;
    quantity: number;
    size: string;
    color: string;
  }>;
  cartTotal?: number;
  bundleDiscount?: number;
  bundleEnabled?: boolean;
  bundleQty?: number;
  discountPerBundle?: number;
  bodyProfile?: BodyProfile;
  voiceGender?: "female" | "male";
}

function toWesternDigits(str: string): string {
  const ar = "٠١٢٣٤٥٦٧٨٩";
  const fa = "۰۱۲۳۴۵۶۷۸۹";
  return str
    .replace(/[٠-٩]/g, (d) => String(ar.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(fa.indexOf(d)));
}

function sanitizeReply(text: string): string {
  return (text || "")
    .replace(/\[PRODUCT_CARD:[^\]]+\]/g, "")
    .replace(/\[SUGGESTIONS:[^\]]+\]/g, "")
    .replace(/(?:https?:\/\/\S+|\/products\?id=[a-zA-Z0-9_-]+)/g, "")
    .replace(/[\u4e00-\u9fa5\uac00-\ud7af\u3040-\u30ff\u0e00-\u0e7f\u0400-\u04ff]/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/^\s*(?:لوني|Luni)\s*[:：\-]\s*/i, "")
    .replace(/[*_`#~•|]/g, " ")
    .replace(/ج\.م/g, "جنيه")
    .replace(/\s+/g, " ")
    .trim();
}

function getEffectivePrice(p: Product): number {
  return p.salePrice && p.salePrice < p.price ? p.salePrice : p.price;
}

function detectUserLanguage(text: string): "en" | "ar" | "mix" {
  const arChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (text.match(/[a-zA-Z]/g) || []).length;
  if (enChars >= 3 && arChars === 0) return "en";
  if (enChars >= 3 && arChars >= 3) return "mix";
  return "ar";
}

function extractBodyMeasurements(text: string): BodyProfile {
  const cleaned = toWesternDigits(normalizeArabicText(text));
  const result: BodyProfile = {};

  const hMatch =
    cleaned.match(/(?:طولي|طول|الطول|height)\s*(?:حوالي|تقريبا)?\s*(\d{3})/) ||
    cleaned.match(/(\d{3})\s*(?:سم|سنتي|سنتيمتر|cm)/);
  if (hMatch) {
    const val = Number(hMatch[1]);
    if (val >= 130 && val <= 220) result.heightCm = val;
  }

  const wMatch =
    cleaned.match(/(?:وزني|وزن|الوزن|weight)\s*(?:حوالي|تقريبا)?\s*(\d{2,3})/) ||
    cleaned.match(/(\d{2,3})\s*(?:كيلو|كجم|كيلوجرام|kg)/);
  if (wMatch) {
    const val = Number(wMatch[1]);
    if (val >= 35 && val <= 180) result.weightKg = val;
  }

  return result;
}

function extractMaxPrice(text: string): number | undefined {
  const cleaned = toWesternDigits(normalizeArabicText(text));
  const m =
    cleaned.match(/(?:اقل من|تحت|بحد اقصي|ارخص من|under|below|max)\s*(\d{2,5})/) ||
    cleaned.match(/في حدود\s*(\d{2,5})/);
  if (m) return Number(m[1]);
  if (/اقل من الف|تحت الف|تحت الالف/.test(cleaned)) return 1000;
  return undefined;
}

function findBestProductMatch(
  query: string,
  products: Product[]
): { product: Product; score: number; matchedColor?: string } | null {
  const repairedQuery = repairMixedArabicEnglish(query);
  const qNorm = normalizeArabicText(repairedQuery);
  if (!qNorm || products.length === 0) return null;

  if (/اول منتج|المنتج الاول|اول واحد|اول قطعه|اول تيشيرت/.test(qNorm)) {
    return { product: products[0], score: 10 };
  }
  if (/تاني منتج|المنتج التاني|تاني واحد|تاني تيشيرت/.test(qNorm) && products[1]) {
    return { product: products[1], score: 10 };
  }
  if (/تالت منتج|المنتج التالت|تالت واحد|تالت تيشيرت/.test(qNorm) && products[2]) {
    return { product: products[2], score: 10 };
  }

  const stopWords = new Set([
    "وريني", "عايز", "عايزة", "اشوف", "افتح", "ممكن", "توريهوني", "توريني", "ده", "دي", "كده",
    "لو", "سمحت", "من", "فضلك", "عندكم", "عندك", "في", "اللي", "على", "عن", "ضيفه", "ضيفهولي",
    "للسله", "السله", "حلو", "المنتج", "منتج", "المنتجات", "قطعه", "القطعه", "بكام", "سعر", "سعره",
    "خامه", "خامته", "ايه", "اي", "قولي", "موجود", "متاح", "تيشيرت", "تيشيرتات", "shirt", "t",
    "show", "me", "the", "open", "please", "want", "see", "this", "how", "much", "price",
  ]);

  const tokens = qNorm.split(" ").filter((t) => t.length >= 2 && !stopWords.has(t));
  if (tokens.length === 0) return null;

  // Bilingual Product Name & Color Alias Map (Arabic <-> English!)
  const bilingualAliases: Record<string, string[]> = {
    yaqeen: ["yaqeen", "يقين", "ياكين", "ياقين"],
    egypt: ["egypt", "مصر", "ايجيبت", "ايجبت"],
    luno: ["luno", "لونو", "لونه"],
    blueberry: ["blueberry", "بلوبيري", "بلو بيري", "توت"],
    black: ["black", "اسود", "أسود", "بلاك"],
    white: ["white", "ابيض", "أبيض", "وايت"],
    blue: ["blue", "baby blue", "ازرق", "أزرق", "بيبي بلو", "كحلي"],
    gray: ["gray", "grey", "رمادي", "رصاصي", "جراي"],
    beige: ["beige", "بيج", "كريمي"],
    green: ["green", "اخضر", "أخضر", "زيتي"],
    brown: ["brown", "بني"],
    red: ["red", "احمر", "أحمر", "نبيتي"],
  };

  let best: { product: Product; score: number; matchedColor?: string } | null = null;

  for (const p of products) {
    let score = 0;
    let matchedColor: string | undefined;
    const nameNorm = normalizeArabicText(p.name);
    const catNorm = normalizeArabicText(p.category || "");
    const descNorm = normalizeArabicText(`${p.description || ""} ${p.subtitle || ""} ${p.material || ""}`);
    const colorsNorm = (p.variants || []).map((v) => ({
      orig: v.colorName,
      norm: normalizeArabicText(v.colorName),
    }));

    for (const tok of tokens) {
      const stem = tok.replace(/(ات|يز|ين|ون)$/g, "");
      if (nameNorm.includes(tok)) score += 7;
      else if (stem.length >= 3 && nameNorm.includes(stem)) score += 4;

      if (catNorm.includes(tok) || (stem.length >= 3 && catNorm.includes(stem))) score += 2;
      if (descNorm.includes(tok)) score += 1;

      // Bilingual product name & color matching
      for (const [, aliases] of Object.entries(bilingualAliases)) {
        const normAliases = aliases.map((a) => normalizeArabicText(a));
        if (normAliases.includes(tok)) {
          if (normAliases.some((a) => nameNorm.includes(a))) {
            score += 7;
          }
          for (const c of colorsNorm) {
            if (normAliases.some((a) => c.norm.includes(a))) {
              score += 5;
              matchedColor = c.orig;
            }
          }
        }
      }

      for (const c of colorsNorm) {
        if (c.norm && (c.norm.includes(tok) || tok.includes(c.norm))) {
          score += 5;
          matchedColor = c.orig;
        }
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { product: p, score, matchedColor };
    }
  }

  return best;
}

/**
 * Deterministic Fast Action Engine — instantly handles clear store commands
 * (quiet, sizing, add-to-cart, cart, checkout, open product, category filter) in < 5ms!
 * Returns null for open-ended / conversational / catalog questions so the LIVE LLM answers them naturally!
 */
function tryDeterministicStoreAction(
  userText: string,
  products: Product[],
  ctx: IncomingContext,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): VoiceAgentResponse | null {
  const isEn = lang === "en";
  const q = normalizeArabicText(toWesternDigits(userText));
  const activeProduct = ctx.activeProductId
    ? products.find((p) => p.id === ctx.activeProductId) || null
    : null;
  const profile: BodyProfile = { ...(ctx.bodyProfile || {}) };
  const actions: VoiceAction[] = [];

  // 1. Quiet / Stop
  if (/اسكت|اسكتي|بس كفايه|كفايه|اخرس|وقف|وقفي|اقفل|اقفلي|صمت|stop|mute|quiet|shut up/.test(q)) {
    return {
      reply: isEn
        ? "Got it! I'm right here whenever you need me."
        : isFemale
          ? "تمام، أنا موجودة في أي وقت تحتاجني."
          : "تمام، أنا موجود في أي وقت تحتاجني.",
      mood: "calm",
      actions: [{ type: "pause_listening" }],
      provider: "Luno Action Engine",
    };
  }

  // 1B. Playful Dance / Flip / Play Commands!
  if (/ارقص|ارقصي|رقص|العب|العبي|اتشقلب|شقلب|نط|حفله|dance|party|flip|play/.test(q)) {
    const isFlip = /اتشقلب|شقلب|flip/.test(q);
    return {
      reply: isEn
        ? isFlip
          ? "Watch this backflip! How's that for a Luno Store move?"
          : "Let's get this dance party started at Luno Store!"
        : isFlip
          ? "أحلى شقلبة لعيونك! شفت الحركة دي في Luno Store؟"
          : "يلا بينا حفلة رقص في Luno Store! إيه رأيك في حركات لوني؟",
      mood: "excited",
      actions: [{ type: "play_dance", style: isFlip ? "backflip" : "dance" }],
      provider: "Luno Action Engine",
    };
  }

  // 2. Body Measurements -> Save Profile & Recommend Size
  const extractedBody = extractBodyMeasurements(userText);
  if (extractedBody.heightCm || extractedBody.weightKg) {
    const merged: BodyProfile = {
      heightCm: extractedBody.heightCm ?? profile.heightCm,
      weightKg: extractedBody.weightKg ?? profile.weightKg,
    };
    actions.push({
      type: "save_body_profile",
      heightCm: merged.heightCm,
      weightKg: merged.weightKg,
    });

    const targetProduct = activeProduct || products[0] || null;
    const recSize = recommendSizeForProduct(merged, targetProduct);

    if (recSize && targetProduct) {
      actions.push({
        type: "select_variant",
        productId: targetProduct.id,
        size: recSize,
      });
    }

    if (isEn) {
      return {
        reply: recSize
          ? `At ${merged.weightKg ? `${merged.weightKg} kg` : `${merged.heightCm} cm`}, your best fit is ${recSize}. Want me to add it to your cart?`
          : "Got your measurements saved! Tell me which piece you like and I'll pick your exact size.",
        mood: "happy",
        actions,
        provider: "Luno Action Engine",
      };
    }

    const weightStr = merged.weightKg ? `بوزنك ${merged.weightKg} كيلو` : `بطولك ${merged.heightCm} سنتي`;
    return {
      reply: recSize
        ? `${weightStr} مقاسك ${recSize}، تحب أضيفه للسلة؟`
        : `حفظت مقاساتك! قولي أي قطعة تعجبك وأختارلك مقاسها فوراً.`,
      mood: "happy",
      actions,
      provider: "Luno Action Engine",
    };
  }

  // 3. Checkout
  if (/كمل الطلب|اكمل الطلب|شيك اوت|الشيك اوت|ادفع|الدفع|اطلب الان|اتمام الطلب|checkout|pay now/.test(q)) {
    if (!ctx.cartItems || ctx.cartItems.length === 0) {
      return {
        reply: isEn
          ? "Your cart is empty right now! Tell me which piece you'd like to check out first."
          : "السلة فاضية دلوقتي! قولي أي تيشيرت عاجبك نضيفه الأول.",
        mood: "calm",
        actions: [],
        provider: "Luno Action Engine",
      };
    }
    return {
      reply: isEn
        ? "Taking you straight to checkout now!"
        : "حاضر! هوديك لصفحة إتمام الطلب حالاً.",
      mood: "excited",
      actions: [{ type: "go_to_checkout" }],
      provider: "Luno Action Engine",
    };
  }

  // 4. Add to Cart
  if (/ضيف|ضيفي|اضف|حطه|حطي|ضيفهولي|ضيفولي|ضفيهولي|اشتريه|عايزه في السله|add to cart|add it|buy it/.test(q)) {
    const matched = findBestProductMatch(userText, products);
    const target = activeProduct || matched?.product || products[0];
    if (!target) return null;

    const sizeMatch = q.toUpperCase().match(/\b(3XL|2XL|XXL|XL|XS|S|M|L|28|30|32|34|36|38|40|42)\b/);
    const chosenSize =
      sizeMatch?.[1] ||
      recommendSizeForProduct(profile, target) ||
      target.variants?.[0]?.sizes?.find((s) => s.stock > 0)?.size ||
      target.variants?.[0]?.sizes?.[0]?.size ||
      "L";
    const chosenColor = matched?.matchedColor || target.variants?.[0]?.colorName;

    actions.push({
      type: "add_to_cart",
      productId: target.id,
      size: chosenSize,
      colorName: chosenColor,
      quantity: 1,
    });

    const newCount = (ctx.cartItems?.reduce((s, i) => s + i.quantity, 0) || 0) + 1;
    const upsellAr =
      ctx.bundleEnabled && ctx.bundleQty && ctx.discountPerBundle && newCount === ctx.bundleQty - 1
        ? ` لو ضفت قطعة كمان تاخد خصم ${ctx.discountPerBundle} جنيه!`
        : "";
    const upsellEn =
      ctx.bundleEnabled && ctx.bundleQty && ctx.discountPerBundle && newCount === ctx.bundleQty - 1
        ? ` Add one more piece to unlock ${ctx.discountPerBundle} EGP off!`
        : "";

    return {
      reply: isEn
        ? `Added ${target.name} in size ${chosenSize} to your cart!${upsellEn} Want to see anything else?`
        : `ضفت ${target.name} مقاس ${chosenSize} للسلة!${upsellAr} تحب تشوف حاجة تانية؟`,
      mood: "excited",
      actions,
      provider: "Luno Action Engine",
    };
  }

  // 5. Open / Read Cart
  if (/السله|سله|الكارت|المشتريات|فيها ايه|عربيه|cart|bag/.test(q)) {
    const items = ctx.cartItems || [];
    if (items.length === 0) {
      return {
        reply: isEn
          ? "Your cart is currently empty. Want to see our latest Luno Store drops?"
          : "السلة فاضية دلوقتي، تحب أوريك أحدث تشكيلة في Luno Store؟",
        mood: "calm",
        actions: [{ type: "open_cart" }],
        provider: "Luno Action Engine",
      };
    }
    const names = items.map((i) => i.name).join(isEn ? ", and " : "، و");
    const totalAfter = Math.max(0, (ctx.cartTotal || 0) - (ctx.bundleDiscount || 0));
    const discountNote =
      ctx.bundleDiscount && ctx.bundleDiscount > 0
        ? isEn
          ? ` after your ${ctx.bundleDiscount} EGP bundle discount`
          : ` بعد خصم ${ctx.bundleDiscount} جنيه`
        : "";
    return {
      reply: isEn
        ? `Your cart has ${names}, totaling ${totalAfter} EGP${discountNote}. Ready to checkout?`
        : `السلة فيها ${names}، الإجمالي ${totalAfter} جنيه${discountNote}. نكمل الطلب؟`,
      mood: "happy",
      actions: [{ type: "open_cart" }],
      provider: "Luno Action Engine",
    };
  }

  // 6. Reviews / All products
  if (/تقييم|اراء|العملاء|ريفيو|reviews/.test(q)) {
    return {
      reply: isEn ? "Opening our Luno Store customer reviews now!" : "حاضر، دي آراء عملاء Luno Store!",
      mood: "happy",
      actions: [{ type: "open_page", path: "/reviews" }],
      provider: "Luno Action Engine",
    };
  }

  if (/كل المنتجات|اعرض الكل|رجع كل|جميع المنتجات|الغاء الفلتر|all products|show everything|show all/.test(q)) {
    return {
      reply: isEn ? "Here is the full Luno Store collection!" : "دي كل تشكيلة Luno Store!",
      mood: "happy",
      actions: [{ type: "filter_products", clear: true }],
      provider: "Luno Action Engine",
    };
  }

  // 7. Specific Product Open (also answers price & material cleanly!)
  const maxPrice = extractMaxPrice(userText);
  const matchedProduct = findBestProductMatch(userText, products);
  if (matchedProduct && matchedProduct.score >= 5 && !maxPrice) {
    const p = matchedProduct.product;
    const price = getEffectivePrice(p);
    const recSize = recommendSizeForProduct(profile, p);
    const asksMaterial = /خامه|خامته|قماش|قطن|material|fabric|cotton/.test(q);
    actions.push({
      type: "open_product",
      productId: p.id,
      colorName: matchedProduct.matchedColor,
      size: recSize || undefined,
    });

    if (isEn) {
      const matNote = asksMaterial ? ` Made from ${p.material || "100% premium cotton"}.` : "";
      const sizeHint = recSize
        ? ` Your fit is ${recSize}. Want me to add it to your cart?`
        : " Tell me your height and weight if you want your exact size!";
      return {
        reply: `Here's the ${p.name} for ${price} EGP.${matNote}${sizeHint}`,
        mood: "happy",
        actions,
        provider: "Luno Action Engine",
      };
    }

    const matNoteAr = asksMaterial ? ` خامته ${p.material || "قطن فاخر 100%"}.` : "";
    const sizeHint = recSize
      ? ` مقاسك فيه ${recSize}، تحب أضيفه للسلة؟`
      : " قولي طولك ووزنك أختارلك مقاسك!";
    return {
      reply: `ده ${p.name} بـ ${price} جنيه.${matNoteAr}${sizeHint}`,
      mood: "happy",
      actions,
      provider: "Luno Action Engine",
    };
  }

  // 8. Category / Price Filter
  const categoryKeywords: Array<{ regex: RegExp; query: string; label: string; labelEn: string }> = [
    { regex: /هودي|هوديز|سويت شيرت|hoodie/, query: "هودي", label: "قسم الهوديز", labelEn: "Hoodies" },
    { regex: /تيشيرت|تيشيرتات|تي شيرت|tshirt|t shirt|tee/, query: "تيشيرت", label: "قسم التيشيرتات", labelEn: "T-Shirts" },
    { regex: /بنطلون|بناطيل|كارجو|جينز|pants|cargo|jeans/, query: "بنطلون", label: "قسم البناطيل", labelEn: "Pants" },
    { regex: /جاكيت|جاكيتات|jacket/, query: "جاكيت", label: "قسم الجواكت", labelEn: "Jackets" },
    { regex: /شورت|شورتات|short/, query: "شورت", label: "قسم الشورتات", labelEn: "Shorts" },
  ];
  const matchedCat = categoryKeywords.find((c) => c.regex.test(q));
  if (matchedCat || maxPrice) {
    actions.push({
      type: "filter_products",
      query: matchedCat?.query,
      maxPrice,
      label: matchedCat
        ? maxPrice
          ? `${matchedCat.label} أقل من ${maxPrice} ج.م`
          : matchedCat.label
        : `منتجات أقل من ${maxPrice} ج.م`,
    });
    return {
      reply: isEn
        ? matchedCat
          ? `Here are our ${matchedCat.labelEn}${maxPrice ? ` under ${maxPrice} EGP` : ""}. Which one catches your eye?`
          : `Here are our pieces under ${maxPrice} EGP. Tell me which one to open!`
        : matchedCat
          ? `دي ${matchedCat.label} اللي عندنا${maxPrice ? ` تحت ${maxPrice} جنيه` : ""}، أي واحد يعجبك قولي!`
          : `دي المنتجات تحت ${maxPrice} جنيه، قولي إيه اللي عجبك!`,
      mood: "happy",
      actions,
      provider: "Luno Action Engine",
    };
  }

  return null;
}

/**
 * Smart conversational fallback when no LLM is reachable — NEVER repeats the generic welcome!
 */
function runSmartCatalogFallback(
  userText: string,
  products: Product[],
  ctx: IncomingContext,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): VoiceAgentResponse {
  const isEn = lang === "en";
  const q = normalizeArabicText(toWesternDigits(userText));

  // Greetings / small talk
  if (/ازيك|عامل ايه|عامله ايه|اخبارك|اهلا|سلام|هاي|الو|مرحبا|صباح|مساء|اسمك|انت مين|انتي مين|لوني|hello|hi|hey|who are you/.test(q)) {
    const names = products.slice(0, 3).map((p) => p.name).join(isEn ? ", " : " و");
    return {
      reply: isEn
        ? `Hey! I'm Luni, your Luno Store stylist. We have ${names || "fresh streetwear drops"} right now — which one should I open for you?`
        : isFemale
          ? `أهلاً بيك! أنا لوني، صاحبتك في Luno Store. عندنا دلوقتي ${names || "تشكيلة تحفة"}، تحب أفتحلك أنهي واحد؟`
          : `أهلاً بيك! أنا لوني، صاحبك في Luno Store. عندنا دلوقتي ${names || "تشكيلة تحفة"}، تحب أفتحلك أنهي واحد؟`,
      mood: "happy",
      actions: [],
      provider: "Luno Smart Fallback",
    };
  }

  // Asking what products / prices / offers exist
  if (/منتجات|عندكم ايه|عندك ايه|تشكيله|لبس|بكام|الاسعار|اسعار|سعر|خصم|عروض|products|what do you have|collection|prices|offers/.test(q)) {
    const summary = products
      .slice(0, 3)
      .map((p) => (isEn ? `${p.name} for ${getEffectivePrice(p)} EGP` : `${p.name} بـ ${getEffectivePrice(p)} جنيه`))
      .join(isEn ? ", " : "، و");
    const offer =
      ctx.bundleEnabled && ctx.bundleQty && ctx.discountPerBundle
        ? isEn
          ? ` Plus ${ctx.discountPerBundle} EGP off every ${ctx.bundleQty} pieces!`
          : ` وعندنا خصم ${ctx.discountPerBundle} جنيه على كل ${ctx.bundleQty} قطع!`
        : "";
    return {
      reply: summary
        ? isEn
          ? `We have ${summary}.${offer} Which one would you like to see?`
          : `عندنا ${summary}.${offer} تحب أفتحلك أنهي واحد؟`
        : isEn
          ? "We have premium cotton streetwear drops ready to explore!"
          : "عندنا تشكيلة ملابس وستريت وير خامات قطن فاخرة، تحب تشوفهم؟",
      mood: "happy",
      actions: [{ type: "filter_products", clear: true }],
      provider: "Luno Smart Fallback",
    };
  }

  // Shipping / payment
  if (/الشحن|التوصيل|مصاريف|محافظ|دفع|فودافون|انستاباي|كاش|shipping|delivery|payment/.test(q)) {
    return {
      reply: isEn
        ? "We deliver across all of Egypt in 2 to 5 days starting at 55 EGP, with Cash on Delivery, Vodafone Cash, and InstaPay."
        : "الشحن لكل محافظات مصر من 55 جنيه خلال يومين لخمس أيام، ومتاح الدفع عند الاستلام وفودافون كاش وإنستاباي.",
      mood: "happy",
      actions: [],
      provider: "Luno Smart Fallback",
    };
  }

  const topProd = products[0];
  return {
    reply: topProd
      ? isEn
        ? `Got it! Want to check out the ${topProd.name} for ${getEffectivePrice(topProd)} EGP, or tell me your height and weight for a size match?`
        : `سمعتك! تحب أوريك ${topProd.name} بـ ${getEffectivePrice(topProd)} جنيه، ولا تقولي طولك ووزنك أختارلك المقاس المناسب؟`
      : isEn
        ? "Tell me which piece you're looking for or your height and weight and I'll help right away!"
        : "سمعتك! قولي اسم القطعة اللي بتدور عليها أو طولك ووزنك وأنا أساعدك فوراً.",
    mood: "happy",
    actions: [],
    provider: "Luno Smart Fallback",
  };
}

/**
 * Tier 3: Call existing LIVE Val Town LLM (which already has live Gemini + Groq keys!)
 */
async function callValTownLlm(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  products: Product[],
  ctx: IncomingContext,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): Promise<VoiceAgentResponse | null> {
  try {
    const voiceStyleHint =
      lang === "en"
        ? `IMPORTANT VOICE INSTRUCTION: Your name is Luni, the playful Luno Store stylist. Reply in natural, friendly English ONLY (1-2 very short sentences, under 22 words, no emojis or links). Answer the customer's question directly.`
        : `تعليمات مهمة للرد الصوتي فقط: اسمك "لوني" مساعد متجر Luno Store. رد بسلاسة في جملة أو جملتين قصيرتين (أقل من 20 كلمة) باللهجة المصرية القاهرية العامية الطبيعية الودودة (${isFemale ? "بصيغة بنت مصرية دمها خفيف" : "بصيغة شاب مصري دمه خفيف"})، بدون إيموجي أو روابط. أجب مباشرة على سؤال العميل الأخير.`;

    const augmentedMessages = [
      ...messages.slice(-5).map((m) => ({ role: m.role, content: m.content })),
    ];
    if (augmentedMessages.length > 0) {
      const lastIdx = augmentedMessages.length - 1;
      augmentedMessages[lastIdx] = {
        ...augmentedMessages[lastIdx],
        content: `${augmentedMessages[lastIdx].content}\n(${voiceStyleHint})`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);

    try {
      const res = await fetch(VAL_TOWN_LLM_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: augmentedMessages }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const data = (await res.json()) as { reply?: string; text?: string; provider?: string };
      const rawReply = data.reply || data.text || "";
      if (!rawReply) return null;

      // Extract any [PRODUCT_CARD:id=XYZ] recommended by Val Town to auto-open if singular!
      const actions: VoiceAction[] = [];
      const cardMatches = [...rawReply.matchAll(/\[PRODUCT_CARD:id=([a-zA-Z0-9_-]+)(?::color=([^:\]]+))?(?::size=([^:\]]+))?\]/g)];
      if (cardMatches.length === 1) {
        const [, prodId, colorName, size] = cardMatches[0];
        if (products.some((p) => p.id === prodId)) {
          actions.push({
            type: "open_product",
            productId: prodId,
            colorName: colorName || undefined,
            size: size || recommendSizeForProduct(ctx.bodyProfile || {}, products.find((p) => p.id === prodId)) || undefined,
          });
        }
      }

      const clean = sanitizeReply(rawReply);
      if (!clean) return null;

      // Keep spoken reply snappy (max ~240 chars)
      const concise = clean.length > 240 ? clean.slice(0, 235).replace(/\s+\S*$/, "") + "." : clean;

      return {
        reply: concise,
        mood: "happy",
        actions,
        provider: `ValTown ${data.provider || "AI"}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn("Val Town voice fallback failed:", err);
    return null;
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as {
      messages?: Array<{ role: "user" | "assistant"; content: string }>;
      context?: IncomingContext;
    };

    const messages = Array.isArray(body.messages) ? body.messages : [];
    const ctx: IncomingContext = body.context || {};
    const rawLastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const userLang = detectUserLanguage(rawLastUserMessage);
    const lastUserMessage = repairMixedArabicEnglish(rawLastUserMessage);
    const isFemale = ctx.voiceGender !== "male";

    const {
      products,
      categories,
      shippingSummary,
      vodafoneCashEnabled,
      instapayEnabled,
    } = await getCachedStoreData();

    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY || process.env.GROK_API_KEY;

    // ── Fast Path 0: ALWAYS execute concrete store actions immediately (< 10ms) ──
    // Guarantees sizing, cart reading/adding, checkout, product opening, category filter, and dance ALWAYS trigger real UI actions!
    const quickAction = tryDeterministicStoreAction(lastUserMessage, products, ctx, isFemale, userLang);
    if (quickAction) {
      return NextResponse.json({ ...quickAction, latencyMs: Date.now() - startedAt });
    }

    // Build compact structured catalog for direct LLM tool calling
    const catalogJson = products.slice(0, 30).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      price: getEffectivePrice(p),
      regularPrice: p.price,
      material: p.material || "قطن فاخر",
      fit: p.fit || "Oversized",
      colors: (p.variants || []).map((v) => ({
        name: v.colorName,
        sizes: (v.sizes || []).filter((s) => s.stock > 0).map((s) => s.size),
      })),
    }));

    const activeProduct = ctx.activeProductId
      ? products.find((p) => p.id === ctx.activeProductId) || null
      : null;

    const systemPrompt = `اسمك "لوني" (Luni)، المساعد الصوتي الذكي وخفيف الدم لمتجر الملابس المصري "Luno Store" (${isFemale ? "بنت مصرية ودودة" : "شاب مصري ودود"}).
ردك الصوتي لازم يكون سلس وطبيعي وقصير بالعامية المصرية القاهرية (جملة أو جملتين بحد أقصى 22 كلمة، بدون إيموجي أو روابط).
أرجع JSON فقط:
{"reply":"...","mood":"happy"|"excited"|"thinking"|"calm","actions":[...]}
الأوامر المتاحة في actions:
- {"type":"filter_products","query":"...","maxPrice":1000,"label":"...","clear":false}
- {"type":"open_product","productId":"EXACT_ID","colorName":"...","size":"..."}
- {"type":"select_variant","productId":"EXACT_ID","colorName":"...","size":"..."}
- {"type":"save_body_profile","heightCm":180,"weightKg":100}
- {"type":"add_to_cart","productId":"EXACT_ID","colorName":"...","size":"...","quantity":1}
- {"type":"open_cart"} | {"type":"go_to_checkout"} | {"type":"open_page","path":"/reviews"} | {"type":"pause_listening"}

الحالة الحية:
- الصفحة: ${ctx.currentPath || "/"} | المنتج المفتوح: ${activeProduct ? `${activeProduct.name} (${activeProduct.id})` : "لا يوجد"}
- مقاس العميل المحفوظ: ${JSON.stringify(ctx.bodyProfile || {})}
- السلة: ${JSON.stringify(ctx.cartItems || [])} | الإجمالي: ${ctx.cartTotal || 0} | خصم الحزم: ${ctx.bundleDiscount || 0}
- الأقسام: ${categories.map((c) => c.name).join("، ") || "عام"}
- الشحن: ${shippingSummary || "يبدأ من 55 جنيه"}
- الدفع: الدفع عند الاستلام${vodafoneCashEnabled ? "، فودافون كاش" : ""}${instapayEnabled ? "، انستاباي" : ""}
- المنتجات: ${JSON.stringify(catalogJson)}`;

    const trimmedHistory = messages.slice(-8);

    const parseJsonResponse = (raw: string, provider: string): VoiceAgentResponse | null => {
      try {
        const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start === -1 || end === -1) return null;
        const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<VoiceAgentResponse>;
        if (!parsed.reply) return null;
        return {
          reply: sanitizeReply(parsed.reply),
          mood: parsed.mood || "happy",
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
          provider,
          latencyMs: Date.now() - startedAt,
        };
      } catch {
        return null;
      }
    };

    // ── Tier 1: Direct Gemini Flash API ──
    if (geminiKey) {
      for (const model of ["gemini-3.8-flash", "gemini-3-flash-preview", "gemini-2.5-flash", "gemini-2.0-flash"]) {
        try {
          const geminiContents = trimmedHistory.map((m) => ({
            role: m.role === "user" ? "user" : "model",
            parts: [{ text: m.content }],
          }));
          if (geminiContents.length === 0) continue;

          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: geminiContents,
                generationConfig: {
                  temperature: 0.25,
                  maxOutputTokens: 450,
                  responseMimeType: "application/json",
                },
              }),
            }
          );

          if (res.ok) {
            const data = await res.json();
            const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (rawText) {
              const parsed = parseJsonResponse(rawText, `Gemini (${model})`);
              if (parsed) return NextResponse.json(parsed);
            }
          }
        } catch (e) {
          console.error(`VoiceAgent Gemini [${model}] failed:`, e);
        }
      }
    }

    // ── Tier 2: Direct Groq Llama 3.3 70B API ──
    if (groqKey) {
      for (const model of ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]) {
        try {
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "system", content: systemPrompt }, ...trimmedHistory],
              temperature: 0.25,
              max_tokens: 450,
              response_format: { type: "json_object" },
            }),
          });

          if (res.ok) {
            const data = await res.json();
            const rawText = data.choices?.[0]?.message?.content;
            if (rawText) {
              const parsed = parseJsonResponse(rawText, `Groq (${model})`);
              if (parsed) return NextResponse.json(parsed);
            }
          }
        } catch (e) {
          console.error(`VoiceAgent Groq [${model}] failed:`, e);
        }
      }
    }

    // ── Tier 3: Live Val Town AI (Already has live Gemini + Groq keys!) ──
    const valTownResult = await callValTownLlm(trimmedHistory, products, ctx, isFemale, userLang);
    if (valTownResult) {
      return NextResponse.json({ ...valTownResult, latencyMs: Date.now() - startedAt });
    }

    // ── Tier 4: Smart Catalog-Aware Fallback (NEVER repeats welcome!) ──
    const smartFallback = runSmartCatalogFallback(lastUserMessage, products, ctx, isFemale, userLang);
    return NextResponse.json({ ...smartFallback, latencyMs: Date.now() - startedAt });
  } catch (err) {
    console.error("Voice agent API error:", err);
    return NextResponse.json(
      {
        reply: "حصلت مشكلة بسيطة في الاتصال، ممكن تعيد كلامك؟",
        mood: "calm",
        actions: [],
        provider: "Error",
        latencyMs: Date.now() - startedAt,
      } satisfies VoiceAgentResponse,
      { status: 200 }
    );
  }
}
