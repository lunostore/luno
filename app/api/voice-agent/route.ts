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
  normalizeSizeCode,
  productHasSizeInStock,
  expandBilingualTerms,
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
      size?: string;
      color?: string;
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
  visibleProductIds?: string[];
  activeFilterLabel?: string | null;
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

interface ConversationMemory {
  lastDiscussedProduct: Product | null;
  lastListedProducts: Product[];
  lastRequestedSize?: string;
  lastRequestedColor?: string;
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
    .replace(/\[\[CMD:[^\]]+\]\]/g, "")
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

function getInStockSizes(p: Product): string[] {
  const set = new Set<string>();
  for (const v of p.variants || []) {
    for (const s of v.sizes || []) {
      if ((s.stock ?? 0) > 0) set.add(s.size.trim().toUpperCase());
    }
  }
  return Array.from(set);
}

function detectUserLanguage(text: string): "en" | "ar" | "mix" {
  const arChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (text.match(/[a-zA-Z]/g) || []).length;
  if (enChars >= 4 && arChars === 0) return "en";
  if (enChars >= 3 && arChars >= 3) return "mix";
  return "ar";
}

function extractRequestedSize(text: string): string | undefined {
  const repaired = toWesternDigits(repairMixedArabicEnglish(text));
  const upper = repaired.toUpperCase();
  const match = upper.match(/(?:^|[\s،,.\-\/])(4XL|3XL|XXXL|2XL|XXL|XL|XS|S|M|L|28|30|32|34|36|38|40|42)(?:$|[\s،,.\-\/؟!])/);
  if (match) return normalizeSizeCode(match[1]);

  const norm = normalizeArabicText(repaired);
  if (/3\s*اكس|ثري\s*اكس|تلاته\s*اكس|تريبل\s*اكس/.test(norm)) return "3XL";
  if (/2\s*اكس|تو\s*اكس|اتنين\s*اكس|دبل\s*اكس|اكس\s*اكس|اكسين/.test(norm)) return "XXL";
  if (/اكس\s*لارج|اكس\s*ال|اكسل/.test(norm)) return "XL";
  if (/\bلارج\b/.test(norm)) return "L";
  if (/\bميديم\b|\bميديام\b/.test(norm)) return "M";
  if (/\bسمول\b|\bاسمول\b/.test(norm)) return "S";
  return undefined;
}

function extractRequestedColor(text: string): string | undefined {
  const norm = normalizeArabicText(repairMixedArabicEnglish(text));
  const colors: Array<{ regex: RegExp; canonical: string }> = [
    { regex: /بيبي\s*بلو|baby\s*blue|سماوي/, canonical: "Baby Blue" },
    { regex: /اسود|بلاك|\bblack\b/, canonical: "Black" },
    { regex: /ابيض|وايت|\bwhite\b/, canonical: "White" },
    { regex: /ازرق|كحلي|\bblue\b|\bnavy\b/, canonical: "Blue" },
    { regex: /رمادي|رصاصي|جراي|\bgray\b|\bgrey\b/, canonical: "Gray" },
    { regex: /بيج|كريمي|\bbeige\b|\bcream\b/, canonical: "Beige" },
    { regex: /اخضر|زيتي|\bgreen\b/, canonical: "Green" },
    { regex: /احمر|نبيتي|\bred\b/, canonical: "Red" },
  ];
  return colors.find((c) => c.regex.test(norm))?.canonical;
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
  products: Product[],
  listedProducts?: Product[]
): { product: Product; score: number; matchedColor?: string } | null {
  const repairedQuery = repairMixedArabicEnglish(query);
  const qNorm = normalizeArabicText(repairedQuery);
  if (!qNorm || products.length === 0) return null;

  const pool = listedProducts && listedProducts.length > 0 ? listedProducts : products;

  if (/اول منتج|المنتج الاول|اول واحد|اول قطعه|اول تيشيرت|الاول|first one|first shirt/.test(qNorm)) {
    return { product: pool[0], score: 12 };
  }
  if (/تاني منتج|المنتج التاني|تاني واحد|تاني تيشيرت|التاني|الثاني|second one|second shirt/.test(qNorm) && pool[1]) {
    return { product: pool[1], score: 12 };
  }
  if (/تالت منتج|المنتج التالت|تالت واحد|تالت تيشيرت|التالت|الثالث|third one|third shirt/.test(qNorm) && pool[2]) {
    return { product: pool[2], score: 12 };
  }

  const stopWords = new Set([
    "وريني", "عايز", "عايزة", "عاوز", "محتاج", "محتاجه", "اشوف", "افتح", "افتحلي", "روح", "روحي",
    "وديني", "خش", "اضغط", "دوس", "ممكن", "توريهوني", "توريني", "ده", "دي", "كده", "لو", "سمحت",
    "من", "فضلك", "عندكم", "عندك", "في", "اللي", "علي", "على", "عن", "ضيفه", "ضيفهولي", "ضفيهولي",
    "للسله", "السله", "حلو", "المنتج", "منتج", "المنتجات", "قطعه", "القطعه", "بكام", "سعر", "سعره",
    "خامه", "خامته", "ايه", "اي", "قولي", "موجود", "متاح", "تيشيرت", "تيشيرتات", "تيشرت", "مقاس",
    "shirt", "tshirt", "t", "show", "me", "the", "open", "go", "to", "please", "want", "need",
    "see", "this", "how", "much", "price", "size", "xl", "xxl", "2xl", "3xl", "l", "m", "s", "xs",
  ]);

  const tokens = qNorm.split(" ").filter((t) => t.length >= 2 && !stopWords.has(t));
  if (tokens.length === 0) return null;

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
      const expanded = expandBilingualTerms(tok);
      let matchedName = false;
      for (const term of expanded) {
        if (nameNorm.includes(term)) {
          score += term === tok ? 8 : 7;
          matchedName = true;
          break;
        }
      }
      if (!matchedName && expanded.some((t) => catNorm.includes(t))) score += 2;
      if (!matchedName && expanded.some((t) => descNorm.includes(t))) score += 1;

      for (const c of colorsNorm) {
        if (c.norm && expanded.some((t) => c.norm.includes(t))) {
          score += 5;
          matchedColor = c.orig;
          break;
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
 * Extracts Multi-Turn Conversation Memory across the entire chat history!
 * Remembers the last discussed product, listed products ("الأول / التاني"),
 * requested size ("2XL"), and requested color ("أسود / بيبي بلو").
 */
function extractConversationMemory(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  products: Product[],
  ctx: IncomingContext
): ConversationMemory {
  const memory: ConversationMemory = {
    lastDiscussedProduct: ctx.activeProductId
      ? products.find((p) => p.id === ctx.activeProductId) || null
      : null,
    lastListedProducts: [],
  };

  // Scan prior messages (excluding the very latest user message) from newest to oldest
  const prior = messages.slice(0, -1).reverse();
  for (const msg of prior) {
    if (!memory.lastRequestedSize) {
      const sz = extractRequestedSize(msg.content);
      if (sz) memory.lastRequestedSize = sz;
    }
    if (!memory.lastRequestedColor) {
      const col = extractRequestedColor(msg.content);
      if (col) memory.lastRequestedColor = col;
    }

    // Collect mentioned products in this turn
    const normMsg = normalizeArabicText(msg.content);
    const mentionedInMsg: Product[] = [];
    for (const p of products) {
      const pNameTokens = normalizeArabicText(p.name)
        .split(" ")
        .filter((t) => t.length >= 3 && !["shirt", "tshirt", "t", "baby", "blue", "black", "white"].includes(t));
      if (
        normMsg.includes(normalizeArabicText(p.name)) ||
        pNameTokens.some((tok) => expandBilingualTerms(tok).some((term) => normMsg.includes(term)))
      ) {
        mentionedInMsg.push(p);
      }
    }

    if (mentionedInMsg.length > 1 && memory.lastListedProducts.length === 0) {
      memory.lastListedProducts = mentionedInMsg;
    }
    if (mentionedInMsg.length === 1 && !memory.lastDiscussedProduct) {
      memory.lastDiscussedProduct = mentionedInMsg[0];
    }
  }

  // Fallback to visible products on screen if user says "الأول / التاني" right away
  if (memory.lastListedProducts.length === 0 && ctx.visibleProductIds?.length) {
    memory.lastListedProducts = ctx.visibleProductIds
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p));
  }

  return memory;
}

function filterProductsInCatalog(
  products: Product[],
  opts: { categoryQuery?: string; size?: string; color?: string; maxPrice?: number }
): Product[] {
  return products.filter((p) => {
    const price = getEffectivePrice(p);
    if (typeof opts.maxPrice === "number" && price > opts.maxPrice) return false;
    if (opts.size && !productHasSizeInStock(p, opts.size).available) return false;

    const haystack = normalizeArabicText(
      [p.name, p.category, p.description, p.subtitle, p.material, ...(p.variants?.map((v) => v.colorName) || [])]
        .filter(Boolean)
        .join(" ")
    );

    if (opts.color) {
      const colTerms = expandBilingualTerms(opts.color);
      if (!colTerms.some((t) => haystack.includes(t))) return false;
    }

    if (opts.categoryQuery) {
      const catTerms = expandBilingualTerms(opts.categoryQuery);
      if (!catTerms.some((t) => haystack.includes(t))) return false;
    }
    return true;
  });
}

/**
 * Context-Aware Store Action Engine (WITH Multi-Turn Memory + Real 2XL Size Filtering!).
 * Handles clear store commands deterministically while passing open-ended / comparative /
 * multi-turn conversational questions straight to Live Gemini (Val Town / Direct Gemini / Groq).
 */
function tryContextualStoreAction(
  userText: string,
  products: Product[],
  ctx: IncomingContext,
  memory: ConversationMemory,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): VoiceAgentResponse | null {
  const isEn = lang === "en";
  const q = normalizeArabicText(toWesternDigits(userText));
  const activeProduct = ctx.activeProductId
    ? products.find((p) => p.id === ctx.activeProductId) || null
    : null;
  const focusProduct = activeProduct || memory.lastDiscussedProduct;
  const profile: BodyProfile = { ...(ctx.bodyProfile || {}) };
  const actions: VoiceAction[] = [];

  const explicitSize = extractRequestedSize(userText);
  const explicitColor = extractRequestedColor(userText);
  const maxPrice = extractMaxPrice(userText);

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
      provider: "Luno Co-Browser Engine",
    };
  }

  // 2. Playful Dance / Flip
  if (/ارقص|ارقصي|رقص|اتشقلب|شقلب|حفله|dance|party|backflip|flip/.test(q)) {
    const isFlip = /اتشقلب|شقلب|flip/.test(q);
    return {
      reply: isEn
        ? isFlip
          ? "Watch this backflip! Ready to shop?"
          : "Dance party time at Luno Store!"
        : isFlip
          ? "أحلى شقلبة لعيونك! شفت الحركة دي؟"
          : "يلا بينا حفلة رقص في Luno Store! إيه رأيك؟",
      mood: "excited",
      actions: [{ type: "play_dance", style: isFlip ? "backflip" : "dance" }],
      provider: "Luno Co-Browser Engine",
    };
  }

  // 3. Body Measurements -> Save Profile & Recommend Size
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

    const targetProduct = focusProduct || products[0] || null;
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
          : "Saved your measurements! Tell me which piece you want and I'll pick your exact size.",
        mood: "happy",
        actions,
        provider: "Luno Co-Browser Engine",
      };
    }

    const weightStr = merged.weightKg ? `بوزنك ${merged.weightKg} كيلو` : `بطولك ${merged.heightCm} سنتي`;
    return {
      reply: recSize
        ? `${weightStr} مقاسك المناسب ${recSize}، تحب أضيفه للسلة؟`
        : "حفظت مقاساتك! قولي أي قطعة تعجبك وأختارلك مقاسها فوراً.",
      mood: "happy",
      actions,
      provider: "Luno Co-Browser Engine",
    };
  }

  // 4. Checkout
  if (/كمل الطلب|اكمل الطلب|شيك اوت|الشيك اوت|ادفع|الدفع|اطلب الان|اتمام الطلب|checkout|pay now/.test(q)) {
    if (!ctx.cartItems || ctx.cartItems.length === 0) {
      return {
        reply: isEn
          ? "Your cart is empty! Tell me which piece you want to add first."
          : "السلة فاضية دلوقتي! قولي أي تيشيرت عاجبك نضيفه الأول.",
        mood: "calm",
        actions: [],
        provider: "Luno Co-Browser Engine",
      };
    }
    return {
      reply: isEn ? "Clicking checkout for you now!" : "حاضر! هدوسلك على إتمام الطلب حالاً.",
      mood: "excited",
      actions: [{ type: "go_to_checkout" }],
      provider: "Luno Co-Browser Engine",
    };
  }

  // 5. Add to Cart (uses explicit product OR remembered product from previous turn + remembered size!)
  if (/ضيف|ضيفي|اضف|حطه|حطي|ضيفهولي|ضيفولي|ضفيهولي|اشتريه|هاته للسله|عايزه في السله|اعتمده|add to cart|add it|buy it/.test(q)) {
    const matched = findBestProductMatch(userText, products, memory.lastListedProducts);
    const target = (matched && matched.score >= 5 ? matched.product : null) || focusProduct || products[0];
    if (!target) return null;

    const desiredSize = explicitSize || memory.lastRequestedSize || recommendSizeForProduct(profile, target);
    const sizeCheck = desiredSize ? productHasSizeInStock(target, desiredSize) : { available: false };
    const chosenSize =
      sizeCheck.matchedSize ||
      target.variants?.[0]?.sizes?.find((s) => s.stock > 0)?.size ||
      target.variants?.[0]?.sizes?.[0]?.size ||
      "L";
    const chosenColor = matched?.matchedColor || explicitColor || memory.lastRequestedColor || target.variants?.[0]?.colorName;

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
        ? ` Add one more piece for ${ctx.discountPerBundle} EGP off!`
        : "";

    return {
      reply: isEn
        ? `Added ${target.name} size ${chosenSize} to your cart!${upsellEn} Want to open the cart or see more?`
        : `ضفتلك ${target.name} مقاس ${chosenSize} للسلة!${upsellAr} تحب أفتح السلة ولا تشوف حاجة تانية؟`,
      mood: "excited",
      actions,
      provider: "Luno Co-Browser Engine",
    };
  }

  // 6. Open / Read Cart
  if (/السله|سله|الكارت|المشتريات|فيها ايه|عربيه|افتح السله|روح للسله|روح للكارت|cart|bag/.test(q)) {
    const items = ctx.cartItems || [];
    if (items.length === 0) {
      return {
        reply: isEn
          ? "Opening your cart — it's empty right now. Want to see our latest t-shirts?"
          : "فتحتلك السلة، هي فاضية دلوقتي. تحب أوريك أحدث التيشيرتات في Luno Store؟",
        mood: "calm",
        actions: [{ type: "open_cart" }],
        provider: "Luno Co-Browser Engine",
      };
    }
    const names = items.map((i) => `${i.name} (${i.size})`).join(isEn ? ", and " : "، و");
    const totalAfter = Math.max(0, (ctx.cartTotal || 0) - (ctx.bundleDiscount || 0));
    const discountNote =
      ctx.bundleDiscount && ctx.bundleDiscount > 0
        ? isEn
          ? ` after ${ctx.bundleDiscount} EGP bundle discount`
          : ` بعد خصم ${ctx.bundleDiscount} جنيه`
        : "";
    return {
      reply: isEn
        ? `Your cart has ${names}, total ${totalAfter} EGP${discountNote}. Ready to checkout?`
        : `السلة فيها ${names}، الإجمالي ${totalAfter} جنيه${discountNote}. نكمل الطلب؟`,
      mood: "happy",
      actions: [{ type: "open_cart" }],
      provider: "Luno Co-Browser Engine",
    };
  }

  // 7. Reviews / Show All
  if (/تقييم|اراء|العملاء|ريفيو|reviews/.test(q)) {
    return {
      reply: isEn ? "Opening our customer reviews!" : "حاضر، دي آراء عملاء Luno Store!",
      mood: "happy",
      actions: [{ type: "open_page", path: "/reviews" }],
      provider: "Luno Co-Browser Engine",
    };
  }

  if (/كل المنتجات|اعرض الكل|رجع كل|جميع المنتجات|الغاء الفلتر|all products|show everything|show all/.test(q)) {
    return {
      reply: isEn ? "Showing the entire Luno Store collection!" : "دي كل تشكيلة Luno Store!",
      mood: "happy",
      actions: [{ type: "filter_products", clear: true }],
      provider: "Luno Co-Browser Engine",
    };
  }

  // 8. Follow-up Size / Color Selection on Currently Open or Remembered Product
  // e.g. Turn 1: "روح لتيشيرت يقين" -> Turn 2: "طب خليه 2XL" / "اختار مقاس XL" / "الأسود"
  const mentionsCategory = /هودي|تيشيرت|تيشرت|بنطلون|كارجو|جاكيت|شورت|hoodie|tshirt|shirt|pants|jacket/.test(q);
  const wantsSpecificProduct = findBestProductMatch(userText, products, memory.lastListedProducts);

  if (
    (explicitSize || explicitColor) &&
    !mentionsCategory &&
    (!wantsSpecificProduct || wantsSpecificProduct.score < 7) &&
    focusProduct
  ) {
    if (explicitSize) {
      const check = productHasSizeInStock(focusProduct, explicitSize);
      if (!check.available) {
        const availableStr = getInStockSizes(focusProduct).join(", ");
        // Check if OTHER products have this size!
        const altWithSize = filterProductsInCatalog(products, { size: explicitSize });
        if (altWithSize.length > 0) {
          return {
            reply: isEn
              ? `${focusProduct.name} doesn't have ${explicitSize} in stock (available: ${availableStr}). I filtered pieces that DO have ${explicitSize}!`
              : `${focusProduct.name} مش متاح منه ${explicitSize} (المتاح: ${availableStr})، بس فلترتلك القطع اللي فيها ${explicitSize}!`,
            mood: "calm",
            actions: [{ type: "filter_products", size: explicitSize, label: `منتجات متاحة مقاس ${explicitSize}` }],
            provider: "Luno Co-Browser Engine",
          };
        }
        return {
          reply: isEn
            ? `Sorry, ${explicitSize} is currently out of stock on ${focusProduct.name}. Available sizes: ${availableStr}.`
            : `للأسف مقاس ${explicitSize} خلصان في ${focusProduct.name}، المتاح دلوقتي: ${availableStr}.`,
          mood: "calm",
          actions: [],
          provider: "Luno Co-Browser Engine",
        };
      }

      const act: VoiceAction = activeProduct
        ? { type: "select_variant", productId: focusProduct.id, size: check.matchedSize, colorName: explicitColor }
        : { type: "open_product", productId: focusProduct.id, size: check.matchedSize, colorName: explicitColor };

      return {
        reply: isEn
          ? `Selected size ${check.matchedSize} on ${focusProduct.name}! Want me to add it to your cart?`
          : `اختارتلك مقاس ${check.matchedSize} في ${focusProduct.name}! تحب أضيفه للسلة؟`,
        mood: "happy",
        actions: [act],
        provider: "Luno Co-Browser Engine",
      };
    }
  }

  // 9. Specific Product Navigation ("روح لتيشيرت يقين" / "افتحلي تاني واحد" / "وريني مصر الأسود")
  // Note: Only bypass LLM if user is explicitly asking to navigate/open/view/buy a specific product (not asking a complex comparative question!)
  const isComplexQuestion = /الفرق|احلى|افضل|ترشحلي|مناسب|صيفي|شتوي|غسيل|خامته|بتكش|مقارنه|compare|difference|better|recommend/.test(q);
  if (wantsSpecificProduct && wantsSpecificProduct.score >= 6 && !maxPrice && !isComplexQuestion) {
    const p = wantsSpecificProduct.product;
    const price = getEffectivePrice(p);
    const desiredSize = explicitSize || memory.lastRequestedSize || recommendSizeForProduct(profile, p);
    const sizeCheck = desiredSize ? productHasSizeInStock(p, desiredSize) : { available: false };
    const chosenSize = sizeCheck.matchedSize;
    const availSizes = getInStockSizes(p);

    actions.push({
      type: "open_product",
      productId: p.id,
      colorName: wantsSpecificProduct.matchedColor || explicitColor,
      size: chosenSize,
    });

    if (explicitSize && !sizeCheck.available) {
      return {
        reply: isEn
          ? `Opened ${p.name} (${price} EGP), though ${explicitSize} is out of stock — available sizes are ${availSizes.join(", ")}.`
          : `فتحتلك ${p.name} بـ ${price} جنيه، بس مقاس ${explicitSize} مش متاح فيه حالياً، المتاح: ${availSizes.join(" و")}.`,
        mood: "calm",
        actions,
        provider: "Luno Co-Browser Engine",
      };
    }

    if (isEn) {
      const szHint = chosenSize
        ? ` Selected size ${chosenSize} for you — want me to add it to your cart?`
        : ` Available in ${availSizes.join(", ")}. Which size should I click?`;
      return {
        reply: `Opened ${p.name} for ${price} EGP!${szHint}`,
        mood: "happy",
        actions,
        provider: "Luno Co-Browser Engine",
      };
    }

    const szHintAr = chosenSize
      ? ` واختارتلك مقاس ${chosenSize}، تحب أضيفه للسلة؟`
      : ` متاح مقاسات ${availSizes.join(" و")}، تحب أختارلك أنهي مقاس؟`;
    return {
      reply: `روحتلك لـ ${p.name} بـ ${price} جنيه!${szHintAr}`,
      mood: "happy",
      actions,
      provider: "Luno Co-Browser Engine",
    };
  }

  // 10. Category / Size / Color / Price Filter (e.g. "محتاج تيشيرت 2XL", "عاوز تيشيرت أسود", "هوديز تحت 500")
  const categoryKeywords: Array<{ regex: RegExp; query: string; label: string; labelEn: string }> = [
    { regex: /هودي|هوديز|سويت شيرت|hoodie/, query: "هودي", label: "هوديز", labelEn: "Hoodies" },
    { regex: /تيشيرت|تيشيرتات|تي شيرت|تيشرت|tshirt|t shirt|tee/, query: "تيشيرت", label: "تيشيرتات", labelEn: "T-Shirts" },
    { regex: /بنطلون|بناطيل|كارجو|جينز|pants|cargo|jeans/, query: "بنطلون", label: "بناطيل", labelEn: "Pants" },
    { regex: /جاكيت|جاكيتات|jacket/, query: "جاكيت", label: "جواكت", labelEn: "Jackets" },
    { regex: /شورت|شورتات|short/, query: "شورت", label: "شورتات", labelEn: "Shorts" },
  ];
  const matchedCat = categoryKeywords.find((c) => c.regex.test(q));

  if ((matchedCat || explicitSize || maxPrice) && !isComplexQuestion) {
    const matchingProducts = filterProductsInCatalog(products, {
      categoryQuery: matchedCat?.query,
      size: explicitSize,
      color: explicitColor,
      maxPrice,
    });

    const labelParts = [
      matchedCat?.label || "منتجات",
      explicitColor ? `لون ${explicitColor}` : null,
      explicitSize ? `مقاس ${explicitSize}` : null,
      maxPrice ? `تحت ${maxPrice} جنيه` : null,
    ].filter(Boolean);
    const label = labelParts.join(" ");

    // If exactly 1 product matches, open it directly with the size selected!
    if (matchingProducts.length === 1) {
      const only = matchingProducts[0];
      const sz = explicitSize ? productHasSizeInStock(only, explicitSize).matchedSize : undefined;
      return {
        reply: isEn
          ? `Found ${only.name} (${getEffectivePrice(only)} EGP)${sz ? ` in size ${sz}` : ""}! Opened it for you — want to add it to your cart?`
          : `لقيتلك ${only.name} بـ ${getEffectivePrice(only)} جنيه${sz ? ` مقاس ${sz}` : ""}! فتحتهولك، تحب أضيفه للسلة؟`,
        mood: "excited",
        actions: [{ type: "open_product", productId: only.id, size: sz, colorName: explicitColor }],
        provider: "Luno Co-Browser Engine",
      };
    }

    if (matchingProducts.length > 1) {
      const namesList = matchingProducts
        .slice(0, 3)
        .map((p) => p.name)
        .join(isEn ? ", " : " و");
      return {
        reply: isEn
          ? `We have ${matchingProducts.length} options${explicitSize ? ` in ${explicitSize}` : ""}: ${namesList}. Tell me which one to click!`
          : `عندنا ${matchingProducts.length} قطع متاحة${explicitSize ? ` مقاس ${explicitSize}` : ""}: ${namesList}. قولي أفتحلك الأول ولا التاني؟`,
        mood: "happy",
        actions: [
          {
            type: "filter_products",
            query: matchedCat?.query,
            size: explicitSize,
            color: explicitColor,
            maxPrice,
            label,
          },
        ],
        provider: "Luno Co-Browser Engine",
      };
    }

    // Zero matches for that size/category -> be 100% honest and suggest what IS available!
    const allWithCat = matchedCat
      ? filterProductsInCatalog(products, { categoryQuery: matchedCat.query })
      : products;
    const allSizes = Array.from(new Set(allWithCat.flatMap((p) => getInStockSizes(p)))).join(", ");
    return {
      reply: isEn
        ? `Sorry, we don't currently have ${label} in stock. Available sizes right now are ${allSizes || "L, XL, XXL"}.`
        : `للأسف مش متاح حالياً ${label}. المقاسات المتوفرة عندنا دلوقتي هي ${allSizes || "L وXL وXXL"}.`,
      mood: "calm",
      actions: [{ type: "filter_products", clear: true }],
      provider: "Luno Co-Browser Engine",
    };
  }

  return null;
}

/**
 * Tier 3: Live Val Town Gemini 3.5 Flash Lite WITH FULL Multi-Turn Memory + Live Store Snapshot!
 * Understands complex follow-up questions, comparisons, styling advice, and emits [PRODUCT_CARD:id=...]
 * which Luni converts into REAL DOM clicks!
 */
async function callValTownLlm(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  products: Product[],
  ctx: IncomingContext,
  memory: ConversationMemory,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): Promise<VoiceAgentResponse | null> {
  try {
    const activeProduct = ctx.activeProductId
      ? products.find((p) => p.id === ctx.activeProductId) || null
      : null;

    const catalogCompact = products
      .slice(0, 15)
      .map((p) => {
        const sizes = getInStockSizes(p).join(",");
        const colors = (p.variants || []).map((v) => v.colorName).join(",");
        return `[id=${p.id} | ${p.name} | ${getEffectivePrice(p)} EGP | colors:${colors} | sizes:${sizes}]`;
      })
      .join(" ; ");

    const liveContextBlock = [
      `Active Open Product: ${activeProduct ? `${activeProduct.name} (id=${activeProduct.id})` : "None"}`,
      `Last Discussed Product: ${memory.lastDiscussedProduct ? `${memory.lastDiscussedProduct.name} (id=${memory.lastDiscussedProduct.id})` : "None"}`,
      `Remembered Size: ${memory.lastRequestedSize || "None"}`,
      `Cart Items: ${ctx.cartItems?.length ? ctx.cartItems.map((i) => `${i.name}(${i.size})`).join(", ") : "Empty"}`,
      `Live Catalog: ${catalogCompact}`,
    ].join(" | ");

    const voiceStyleHint =
      lang === "en"
        ? `VOICE CO-BROWSER RULES: You are Luni, Luno Store's playful AI shopping assistant. Remember ALL previous messages in this conversation! Live state: ${liveContextBlock}. Reply in natural friendly English (1-2 short sentences, under 25 words, no emojis). If recommending/opening 1 specific product, include [PRODUCT_CARD:id=EXACT_ID:size=SIZE].`
        : `تعليمات المساعد الصوتي لوني: أنت لوني (${isFemale ? "بنت مصرية دمها خفيف" : "شاب مصري دمه خفيف"}) مساعد متجر Luno Store. لازم تفتكر كل الرسائل اللي فاتت في المحادثة وتربط ردك بيها! الحالة الحية للمتجر: ${liveContextBlock}. رد بالعامية المصرية القاهرية الطبيعية في جملة أو جملتين قصيرتين (أقل من 25 كلمة، بدون إيموجي أو روابط). لو بترشح أو بتفتح منتج محدد اكتب [PRODUCT_CARD:id=EXACT_ID:size=SIZE].`;

    const augmentedMessages = messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    if (augmentedMessages.length > 0) {
      const lastIdx = augmentedMessages.length - 1;
      augmentedMessages[lastIdx] = {
        ...augmentedMessages[lastIdx],
        content: `${augmentedMessages[lastIdx].content}\n(${voiceStyleHint})`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);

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

      // Convert any [PRODUCT_CARD:id=...] from Val Town Gemini into a REAL co-browsing DOM action!
      const actions: VoiceAction[] = [];
      const cardMatches = [
        ...rawReply.matchAll(/\[PRODUCT_CARD:id=([a-zA-Z0-9_-]+)(?::color=([^:\]]+))?(?::size=([^:\]]+))?\]/g),
      ];
      if (cardMatches.length === 1) {
        const [, prodId, colorName, size] = cardMatches[0];
        const target = products.find((p) => p.id === prodId);
        if (target) {
          const desiredSize = size || memory.lastRequestedSize || recommendSizeForProduct(ctx.bodyProfile || {}, target) || undefined;
          actions.push({
            type: "open_product",
            productId: prodId,
            colorName: colorName || undefined,
            size: desiredSize ? productHasSizeInStock(target, desiredSize).matchedSize : undefined,
          });
        }
      }

      const clean = sanitizeReply(rawReply);
      if (!clean) return null;
      const concise = clean.length > 260 ? clean.slice(0, 255).replace(/\s+\S*$/, "") + "." : clean;

      return {
        reply: concise,
        mood: "happy",
        actions,
        provider: `ValTown ${data.provider || "Gemini"}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn("Val Town voice LLM failed:", err);
    return null;
  }
}

function runSmartCatalogFallback(
  userText: string,
  products: Product[],
  ctx: IncomingContext,
  memory: ConversationMemory,
  isFemale: boolean,
  lang: "en" | "ar" | "mix"
): VoiceAgentResponse {
  const isEn = lang === "en";
  const q = normalizeArabicText(toWesternDigits(userText));

  if (/ازيك|عامل ايه|عامله ايه|اخبارك|اهلا|سلام|هاي|الو|مرحبا|صباح|مساء|اسمك|انت مين|انتي مين|لوني|hello|hi|hey|who are you/.test(q)) {
    const names = products.slice(0, 3).map((p) => p.name).join(isEn ? ", " : " و");
    return {
      reply: isEn
        ? `Hey! I'm Luni, your Luno Store co-browsing stylist. We have ${names || "fresh drops"} — tell me your size or pick a piece!`
        : isFemale
          ? `أهلاً بيك! أنا لوني، مساعدتك في Luno Store. عندنا ${names || "تشكيلة تحفة"}، قولي مقاسك أو أنهي تيشيرت أفتحهولك؟`
          : `أهلاً بيك! أنا لوني، مساعدك في Luno Store. عندنا ${names || "تشكيلة تحفة"}، قولي مقاسك أو أنهي تيشيرت أفتحهولك؟`,
      mood: "happy",
      actions: [],
      provider: "Luno Smart Fallback",
    };
  }

  const focus = memory.lastDiscussedProduct || products[0];
  return {
    reply: focus
      ? isEn
        ? `Got it! Want me to open ${focus.name} (${getEffectivePrice(focus)} EGP), or filter by a specific size like 2XL?`
        : `فاهمك! تحب أفتحلك ${focus.name} بـ ${getEffectivePrice(focus)} جنيه، ولا أفلترلك بمقاس معين زي 2XL؟`
      : isEn
        ? "Tell me the size or product name and I'll click right to it!"
        : "قولي المقاس أو اسم التيشيرت وأنا أروحلك عليه وأدوسلك فوراً!",
    mood: "happy",
    actions: [],
    provider: "Luno Smart Fallback",
  };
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

    // Extract full multi-turn memory across the conversation!
    const memory = extractConversationMemory(messages, products, ctx);

    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY || process.env.GROK_API_KEY;

    // ── Tier 0: Direct Gemini / Groq Native JSON Tool Calling (if API keys are set in env!) ──
    // When direct keys are present, let the real LLM reason across the FULL 12-turn conversation FIRST!
    const trimmedHistory = messages.slice(-12);

    const buildDirectSystemPrompt = () => {
      const catalogJson = products.slice(0, 30).map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        price: getEffectivePrice(p),
        material: p.material || "قطن فاخر",
        fit: p.fit || "Oversized",
        colors: (p.variants || []).map((v) => ({
          name: v.colorName,
          inStockSizes: (v.sizes || []).filter((s) => s.stock > 0).map((s) => s.size),
        })),
      }));
      const activeProduct = ctx.activeProductId
        ? products.find((p) => p.id === ctx.activeProductId) || null
        : null;

      return `أنت "لوني" (Luni)، مساعد تسوق صوتي تفاعلي (Co-Browsing AI Agent) لمتجر Luno Store (${isFemale ? "بنت مصرية" : "شاب مصري"}).
لازم تفهم سياق المحادثة بالكامل وتربط كل رسالة باللي قبلها (مثل "الأول"، "التاني"، "ضيفه"، "خليه 2XL").
مقاس 2XL = XXL.
ردك بالعامية المصرية القاهرية (أو الإنجليزية لو العميل اتكلم إنجليزي فقط) قصير وسلس (أقل من 24 كلمة، بدون إيموجي أو روابط).
أرجع JSON فقط:
{"reply":"...","mood":"happy"|"excited"|"thinking"|"calm","actions":[...]}
الأوامر المتاحة:
- {"type":"filter_products","query":"تيشيرت","size":"XXL","color":"Black","maxPrice":500,"label":"تيشيرتات مقاس 2XL","clear":false}
- {"type":"open_product","productId":"EXACT_ID","colorName":"...","size":"XXL"}
- {"type":"select_variant","productId":"EXACT_ID","colorName":"...","size":"XXL"}
- {"type":"save_body_profile","heightCm":180,"weightKg":100}
- {"type":"add_to_cart","productId":"EXACT_ID","colorName":"...","size":"XXL","quantity":1}
- {"type":"open_cart"} | {"type":"go_to_checkout"} | {"type":"open_page","path":"/reviews"} | {"type":"play_dance","style":"dance"} | {"type":"pause_listening"}

الحالة الحية:
- الصفحة: ${ctx.currentPath || "/"} | المنتج المفتوح: ${activeProduct ? `${activeProduct.name} (${activeProduct.id})` : "لا يوجد"}
- آخر منتج اتكلمنا عنه: ${memory.lastDiscussedProduct ? `${memory.lastDiscussedProduct.name} (${memory.lastDiscussedProduct.id})` : "لا يوجد"}
- آخر مقاس مطلوب: ${memory.lastRequestedSize || "لا يوجد"}
- مقاس جسم العميل: ${JSON.stringify(ctx.bodyProfile || {})}
- السلة: ${JSON.stringify(ctx.cartItems || [])} | الإجمالي: ${ctx.cartTotal || 0} | خصم: ${ctx.bundleDiscount || 0}
- الأقسام: ${categories.map((c) => c.name).join("، ")} | الشحن: ${shippingSummary || "من 55 جنيه"}
- الدفع: عند الاستلام${vodafoneCashEnabled ? "، فودافون كاش" : ""}${instapayEnabled ? "، انستاباي" : ""}
- الكتالوج الحي: ${JSON.stringify(catalogJson)}`;
    };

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

    if (geminiKey) {
      const sysPrompt = buildDirectSystemPrompt();
      for (const model of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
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
                systemInstruction: { parts: [{ text: sysPrompt }] },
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

    if (groqKey) {
      const sysPrompt = buildDirectSystemPrompt();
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
              messages: [{ role: "system", content: sysPrompt }, ...trimmedHistory],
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

    // ── Tier 1 (Zero-Key Production): Context-Aware Co-Browser Action Engine (with Multi-Turn Memory!) ──
    const contextualAction = tryContextualStoreAction(
      lastUserMessage,
      products,
      ctx,
      memory,
      isFemale,
      userLang
    );
    if (contextualAction) {
      return NextResponse.json({ ...contextualAction, latencyMs: Date.now() - startedAt });
    }

    // ── Tier 2: Live Multi-Turn Val Town Gemini 3.5 Flash Lite (Full Memory + Live Store Snapshot!) ──
    const valTownResult = await callValTownLlm(
      trimmedHistory,
      products,
      ctx,
      memory,
      isFemale,
      userLang
    );
    if (valTownResult) {
      return NextResponse.json({ ...valTownResult, latencyMs: Date.now() - startedAt });
    }

    // ── Tier 3: Smart Catalog Fallback ──
    const smartFallback = runSmartCatalogFallback(
      lastUserMessage,
      products,
      ctx,
      memory,
      isFemale,
      userLang
    );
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
