import { NextResponse } from "next/server";
import {
  getProducts,
  getCategories,
  getShippingRates,
  getSiteSettings,
} from "@/lib/firebase/firestore";
import {
  normalizeArabicText,
  recommendSizeForProduct,
  type BodyProfile,
} from "@/features/voice-assistant/storefront-bus";
import type { Product } from "@/types/product";

export const dynamic = "force-dynamic";

// ── Fast 60-second in-memory store cache (eliminates 4 Firestore round-trips per voice turn!) ──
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
    .map((r) => `${r.nameAr} ${r.price} ج.م`)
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
  | { type: "pause_listening" };

export interface VoiceAgentResponse {
  reply: string;
  mood: "happy" | "excited" | "thinking" | "calm";
  actions: VoiceAction[];
  provider?: string;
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
    .replace(/[\u4e00-\u9fa5\uac00-\ud7af\u3040-\u30ff\u0e00-\u0e7f\u0400-\u04ff]/g, "")
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractBodyMeasurements(text: string): BodyProfile {
  const cleaned = toWesternDigits(normalizeArabicText(text));
  const result: BodyProfile = {};

  // Height patterns: "طولي 180", "180 سم", "180 سنتي", "height 180"
  const hMatch =
    cleaned.match(/(?:طولي|طول|الطول|height)\s*(?:حوالي|تقريبا)?\s*(\d{3})/) ||
    cleaned.match(/(\d{3})\s*(?:سم|سنتي|سنتيمتر|cm)/);
  if (hMatch) {
    const val = Number(hMatch[1]);
    if (val >= 130 && val <= 220) result.heightCm = val;
  }

  // Weight patterns: "وزني 100", "100 كيلو", "100 كجم", "weight 95"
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

function findBestProductMatch(query: string, products: Product[]): { product: Product; score: number; matchedColor?: string } | null {
  const qNorm = normalizeArabicText(query);
  if (!qNorm || products.length === 0) return null;

  // Check ordinal references like "اول منتج" / "تاني منتج"
  if (/اول منتج|المنتج الاول|اول واحد|اول قطعه/.test(qNorm)) {
    return { product: products[0], score: 10 };
  }
  if (/تاني منتج|المنتج التاني|تاني واحد/.test(qNorm) && products[1]) {
    return { product: products[1], score: 10 };
  }
  if (/تالت منتج|المنتج التالت|تالت واحد/.test(qNorm) && products[2]) {
    return { product: products[2], score: 10 };
  }

  const stopWords = new Set([
    "وريني", "عايز", "عايزة", "اشوف", "افتح", "ممكن", "توريهوني", "توريني", "ده", "دي", "كده",
    "لو", "سمحت", "من", "فضلك", "عندكم", "في", "اللي", "على", "عن", "ضيفه", "ضيفهولي", "للسله",
    "السله", "حلو", "المنتج", "منتج", "قطعه", "القطعه", "بكام", "سعر", "سعره", "خامه", "خامته",
    "show", "me", "the", "open", "please", "want", "see", "this",
  ]);

  const tokens = qNorm
    .split(" ")
    .filter((t) => t.length >= 2 && !stopWords.has(t));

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
      const stem = tok.replace(/(ات|يز|ين|ون)$/g, "");
      if (nameNorm.includes(tok)) score += 5;
      else if (stem.length >= 3 && nameNorm.includes(stem)) score += 3;

      if (catNorm.includes(tok) || (stem.length >= 3 && catNorm.includes(stem))) score += 2;
      if (descNorm.includes(tok)) score += 1;

      for (const c of colorsNorm) {
        if (c.norm && (c.norm.includes(tok) || tok.includes(c.norm))) {
          score += 4;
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

function getEffectivePrice(p: Product): number {
  return p.salePrice && p.salePrice < p.price ? p.salePrice : p.price;
}

/**
 * Smart Local Egyptian Arabic NLU Fallback — guarantees 100% live store control
 * even when no external LLM API key is configured or rate limits are hit.
 */
function runLocalEgyptianNlu(
  userText: string,
  products: Product[],
  shippingSummary: string,
  ctx: IncomingContext,
  isFemale: boolean
): VoiceAgentResponse {
  const q = normalizeArabicText(toWesternDigits(userText));
  const activeProduct = ctx.activeProductId
    ? products.find((p) => p.id === ctx.activeProductId) || null
    : null;
  const profile: BodyProfile = { ...(ctx.bodyProfile || {}) };
  const actions: VoiceAction[] = [];

  // 1. Stop / Be quiet (Barge-in polite pause)
  if (/اسكت|اسكتي|بس كفايه|كفايه|اخرس|وقف|وقفي|اقفل|اقفلي|صمت|stop|mute|quiet|shut up/.test(q)) {
    return {
      reply: isFemale
        ? "تمام، أنا موجودة في أي وقت تحب تكمل طلبك أو تحتاج مساعدة."
        : "تمام، أنا موجود في أي وقت تحب تكمل طلبك أو تحتاج مساعدة.",
      mood: "calm",
      actions: [{ type: "pause_listening" }],
      provider: "Luno Local NLU",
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

    const weightStr = merged.weightKg ? `بوزنك ${merged.weightKg} كيلو` : `بطولك ${merged.heightCm} سنتي`;
    return {
      reply: recSize
        ? `${weightStr} مقاسك ${recSize}، تحب أضيفه للسلة؟`
        : `حفظت مقاساتك! قولي أي قطعة تعجبك.`,
      mood: "happy",
      actions,
      provider: "Luno Local NLU",
    };
  }

  // 3. Checkout Intent
  if (/كمل الطلب|اكمل الطلب|شيك اوت|الشيك اوت|ادفع|الدفع|اطلب الان|اتمام الطلب|checkout/.test(q)) {
    if (!ctx.cartItems || ctx.cartItems.length === 0) {
      return {
        reply: "السلة فاضية! قولي تحب تشوف إيه الأول؟",
        mood: "calm",
        actions: [],
        provider: "Luno Local NLU",
      };
    }
    return {
      reply: "حاضر! هوديك لصفحة إتمام الطلب حالاً.",
      mood: "excited",
      actions: [{ type: "go_to_checkout" }],
      provider: "Luno Local NLU",
    };
  }

  // 4. Add to Cart Intent
  if (/ضيف|ضيفي|اضف|حطه|حطي|ضيفهولي|ضيفولي|ضفيهولي|اشتريه|عايزه في السله|add to cart/.test(q)) {
    const matched = findBestProductMatch(userText, products);
    const target = activeProduct || matched?.product || products[0];

    if (!target) {
      return {
        reply: "مش لاقي منتج محدد أضيفه للسلة، ممكن تقولي اسم القطعة اللي عجبتك؟",
        mood: "thinking",
        actions: [],
        provider: "Luno Local NLU",
      };
    }

    // Check if user mentioned a specific size in the same sentence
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
    const upsell =
      ctx.bundleEnabled && ctx.bundleQty && ctx.discountPerBundle && newCount === ctx.bundleQty - 1
        ? ` لو ضفت قطعة كمان تاخد خصم ${ctx.discountPerBundle} جنيه!`
        : "";

    return {
      reply: `ضفته للسلة مقاس ${chosenSize}!${upsell} تحب تشوف حاجة تانية؟`,
      mood: "excited",
      actions,
      provider: "Luno Local NLU",
    };
  }

  // 5. Open / Read Cart Intent
  if (/السله|سله|الكارت|المشتريات|فيها ايه|عربيه|cart|bag/.test(q)) {
    const items = ctx.cartItems || [];
    if (items.length === 0) {
      return {
        reply: "السلة فاضية دلوقتي، تحب أوريك أحدث تشكيلة؟",
        mood: "calm",
        actions: [{ type: "open_cart" }],
        provider: "Luno Local NLU",
      };
    }

    const names = items.map((i) => `${i.name}`).join("، و");
    const totalAfter = Math.max(0, (ctx.cartTotal || 0) - (ctx.bundleDiscount || 0));
    const discountNote =
      ctx.bundleDiscount && ctx.bundleDiscount > 0
        ? ` بعد خصم ${ctx.bundleDiscount} جنيه`
        : "";

    return {
      reply: `السلة فيها ${names}، الإجمالي ${totalAfter} جنيه${discountNote}. نكمل الطلب؟`,
      mood: "happy",
      actions: [{ type: "open_cart" }],
      provider: "Luno Local NLU",
    };
  }

  // 6. Shipping / Delivery Inquiry
  if (/الشحن|التوصيل|مصاريف|محافظه|محافظات|القاهره|الجيزه|اسكندريه|shipping/.test(q)) {
    return {
      reply: `الشحن لكل المحافظات من 55 جنيه خلال يومين لخمس أيام. تحب أوريك المنتجات؟`,
      mood: "happy",
      actions: [],
      provider: "Luno Local NLU",
    };
  }

  // 7. Reviews / Contact / About / All Products
  if (/تقييم|اراء|العملاء|ريفيو|reviews/.test(q)) {
    return {
      reply: "حاضر، دي آراء عملاء Luno Store!",
      mood: "happy",
      actions: [{ type: "open_page", path: "/reviews" }],
      provider: "Luno Local NLU",
    };
  }

  if (/كل المنتجات|اعرض الكل|رجع كل|جميع المنتجات|الغاء الفلتر|all products/.test(q)) {
    return {
      reply: "دي كل تشكيلة Luno Store!",
      mood: "happy",
      actions: [{ type: "filter_products", clear: true }],
      provider: "Luno Local NLU",
    };
  }

  // 8. Category / Price Filter OR Specific Product Open
  const maxPrice = extractMaxPrice(userText);
  const wantsSpecificProduct = /افتح|وريني ال|توريهوني|توريني|حلو ال|تفاصيل|سعر ال|خامه ال|بكام ال/.test(q);
  const matchedProduct = findBestProductMatch(userText, products);

  const categoryKeywords: Array<{ regex: RegExp; query: string; label: string }> = [
    { regex: /هودي|هوديز|سويت شيرت|hoodie/, query: "هودي", label: "قسم الهوديز" },
    { regex: /تيشيرت|تيشيرتات|تي شيرت|tshirt|t shirt|tee/, query: "تيشيرت", label: "قسم التيشيرتات" },
    { regex: /بنطلون|بناطيل|كارجو|جينز|pants|cargo|jeans/, query: "بنطلون", label: "قسم البناطيل" },
    { regex: /جاكيت|جاكيتات|jacket/, query: "جاكيت", label: "قسم الجواكت" },
    { regex: /شورت|شورتات|short/, query: "شورت", label: "قسم الشورتات" },
  ];

  const matchedCat = categoryKeywords.find((c) => c.regex.test(q));

  // If user asked for a specific product (high score or explicitly asked to open it)
  if (matchedProduct && (matchedProduct.score >= 6 || (wantsSpecificProduct && matchedProduct.score >= 4)) && !maxPrice) {
    const p = matchedProduct.product;
    const price = getEffectivePrice(p);
    const recSize = recommendSizeForProduct(profile, p);

    actions.push({
      type: "open_product",
      productId: p.id,
      colorName: matchedProduct.matchedColor,
      size: recSize || undefined,
    });

    const sizeHint = recSize
      ? `، مقاسك فيه ${recSize}. تحب أضيفه للسلة؟`
      : ` وسعره ${price} جنيه. قولي طولك ووزنك أختارلك المقاس!`;

    return {
      reply: `ده ${p.name}${sizeHint}`,
      mood: "happy",
      actions,
      provider: "Luno Local NLU",
    };
  }

  // Otherwise filter catalog by category / price / query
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
      reply: matchedCat
        ? `دي ${matchedCat.label} اللي عندنا${maxPrice ? ` تحت ${maxPrice} جنيه` : ""}، أي واحد يعجبك قولي!`
        : `دي المنتجات تحت ${maxPrice} جنيه، قولي إيه اللي عجبك!`,
      mood: "happy",
      actions,
      provider: "Luno Local NLU",
    };
  }

  // If there's a partial product match, open it
  if (matchedProduct && matchedProduct.score >= 3) {
    const p = matchedProduct.product;
    const recSize = recommendSizeForProduct(profile, p);
    actions.push({
      type: "open_product",
      productId: p.id,
      colorName: matchedProduct.matchedColor,
      size: recSize || undefined,
    });
    return {
      reply: `ده ${p.name} بـ ${getEffectivePrice(p)} جنيه.${recSize ? ` مقاسك فيه ${recSize}، أضيفه للسلة؟` : " تحب أضيفه للسلة؟"}`,
      mood: "happy",
      actions,
      provider: "Luno Local NLU",
    };
  }

  // Greeting / General help
  return {
    reply: isFemale
      ? "أهلاً بيك في Luno Store! قولي بتدور على إيه وأنا أفتحهولك فوراً."
      : "أهلاً بيك في Luno Store! قولي بتدور على إيه وأنا أفتحهولك فوراً.",
    mood: "happy",
    actions: [],
    provider: "Luno Local NLU",
  };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      messages?: Array<{ role: "user" | "assistant"; content: string }>;
      context?: IncomingContext;
    };

    const messages = Array.isArray(body.messages) ? body.messages : [];
    const ctx: IncomingContext = body.context || {};
    const lastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content || "";
    const isFemale = ctx.voiceGender !== "male";

    // Fast cached store data (0ms hit within 60s TTL!)
    const {
      products,
      categories,
      shippingSummary,
      vodafoneCashEnabled,
      instapayEnabled,
    } = await getCachedStoreData();

    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY || process.env.GROK_API_KEY;

    // Build compact structured catalog for LLM tool calling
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

    const systemPrompt = `أنت المساعد الصوتي الذكي الرسمي لمتجر الملابس المصري "LUNO Store" (تحدث بصيغة ${isFemale ? "مؤنثة ودودة باللهجة المصرية الطبيعية زي: أهلاً بيك، تحب أضيفه للسلة؟" : "مذكرة شبابية ودودة باللهجة المصرية الطبيعية زي: أهلاً بيك، تحب أضيفهولك للسلة؟"}).
أنت لا ترد بكلام فقط — بل تتحكم مباشرة في موقع المتجر أمام العميل عبر إرجاع أوامر JSON في مصفوفة actions!

القواعد الذهبية:
1. ردك الصوتي (reply) لازم يكون قصير جداً وطبيعي وسريع للنطق (جملة أو جملتين بحد أقصى 28 كلمة، بدون إيموجي أو نجوم أو روابط، باللهجة المصرية لو العميل بيتكلم عربي أو مصري/خليجي، وبالإنجليزي لو العميل بيتكلم إنجليزي).
2. لو العميل قال طوله أو وزنه، احفظهم فوراً بأمر save_body_profile واحسبله المقاس المظبوط من مقاسات المنتج المفتوح واختاره بأمر select_variant واسأله "تحب أضيفه للسلة؟".
3. لو العميل بيانات جسمه (bodyProfile) محفوظة مسبقاً وفتح منتج جديد، احسبله مقاسه تلقائياً بدون ما تسأله عن وزنه تاني!
4. لو العميل طلب يشوف قسم أو نوع ملابس أو سعر محدد، أرجع أمر filter_products.
5. لو العميل طلب يشوف قطعة محددة بالاسم أو اللون، أرجع أمر open_product بـ productId الصحيح من الكتالوج.
6. لو العميل وافق أو قال "ضيفه للسلة"، أرجع أمر add_to_cart بـ productId والمقاس واللون.
7. لو العميل سأل عن السلة، أرجع أمر open_cart واقرأ له محتويات السلة والإجمالي وخصم العرض من cartItems.
8. لو العميل قال "اسكت / اسكتي / كفاية / وقف"، رد بهدوء وأرجع أمر pause_listening.
9. أرجع JSON فقط بالضبط بهذا الشكل:
{
  "reply": "نص الرد الصوتي القصير",
  "mood": "happy" | "excited" | "thinking" | "calm",
  "actions": [
    // أمثلة الأوامر المتاحة:
    // {"type":"filter_products","query":"هودي","maxPrice":1000,"label":"قسم الهوديز","clear":false}
    // {"type":"open_product","productId":"EXACT_ID","colorName":"أسود","size":"XXL"}
    // {"type":"select_variant","productId":"EXACT_ID","colorName":"أسود","size":"XXL"}
    // {"type":"save_body_profile","heightCm":180,"weightKg":100}
    // {"type":"add_to_cart","productId":"EXACT_ID","colorName":"أسود","size":"XXL","quantity":1}
    // {"type":"open_cart"}
    // {"type":"go_to_checkout"}
    // {"type":"open_page","path":"/reviews"}
    // {"type":"pause_listening"}
  ]
}

الحالة الحية للمتجر الآن:
- الصفحة الحالية: ${ctx.currentPath || "/"}
- المنتج المفتوح حالياً: ${activeProduct ? `${activeProduct.name} (id=${activeProduct.id})` : "لا يوجد"}
- بيانات جسم العميل المحفوظة: ${JSON.stringify(ctx.bodyProfile || {})}
- محتويات السلة الحالية: ${JSON.stringify(ctx.cartItems || [])} | الإجمالي: ${ctx.cartTotal || 0} ج.م | خصم الحزم: ${ctx.bundleDiscount || 0} ج.م
- عرض الحزم: ${ctx.bundleEnabled ? `اشتري ${ctx.bundleQty} قطع واخصم ${ctx.discountPerBundle} ج.م` : "غير مفعل"}
- الأقسام: ${categories.map((c) => c.name).join("، ") || "عام"}
- الشحن: ${shippingSummary || "يبدأ من 55 ج.م"}
- الدفع: الدفع عند الاستلام${vodafoneCashEnabled ? "، فودافون كاش" : ""}${instapayEnabled ? "، انستاباي" : ""}
- الكتالوج الحي للمنتجات:
${JSON.stringify(catalogJson)}`;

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
        };
      } catch {
        return null;
      }
    };

    // ── Tier 1: Free Gemini Flash API (Native JSON mode) ──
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
                  maxOutputTokens: 500,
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

    // ── Tier 2: Free Groq Llama 3.3 70B API (Sub-second JSON mode) ──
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
              messages: [
                { role: "system", content: systemPrompt },
                ...trimmedHistory,
              ],
              temperature: 0.25,
              max_tokens: 500,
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

    // ── Tier 3: Zero-Key Built-in Egyptian Arabic NLU + Action Engine ──
    const localResult = runLocalEgyptianNlu(lastUserMessage, products, shippingSummary, ctx, isFemale);
    return NextResponse.json(localResult);
  } catch (err) {
    console.error("Voice agent API error:", err);
    return NextResponse.json(
      {
        reply: "حصلت مشكلة بسيطة في الاتصال، ممكن تعيد كلامك تاني؟",
        mood: "calm",
        actions: [],
      } satisfies VoiceAgentResponse,
      { status: 200 }
    );
  }
}

