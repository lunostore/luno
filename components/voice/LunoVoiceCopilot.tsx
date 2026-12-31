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
  Terminal,
  Copy,
  Play,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  LunoVoiceMascot,
  type MascotState,
  type MascotLookDir,
  type MascotTrick,
} from "./LunoVoiceMascot";
import { useCart } from "@/features/cart/CartProvider";
import { useProductModal } from "@/features/product-modal/ProductModalProvider";
import { useBundleDiscount } from "@/hooks/useBundleDiscount";
import {
  subscribeToProducts,
  getProductById,
  logChatEvent,
  createSystemErrorLog,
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

interface VoiceDiagnosticLog {
  id: string;
  time: string;
  tag: "MIC" | "AGENT" | "TTS" | "AUDIO" | "ACTION" | "ERR";
  message: string;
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
const MASCOT_NAME = "لوني";
const GREETING_TEXT = "أهلاً بيك في Luno Store! أنا لوني، تحب أجيبلك إيه؟";
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

const QUICK_SUGGESTIONS = [
  "إيه المنتجات اللي عندكم؟",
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

function formatNowTime(): string {
  const d = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** Live 5-Bar Voice Equalizer shown inside the floating pill while speaking or listening */
function VoiceEqualizer({ active, mode }: { active: boolean; mode: "speaking" | "listening" }) {
  const heights = mode === "speaking" ? [14, 22, 18, 24, 12] : [10, 17, 13, 19, 11];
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
              ? { height: [4, maxH, 6, maxH * 0.72, 4] }
              : { height: 4 }
          }
          transition={{
            duration: 0.44 + idx * 0.06,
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
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<VoiceDiagnosticLog[]>([]);
  const [mascotState, setMascotState] = useState<MascotState>("idle");
  const [roamPos, setRoamPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [flyTilt, setFlyTilt] = useState(0);
  const [trick, setTrick] = useState<MascotTrick>("none");
  const [lookDir, setLookDir] = useState<MascotLookDir>("center");
  const [actionPulse, setActionPulse] = useState(0);
  const [viewport, setViewport] = useState({ w: 1200, h: 800 });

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

  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechBufferRef = useRef<string>("");
  const ttsAbortRef = useRef<AbortController | null>(null);
  const clientTtsCacheRef = useRef<Map<string, string>>(new Map());
  const voiceSessionRef = useRef(false);
  const isMutedRef = useRef(false);
  const isProcessingRef = useRef(false);
  const isDraggingRef = useRef(false);
  const roamPosRef = useRef({ x: 0, y: 0 });
  const roamStepRef = useRef(0);
  const lastSpokenUserTextRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const messagesRef = useRef<VoiceMessage[]>(messages);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const triggerTrick = useCallback((nextTrick: MascotTrick, durationMs = 850) => {
    setTrick(nextTrick);
    setTimeout(() => {
      setTrick((curr) => (curr === nextTrick ? "none" : curr));
    }, durationMs);
  }, []);

  // Smoothly fly Luni to any viewport-safe coordinate with flight banking + eye tracking!
  const flyMascotTo = useCallback(
    (targetX: number, targetY: number, landingTrick: MascotTrick = "hop") => {
      const isMob = viewport.w < 768;
      const maxX = Math.max(0, viewport.w - (isMob ? 320 : 390));
      const maxUp = Math.max(40, viewport.h - (isMob ? 300 : 340));

      const clampedX = Math.max(0, Math.min(targetX, maxX));
      const clampedY = Math.min(0, Math.max(targetY, -maxUp));

      const dx = clampedX - roamPosRef.current.x;
      if (Math.abs(dx) > 12) {
        setFlyTilt(dx > 0 ? 13 : -13);
        setLookDir(dx > 0 ? "right" : "left");
        setTimeout(() => setFlyTilt(0), 680);
      } else {
        setLookDir(clampedY < roamPosRef.current.y ? "up" : "center");
      }

      roamPosRef.current = { x: clampedX, y: clampedY };
      setRoamPos({ x: clampedX, y: clampedY });
      setActionPulse((p) => p + 1);
      if (landingTrick !== "none") {
        setTimeout(() => triggerTrick(landingTrick, 750), 380);
      }
    },
    [viewport.w, viewport.h, triggerTrick]
  );

  // Move Luni to a semantic storefront stage
  const moveMascotToStage = useCallback(
    (zone: StageZone, landingTrick: MascotTrick = "hop") => {
      const isMob = viewport.w < 768;
      if (zone === "dock") {
        flyMascotTo(0, 0, "none");
        setLookDir("center");
        return;
      }
      if (isMob) {
        const mobMap: Record<Exclude<StageZone, "dock">, { x: number; y: number }> = {
          browse: { x: 24, y: -70 },
          product: { x: 18, y: -115 },
          cart: { x: 14, y: -85 },
          checkout: { x: 6, y: -42 },
        };
        const pt = mobMap[zone];
        flyMascotTo(pt.x, pt.y, landingTrick);
        return;
      }
      const deskMap: Record<Exclude<StageZone, "dock">, { x: number; y: number }> = {
        browse: { x: Math.round(viewport.w * 0.28), y: -135 },
        product: { x: Math.round(viewport.w * 0.06), y: -230 },
        cart: { x: Math.round(viewport.w * 0.14), y: -175 },
        checkout: { x: 16, y: -64 },
      };
      const pt = deskMap[zone];
      flyMascotTo(pt.x, pt.y, landingTrick);
    },
    [viewport.w, flyMascotTo]
  );

  // ── Autonomous Playful Screen Roaming (Luni plays & glides around the screen!) ──
  useEffect(() => {
    if (viewMode !== "mini" || showLogs) return;
    // Stay focused & still when actively listening to the user
    if (mascotState === "listening") {
      setFlyTilt(0);
      setLookDir("center");
      return;
    }

    const interval = setInterval(() => {
      if (isDraggingRef.current || isProcessingRef.current) return;
      const isMob = viewport.w < 768;

      const desktopWaypoints = [
        { x: Math.round(viewport.w * 0.34), y: -110, t: "wave" as MascotTrick },
        { x: Math.round(viewport.w * 0.52), y: -210, t: "wink" as MascotTrick },
        { x: Math.round(viewport.w * 0.18), y: -250, t: "hop" as MascotTrick },
        { x: Math.round(viewport.w * 0.44), y: -80, t: "wink" as MascotTrick },
        { x: Math.round(viewport.w * 0.08), y: -155, t: "wave" as MascotTrick },
      ];
      const mobileWaypoints = [
        { x: 26, y: -65, t: "wink" as MascotTrick },
        { x: 12, y: -120, t: "hop" as MascotTrick },
        { x: 30, y: -90, t: "wave" as MascotTrick },
        { x: 8, y: -45, t: "wink" as MascotTrick },
      ];

      const list = isMob ? mobileWaypoints : desktopWaypoints;
      const next = list[roamStepRef.current % list.length];
      roamStepRef.current += 1;
      flyMascotTo(next.x, next.y, next.t);
    }, mascotState === "speaking" ? 3600 : 5400);

    return () => clearInterval(interval);
  }, [viewMode, mascotState, showLogs, viewport.w, flyMascotTo]);

  // Occasional cute idle wink/wave even when closed so Luni feels alive!
  useEffect(() => {
    if (viewMode !== "closed") return;
    const id = setInterval(() => {
      triggerTrick(Math.random() > 0.5 ? "wink" : "wave", 900);
    }, 6500);
    return () => clearInterval(id);
  }, [viewMode, triggerTrick]);

  // ── Full Diagnostic Logger ──
  const addLog = useCallback((tag: VoiceDiagnosticLog["tag"], message: string, reportToDb = false) => {
    const entry: VoiceDiagnosticLog = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatNowTime(),
      tag,
      message,
    };

    if (typeof window !== "undefined") {
      const w = window as unknown as { __LUNO_VOICE_LOGS__?: VoiceDiagnosticLog[] };
      if (!Array.isArray(w.__LUNO_VOICE_LOGS__)) w.__LUNO_VOICE_LOGS__ = [];
      w.__LUNO_VOICE_LOGS__.push(entry);
      if (w.__LUNO_VOICE_LOGS__.length > 100) w.__LUNO_VOICE_LOGS__.shift();
    }

    if (tag === "ERR") {
      console.error(`[Luni:${tag}] ${message}`);
      if (reportToDb) {
        createSystemErrorLog({
          message: `[LuniVoice] ${message}`,
          context: "LunoVoiceCopilot",
          url: typeof window !== "undefined" ? window.location.href : "",
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        }).catch(() => {});
      }
    } else {
      console.log(`[Luni:${tag}] ${message}`);
    }

    setLogs((prev) => [...prev.slice(-49), entry]);
  }, []);

  const unlockAudioOnGesture = useCallback(() => {
    if (typeof window === "undefined") return;
    if (!sharedAudioRef.current) {
      sharedAudioRef.current = new Audio();
      sharedAudioRef.current.preload = "auto";
    }
    if (audioUnlockedRef.current) return;

    try {
      const audio = sharedAudioRef.current;
      audio.src = SILENT_WAV_DATA_URI;
      audio.muted = false;
      audio.volume = 1.0;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            audio.pause();
            audio.currentTime = 0;
            audioUnlockedRef.current = true;
            addLog("AUDIO", "تم فتح قفل الصوت بالمتصفح بنجاح (Audio Unlocked)");
          })
          .catch((e) => {
            addLog("ERR", `فشل فتح قفل الصوت: ${e instanceof Error ? e.message : String(e)}`);
          });
      }
    } catch (e) {
      addLog("ERR", `خطأ فتح الصوت: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [addLog]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    voiceSessionRef.current = isVoiceSessionActive;
  }, [isVoiceSessionActive]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateSize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const supported = Boolean(getSpeechRecognitionCtor());
    setSpeechSupported(supported);
    setBodyProfile(getStoredBodyProfile());
    try {
      const savedGender = localStorage.getItem(VOICE_GENDER_KEY);
      if (savedGender === "male" || savedGender === "female") {
        setVoiceGender(savedGender);
      }
    } catch {
      // ignore
    }
    addLog("MIC", `لوني جاهز • دعم المايك: ${supported ? "نعم ✅" : "لا ❌"}`);
  }, [addLog]);

  // Pre-warm greeting WAV in background so first tap speaks in 0ms!
  useEffect(() => {
    const key = `${voiceGender}:${GREETING_TEXT}`;
    if (clientTtsCacheRef.current.has(key)) return;

    const timer = setTimeout(() => {
      fetch("/api/voice-tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: GREETING_TEXT, gender: voiceGender }),
      })
        .then(async (res) => {
          if (!res.ok) return null;
          const vName = res.headers.get("X-Voice-Name") || "unknown";
          const blob = await res.blob();
          return { blob, vName };
        })
        .then((result) => {
          if (result && result.blob.size > 1000) {
            const url = URL.createObjectURL(result.blob);
            clientTtsCacheRef.current.set(key, url);
            addLog("TTS", `تم تجهيز ترحيب لوني مسبقاً (${result.vName} • ${Math.round(result.blob.size / 1024)}KB)`);
          }
        })
        .catch(() => {});
    }, 900);

    return () => clearTimeout(timer);
  }, [voiceGender, addLog]);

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

  const toggleVoiceGender = useCallback(() => {
    unlockAudioOnGesture();
    setVoiceGender((prev) => {
      const next = prev === "female" ? "male" : "female";
      try {
        localStorage.setItem(VOICE_GENDER_KEY, next);
      } catch {
        // ignore
      }
      addLog("AUDIO", `تم تبديل صوت لوني إلى: ${next === "female" ? "أنثوي مصري" : "ذكوري مصري"}`);
      toast.success(next === "female" ? "صوت لوني: أنثوي مصري" : "صوت لوني: ذكوري مصري");
      return next;
    });
  }, [unlockAudioOnGesture, addLog]);

  const stopAudioPlayback = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (sharedAudioRef.current) {
      try {
        sharedAudioRef.current.onended = null;
        sharedAudioRef.current.onerror = null;
        sharedAudioRef.current.pause();
        sharedAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    clearSilenceTimer();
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
    speechBufferRef.current = "";
    setInterimTranscript("");
  }, [clearSilenceTimer]);

  useEffect(() => {
    const cacheMap = clientTtsCacheRef.current;
    return () => {
      stopAudioPlayback();
      stopListening();
      cacheMap.forEach((u) => URL.revokeObjectURL(u));
      cacheMap.clear();
    };
  }, [stopAudioPlayback, stopListening]);

  // Smooth Cairo Egyptian Voice Playback (playbackRate 1.02 + unlocked Audio element)
  const speakText = useCallback(
    async (text: string, gender: "female" | "male", onFinished?: (playedAudio: boolean) => void) => {
      const finish = (played: boolean) => {
        setMascotState((prev) => (prev === "speaking" ? "idle" : prev));
        onFinished?.(played);
      };

      if (!text.trim() || isMutedRef.current) {
        addLog("AUDIO", isMutedRef.current ? "الصوت مكتوم (Muted)" : "نص فارغ");
        finish(false);
        return;
      }

      stopAudioPlayback();
      setMascotState("speaking");

      if (!sharedAudioRef.current) {
        sharedAudioRef.current = new Audio();
      }
      const audio = sharedAudioRef.current;

      const playBlobUrl = async (url: string, label: string): Promise<boolean> => {
        return new Promise<boolean>((resolve) => {
          audio.onended = () => {
            addLog("AUDIO", `انتهى نطق لوني بسلاسة (${label})`);
            resolve(true);
          };
          audio.onerror = () => {
            addLog("ERR", `فشل تشغيل الصوت (${label})`, true);
            resolve(false);
          };
          audio.src = url;
          audio.muted = false;
          audio.volume = 1.0;
          audio.playbackRate = 1.02;
          audio
            .play()
            .then(() => {
              addLog("AUDIO", `لوني بيتكلم (${label})`);
            })
            .catch((err) => {
              const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
              addLog("ERR", `المتصفح منع الصوت: ${msg}`, true);
              toast.error("اضغط على لوني لتفعيل الصوت");
              resolve(false);
            });
        });
      };

      const cacheKey = `${gender}:${text.trim()}`;
      const cachedUrl = clientTtsCacheRef.current.get(cacheKey);
      if (cachedUrl) {
        addLog("TTS", `كاش فوري 0ms (${gender})`);
        const ok = await playBlobUrl(cachedUrl, "cache");
        finish(ok);
        return;
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;
      const t0 = performance.now();

      try {
        addLog("TTS", `توليد صوت (${gender}): "${text.slice(0, 40)}"`);
        const res = await fetch("/api/voice-tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, gender }),
          signal: controller.signal,
        });

        const voiceHeader = res.headers.get("X-Voice-Name") || "unknown";
        const dt = Math.round(performance.now() - t0);

        if (!res.ok) {
          addLog("ERR", `TTS فشل HTTP ${res.status} (${dt}ms)`, true);
          finish(false);
          return;
        }

        const blob = await res.blob();
        if (controller.signal.aborted) return;

        addLog("TTS", `صوت جاهز [${voiceHeader}] في ${dt}ms (${Math.round(blob.size / 1024)}KB)`);

        const url = URL.createObjectURL(blob);
        if (clientTtsCacheRef.current.size >= 30) {
          const oldest = clientTtsCacheRef.current.keys().next().value;
          if (oldest) {
            const oldUrl = clientTtsCacheRef.current.get(oldest);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            clientTtsCacheRef.current.delete(oldest);
          }
        }
        clientTtsCacheRef.current.set(cacheKey, url);

        const ok = await playBlobUrl(url, voiceHeader);
        finish(ok);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          addLog("TTS", "تم إلغاء الصوت (مقاطعة)");
          return;
        }
        addLog("ERR", `خطأ TTS: ${err instanceof Error ? err.message : String(err)}`, true);
        finish(false);
      }
    },
    [stopAudioPlayback, addLog]
  );

  // Execute storefront actions + playful spin/hop choreography!
  const executeStoreActions = useCallback(
    async (actions: VoiceAction[]): Promise<{ paused: boolean; badge?: string }> => {
      let paused = false;
      let badge: string | undefined;

      for (const action of actions) {
        addLog("ACTION", `لوني نفذ: ${action.type}`);
        switch (action.type) {
          case "pause_listening": {
            paused = true;
            setIsVoiceSessionActive(false);
            voiceSessionRef.current = false;
            moveMascotToStage("dock", "wave");
            badge = "لوني في وضع الراحة";
            break;
          }

          case "save_body_profile": {
            const updated = saveStoredBodyProfile({
              heightCm: action.heightCm,
              weightKg: action.weightKg,
            });
            setBodyProfile(updated);
            triggerTrick("hop", 750);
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
            moveMascotToStage(action.clear ? "dock" : "browse", "spin");
            badge = action.clear ? "عرض جميع المنتجات" : action.label || "تم تصفية المنتجات";
            break;
          }

          case "open_product": {
            closeCart();
            openProduct(action.productId);
            setViewMode("mini");
            moveMascotToStage("product", "spin");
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
            triggerTrick("hop", 700);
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
              toast.success(`لوني أضاف ${targetProduct.name} (${chosenSize}) للسلة!`);
              logChatEvent("add_to_cart_click", {
                productId: targetProduct.id,
                productName: targetProduct.name,
                selectedColor: colorObj.name,
                selectedSize: chosenSize,
              });
              moveMascotToStage("cart", "spin");
              badge = `أُضيف للسلة (${chosenSize})`;
            }
            break;
          }

          case "open_cart": {
            closeProduct();
            openCart();
            setViewMode("mini");
            moveMascotToStage("cart", "wave");
            badge = "تم فتح السلة";
            break;
          }

          case "go_to_checkout": {
            closeProduct();
            closeCart();
            router.push("/checkout");
            setViewMode("mini");
            moveMascotToStage("checkout", "wave");
            badge = "الانتقال لإتمام الطلب";
            break;
          }

          case "open_page": {
            closeProduct();
            closeCart();
            if (action.path && action.path.startsWith("/")) {
              router.push(action.path);
              setViewMode("mini");
              moveMascotToStage("browse", "hop");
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
      triggerTrick,
      addLog,
    ]
  );

  const startListeningRef = useRef<() => void>(() => {});

  const handleUserTurn = useCallback(
    async (rawText: string, fromVoice: boolean) => {
      const clean = rawText.trim();
      if (!clean || clean.length < 2 || isProcessingRef.current) return;

      const now = Date.now();
      if (
        fromVoice &&
        lastSpokenUserTextRef.current.text === clean &&
        now - lastSpokenUserTextRef.current.at < 3500
      ) {
        addLog("MIC", `تم تجاهل تكرار صدى: "${clean}"`);
        return;
      }
      lastSpokenUserTextRef.current = { text: clean, at: now };

      if (!fromVoice) unlockAudioOnGesture();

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

      logChatEvent("user_message", { messageText: `[Luni] ${clean}` });
      addLog("AGENT", `إرسال: "${clean}"`);

      const t0 = performance.now();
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
        const dt = Math.round(performance.now() - t0);
        const replyText = data.reply || "سمعتك يا صاحبي، تحب أوريك إيه في Luno Store؟";
        const actions = Array.isArray(data.actions) ? data.actions : [];

        addLog(
          "AGENT",
          `رد [${data.provider || "?"}] في ${dt}ms | أوامر: ${actions.length} | "${replyText.slice(0, 45)}"`
        );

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

        await speakText(replyText, voiceGender, (playedAudio) => {
          if (!paused && playedAudio && (fromVoice || voiceSessionRef.current)) {
            setTimeout(() => {
              if (voiceSessionRef.current && !isProcessingRef.current) {
                startListeningRef.current();
              }
            }, 160);
          } else {
            if (!playedAudio && voiceSessionRef.current) {
              setIsVoiceSessionActive(false);
              voiceSessionRef.current = false;
            }
            setMascotState(data.mood === "excited" ? "excited" : "idle");
          }
        });
      } catch (err) {
        isProcessingRef.current = false;
        addLog("ERR", `فشل Agent: ${err instanceof Error ? err.message : String(err)}`, true);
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
      unlockAudioOnGesture,
      stopListening,
      stopAudioPlayback,
      executeStoreActions,
      speakText,
      addLog,
    ]
  );

  // Immediately flush whatever the user said so far (zero wait!)
  const flushCapturedSpeechNow = useCallback(() => {
    const captured = speechBufferRef.current.trim();
    clearSilenceTimer();
    stopListening();
    if (captured.length >= 2) {
      addLog("MIC", `تم التقاط جملتك كاملة: "${captured}"`);
      void handleUserTurn(captured, true);
    } else {
      setMascotState("idle");
      setIsVoiceSessionActive(false);
      voiceSessionRef.current = false;
    }
  }, [clearSilenceTimer, stopListening, addLog, handleUserTurn]);

  /**
   * Crystal-Clear Continuous Hearing Engine:
   * Uses `continuous = true` + 1.15s smart silence debounce so Luni NEVER cuts you off
   * mid-sentence when you pause briefly to think or breathe!
   */
  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      addLog("ERR", "SpeechRecognition غير مدعوم في هذا المتصفح");
      toast.error("المتصفح الحالي لا يدعم المايك الصوتي. تقدر تكتب للوني وهيتحكم بالموقع!");
      setIsVoiceSessionActive(false);
      voiceSessionRef.current = false;
      return;
    }

    stopAudioPlayback();
    stopListening();

    const recognition = new Ctor();
    recognition.lang = "ar-EG";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalSegments = "";
    let dispatched = false;

    const commitTurn = () => {
      if (dispatched) return;
      dispatched = true;
      clearSilenceTimer();
      const captured = speechBufferRef.current.trim();
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      speechBufferRef.current = "";
      setInterimTranscript("");

      if (captured.length >= 2) {
        addLog("MIC", `لوني سمعك بوضوح: "${captured}"`);
        void handleUserTurn(captured, true);
      } else {
        setMascotState("idle");
      }
    };

    recognition.onstart = () => {
      setMascotState("listening");
      setFlyTilt(0);
      setLookDir("center");
      setInterimTranscript("");
      speechBufferRef.current = "";
      addLog("MIC", "لوني بيسمعك بتركيز (Continuous ar-EG)");
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalSegments += (finalSegments ? " " : "") + chunk.trim();
        } else {
          interim += chunk;
        }
      }

      const fullLive = `${finalSegments} ${interim}`.replace(/\s+/g, " ").trim();
      speechBufferRef.current = fullLive;
      setInterimTranscript(fullLive);
      if (fullLive) {
        setLiveSubtitle(fullLive);
      }

      // Reset smart 1.15s silence debounce on every new spoken word!
      clearSilenceTimer();
      if (fullLive.length >= 2) {
        silenceTimerRef.current = setTimeout(() => {
          commitTurn();
        }, 1150);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      addLog("ERR", `خطأ المايك: ${event.error}`);
      clearSilenceTimer();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        toast.error("برجاء السماح بالوصول للميكروفون من إعدادات المتصفح.");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
        setMascotState("idle");
      } else if (event.error === "no-speech") {
        if (speechBufferRef.current.trim().length >= 2) {
          commitTurn();
        } else {
          setMascotState("idle");
          setIsVoiceSessionActive(false);
          voiceSessionRef.current = false;
        }
      }
    };

    recognition.onend = () => {
      if (dispatched) return;
      clearSilenceTimer();
      recognitionRef.current = null;
      const captured = speechBufferRef.current.trim();
      speechBufferRef.current = "";
      setInterimTranscript("");

      if (captured.length >= 2) {
        dispatched = true;
        addLog("MIC", `تم التقاط كلامك: "${captured}"`);
        void handleUserTurn(captured, true);
      } else {
        setMascotState("idle");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (err) {
      addLog("ERR", `تعذر تشغيل المايك: ${err instanceof Error ? err.message : String(err)}`);
      setMascotState("idle");
    }
  }, [stopAudioPlayback, stopListening, clearSilenceTimer, handleUserTurn, addLog]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Primary "Tap to Talk" / Instant Barge-In trigger
  const handleToggleVoiceCall = useCallback(() => {
    unlockAudioOnGesture();

    if (mascotState === "speaking") {
      addLog("AUDIO", "مقاطعة فورية ← لوني بيسمعك");
      stopAudioPlayback();
      setIsVoiceSessionActive(true);
      voiceSessionRef.current = true;
      startListening();
      return;
    }

    if (mascotState === "listening") {
      // If user already spoke something, send it immediately instead of discarding!
      if (speechBufferRef.current.trim().length >= 2) {
        flushCapturedSpeechNow();
        return;
      }
      addLog("MIC", "تم إيقاف المايك يدوياً");
      stopListening();
      setIsVoiceSessionActive(false);
      voiceSessionRef.current = false;
      setMascotState("idle");
      return;
    }

    setIsVoiceSessionActive(true);
    voiceSessionRef.current = true;
    setViewMode("mini");
    moveMascotToStage("browse", "wave");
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
    unlockAudioOnGesture,
    stopAudioPlayback,
    stopListening,
    flushCapturedSpeechNow,
    speakText,
    startListening,
    moveMascotToStage,
    addLog,
  ]);

  const handleTestVoiceAudio = useCallback(() => {
    unlockAudioOnGesture();
    triggerTrick("wave", 900);
    addLog("AUDIO", "اختبار صوت لوني...");
    void speakText("أهلاً بيك! أنا لوني، صوتي المصري شغال تمام وبسلاسة!", voiceGender);
  }, [unlockAudioOnGesture, triggerTrick, speakText, voiceGender, addLog]);

  const handleCopyLogs = useCallback(() => {
    const text = logs.map((l) => `[${l.time}] [${l.tag}] ${l.message}`).join("\n");
    navigator.clipboard
      ?.writeText(text || "لا توجد سجلات بعد")
      .then(() => toast.success("تم نسخ سجل تشخيص لوني!"))
      .catch(() => toast.error("تعذر النسخ"));
  }, [logs]);

  const handleCloseAll = useCallback(() => {
    stopAudioPlayback();
    stopListening();
    setIsVoiceSessionActive(false);
    voiceSessionRef.current = false;
    setMascotState("idle");
    flyMascotTo(0, 0, "none");
    setShowLogs(false);
    setViewMode("closed");
  }, [stopAudioPlayback, stopListening, flyMascotTo]);

  const handleResetConversation = useCallback(() => {
    stopAudioPlayback();
    stopListening();
    setIsVoiceSessionActive(false);
    voiceSessionRef.current = false;
    setMascotState("idle");
    flyMascotTo(0, 0, "hop");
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
    addLog("ACTION", "تم تصفير محادثة لوني");
  }, [stopAudioPlayback, stopListening, flyMascotTo, addLog]);

  const effectivePos = viewMode === "mini" ? roamPos : { x: 0, y: 0 };

  const statusLabel =
    mascotState === "listening"
      ? `${MASCOT_NAME} بيسمعك...`
      : mascotState === "speaking"
        ? `${MASCOT_NAME} بيتكلم...`
        : mascotState === "thinking"
          ? `${MASCOT_NAME} بيفكر...`
          : `${MASCOT_NAME} • Luni`;

  const LogPanel = (
    <div
      dir="rtl"
      className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 p-2.5 text-[10px] font-mono space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-amber-400">سجل تشخيص {MASCOT_NAME} ({logs.length})</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleTestVoiceAudio}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-sans font-bold cursor-pointer"
          >
            <Play size={9} />
            <span>اختبار الصوت</span>
          </button>
          <button
            type="button"
            onClick={handleCopyLogs}
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            title="نسخ اللوج"
          >
            <Copy size={11} />
          </button>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            title="مسح"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      <div className="max-h-36 overflow-y-auto space-y-1 text-left" dir="ltr">
        {logs.length === 0 ? (
          <p className="text-zinc-500 text-center py-2">No logs yet</p>
        ) : (
          [...logs].reverse().map((l) => (
            <div key={l.id} className="leading-snug break-words border-b border-zinc-900 pb-0.5">
              <span className="text-zinc-500">{l.time} </span>
              <span
                className={`px-1 rounded font-bold ${
                  l.tag === "ERR"
                    ? "bg-rose-900/80 text-rose-300"
                    : l.tag === "TTS" || l.tag === "AUDIO"
                      ? "bg-amber-900/70 text-amber-300"
                      : l.tag === "AGENT"
                        ? "bg-sky-900/70 text-sky-300"
                        : "bg-emerald-900/70 text-emerald-300"
                }`}
              >
                {l.tag}
              </span>{" "}
              <span className="text-zinc-200">{l.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <motion.div
      drag={viewMode === "mini"}
      dragMomentum={false}
      dragElastic={0.14}
      onDragStart={() => {
        isDraggingRef.current = true;
        setFlyTilt(0);
      }}
      onDragEnd={() => {
        setTimeout(() => {
          isDraggingRef.current = false;
        }, 1200);
      }}
      animate={{
        x: effectivePos.x,
        y: effectivePos.y,
      }}
      transition={{
        type: "spring",
        stiffness: 145,
        damping: 18,
        mass: 0.85,
      }}
      className="fixed bottom-5 left-4 sm:bottom-6 sm:left-6 z-[10050] select-none pointer-events-none flex flex-col items-start gap-2.5 will-change-transform"
    >
      {/* ── STATE 3: COMPACT ROAMING CO-BROWSING PILL (MINI MODE) ── */}
      <AnimatePresence>
        {viewMode === "mini" && (
          <motion.div
            key="luni-mini"
            dir="rtl"
            initial={{ opacity: 0, y: 16, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 360, damping: 25 }}
            className="pointer-events-auto w-[290px] sm:w-[335px] rounded-2xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_20px_50px_rgba(0,0,0,0.24)] overflow-hidden text-right cursor-grab active:cursor-grabbing"
          >
            <div className="p-3.5">
              {/* Top Status & Live Equalizer */}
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
                  <span className="text-[11px] font-extrabold text-zinc-800 dark:text-zinc-100 truncate">
                    {statusLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={toggleVoiceGender}
                    title="تبديل صوت لوني (أنثوي / ذكوري)"
                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {voiceGender === "female" ? "أنثوي" : "ذكوري"}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowLogs((s) => !s)}
                    title="سجل التشخيص والأخطاء"
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      showLogs
                        ? "bg-amber-500 text-zinc-950"
                        : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <Terminal size={12} />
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
                      flyMascotTo(0, 0, "none");
                      setViewMode("expanded");
                    }}
                    title="توسيع نافذة لوني"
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

              {/* Live Subtitle / Live Heard Text */}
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

              {/* Quick Mic / Instant Send / Mute Footer */}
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
                    interimTranscript ? (
                      <>
                        <Send size={11} className="rtl:scale-x-[-1]" />
                        <span>ابعت دلوقتي</span>
                      </>
                    ) : (
                      <>
                        <MicOff size={12} />
                        <span>إيقاف المايك</span>
                      </>
                    )
                  ) : mascotState === "speaking" ? (
                    <>
                      <Mic size={12} />
                      <span>قاطع واتكلم</span>
                    </>
                  ) : (
                    <>
                      <Mic size={12} />
                      <span>اتكلم مع {MASCOT_NAME}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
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
            </div>

            {showLogs && LogPanel}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── STATE 2: EXPANDED CARD ── */}
      <AnimatePresence>
        {viewMode === "expanded" && (
          <motion.div
            key="luni-expanded"
            dir="rtl"
            initial={{ opacity: 0, y: 20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 340, damping: 26 }}
            className="pointer-events-auto w-[92vw] sm:w-[375px] max-h-[84vh] flex flex-col rounded-3xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_24px_65px_rgba(0,0,0,0.28)] overflow-hidden"
          >
            {/* Header Bar */}
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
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
                    unlockAudioOnGesture();
                    const next = !isMuted;
                    setIsMuted(next);
                    if (next) stopAudioPlayback();
                  }}
                  title={isMuted ? "تشغيل الصوت" : "كتم الصوت"}
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => setShowLogs((s) => !s)}
                  title="سجل التشخيص الحي"
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                    showLogs
                      ? "bg-amber-500 text-zinc-950"
                      : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  }`}
                >
                  <Terminal size={13} />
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
                  title="خلي لوني يتحرك في الشاشة"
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
            <div className="px-5 pt-4 pb-3 text-center flex flex-col items-center bg-gradient-to-b from-zinc-50/90 to-transparent dark:from-zinc-900/50 dark:to-transparent">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-[10px] font-black tracking-wide mb-1.5">
                <span>{MASCOT_NAME}</span>
                <span className="opacity-50">•</span>
                <span>LUNI</span>
              </div>
              <h3 className="text-base font-black text-zinc-900 dark:text-white tracking-tight">
                أهلاً بيك في LUNO Store
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 mb-2">
                قولي بتدور على إيه وأنا هفتحلك اللبس وأختارلك مقاسك
              </p>

              <button
                type="button"
                onClick={handleToggleVoiceCall}
                className="relative group focus:outline-none cursor-pointer my-1"
                aria-label="تحدث مع لوني"
              >
                <LunoVoiceMascot
                  state={mascotState}
                  size="lg"
                  lookDir={lookDir}
                  flyTilt={flyTilt}
                  trick={trick}
                  actionPulse={actionPulse}
                />
              </button>

              <button
                type="button"
                onClick={handleToggleVoiceCall}
                className={`mt-2 inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer shadow-sm ${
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
                    <span>{MASCOT_NAME} بيسمعك... اضغط للإرسال</span>
                  </>
                ) : mascotState === "speaking" ? (
                  <>
                    <Square size={12} />
                    <span>{MASCOT_NAME} بيتكلم... اضغط للمقاطعة</span>
                  </>
                ) : (
                  <>
                    <Mic size={14} />
                    <span>{speechSupported ? `اضغط واتكلم مع ${MASCOT_NAME}` : "اكتب سؤالك للوني"}</span>
                  </>
                )}
              </button>

              {(bodyProfile.heightCm || bodyProfile.weightKg) && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
                  <span>مقاسك المحفوظ:</span>
                  {bodyProfile.heightCm && <span>{bodyProfile.heightCm} سم</span>}
                  {bodyProfile.heightCm && bodyProfile.weightKg && <span>•</span>}
                  {bodyProfile.weightKg && <span>{bodyProfile.weightKg} كجم</span>}
                </div>
              )}
            </div>

            {showLogs && LogPanel}

            {/* Quick Suggestion Chips */}
            {messages.length <= 2 && !showLogs && (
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
            <div className="flex-1 min-h-[88px] max-h-[180px] overflow-y-auto px-4 py-2 space-y-2 border-t border-zinc-100 dark:border-zinc-800/70 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                title={`تحدث مع ${MASCOT_NAME}`}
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
                placeholder={`اسأل ${MASCOT_NAME} أو اتكلم بالصوت...`}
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

      {/* ── FLOATING LUNI AVATAR + NAME BADGE ── */}
      <motion.div
        className="pointer-events-auto relative flex items-center gap-2.5"
        animate={
          mascotState === "speaking" && viewMode === "mini"
            ? { x: [0, 14, -8, 10, 0], y: [0, -8, 3, -6, 0] }
            : viewMode === "mini" && mascotState === "idle"
              ? { x: [0, 6, -6, 0], y: [0, -4, 2, 0] }
              : { x: 0, y: 0 }
        }
        transition={{
          duration: mascotState === "speaking" ? 2.4 : 4.2,
          repeat: viewMode === "mini" && mascotState !== "listening" ? Infinity : 0,
          ease: "easeInOut",
        }}
      >
        <motion.button
          type="button"
          onClick={() => {
            unlockAudioOnGesture();
            if (viewMode === "closed") {
              triggerTrick("wave", 800);
              setViewMode("expanded");
            } else if (viewMode === "mini") {
              handleToggleVoiceCall();
            } else {
              setViewMode("mini");
            }
          }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.92 }}
          aria-label={`تحدث مع ${MASCOT_NAME}`}
          className="relative group flex items-center justify-center rounded-full focus:outline-none cursor-pointer"
        >
          <LunoVoiceMascot
            state={viewMode === "closed" ? "idle" : mascotState}
            size="md"
            lookDir={lookDir}
            flyTilt={flyTilt}
            trick={trick}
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
            transition={{ delay: 0.8 }}
            onClick={() => {
              unlockAudioOnGesture();
              triggerTrick("wave", 800);
              setViewMode("expanded");
            }}
            dir="rtl"
            className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border border-zinc-200 dark:border-zinc-800 shadow-lg text-xs font-extrabold text-zinc-900 dark:text-white hover:scale-[1.03] transition-transform cursor-pointer"
          >
            <Mic size={13} className="text-zinc-700 dark:text-zinc-300" />
            <span>اتكلم مع {MASCOT_NAME}</span>
          </motion.button>
        )}
      </motion.div>
    </motion.div>
  );
}
