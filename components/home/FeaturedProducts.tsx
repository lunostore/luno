"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { ProductGrid } from "@/components/products/ProductGrid";
import type { Product } from "@/types/product";
import { getSiteSettings, type SiteSettings } from "@/lib/firebase/firestore";
import {
  FILTER_PRODUCTS_EVENT,
  normalizeArabicText,
  expandBilingualTerms,
  productHasSizeInStock,
  type StorefrontFilterPayload,
} from "@/features/voice-assistant/storefront-bus";

interface FeaturedProductsProps {
  products: Product[];
}

export function FeaturedProducts({ products }: FeaturedProductsProps) {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [activeFilter, setActiveFilter] = useState<StorefrontFilterPayload | null>(null);

  useEffect(() => {
    getSiteSettings()
      .then((data) => {
        if (data) setSettings(data);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    const handleVoiceFilter = (event: Event) => {
      const detail = (event as CustomEvent<StorefrontFilterPayload>).detail;
      if (!detail || detail.clear) {
        setActiveFilter(null);
      } else {
        setActiveFilter(detail);
      }
      const el = document.getElementById("products");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    window.addEventListener(FILTER_PRODUCTS_EVENT, handleVoiceFilter);
    return () => window.removeEventListener(FILTER_PRODUCTS_EVENT, handleVoiceFilter);
  }, []);

  const displayedProducts = useMemo(() => {
    if (!activeFilter) return products;

    const q = normalizeArabicText(activeFilter.query || "");
    const cat = normalizeArabicText(activeFilter.category || "");
    const colorQ = normalizeArabicText(activeFilter.color || "");
    const sizeQ = (activeFilter.size || "").trim();

    const filtered = products.filter((p) => {
      const effectivePrice = p.salePrice && p.salePrice < p.price ? p.salePrice : p.price;
      if (typeof activeFilter.maxPrice === "number" && effectivePrice > activeFilter.maxPrice) {
        return false;
      }
      if (typeof activeFilter.minPrice === "number" && effectivePrice < activeFilter.minPrice) {
        return false;
      }

      // Real in-stock Size Filter (handles 2XL <-> XXL, 3XL <-> XXXL accurately!)
      if (sizeQ) {
        const sizeCheck = productHasSizeInStock(p, sizeQ);
        if (!sizeCheck.available) return false;
      }

      const haystack = normalizeArabicText(
        [
          p.name,
          p.category,
          p.description,
          p.subtitle,
          p.material,
          p.fit,
          ...(p.variants?.map((v) => v.colorName) || []),
        ]
          .filter(Boolean)
          .join(" ")
      );

      // Bilingual Color Filter (أسود <-> Black, بيبي بلو <-> Baby Blue, etc.)
      if (colorQ) {
        const colorTerms = expandBilingualTerms(colorQ);
        if (!colorTerms.some((term) => haystack.includes(term))) {
          return false;
        }
      }

      // Bilingual Category Filter (تيشيرت <-> T-Shirt, هودي <-> Hoodie, etc.)
      if (cat) {
        const catTerms = expandBilingualTerms(cat);
        if (!catTerms.some((term) => haystack.includes(term))) {
          return false;
        }
      }

      // Bilingual Query Filter
      if (q) {
        const tokens = q.split(" ").filter((t) => t.length >= 2);
        if (tokens.length > 0) {
          const matchedAny = tokens.some((tok) => {
            const expanded = expandBilingualTerms(tok);
            return expanded.some((term) => haystack.includes(term));
          });
          if (!matchedAny) return false;
        }
      }

      return true;
    });

    return filtered;
  }, [products, activeFilter]);

  if (products.length === 0) return null;

  return (
    <section className="py-12 sm:py-20 md:py-28 px-2.5 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6 sm:mb-12 px-1 sm:px-0">
        <div>
          <motion.p
            className="text-[10px] sm:text-xs font-semibold tracking-widest uppercase text-gray-400 mb-1 sm:mb-2"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
          >
            {settings?.featuredSubtitle || "Curated for you"}
          </motion.p>
          <motion.h2
            className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-foreground"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
          >
            {activeFilter?.label || settings?.featuredTitle || "Our Collection"}
          </motion.h2>
        </div>

        {activeFilter && (
          <div
            dir="rtl"
            className="inline-flex items-center gap-2.5 self-start md:self-auto bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 px-4 py-2 rounded-full text-xs font-bold shadow-md"
          >
            <span>
              نتائج البحث الصوتي ({displayedProducts.length})
            </span>
            <button
              type="button"
              onClick={() => setActiveFilter(null)}
              className="inline-flex items-center gap-1 bg-white/15 dark:bg-zinc-900/15 hover:bg-white/25 dark:hover:bg-zinc-900/25 px-2.5 py-1 rounded-full transition-colors cursor-pointer"
            >
              <span>عرض الكل</span>
              <X size={12} />
            </button>
          </div>
        )}
      </div>

      {displayedProducts.length > 0 ? (
        <ProductGrid products={displayedProducts} columns={4} />
      ) : (
        <div
          dir="rtl"
          className="text-center py-16 px-4 rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40"
        >
          <p className="text-base font-bold text-foreground mb-2">
            لا توجد منتجات مطابقة لهذا الفلتر حالياً
          </p>
          <p className="text-xs text-muted-foreground mb-5">
            يمكنك عرض كل منتجات Luno Store أو سؤال المساعد الصوتي عن قطعة أخرى
          </p>
          <button
            type="button"
            onClick={() => setActiveFilter(null)}
            className="px-5 py-2.5 rounded-full bg-foreground text-background text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
          >
            عرض جميع المنتجات
          </button>
        </div>
      )}
    </section>
  );
}
