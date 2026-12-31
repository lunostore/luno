"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Mic,
  MicOff,
  Send,
  X,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  RotateCcw,
  UserRound,
  Square,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import {
  LunoVoiceMascot,
  type MascotState,
  type MascotLookDir,
} from "./LunoVoiceMascot";
import { useCart } from "@/features/cart/CartProvider";
import { useProductModal } from "@/features/product-modal/ProductModalProvider";
import { useBundleDiscount } from "@/hooks/useBundleDiscount";
import {
  subscribeToProducts,
  getProductById,
  logChatEvent,
} from "@/lib/firebase/firestore";
import {
  dispatchFilterProducts,
  dispatchSelectVariant,
  getStoredBodyProfile,
  saveStoredBodyProfile,
  recommendSizeForProduct,
  normalizeArabicText,
  type BodyProfile,
} from "@/features/voice-assistant/storefront-bus";
import type { Product } from "@/types/product";
import type { VoiceAction, VoiceAgentResponse } from "@/app/api/voice-agent/route";

interface VoiceMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actionBadge?: string;
}

type StageZone = "dock" | "browse" | "product" | "cart" | "checkout";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

const VOICE_GENDER_KEY = "luno_voice_copilot_gender_v1";
const GREETING_TEXT = "أهلاً بيك في Luno Store، تحب أجيبلك إيه؟";

const QUICK_SUGGESTIONS = [
  "وريني الهوديز اللي عندكم",
  "طولي 180 ووزني 100",
  "وريني السلة فيها إيه",
  "الشحن بكام؟",
];

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Live 5-Bar Voice Equalizer shown inside the floating pill while speaking or listening */
function VoiceEqualizer({ active, mode }: { active: boolean; mode: "speaking" | "listening" }) {
  const heights = mode === "speaking" ? [14, 22, 18, 24, 12] : [10, 16, 12, 18, 10];
  return (
    <div className="inline-flex items-center gap-[3px] h-5 px-1" aria-hidden="true">
      {heights.map((maxH, idx) => (
        <motion.span
          key={idx}
          className={`w-[3px] rounded-full ${
            mode === "listening"
              ? "bg-emerald-500"
              : "bg-zinc-900 dark:bg-[#D4B886]"
          }`}
          animate={
            active
              ? { height: [4, maxH, 6, maxH * 0.7, 4] }
              : { height: 4 }
          }
          transition={{
            duration: 0.42 + idx * 0.06,
            repeat: Infinity,
            ease: "easeInOut",
            delay: idx * 0.05,
          }}
        />
      ))}
    </div>
  );
}

export function LunoVoiceCopilot() {
  const router = useRouter();
  const pathname = usePathname();
  const { items: cartItems, totalPrice, addItem, openCart, closeCart } = useCart();
  const { openProduct, closeProduct, activeProductId } = useProductModal();
  const { bundleEnabled, bundleQty, discountPerBundle, totalDiscount } = useBundleDiscount();

  const [viewMode, setViewMode] = useState<"closed" | "expanded" | "mini">("closed");
  const [mascotState, setMascotState] = useState<MascotState>("idle");
  const [stageZone, setStageZone] = useState<StageZone>("dock");
  const [lookDir, setLookDir] = useState<MascotLookDir>("center");
  const [actionPulse, setActionPulse] = useState(0);
  const [isMobile, setIsMobile] = useState(false);

  const [voiceGender, setVoiceGender] = useState<"female" | "male">("female");
  const [isMuted, setIsMuted] = useState(false);
  const [isVoiceSessionActive, setIsVoiceSessionActive] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [inputText, setInputText] = useState("");
  const [liveSubtitle, setLiveSubtitle] = useState(GREETING_TEXT);
  const [lastActionBadge, setLastActionBadge] = useState<string | null>(null);
  const [bodyProfile, setBodyProfile] = useState<BodyProfile>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [hasGreeted, setHasGreeted] = useState(false);

  const [messages, setMessages] = useState<VoiceMessage[]>([
    {
      id: "init-welcome",
      role: "assistant",
      content: GREETING_TEXT,
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const clientTtsCacheRef = useRef<Map<string, string>>(new Map());
  const voiceSessionRef = useRef(false);
  const isMutedRef = useRef(false);
  const isProcessingRef = useRef(false);
  const messagesRef = useRef<VoiceMessage[]>(messages);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    voiceSessionRef.current = isVoiceSessionActive;
  }, [isVoiceSessionActive]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Viewport detection for safe screen-roaming coordinates on Mobile vs Desktop
  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateSize = () => setIsMobile(window.innerWidth < 768);
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Load persisted voice gender & body profile + check SpeechRecognition support
  useEffect(() => {
    if (typeof window === "undefined") return;
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    setBodyProfile(getStoredBodyProfile());
    try {
      const savedGender = localStorage.getItem(VOICE_GENDER_KEY);
      if (savedGender === "male" || savedGender === "female") {
        setVoiceGender(savedGender);
      }
    } catch {
      // ignore
    }
  }, []);

  // Pre-warm & cache the greeting WAV in background so first voice click plays in 0ms!
  useEffect(() => {
    const key = `${voiceGender}:${GREETING_TEXT}`;
    if (clientTtsCacheRef.current.has(key)) return;

    const timer = setTimeout(() => {
      fetch("/api/voice-tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: GREETING_TEXT, gender: voiceGender }),
      })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (blob && blob.size > 1000) {
            const url = URL.createObjectURL(blob);
            clientTtsCacheRef.current.set(key, url);
          }
        })
        .catch(() => {
          // silent background prewarm
        });
    }, 1200);

    return () => clearTimeout(timer);
  }, [voiceGender]);

  // Subscribe to live Firestore products for instant local add-to-cart & matching
  useEffect(() => {
    const unsub = subscribeToProducts((list) => {
      setProducts(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (viewMode === "expanded") {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, viewMode, interimTranscript]);

  const moveMascotToStage = useCallback((zone: StageZone, dir: MascotLookDir = "right") => {
    setStageZone(zone);
    setLookDir(dir);
    setActionPulse((p) => p + 1);
  }, []);

  const toggleVoiceGender = useCallback(() => {
    setVoiceGender((prev) => {
      const next = prev === "female" ? "male" : "female";
      try {
        localStorage.setItem(VOICE_GENDER_KEY, next);
      } catch {
        // ignore
      }
      toast.success(next === "female" ? "تم التبديل للصوت الأنثوي المصري" : "تم التبديل للصوت الذكوري المصري");
      return next;
    });
  }, []);

  // Stop any playing audio or speech synthesis immediately (Barge-In)
  const stopAudioPlayback = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setInterimTranscript("");
  }, []);

  // Cleanup everything on unmount
  useEffect(() => {
    const cacheMap = clientTtsCacheRef.current;
    return () => {
      stopAudioPlayback();
      stopListening();
      cacheMap.forEach((u) => URL.revokeObjectURL(u));
      cacheMap.clear();
    };
  }, [stopAudioPlayback, stopListening]);

  // Browser Web Speech fallback only if TTS server is unreachable
  const speakWithBrowserFallback = useCallback(
    (text: string, gender: "female" | "male", onFinished: () => void) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        onFinished();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const arVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("ar"));
        if (arVoices.length > 0) {
          utter.voice = arVoices[0];
          utter.lang = arVoices[0].lang;
        } else {
          utter.lang = "ar-EG";
        }
        utter.rate = 1.15;
        utter.pitch = gender === "female" ? 1.08 : 0.92;
        utter.onend = () => onFinished();
        utter.onerror = () => onFinished();
        window.speechSynthesis.speak(utter);
      } catch {
        onFinished();
      }
    },
    []
  );

  // Ultra-fast Egyptian Neural TTS with instant client RAM cache + snappy 1.06x playback
  const speakText = useCallback(
    async (text: string, gender: "female" | "male", onFinished?: () => void) => {
      const done = () => {
        setMascotState((prev) => (prev === "speaking" ? "idle" : prev));
        onFinished?.();
      };

      if (!text.trim() || isMutedRef.current) {
        done();
        return;
      }

      stopAudioPlayback();
      setMascotState("speaking");

      const cacheKey = `${gender}:${text.trim()}`;
      const playUrl = async (url: string) => {
        const audio = new Audio(url);
        audio.playbackRate = 1.06;
        audioRef.current = audio;
        audio.onended = () => {
          audioRef.current = null;
          done();
        };
        audio.onerror = () => {
          audioRef.current = null;
          speakWithBrowserFallback(text, gender, done);
        };
        await audio.play();
      };

      // Instant 0ms hit from client memory cache!
      const cachedUrl = clientTtsCacheRef.current.get(cacheKey);
      if (cachedUrl) {
        try {
          await playUrl(cachedUrl);
          return;
        } catch {
          // fall through to fresh fetch
        }
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;

      try {
        const res = await fetch("/api/voice-tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, gender }),
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }

        const blob = await res.blob();
        if (controller.signal.aborted) return;

        const url = URL.createObjectURL(blob);
        // Keep last 30 replies in instant memory cache
        if (clientTtsCacheRef.current.size >= 30) {
          const oldest = clientTtsCacheRef.current.keys().next().value;
          if (oldest) {
            const oldUrl = clientTtsCacheRef.current.get(oldest);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            clientTtsCacheRef.current.delete(oldest);
          }
        }
        clientTtsCacheRef.current.set(cacheKey, url);

        await playUrl(url);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        speakWithBrowserFallback(text, gender, done);
      }
    },
    [stopAudioPlayback, speakWithBrowserFallback]
  );

  // Execute storefront control actions + fly the Mascot smoothly to match every action!
  const executeStoreActions = useCallback(
    async (actions: VoiceAction[]): Promise<{ paused: boolean; badge?: string }> => {
      let paused = false;
      let badge: string | undefined;

      for (const action of actions) {
        switch (action.type) {
          case "pause_listening": {
            paused = true;
            setIsVoiceSessionActive(false);
            voiceSessionRef.current = false;
            moveMascotToStage("dock", "center");
            badge = "تم إيقاف الاستماع مؤقتاً";
            break;
          }

          case "save_body_profile": {
            const updated = saveStoredBodyProfile({
              heightCm: action.heightCm,
              weightKg: action.weightKg,
            });
            setBodyProfile(updated);
            setActionPulse((p) => p + 1);
            const parts = [
              updated.heightCm ? `${updated.heightCm} سم` : null,
              updated.weightKg ? `${updated.weightKg} كجم` : null,
            ].filter(Boolean);
            badge = `مقاسك محفوظ (${parts.join(" • ")})`;
            break;
          }

          case "filter_products": {
            closeProduct();
            closeCart();
            if (pathname !== "/") {
              router.push("/");
              setTimeout(() => {
                dispatchFilterProducts({
                  query: action.query,
                  category: action.category,
                  maxPrice: action.maxPrice,
                  minPrice: action.minPrice,
                  label: action.label,
                  clear: action.clear,
                });
              }, 260);
            } else {
              dispatchFilterProducts({
                query: action.query,
                category: action.category,
                maxPrice: action.maxPrice,
                minPrice: action.minPrice,
                label: action.label,
                clear: action.clear,
              });
            }
            setViewMode("mini");
            moveMascotToStage(action.clear ? "dock" : "browse", "right");
            badge = action.clear ? "عرض جميع المنتجات" : action.label || "تم تصفية المنتجات";
            break;
          }

          case "open_product": {
            closeCart();
            openProduct(action.productId);
            setViewMode("mini");
            moveMascotToStage("product", "right");
            if (action.colorName || action.size) {
              setTimeout(() => {
                dispatchSelectVariant({
                  productId: action.productId,
                  colorName: action.colorName,
                  size: action.size,
                });
              }, 340);
            }
            logChatEvent("product_recommended", { productId: action.productId });
            badge = action.size ? `فتح المنتج • مقاس ${action.size}` : "تم فتح المنتج";
            break;
          }

          case "select_variant": {
            dispatchSelectVariant({
              productId: action.productId,
              colorName: action.colorName,
              size: action.size,
            });
            setActionPulse((p) => p + 1);
            badge = action.size ? `تم اختيار المقاس ${action.size}` : "تم تحديث الخيار";
            break;
          }

          case "add_to_cart": {
            let targetProduct =
              products.find((p) => p.id === action.productId) ||
              (activeProductId ? products.find((p) => p.id === activeProductId) : undefined);

            if (!targetProduct && action.productId) {
              targetProduct = (await getProductById(action.productId)) || undefined;
            }

            if (targetProduct) {
              const matchedVariant = action.colorName
                ? targetProduct.variants?.find((v) =>
                    normalizeArabicText(v.colorName).includes(normalizeArabicText(action.colorName || ""))
                  ) || targetProduct.variants?.[0]
                : targetProduct.variants?.[0];

              const colorObj = matchedVariant
                ? {
                    name: matchedVariant.colorName || "افتراضي",
                    hex: matchedVariant.colorHex || "#000000",
                    image: matchedVariant.image || targetProduct.mainImage || "",
                  }
                : {
                    name: "افتراضي",
                    hex: "#000000",
                    image: targetProduct.mainImage || "",
                  };

              const profileNow = getStoredBodyProfile();
              const chosenSize =
                action.size ||
                recommendSizeForProduct(profileNow, targetProduct) ||
                matchedVariant?.sizes?.find((s) => s.stock > 0)?.size ||
                matchedVariant?.sizes?.[0]?.size ||
                "L";

              addItem(targetProduct, action.quantity || 1, chosenSize, colorObj);
              toast.success(`تمت إضافة ${targetProduct.name} (${chosenSize}) إلى السلة`);
              logChatEvent("add_to_cart_click", {
                productId: targetProduct.id,
                productName: targetProduct.name,
                selectedColor: colorObj.name,
                selectedSize: chosenSize,
              });
              moveMascotToStage("cart", "up");
              badge = `أُضيف للسلة (${chosenSize})`;
            }
            break;
          }

          case "open_cart": {
            closeProduct();
            openCart();
            setViewMode("mini");
            moveMascotToStage("cart", "right");
            badge = "تم فتح السلة";
            break;
          }

          case "go_to_checkout": {
            closeProduct();
            closeCart();
            router.push("/checkout");
            setViewMode("mini");
            moveMascotToStage("checkout", "up");
            badge = "الانتقال لإتمام الطلب";
            break;
          }

          case "open_page": {
            closeProduct();
            closeCart();
            if (action.path && action.path.startsWith("/")) {
              router.push(action.path);
              setViewMode("mini");
              moveMascotToStage("browse", "up");
              badge = "تم فتح الصفحة";
            }
            break;
          }
        }
      }

      return { paused, badge };
    },
    [
      products,
      activeProductId,
      pathname,
      router,
      openProduct,
      closeProduct,
      addItem,
      openCart,
      closeCart,
      moveMascotToStage,
    ]
  );

  const startListeningRef = useRef<() => void>(() => {});

  // Core send message handler (works for both Voice transcript & Typed input)
  const handleUserTurn = useCallback(
    async (rawText: string, fromVoice: boolean) => {
      const clean = rawText.trim();
      if (!clean || isProcessingRef.current) return;

      isProcessingRef.current = true;
      stopListening();
      stopAudioPlayback();

      const userMsg: VoiceMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: clean,
      };
      const nextHistory = [...messagesRef.current, userMsg];
      setMessages(nextHistory);
      setInputText("");
      setMascotState("thinking");
      setLiveSubtitle(clean);
      setLastActionBadge(null);

      logChatEvent("user_message", { messageText: `[Voice] ${clean}` });

      try {
        const res = await fetch("/api/voice-agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextHistory.slice(-8).map((m) => ({ role: m.role, content: m.content })),
            context: {
              currentPath: pathname || "/",
              activeProductId,
              cartItems: cartItems.map((i) => ({
                productId: i.product.id,
                name: i.product.name,
                price:
                  i.product.salePrice && i.product.salePrice < i.product.price
                    ? i.product.salePrice
                    : i.product.price,
                quantity: i.quantity,
                size: i.selectedSize,
                color: i.selectedColor?.name || "افتراضي",
              })),
              cartTotal: totalPrice,
              bundleDiscount: totalDiscount,
              bundleEnabled,
              bundleQty,
              discountPerBundle,
              bodyProfile: getStoredBodyProfile(),
              voiceGender,
            },
          }),
        });

        const data = (await res.json()) as VoiceAgentResponse;
        const replyText = data.reply || GREETING_TEXT;
        const actions = Array.isArray(data.actions) ? data.actions : [];

        // Execute live storefront actions & fly mascot IMMEDIATELY (0ms wait!)
        const { paused, badge } = await executeStoreActions(actions);
        if (badge) setLastActionBadge(badge);

        const botMsg: VoiceMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: replyText,
          actionBadge: badge,
        };
        setMessages((prev) => [...prev, botMsg]);
        setLiveSubtitle(replyText);

        isProcessingRef.current = false;

        // Speak response aloud, then hand off back to mic almost instantaneously (40ms!)
        await speakText(replyText, voiceGender, () => {
          if (!paused && (fromVoice || voiceSessionRef.current)) {
            setTimeout(() => {
              if (voiceSessionRef.current && !isProcessingRef.current) {
                startListeningRef.current();
              }
            }, 40);
          } else {
            setMascotState(data.mood === "excited" ? "excited" : "idle");
          }
        });
      } catch {
        isProcessingRef.current = false;
        const fallbackText = "حصلت مشكلة بسيطة، ممكن تعيد كلامك؟";
        setLiveSubtitle(fallbackText);
        setMascotState("calm");
      }
    },
    [
      pathname,
      activeProductId,
      cartItems,
      totalPrice,
      totalDiscount,
      bundleEnabled,
      bundleQty,
      discountPerBundle,
      voiceGender,
      stopListening,
      stopAudioPlayback,
      executeStoreActions,
      speakText,
    ]
  );

  // Start SpeechRecognition (auto-loops hands-free via speakText onFinished)
  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      toast.error("المتصفح الحالي لا يدعم المايك الصوتي. يمكنك الكتابة وسأتحكم بالموقع أيضاً!");
      setIsVoiceSessionActive(false);
      voiceSessionRef.current = false;
      return;
    }

    stopAudioPlayback();
    stopListening();

    const recognition = new Ctor();
    recognition.lang = "ar-EG";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalBuffer = "";

    recognition.onstart = () => {
      setMascotState("listening");
      setLookDir("center");
      setInterimTranscript("");
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalBuffer += (finalBuffer ? " " : "") + chunk;
        } else {
          interim += chunk;
        }
      }
      const preview = (finalBuffer || interim).trim();
      setInterimTranscript(preview);
      if (preview) {
        setLiveSubtitle(preview);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        toast.error("برجاء السماح بالوصول للميكروفون من إعدادات المتصفح.");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
        setMascotState("idle");
      } else if (event.error === "no-speech") {
        setMascotState("idle");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      const captured = finalBuffer.trim();
      setInterimTranscript("");
      if (captured) {
        void handleUserTurn(captured, true);
      } else {
        setMascotState("idle");
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setMascotState("idle");
    }
  }, [stopAudioPlayback, stopListening, handleUserTurn]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Primary "Tap to Talk" / Instant Barge-In trigger
  const handleToggleVoiceCall = useCallback(() => {
    // If assistant is currently speaking -> instant Barge-In!
    if (mascotState === "speaking") {
      stopAudioPlayback();
      setIsVoiceSessionActive(true);
      voiceSessionRef.current = true;
      startListening();
      return;
    }

    // If already listening -> pause listening
    if (mascotState === "listening") {
      stopListening();
      setIsVoiceSessionActive(false);
      voiceSessionRef.current = false;
      setMascotState("idle");
      return;
    }

    // Start hands-free voice call mode + collapse to compact roaming pill
    setIsVoiceSessionActive(true);
    voiceSessionRef.current = true;
    setViewMode("mini");
    moveMascotToStage("browse", "right");
    logChatEvent("chat_started");

    if (!hasGreeted) {
      setHasGreeted(true);
      setLiveSubtitle(GREETING_TEXT);
      void speakText(GREETING_TEXT, voiceGender, () => {
        if (voiceSessionRef.current) {
          startListening();
        }
      });
    } else {
      startListening();
    }
  }, [
    mascotState,
    hasGreeted,
    voiceGender,
    stopAudioPlayback,
    stopListening,
    speakText,
    startListening,
    moveMascotToStage,
  ]);

  const handleCloseAll = useCallback(() => {
    stopAudioPlayback();
    stopListening();
    setIsVoiceSessionActive(false);
    voiceSessionRef.current = false;
    setMascotState("idle");
    setStageZone("dock");
    setLookDir("center");
    setViewMode("closed");
  }, [stopAudioPlayback, stopListening]);

  const handleResetConversation = useCallback(() => {
    stopAudioPlayback();
    stopListening();
    setIsVoiceSessionActive(false);
    voiceSessionRef.current = false;
    setMascotState("idle");
    setStageZone("dock");
    setLookDir("center");
    setLastActionBadge(null);
    setLiveSubtitle(GREETING_TEXT);
    setMessages([
      {
        id: "init-welcome",
        role: "assistant",
        content: GREETING_TEXT,
      },
    ]);
    dispatchFilterProducts({ clear: true });
  }, [stopAudioPlayback, stopListening]);

  // Dynamic GPU-accelerated viewport roaming coordinates (only active in Mini roaming mode!)
  const getRoamingOffset = () => {
    if (viewMode !== "mini") return { x: 0, y: 0 };
    if (isMobile) {
      switch (stageZone) {
        case "browse":
          return { x: 16, y: -52 };
        case "product":
          return { x: 12, y: -74 };
        case "cart":
          return { x: 10, y: -60 };
        case "checkout":
          return { x: 0, y: -32 };
        default:
          return { x: 0, y: 0 };
      }
    }
    switch (stageZone) {
      case "browse":
        return { x: 240, y: -96 };
      case "product":
        return { x: 42, y: -185 };
      case "cart":
        return { x: 96, y: -135 };
      case "checkout":
        return { x: 0, y: -48 };
      default:
        return { x: 0, y: 0 };
    }
  };

  const targetOffset = getRoamingOffset();

  const statusLabel =
    mascotState === "listening"
      ? "بيسمعك..."
      : mascotState === "speaking"
        ? "بيتكلم..."
        : mascotState === "thinking"
          ? "بيجهزلك..."
          : isVoiceSessionActive
            ? "جاهز"
            : "مساعد لونو الصوتي";

  return (
    <motion.div
      drag={viewMode === "mini"}
      dragMomentum={false}
      dragElastic={0.12}
      animate={{
        x: targetOffset.x,
        y: targetOffset.y,
      }}
      transition={{
        type: "spring",
        stiffness: 200,
        damping: 20,
        mass: 0.72,
      }}
      className="fixed bottom-5 left-4 sm:bottom-6 sm:left-6 z-[10050] select-none pointer-events-none flex flex-col items-start gap-2.5 will-change-transform"
    >
      {/* ── STATE 3: COMPACT ROAMING CO-BROWSING FLOATING PILL (MINI MODE) ── */}
      <AnimatePresence>
        {viewMode === "mini" && (
          <motion.div
            key="luno-voice-mini"
            dir="rtl"
            initial={{ opacity: 0, y: 16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 380, damping: 26 }}
            className="pointer-events-auto w-[285px] sm:w-[325px] rounded-2xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_20px_50px_rgba(0,0,0,0.24)] p-3.5 text-right cursor-grab active:cursor-grabbing"
          >
            {/* Mini Top Status & Live Equalizer */}
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                {mascotState === "speaking" || mascotState === "listening" ? (
                  <VoiceEqualizer
                    active={true}
                    mode={mascotState === "listening" ? "listening" : "speaking"}
                  />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      mascotState === "thinking" ? "bg-amber-500 animate-pulse" : "bg-zinc-400"
                    }`}
                  />
                )}
                <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-200 truncate">
                  {statusLabel}
                </span>
              </div>

              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={toggleVoiceGender}
                  title="تبديل نوع الصوت (أنثوي / ذكوري)"
                  className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  {voiceGender === "female" ? "أنثوي" : "ذكوري"}
                </button>

                {mascotState === "speaking" && (
                  <button
                    type="button"
                    onClick={handleToggleVoiceCall}
                    title="قاطع وتكلم"
                    className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Square size={11} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setStageZone("dock");
                    setViewMode("expanded");
                  }}
                  title="توسيع نافذة المساعد"
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <Maximize2 size={13} />
                </button>

                <button
                  type="button"
                  onClick={handleCloseAll}
                  title="إغلاق"
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            {/* Live Subtitle Text */}
            <p className="text-xs sm:text-[13px] leading-relaxed font-semibold text-zinc-800 dark:text-zinc-100 line-clamp-3">
              {interimTranscript || liveSubtitle}
            </p>

            {/* Executed Action Badge */}
            {lastActionBadge && (
              <motion.div
                key={lastActionBadge + actionPulse}
                initial={{ opacity: 0, scale: 0.9, y: 4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold"
              >
                <CheckCircle2 size={11} />
                <span>{lastActionBadge}</span>
              </motion.div>
            )}

            {/* Quick Mic / Interrupt Footer */}
            <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleToggleVoiceCall}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                  mascotState === "listening"
                    ? "bg-emerald-600 text-white"
                    : mascotState === "speaking"
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                      : "bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100"
                }`}
              >
                {mascotState === "listening" ? (
                  <>
                    <MicOff size={12} />
                    <span>إيقاف المايك</span>
                  </>
                ) : mascotState === "speaking" ? (
                  <>
                    <Mic size={12} />
                    <span>قاطع واتكلم</span>
                  </>
                ) : (
                  <>
                    <Mic size={12} />
                    <span>اضغط واتكلم</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isMuted;
                  setIsMuted(next);
                  if (next) stopAudioPlayback();
                }}
                title={isMuted ? "تشغيل الصوت" : "كتم الصوت"}
                className="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── STATE 2: EXPANDED VOICE & CO-BROWSING CARD ── */}
      <AnimatePresence>
        {viewMode === "expanded" && (
          <motion.div
            key="luno-voice-expanded"
            dir="rtl"
            initial={{ opacity: 0, y: 20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 340, damping: 26 }}
            className="pointer-events-auto w-[92vw] sm:w-[365px] max-h-[82vh] flex flex-col rounded-3xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_24px_65px_rgba(0,0,0,0.28)] overflow-hidden"
          >
            {/* Header Bar */}
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleVoiceGender}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-[11px] font-bold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
                  title="تبديل نوع الصوت"
                >
                  <UserRound size={12} />
                  <span>{voiceGender === "female" ? "صوت أنثوي" : "صوت ذكوري"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    if (next) stopAudioPlayback();
                  }}
                  title={isMuted ? "تشغيل الصوت" : "كتم الصوت"}
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleResetConversation}
                  title="محادثة جديدة"
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <RotateCcw size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("mini")}
                  title="تصغير لفقاعة متحركة"
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <Minimize2 size={13} />
                </button>
                <button
                  type="button"
                  onClick={handleCloseAll}
                  title="إغلاق"
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Hero Mascot Section */}
            <div className="px-5 pt-5 pb-4 text-center flex flex-col items-center bg-gradient-to-b from-zinc-50/90 to-transparent dark:from-zinc-900/50 dark:to-transparent">
              <h3 className="text-base font-black text-zinc-900 dark:text-white tracking-tight">
                أهلاً بيك في LUNO Store
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 mb-3">
                قولي بتدور على إيه وأنا أفتحهولك وأختارلك مقاسك
              </p>

              <button
                type="button"
                onClick={handleToggleVoiceCall}
                className="relative group focus:outline-none cursor-pointer my-1"
                aria-label="تحدث مع مساعد لونو الصوتي"
              >
                <LunoVoiceMascot
                  state={mascotState}
                  size="lg"
                  lookDir={lookDir}
                  actionPulse={actionPulse}
                />
              </button>

              <button
                type="button"
                onClick={handleToggleVoiceCall}
                className={`mt-2.5 inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer shadow-sm ${
                  mascotState === "listening"
                    ? "bg-emerald-600 text-white"
                    : mascotState === "speaking"
                      ? "bg-rose-600 text-white"
                      : "bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                }`}
              >
                {mascotState === "listening" ? (
                  <>
                    <MicOff size={14} />
                    <span>بيسمعك... اضغط للإيقاف</span>
                  </>
                ) : mascotState === "speaking" ? (
                  <>
                    <Square size={12} />
                    <span>بيتكلم... اضغط للمقاطعة</span>
                  </>
                ) : (
                  <>
                    <Mic size={14} />
                    <span>{speechSupported ? "اضغط واتكلم معايا" : "المتصفح يدعم الكتابة فقط"}</span>
                  </>
                )}
              </button>

              {(bodyProfile.heightCm || bodyProfile.weightKg) && (
                <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
                  <span>مقاسك المحفوظ:</span>
                  {bodyProfile.heightCm && <span>{bodyProfile.heightCm} سم</span>}
                  {bodyProfile.heightCm && bodyProfile.weightKg && <span>•</span>}
                  {bodyProfile.weightKg && <span>{bodyProfile.weightKg} كجم</span>}
                </div>
              )}
            </div>

            {/* Quick Suggestion Chips */}
            {messages.length <= 2 && (
              <div className="px-4 pb-3 flex flex-wrap justify-center gap-1.5">
                {QUICK_SUGGESTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void handleUserTurn(chip, false)}
                    className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200/70 dark:border-zinc-800 transition-colors cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Compact Conversation Log */}
            <div className="flex-1 min-h-[96px] max-h-[190px] overflow-y-auto px-4 py-2 space-y-2 border-t border-zinc-100 dark:border-zinc-800/70 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-start" : "items-end"}`}
                >
                  <div
                    className={`max-w-[88%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed font-medium ${
                      msg.role === "user"
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 rounded-br-sm"
                        : "bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 rounded-bl-sm"
                    }`}
                  >
                    {msg.content}
                  </div>
                  {msg.actionBadge && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={10} />
                      {msg.actionBadge}
                    </span>
                  )}
                </div>
              ))}

              {interimTranscript && (
                <div className="flex justify-start">
                  <div className="max-w-[88%] px-3 py-1.5 rounded-2xl text-xs bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {interimTranscript}...
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Text + Voice Input Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleUserTurn(inputText, false);
              }}
              className="p-3 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center gap-2 bg-white dark:bg-zinc-950"
            >
              <button
                type="button"
                onClick={handleToggleVoiceCall}
                title="تحدث بالصوت"
                className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-all cursor-pointer ${
                  mascotState === "listening"
                    ? "bg-emerald-600 text-white"
                    : "bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                }`}
              >
                {mascotState === "listening" ? <MicOff size={15} /> : <Mic size={15} />}
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="اكتب سؤالك أو اتكلم..."
                className="flex-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-full px-3.5 py-2 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-white"
              />

              <button
                type="submit"
                disabled={!inputText.trim() || mascotState === "thinking"}
                title="إرسال"
                className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 flex items-center justify-center flex-shrink-0 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Send size={14} className="rtl:scale-x-[-1]" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── FLOATING MARSHMALLOW MASCOT LAUNCHER / ROAMING AVATAR ── */}
      <motion.div
        className="pointer-events-auto relative flex items-center gap-2.5"
        animate={
          mascotState === "speaking" && viewMode === "mini"
            ? { x: [0, 8, -4, 6, 0], y: [0, -5, 2, -4, 0] }
            : { x: 0, y: 0 }
        }
        transition={{
          duration: 2.2,
          repeat: mascotState === "speaking" && viewMode === "mini" ? Infinity : 0,
          ease: "easeInOut",
        }}
      >
        <motion.button
          type="button"
          onClick={() => {
            if (viewMode === "closed") {
              setViewMode("expanded");
            } else if (viewMode === "mini") {
              handleToggleVoiceCall();
            } else {
              setViewMode("mini");
            }
          }}
          whileHover={{ scale: 1.09 }}
          whileTap={{ scale: 0.92 }}
          aria-label="مساعد لونو الصوتي"
          className="relative group flex items-center justify-center rounded-full focus:outline-none cursor-pointer"
        >
          <LunoVoiceMascot
            state={viewMode === "closed" ? "idle" : mascotState}
            size="md"
            lookDir={lookDir}
            actionPulse={actionPulse}
          />

          <span
            className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full flex items-center justify-center border-2 border-white dark:border-zinc-950 shadow-md transition-colors ${
              mascotState === "listening"
                ? "bg-emerald-500 text-white"
                : mascotState === "speaking"
                  ? "bg-rose-500 text-white"
                  : "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
            }`}
          >
            {mascotState === "listening" ? <Mic size={11} /> : <Volume2 size={11} />}
          </span>
        </motion.button>

        {viewMode === "closed" && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 1.0 }}
            onClick={() => setViewMode("expanded")}
            dir="rtl"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border border-zinc-200 dark:border-zinc-800 shadow-lg text-xs font-bold text-zinc-900 dark:text-white hover:scale-[1.03] transition-transform cursor-pointer"
          >
            <Mic size={13} className="text-zinc-700 dark:text-zinc-300" />
            <span>اتكلم مع مساعد لونو</span>
          </motion.button>
        )}
      </motion.div>
    </motion.div>
  );
}
