"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { getCampaignBySlug } from "@/lib/firebase/firestore";
import { Loader2, Sparkles, ArrowLeft } from "lucide-react";
import Link from "next/link";

export default function CampaignRedirectPage() {
  const params = useParams();
  const router = useRouter();
  const code = (params?.code as string) || "";
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      router.replace("/");
      return;
    }

    let isMounted = true;

    async function handleRedirect() {
      try {
        const campaign = await getCampaignBySlug(code);

        if (!isMounted) return;

        if (!campaign) {
          // Campaign not found: redirect to home after a moment
          setError("لم يتم العثور على هذه الحملة، جاري توجيهك للمتجر...");
          setTimeout(() => {
            router.replace("/");
          }, 1500);
          return;
        }

        if (campaign.status === "paused") {
          setError("هذه الحملة الترويجية متوقفة حالياً، جاري توجيهك للمتجر...");
          setTimeout(() => {
            router.replace("/");
          }, 1500);
          return;
        }

        // Store campaign attribution in sessionStorage
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem("nxt_campaign_id", campaign.id);
            sessionStorage.setItem("nxt_campaign_name", campaign.name);
            sessionStorage.setItem("nxt_campaign_source", campaign.platform || "Direct");
            sessionStorage.setItem("nxt_campaign_medium", campaign.medium || "link");
            if (campaign.targetProductId) {
              sessionStorage.setItem("nxt_campaign_product_id", campaign.targetProductId);
            }
            if (campaign.targetProductName) {
              sessionStorage.setItem("nxt_campaign_product_name", campaign.targetProductName);
            }
            sessionStorage.setItem("nxt_is_campaign", "1");
          } catch (e) {
            console.error("Failed to set session storage:", e);
          }
        }

        // Construct target URL with clean query params
        const qParams = new URLSearchParams();
        qParams.set("utm_campaign", campaign.name);
        qParams.set("utm_source", campaign.platform || "Direct");
        qParams.set("utm_medium", campaign.medium || "link");
        qParams.set("camp_id", campaign.id);

        let targetPath = "/";
        if (campaign.targetType === "product" && campaign.targetProductId) {
          qParams.set("id", campaign.targetProductId);
          targetPath = `/products?${qParams.toString()}`;
        } else {
          targetPath = `/?${qParams.toString()}`;
        }

        // Instant seamless navigation
        window.location.replace(targetPath);
      } catch (err) {
        console.error("Error in campaign redirect:", err);
        if (isMounted) {
          window.location.replace("/");
        }
      }
    }

    handleRedirect();

    return () => {
      isMounted = false;
    };
  }, [code, router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-zinc-950 text-white px-4 text-center select-none">
      <div className="relative flex flex-col items-center max-w-sm w-full p-8 rounded-3xl bg-zinc-900/60 border border-zinc-800/80 shadow-2xl backdrop-blur-xl">
        {/* Animated Brand Glow */}
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-400 text-black flex items-center justify-center font-black text-2xl shadow-xl shadow-amber-500/20 mb-6 animate-pulse">
          <Sparkles size={28} />
        </div>

        <h1 className="text-xl font-black tracking-wide text-zinc-100">
          Luno Store
        </h1>

        {error ? (
          <div className="mt-4 space-y-4">
            <p className="text-xs text-amber-300 font-medium leading-relaxed">
              {error}
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white font-bold transition-colors"
            >
              <span>الانتقال للمتجر الآن</span>
              <ArrowLeft size={14} />
            </Link>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-center gap-2 text-zinc-400">
              <Loader2 size={16} className="animate-spin text-amber-400" />
              <p className="text-xs font-medium">جاري توجيهك لطلب العرض...</p>
            </div>
            <p className="text-[11px] text-zinc-500">لحظات وسننقلك لصفحتك المطلوبة</p>
          </div>
        )}
      </div>
    </div>
  );
}
