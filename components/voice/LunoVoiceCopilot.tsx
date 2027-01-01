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
  Music,
  Languages,
  Compass,
  FlipHorizontal2,
} from "lucide-react";
import { toast } from "sonner";
import {
  LunoVoiceMascot,
  type MascotState,
  type MascotLookDir,
  type MascotTrick,
} from "./LunoVoiceMascot";
import {
  startWavMicRecording,
  type WavRecorderController,
} from "@/features/voice-assistant/wav-recorder";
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
  repairMixedArabicEnglish,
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
  tag: "MIC" | "STT" | "AGENT" | "TTS" | "AUDIO" | "ACTION" | "ERR";
  message: string;
}

type StageZone = "dock" | "browse" | "product" | "cart" | "checkout";
type HearingMode = "ai_mix" | "ar" | "en";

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
const HEARING_MODE_KEY = "luno_voice_hearing_mode_v2";
const MASCOT_NAME = "لوني";
const GREETING_TEXT = "أهلاً بيك في Luno Store! أنا لوني، قولي محتاج تيشيرت إيه أو مقاسك وأنا أدوسلك عليه فوراً!";
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

const QUICK_SUGGESTIONS = [
  "محتاج تيشيرت 2XL",
  "روح لتيشيرت يقين",
  "طولي 180 ووزني 100",
  "افتح السلة",
];

const TICKLE_LINES_AR = [
  "ههه بس يا عم بتزغزغني!",
  "هاهاها كفاية زغزغة هقع من الضحك!",
  "إيه ده بتزغزغني ليه يا صاحبي؟ ههه!",
  "كفاية كفاية أنا حتة مارشميلو بتضحك بسرعة!",
];

const TICKLE_LINES_EN = [
  "Haha hey! Stop tickling me!",
  "Hehe I'm ticklish! Quit it!",
  "Hahaha okay okay you got me!",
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

/** Pick the best alternative from SpeechRecognition (favoring mixed AR+EN brand/fashion terms) */
function pickBestAlternative(result: SpeechRecognitionResultLike): string {
  let best = result[0]?.transcript || "";
  if (result.length <= 1) return best;
  const fashionRegex = /luno|yaqeen|egypt|blueberry|hoodie|shirt|black|white|blue|oversized|xl|xxl|cargo|dance/i;
  for (let i = 0; i < result.length; i++) {
    const cand = result[i]?.transcript || "";
    if (fashionRegex.test(cand)) {
      best = cand;
      break;
    }
  }
  return best;
}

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
            duration: 0.36 + idx * 0.05,
            repeat: Infinity,
            ease: "easeInOut",
            delay: idx * 0.04,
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
  const [idleRoamPos, setIdleRoamPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [flyTilt, setFlyTilt] = useState(0);
  const [trick, setTrick] = useState<MascotTrick>("none");
  const [lookDir, setLookDir] = useState<MascotLookDir>("center");
  const [micLevel, setMicLevel] = useState(0);
  const [tickleBubble, setTickleBubble] = useState<string | null>(null);
  const [clickSpot, setClickSpot] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    label?: string;
    id: number;
  } | null>(null);
  const [actionPulse, setActionPulse] = useState(0);
  const [viewport, setViewport] = useState({ w: 1200, h: 800 });

  const [voiceGender, setVoiceGender] = useState<"female" | "male">("female");
  const [hearingMode, setHearingMode] = useState<HearingMode>("ar");
  const [isMuted, setIsMuted] = useState(false);
  const [isVoiceSessionActive, setIsVoiceSessionActive] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [inputText, setInputText] = useState("");
  const [liveSubtitle, setLiveSubtitle] = useState(GREETING_TEXT);
  const [lastActionBadge, setLastActionBadge] = useState<string | null>(null);
  const [bodyProfile, setBodyProfile] = useState<BodyProfile>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [hasGreeted, setHasGreeted] = useState(false);

  const [messages, setMessages] = useState<VoiceMessage[]>([
    {
      id: "init-welcome",
      role: "assistant",
      content: GREETING_TEXT,
    },
  ]);

  // Persistent Audio element + Mic / WAV Recorder refs
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const audioUnlockingRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wavRecorderRef = useRef<WavRecorderController | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechBufferRef = useRef<string>("");
  const ttsAbortRef = useRef<AbortController | null>(null);
  const clientTtsCacheRef = useRef<Map<string, string>>(new Map());
  const voiceSessionRef = useRef(false);
  const isMutedRef = useRef(false);
  const isProcessingRef = useRef(false);
  const isDraggingRef = useRef(false);
  const isHoveringMascotRef = useRef(false);
  const roamPosRef = useRef({ x: 0, y: 0 });
  const idleRoamPosRef = useRef({ x: 0, y: 0 });
  const roamStepRef = useRef(0);
  const trickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickleEnergyRef = useRef<{ dist: number; lastX: number; lastY: number; lastAt: number; lastSpokenAt: number; count: number }>({
    dist: 0,
    lastX: 0,
    lastY: 0,
    lastAt: 0,
    lastSpokenAt: 0,
    count: 0,
  });
  const tickleBubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenUserTextRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const messagesRef = useRef<VoiceMessage[]>(messages);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const triggerTrick = useCallback((nextTrick: MascotTrick, durationMs = 1200) => {
    if (trickTimerRef.current) clearTimeout(trickTimerRef.current);
    setTrick(nextTrick);
    trickTimerRef.current = setTimeout(() => {
      setTrick("none");
      trickTimerRef.current = null;
    }, durationMs);
  }, []);

  // Fly Luni smoothly anywhere across the viewport with banking tilt & landing trick!
  const flyMascotTo = useCallback(
    (targetX: number, targetY: number, landingTrick: MascotTrick = "hop", trickDuration = 1000) => {
      const isMob = viewport.w < 768;
      const maxX = Math.max(0, viewport.w - (isMob ? 315 : 385));
      const maxUp = Math.max(60, viewport.h - (isMob ? 260 : 300));

      const clampedX = Math.max(0, Math.min(targetX, maxX));
      const clampedY = Math.min(0, Math.max(targetY, -maxUp));

      const dx = clampedX - roamPosRef.current.x;
      if (Math.abs(dx) > 10) {
        setFlyTilt(dx > 0 ? 16 : -16);
        setLookDir(dx > 0 ? "right" : "left");
        setTimeout(() => setFlyTilt(0), 620);
      } else {
        setLookDir(clampedY < roamPosRef.current.y ? "up" : "center");
      }

      roamPosRef.current = { x: clampedX, y: clampedY };
      setRoamPos({ x: clampedX, y: clampedY });
      setActionPulse((p) => p + 1);
      if (landingTrick !== "none") {
        setTimeout(() => triggerTrick(landingTrick, trickDuration), 340);
      }
    },
    [viewport.w, viewport.h, triggerTrick]
  );

  /**
   * True Co-Browsing Physical Pointer ("أكنه راح داس"):
   * Finds the REAL live DOM element, scrolls it into view, flies Luni straight onto it,
   * flashes a golden highlight frame + tactile click ripple directly over the element,
   * and returns after the tap beat so the action feels physically clicked!
   */
  const flyAndClickDomTarget = useCallback(
    async (selector: string, label?: string): Promise<boolean> => {
      if (typeof document === "undefined") return false;
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) return false;

      const rect0 = el.getBoundingClientRect();
      const isOffscreen = rect0.top < 70 || rect0.bottom > window.innerHeight - 60;
      if (isOffscreen) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        await new Promise((r) => setTimeout(r, 380));
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;

      // Convert viewport coordinates to Luni's bottom-left anchor offset
      const anchorLeft = viewport.w < 640 ? 16 : 24;
      const anchorBottom = viewport.w < 640 ? 20 : 24;
      const mascotBaseCenterX = anchorLeft + 40;
      const mascotBaseCenterY = viewport.h - anchorBottom - 40;

      const targetCenterX = rect.left + rect.width / 2;
      const targetCenterY = rect.top + rect.height / 2;

      const flyX = Math.round(targetCenterX - mascotBaseCenterX);
      const flyY = Math.round(targetCenterY - mascotBaseCenterY);

      setViewMode("mini");
      flyMascotTo(flyX, flyY, "hop", 700);
      await new Promise((r) => setTimeout(r, 360));

      const spotId = Date.now();
      setClickSpot({
        x: rect.left,
        y: rect.top,
        w: rect.width,
        h: rect.height,
        label,
        id: spotId,
      });
      setTimeout(() => {
        setClickSpot((prev) => (prev && prev.id === spotId ? null : prev));
      }, 1150);

      await new Promise((r) => setTimeout(r, 240));
      return true;
    },
    [viewport.w, viewport.h, flyMascotTo]
  );

  // Full-Screen Dance Party Choreography (Luni puts on shades, dances, backflips & glides!)
  const startDanceParty = useCallback(
    (style: "dance" | "backflip" | "party" = "dance") => {
      setViewMode("mini");
      setActionPulse((p) => p + 1);

      if (style === "backflip") {
        triggerTrick("backflip", 950);
        flyMascotTo(Math.round(viewport.w * 0.35), -Math.round(viewport.h * 0.35), "dance", 3800);
        return;
      }

      triggerTrick("dance", 5800);
      const isMob = viewport.w < 768;
      const stops = isMob
        ? [
            { x: 32, y: -120 },
            { x: 8, y: -200 },
            { x: 28, y: -85 },
          ]
        : [
            { x: Math.round(viewport.w * 0.34), y: -220 },
            { x: Math.round(viewport.w * 0.62), y: -150 },
            { x: Math.round(viewport.w * 0.22), y: -110 },
          ];

      flyMascotTo(stops[0].x, stops[0].y, "dance", 5800);
      setTimeout(() => {
        if (!isDraggingRef.current) flyMascotTo(stops[1].x, stops[1].y, "moonwalk", 2000);
      }, 1700);
      setTimeout(() => {
        if (!isDraggingRef.current) flyMascotTo(stops[2].x, stops[2].y, "backflip", 1200);
      }, 3700);
    },
    [viewport.w, viewport.h, triggerTrick, flyMascotTo]
  );

  // Full-Screen Playground Adventure Tour (zooms, moonwalks, hops, flips across the whole page!)
  const startPlaygroundTour = useCallback(() => {
    setViewMode("mini");
    setActionPulse((p) => p + 1);
    const isMob = viewport.w < 768;
    const stops = isMob
      ? [
          { x: 24, y: -140, trick: "zoom" as MascotTrick },
          { x: 8, y: -230, trick: "backflip" as MascotTrick },
          { x: 30, y: -90, trick: "dance" as MascotTrick },
        ]
      : [
          { x: Math.round(viewport.w * 0.62), y: -140, trick: "zoom" as MascotTrick },
          { x: Math.round(viewport.w * 0.45), y: -360, trick: "backflip" as MascotTrick },
          { x: Math.round(viewport.w * 0.14), y: -280, trick: "moonwalk" as MascotTrick },
          { x: Math.round(viewport.w * 0.34), y: -120, trick: "dance" as MascotTrick },
        ];

    flyMascotTo(stops[0].x, stops[0].y, stops[0].trick, 1400);
    stops.slice(1).forEach((s, idx) => {
      setTimeout(() => {
        if (!isDraggingRef.current) {
          flyMascotTo(s.x, s.y, s.trick, idx === stops.length - 2 ? 2600 : 1300);
        }
      }, (idx + 1) * 1400);
    });
  }, [viewport.w, flyMascotTo]);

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
          browse: { x: 24, y: -90 },
          product: { x: 18, y: -145 },
          cart: { x: 14, y: -100 },
          checkout: { x: 6, y: -50 },
        };
        flyMascotTo(mobMap[zone].x, mobMap[zone].y, landingTrick);
        return;
      }
      const deskMap: Record<Exclude<StageZone, "dock">, { x: number; y: number }> = {
        browse: { x: Math.round(viewport.w * 0.32), y: -165 },
        product: { x: Math.round(viewport.w * 0.08), y: -260 },
        cart: { x: Math.round(viewport.w * 0.18), y: -190 },
        checkout: { x: 18, y: -74 },
      };
      flyMascotTo(deskMap[zone].x, deskMap[zone].y, landingTrick);
    },
    [viewport.w, flyMascotTo]
  );

  // ── Lively Autonomous Full-Screen Roaming & Playing in Mini Mode ──
  useEffect(() => {
    if (viewMode !== "mini" || showLogs) return;
    if (mascotState === "listening") {
      setFlyTilt(0);
      setLookDir("center");
      return;
    }

    const interval = setInterval(() => {
      if (isDraggingRef.current || isProcessingRef.current || isHoveringMascotRef.current) return;
      const isMob = viewport.w < 768;

      const desktopWaypoints: Array<{ x: number; y: number; t: MascotTrick; dur: number }> = [
        { x: Math.round(viewport.w * 0.46), y: -160, t: "dance", dur: 2200 },
        { x: Math.round(viewport.w * 0.68), y: -320, t: "backflip", dur: 1000 },
        { x: Math.round(viewport.w * 0.16), y: -350, t: "zoom", dur: 1300 },
        { x: Math.round(viewport.w * 0.58), y: -90, t: "moonwalk", dur: 1900 },
        { x: Math.round(viewport.w * 0.08), y: -210, t: "walk", dur: 1500 },
        { x: Math.round(viewport.w * 0.36), y: -260, t: "wave", dur: 1300 },
      ];
      const mobileWaypoints: Array<{ x: number; y: number; t: MascotTrick; dur: number }> = [
        { x: 26, y: -95, t: "dance", dur: 2000 },
        { x: 8, y: -195, t: "backflip", dur: 1000 },
        { x: 30, y: -140, t: "zoom", dur: 1200 },
        { x: 6, y: -60, t: "walk", dur: 1300 },
      ];

      const list = isMob ? mobileWaypoints : desktopWaypoints;
      const next = list[roamStepRef.current % list.length];
      roamStepRef.current += 1;
      flyMascotTo(next.x, next.y, next.t, next.dur);
    }, mascotState === "speaking" ? 2400 : 3100);

    return () => clearInterval(interval);
  }, [viewMode, mascotState, showLogs, viewport.w, flyMascotTo]);

  // ── Even when CLOSED, Luni roams & plays freely across the whole screen (pauses on hover)! ──
  useEffect(() => {
    if (viewMode !== "closed") {
      idleRoamPosRef.current = { x: 0, y: 0 };
      setIdleRoamPos({ x: 0, y: 0 });
      return;
    }

    let step = 0;
    const moveIdleLuni = () => {
      if (isHoveringMascotRef.current) return;
      const isMob = viewport.w < 768;
      const maxX = Math.max(20, viewport.w - (isMob ? 130 : 280));
      const maxUp = Math.max(40, Math.min(240, Math.round(viewport.h * 0.34)));

      const waypoints: Array<{ x: number; y: number; trick: MascotTrick; dur: number }> = isMob
        ? [
            { x: Math.round(maxX * 0.35), y: -26, trick: "walk", dur: 1300 },
            { x: Math.round(maxX * 0.72), y: -65, trick: "hop", dur: 950 },
            { x: Math.round(maxX * 0.18), y: -110, trick: "dance", dur: 2000 },
            { x: Math.round(maxX * 0.55), y: -18, trick: "backflip", dur: 1000 },
            { x: 0, y: 0, trick: "wave", dur: 1200 },
          ]
        : [
            { x: Math.round(maxX * 0.24), y: -28, trick: "walk", dur: 1500 },
            { x: Math.round(maxX * 0.56), y: -Math.round(maxUp * 0.55), trick: "zoom", dur: 1300 },
            { x: Math.round(maxX * 0.76), y: -22, trick: "dance", dur: 2200 },
            { x: Math.round(maxX * 0.42), y: -maxUp, trick: "backflip", dur: 1000 },
            { x: Math.round(maxX * 0.12), y: -Math.round(maxUp * 0.42), trick: "moonwalk", dur: 1800 },
            { x: 0, y: 0, trick: "wave", dur: 1300 },
          ];

      const next = waypoints[step % waypoints.length];
      step += 1;

      const dx = next.x - idleRoamPosRef.current.x;
      if (Math.abs(dx) > 12) {
        setFlyTilt(dx > 0 ? 15 : -15);
        setLookDir(dx > 0 ? "right" : "left");
        setTimeout(() => setFlyTilt(0), 650);
      } else {
        setLookDir("center");
      }

      idleRoamPosRef.current = { x: next.x, y: next.y };
      setIdleRoamPos({ x: next.x, y: next.y });
      triggerTrick(next.trick, next.dur);
    };

    // Start playing quickly so the user sees Luni alive right away!
    const kickoff = setTimeout(moveIdleLuni, 1400);
    const id = setInterval(moveIdleLuni, 3400);
    return () => {
      clearTimeout(kickoff);
      clearInterval(id);
    };
  }, [viewMode, viewport.w, viewport.h, triggerTrick]);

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
    if (audioUnlockedRef.current || audioUnlockingRef.current) return;
    audioUnlockingRef.current = true;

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
            audioUnlockingRef.current = false;
            addLog("AUDIO", "تم فتح قفل الصوت بالمتصفح بنجاح");
          })
          .catch((e) => {
            audioUnlockingRef.current = false;
            const errName = e instanceof Error ? e.name : "";
            if (errName !== "AbortError") {
              addLog("ERR", `فشل فتح قفل الصوت: ${e instanceof Error ? e.message : String(e)}`);
            }
          });
      } else {
        audioUnlockedRef.current = true;
        audioUnlockingRef.current = false;
      }
    } catch (e) {
      audioUnlockingRef.current = false;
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
    setBodyProfile(getStoredBodyProfile());
    try {
      const savedGender = localStorage.getItem(VOICE_GENDER_KEY);
      if (savedGender === "male" || savedGender === "female") setVoiceGender(savedGender);
      const savedHearing = localStorage.getItem(HEARING_MODE_KEY) as HearingMode | null;
      if (savedHearing === "ai_mix" || savedHearing === "ar" || savedHearing === "en") {
        setHearingMode(savedHearing);
      } else if (!getSpeechRecognitionCtor()) {
        // Auto-use Whisper WAV on Firefox / Safari where SpeechRecognition is absent
        setHearingMode("ai_mix");
      }
    } catch {
      // ignore
    }
    addLog("MIC", "لوني Co-Browser جاهز • وضع السمع: فوري AR+EN (مع Whisper Large v3 احتياطي)");
  }, [addLog]);

  // Pre-warm greeting WAV in background so first tap plays in 0ms!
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
            addLog("TTS", `تم تجهيز ترحيب لوني مسبقاً (${result.vName})`);
          }
        })
        .catch(() => {});
    }, 800);

    return () => clearTimeout(timer);
  }, [voiceGender, addLog]);

  useEffect(() => {
    const unsub = subscribeToProducts((list) => setProducts(list));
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
      addLog("AUDIO", `صوت لوني: ${next === "female" ? "أنثوي مصري" : "ذكوري مصري"}`);
      toast.success(next === "female" ? "صوت لوني: أنثوي مصري" : "صوت لوني: ذكوري مصري");
      return next;
    });
  }, [unlockAudioOnGesture, addLog]);

  const cycleHearingMode = useCallback(() => {
    setHearingMode((prev) => {
      const next: HearingMode = prev === "ar" ? "ai_mix" : prev === "ai_mix" ? "en" : "ar";
      try {
        localStorage.setItem(HEARING_MODE_KEY, next);
      } catch {
        // ignore
      }
      const label =
        next === "ar"
          ? "فوري AR+EN (سريع ودقيق)"
          : next === "ai_mix"
            ? "Whisper AI (عربي + إنجليزي)"
            : "English Instant";
      addLog("MIC", `تم تبديل وضع الاستماع إلى: ${label}`);
      toast.success(`وضع السمع: ${label}`);
      return next;
    });
  }, [addLog]);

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

  const stopWavRecorder = useCallback((cancelData = false) => {
    setMicLevel(0);
    const active = wavRecorderRef.current;
    wavRecorderRef.current = null;
    if (!active) return;
    if (cancelData) {
      active.cancel();
    } else {
      active.stopAndFinish();
    }
  }, []);

  const stopListening = useCallback(() => {
    clearSilenceTimer();
    stopWavRecorder(true);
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
  }, [clearSilenceTimer, stopWavRecorder]);

  useEffect(() => {
    const cacheMap = clientTtsCacheRef.current;
    return () => {
      stopAudioPlayback();
      stopListening();
      if (trickTimerRef.current) clearTimeout(trickTimerRef.current);
      if (tickleBubbleTimerRef.current) clearTimeout(tickleBubbleTimerRef.current);
      cacheMap.forEach((u) => URL.revokeObjectURL(u));
      cacheMap.clear();
    };
  }, [stopAudioPlayback, stopListening]);

  // Fast, Crisp & Energetic Egyptian Voice Playback (playbackRate = 1.08 on top of 1.24x TTS!)
  const speakText = useCallback(
    async (text: string, gender: "female" | "male", onFinished?: (playedAudio: boolean) => void) => {
      const finish = (played: boolean) => {
        setMascotState((prev) => (prev === "speaking" ? "idle" : prev));
        onFinished?.(played);
      };

      if (!text.trim() || isMutedRef.current) {
        addLog("AUDIO", isMutedRef.current ? "الصوت مكتوم" : "نص فارغ");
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
            addLog("AUDIO", `انتهى نطق لوني (${label})`);
            resolve(true);
          };
          audio.onerror = () => {
            addLog("ERR", `فشل تشغيل الصوت (${label})`, true);
            resolve(false);
          };
          audio.src = url;
          audio.muted = false;
          audio.volume = 1.0;
          audio.playbackRate = 1.08;
          audio
            .play()
            .then(() => {
              addLog("AUDIO", `لوني بيتكلم بسرعة وسلاسة (${label})`);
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
        addLog("TTS", `توليد صوت (${gender}): "${text.slice(0, 38)}"`);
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

  // Execute storefront control actions + dance / flip choreography!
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

          case "play_dance": {
            startDanceParty(action.style || "dance");
            badge = action.style === "backflip" ? "شقلبة لوني!" : "حفلة رقص لوني!";
            break;
          }

          case "save_body_profile": {
            const updated = saveStoredBodyProfile({
              heightCm: action.heightCm,
              weightKg: action.weightKg,
            });
            setBodyProfile(updated);
            triggerTrick("hop", 850);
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
            const filterPayload = {
              query: action.query,
              category: action.category,
              size: action.size,
              color: action.color,
              maxPrice: action.maxPrice,
              minPrice: action.minPrice,
              label: action.label,
              clear: action.clear,
            };
            if (pathname !== "/") {
              router.push("/");
              setTimeout(() => {
                dispatchFilterProducts(filterPayload);
              }, 240);
            } else {
              dispatchFilterProducts(filterPayload);
            }
            setViewMode("mini");
            moveMascotToStage(action.clear ? "dock" : "browse", "hop");
            badge = action.clear ? "عرض جميع المنتجات" : action.label || "تم تصفية المنتجات";
            break;
          }

          case "open_product": {
            closeCart();
            // Physically fly to the exact Product Card on screen & click it ("أكنه راح داس")!
            const clickedCard = await flyAndClickDomTarget(
              `[data-luni-product-id="${action.productId}"]`,
              "فتح المنتج"
            );
            openProduct(action.productId);
            setViewMode("mini");
            if (!clickedCard) moveMascotToStage("product", "hop");
            if (action.colorName || action.size) {
              setTimeout(async () => {
                if (action.size) {
                  const upper = action.size.trim().toUpperCase();
                  const alt = upper === "XXL" ? "2XL" : upper === "2XL" ? "XXL" : upper;
                  await flyAndClickDomTarget(
                    `[data-luni-size="${upper}"], [data-luni-size="${alt}"]`,
                    `اختيار مقاس ${action.size}`
                  );
                }
                dispatchSelectVariant({
                  productId: action.productId,
                  colorName: action.colorName,
                  size: action.size,
                });
              }, 420);
            }
            logChatEvent("product_recommended", { productId: action.productId });
            badge = action.size ? `فتح المنتج • مقاس ${action.size}` : "تم فتح المنتج";
            break;
          }

          case "select_variant": {
            if (action.size) {
              const upper = action.size.trim().toUpperCase();
              const alt = upper === "XXL" ? "2XL" : upper === "2XL" ? "XXL" : upper;
              await flyAndClickDomTarget(
                `[data-luni-size="${upper}"], [data-luni-size="${alt}"]`,
                `مقاس ${action.size}`
              );
            } else if (action.colorName) {
              await flyAndClickDomTarget(`[data-luni-color="${action.colorName}"]`, action.colorName);
            }
            dispatchSelectVariant({
              productId: action.productId,
              colorName: action.colorName,
              size: action.size,
            });
            triggerTrick("hop", 750);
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
              // Fly to Add-to-Cart button (inside modal) OR the product card on screen!
              const tappedAdd =
                (await flyAndClickDomTarget('[data-luni-action="add-to-cart"]', "إضافة للسلة")) ||
                (await flyAndClickDomTarget(`[data-luni-product-id="${targetProduct.id}"]`, "إضافة للسلة"));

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
              if (!tappedAdd) moveMascotToStage("cart", "dance");
              else triggerTrick("dance", 2200);
              badge = `أُضيف للسلة (${chosenSize})`;
            }
            break;
          }

          case "open_cart": {
            closeProduct();
            // Fly straight to the Navbar Cart Icon & press it ("أكنه راح داس على السلة")!
            await flyAndClickDomTarget('[data-luni-action="open-cart"]', "فتح السلة");
            openCart();
            setViewMode("mini");
            moveMascotToStage("cart", "wave");
            badge = "تم فتح السلة";
            break;
          }

          case "go_to_checkout": {
            await flyAndClickDomTarget('[data-luni-action="checkout"]', "إتمام الشراء");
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
      flyAndClickDomTarget,
      startDanceParty,
      triggerTrick,
      addLog,
    ]
  );

  const startListeningRef = useRef<() => void>(() => {});

  const handleUserTurn = useCallback(
    async (rawText: string, fromVoice: boolean) => {
      const displayClean = rawText.trim();
      const clean = fromVoice ? repairMixedArabicEnglish(displayClean) : displayClean;
      if (!clean || clean.length < 2 || isProcessingRef.current) return;

      const now = Date.now();
      if (
        fromVoice &&
        lastSpokenUserTextRef.current.text === clean &&
        now - lastSpokenUserTextRef.current.at < 3000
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
        // Live DOM Sight: collect visible product IDs currently on the user's screen!
        const visibleProductIds =
          typeof document !== "undefined"
            ? Array.from(document.querySelectorAll<HTMLElement>("[data-luni-product-id]"))
                .map((el) => el.dataset.luniProductId || "")
                .filter(Boolean)
            : [];

        const res = await fetch("/api/voice-agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextHistory.slice(-12).map((m) => ({ role: m.role, content: m.content })),
            context: {
              currentPath: pathname || "/",
              activeProductId,
              visibleProductIds,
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
            }, 120);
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

  // ── HEARING ENGINE A: Pure 16kHz PCM WAV + Adaptive VAD → /api/voice-stt (100% AR+EN Mix!) ──
  const startAiMixRecording = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      addLog("ERR", "getUserMedia غير مدعوم — التحويل للمايك الفوري");
      return false;
    }

    stopAudioPlayback();
    stopListening();

    try {
      const controller = await startWavMicRecording({
        onLevel: (lvl) => setMicLevel(lvl),
        onVoiceDetected: () => {
          setLiveSubtitle("سامع صوتك يا صاحبي! كمّل كلامك...");
          addLog("MIC", "تم التقاط صوتك من المايك...");
        },
        onError: (msg) => {
          addLog("ERR", `خطأ تسجيل WAV: ${msg}`);
          setMascotState("idle");
          setIsVoiceSessionActive(false);
          voiceSessionRef.current = false;
        },
        onComplete: async (wavBlob, stats) => {
          wavRecorderRef.current = null;
          setMicLevel(0);

          const kb = Math.round(wavBlob.size / 1024);
          addLog(
            "MIC",
            `WAV جاهز (${stats.durationMs}ms | ${kb}KB | maxRms=${stats.maxRms.toFixed(3)} | spoke=${stats.spoke})`
          );

          if (wavBlob.size < 1600 || stats.maxRms < 0.002) {
            addLog("ERR", `المايك لم يلتقط أي صوت (maxRms=${stats.maxRms.toFixed(4)})`);
            setLiveSubtitle("المايك صامت — اتأكد إن المايك مش مكتوم واضغط تاني!");
            setMascotState("idle");
            setIsVoiceSessionActive(false);
            voiceSessionRef.current = false;
            return;
          }

          setMascotState("thinking");
          setLiveSubtitle("لوني بيفهم كلامك (عربي + إنجليزي)...");
          const t0 = performance.now();

          try {
            const fd = new FormData();
            fd.append("audio", wavBlob, "voice.wav");
            const res = await fetch("/api/voice-stt", { method: "POST", body: fd });
            const data = (await res.json()) as {
              transcript?: string;
              raw?: string;
              provider?: string;
              error?: string;
            };
            const dt = Math.round(performance.now() - t0);

            if (res.ok && data.transcript && data.transcript.trim().length >= 2) {
              addLog("STT", `[${data.provider || "ASR"}] في ${dt}ms: "${data.transcript}"`);
              void handleUserTurn(data.transcript, true);
            } else {
              addLog(
                "ERR",
                `STT فشل HTTP ${res.status} (${dt}ms): ${data.error || "نص فارغ"}`,
                res.status >= 500
              );
              setLiveSubtitle("ما سمعتش الكلام واضح، اضغط واتكلم تاني أو بدّل لـ عربي!");
              setMascotState("idle");
              setIsVoiceSessionActive(false);
              voiceSessionRef.current = false;
            }
          } catch (err) {
            addLog("ERR", `خطأ اتصال STT: ${err instanceof Error ? err.message : String(err)}`);
            setLiveSubtitle("تعذر الاتصال بخدمة السمع، جرب تاني!");
            setMascotState("idle");
            setIsVoiceSessionActive(false);
            voiceSessionRef.current = false;
          }
        },
      });

      wavRecorderRef.current = controller;
      setMascotState("listening");
      setFlyTilt(0);
      setLookDir("center");
      setLiveSubtitle("اتكلم عربي أو إنجليزي أو ميكس... لوني سامعك!");
      addLog("MIC", "بدأ تسجيل 16kHz PCM WAV (AI ميكس عربي + إنجليزي + VAD تلقائي)");
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      addLog("ERR", `تعذر فتح المايك (AI ميكس): ${msg}`);
      if (/denied|notallowed|permission/i.test(msg)) {
        toast.error("برجاء السماح بالوصول للميكروفون من إعدادات المتصفح.");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
        return true; // don't retry browser SR on permission denied
      }
      return false;
    }
  }, [stopAudioPlayback, stopListening, handleUserTurn, addLog]);

  // ── HEARING ENGINE B: Instant Browser SpeechRecognition (with 650ms debounce & 3-alternative picker) ──
  const startBrowserSpeech = useCallback(
    (langCode: "ar-EG" | "en-US") => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        addLog("ERR", "SpeechRecognition غير مدعوم في هذا المتصفح");
        toast.error("المتصفح لا يدعم المايك الفوري — جرّب وضع AI ميكس أو الكتابة!");
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
        return;
      }

      stopAudioPlayback();
      stopListening();

      const recognition = new Ctor();
      recognition.lang = langCode;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 5;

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
          const repaired = repairMixedArabicEnglish(captured);
          addLog("MIC", `لوني سمعك (${langCode}): "${repaired}"`);
          void handleUserTurn(repaired, true);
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
        addLog("MIC", `لوني بيسمعك فوري (${langCode} • 650ms)`);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = pickBestAlternative(event.results[i]);
          if (event.results[i].isFinal) {
            finalSegments += (finalSegments ? " " : "") + chunk.trim();
          } else {
            interim += chunk;
          }
        }

        const fullLive = `${finalSegments} ${interim}`.replace(/\s+/g, " ").trim();
        speechBufferRef.current = fullLive;
        setInterimTranscript(fullLive);
        if (fullLive) setLiveSubtitle(fullLive);

        // Fast 650ms silence debounce (nearly 2x faster than before!)
        clearSilenceTimer();
        if (fullLive.length >= 2) {
          silenceTimerRef.current = setTimeout(() => {
            commitTurn();
          }, 650);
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
          const repaired = repairMixedArabicEnglish(captured);
          addLog("MIC", `تم التقاط كلامك: "${repaired}"`);
          void handleUserTurn(repaired, true);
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
    },
    [stopAudioPlayback, stopListening, clearSilenceTimer, handleUserTurn, addLog]
  );

  // Unified startListening router based on selected hearingMode
  const startListening = useCallback(() => {
    if (hearingMode === "ai_mix") {
      void startAiMixRecording().then((started) => {
        if (!started) startBrowserSpeech("ar-EG");
      });
    } else if (hearingMode === "en") {
      startBrowserSpeech("en-US");
    } else {
      startBrowserSpeech("ar-EG");
    }
  }, [hearingMode, startAiMixRecording, startBrowserSpeech]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Tap to talk / Instant Send / Instant Barge-In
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
      // In AI Mix 16kHz WAV mode, tapping immediately encodes & sends to /api/voice-stt!
      if (wavRecorderRef.current) {
        addLog("MIC", "إرسال تسجيل WAV فوراً...");
        wavRecorderRef.current.stopAndFinish();
        return;
      }
      // In Browser mode, send immediately if words captured
      const captured = speechBufferRef.current.trim();
      clearSilenceTimer();
      stopListening();
      if (captured.length >= 2) {
        void handleUserTurn(captured, true);
      } else {
        setIsVoiceSessionActive(false);
        voiceSessionRef.current = false;
        setMascotState("idle");
      }
      return;
    }

    setIsVoiceSessionActive(true);
    voiceSessionRef.current = true;
    setViewMode("mini");
    moveMascotToStage("browse", "wave");
    logChatEvent("chat_started");
    setHasGreeted(true);
    // Start listening IMMEDIATELY on click so the user's first words are NEVER missed!
    startListening();
  }, [
    mascotState,
    unlockAudioOnGesture,
    stopAudioPlayback,
    clearSilenceTimer,
    stopListening,
    handleUserTurn,
    startListening,
    moveMascotToStage,
    addLog,
  ]);

  // ── Playful Mouse Tickle Interaction (Rubbing / hovering cursor over Luni!) ──
  const handleMascotPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      isHoveringMascotRef.current = true;
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;

      // Eyes follow the user's mouse cursor smoothly
      if (relY < -0.25) setLookDir("up");
      else if (relX > 0.14) setLookDir("right");
      else if (relX < -0.14) setLookDir("left");
      else setLookDir("center");

      const now = Date.now();
      const t = tickleEnergyRef.current;
      if (now - t.lastAt > 450) {
        t.dist = 0;
      } else {
        t.dist += Math.hypot(e.clientX - t.lastX, e.clientY - t.lastY);
      }
      t.lastX = e.clientX;
      t.lastY = e.clientY;
      t.lastAt = now;

      // Trigger tickle giggle when mouse rubs over Luni (>= 36px motion)!
      if (t.dist >= 36) {
        t.dist = 0;
        triggerTrick("tickle", 1450);
        setActionPulse((p) => p + 1);

        const lines = hearingMode === "en" ? TICKLE_LINES_EN : TICKLE_LINES_AR;
        const line = lines[t.count % lines.length];
        t.count += 1;

        setTickleBubble(line);
        if (tickleBubbleTimerRef.current) clearTimeout(tickleBubbleTimerRef.current);
        tickleBubbleTimerRef.current = setTimeout(() => setTickleBubble(null), 2600);

        if (viewMode === "mini") {
          setLiveSubtitle(line);
        }

        // Speak giggle aloud if audio is unlocked & not currently busy/speaking (4.5s cooldown)
        if (
          audioUnlockedRef.current &&
          !isMutedRef.current &&
          !isProcessingRef.current &&
          mascotState !== "listening" &&
          mascotState !== "speaking" &&
          now - t.lastSpokenAt > 4500
        ) {
          t.lastSpokenAt = now;
          addLog("ACTION", `زغزغة لوني! ← "${line}"`);
          void speakText(line, voiceGender);
        }
      }
    },
    [hearingMode, viewMode, mascotState, voiceGender, triggerTrick, speakText, addLog]
  );

  const handleMascotPointerLeave = useCallback(() => {
    isHoveringMascotRef.current = false;
    tickleEnergyRef.current.dist = 0;
    setLookDir("center");
  }, []);

  const handleTestVoiceAudio = useCallback(() => {
    unlockAudioOnGesture();
    startDanceParty("dance");
    addLog("AUDIO", "اختبار صوت ورقص لوني...");
    void speakText("أهلاً بيك! أنا لوني، بسمع عربي وإنجليزي وميكس وبعرف أرقص كمان!", voiceGender);
  }, [unlockAudioOnGesture, startDanceParty, speakText, voiceGender, addLog]);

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
    setTrick("none");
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
    setMessages([{ id: "init-welcome", role: "assistant", content: GREETING_TEXT }]);
    dispatchFilterProducts({ clear: true });
    addLog("ACTION", "تم تصفير محادثة لوني");
  }, [stopAudioPlayback, stopListening, flyMascotTo, addLog]);

  const effectivePos =
    viewMode === "mini"
      ? roamPos
      : viewMode === "closed"
        ? idleRoamPos
        : { x: 0, y: 0 };

  const hearingLabel =
    hearingMode === "ar" ? "فوري" : hearingMode === "ai_mix" ? "Whisper" : "EN";

  const statusLabel =
    mascotState === "listening"
      ? `${MASCOT_NAME} بيسمعك (${hearingLabel})...`
      : mascotState === "speaking"
        ? `${MASCOT_NAME} بيتكلم...`
        : mascotState === "thinking"
          ? `${MASCOT_NAME} بيفكر...`
          : trick === "dance" || trick === "moonwalk"
            ? `${MASCOT_NAME} بيرقص!`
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
                      : l.tag === "AGENT" || l.tag === "STT"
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
    <>
      {/* ── PHYSICAL CO-BROWSING CLICK SPOTLIGHT ("أكنه راح داس") ── */}
      <AnimatePresence>
        {clickSpot && (
          <motion.div
            key={clickSpot.id}
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.05 }}
            transition={{ duration: 0.25 }}
            style={{
              left: clickSpot.x - 4,
              top: clickSpot.y - 4,
              width: clickSpot.w + 8,
              height: clickSpot.h + 8,
            }}
            className="fixed z-[99998] pointer-events-none rounded-2xl border-2 border-[#D4B886] shadow-[0_0_0_4px_rgba(212,184,134,0.28)]"
          >
            <motion.span
              initial={{ scale: 0.2, opacity: 0.95 }}
              animate={{ scale: 2.2, opacity: 0 }}
              transition={{ duration: 0.65, ease: "easeOut" }}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#D4B886]/60 border-2 border-white"
            />
            {clickSpot.label && (
              <span
                dir="rtl"
                className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-zinc-950 text-[#D4B886] text-[10px] font-black shadow-lg"
              >
                {MASCOT_NAME}: {clickSpot.label}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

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
        stiffness: 155,
        damping: 17,
        mass: 0.78,
      }}
      className="fixed bottom-5 left-4 sm:bottom-6 sm:left-6 z-[99999] select-none pointer-events-none flex flex-col items-start gap-2.5 will-change-transform"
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
            className="pointer-events-auto w-[295px] sm:w-[345px] rounded-2xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_20px_50px_rgba(0,0,0,0.24)] overflow-hidden text-right cursor-grab active:cursor-grabbing"
          >
            <div className="p-3.5">
              {/* Top Status & Controls */}
              <div className="flex items-center justify-between gap-1.5 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {mascotState === "speaking" || mascotState === "listening" ? (
                    <VoiceEqualizer
                      active={true}
                      mode={mascotState === "listening" ? "listening" : "speaking"}
                    />
                  ) : (
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        mascotState === "thinking" ? "bg-amber-500 animate-pulse" : "bg-emerald-500"
                      }`}
                    />
                  )}
                  <span className="text-[11px] font-extrabold text-zinc-800 dark:text-zinc-100 truncate">
                    {statusLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  {/* Mixed AR+EN Hearing Mode Toggle */}
                  <button
                    type="button"
                    onClick={cycleHearingMode}
                    title="تبديل لغة السمع (AI ميكس / عربي / EN)"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <Languages size={10} />
                    <span>{hearingLabel}</span>
                  </button>

                  {/* Female / Male Voice Toggle */}
                  <button
                    type="button"
                    onClick={toggleVoiceGender}
                    title="تبديل صوت لوني (أنثوي / ذكوري)"
                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {voiceGender === "female" ? "أنثوي" : "ذكوري"}
                  </button>

                  {/* Dance Party Button */}
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioOnGesture();
                      startDanceParty("dance");
                    }}
                    title="خلي لوني يرقص ويلعب!"
                    className="p-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
                  >
                    <Music size={12} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowLogs((s) => !s)}
                    title="سجل التشخيص"
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      showLogs
                        ? "bg-amber-500 text-zinc-950"
                        : "text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <Terminal size={12} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      flyMascotTo(0, 0, "none");
                      setViewMode("expanded");
                    }}
                    title="توسيع"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                  >
                    <Maximize2 size={12} />
                  </button>

                  <button
                    type="button"
                    onClick={handleCloseAll}
                    title="إغلاق"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>

              {/* Live Subtitle Text */}
              <p className="text-xs sm:text-[13px] leading-relaxed font-semibold text-zinc-800 dark:text-zinc-100 line-clamp-3">
                {interimTranscript || liveSubtitle}
              </p>

              {/* Live Voice Energy Meter Bar (proves mic is actively hearing you!) */}
              {mascotState === "listening" && (
                <div className="mt-2 h-1.5 w-full rounded-full bg-emerald-100 dark:bg-emerald-950/80 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-emerald-500"
                    animate={{ width: `${Math.max(10, Math.round(micLevel * 100))}%` }}
                    transition={{ duration: 0.08, ease: "linear" }}
                  />
                </div>
              )}

              {/* Quick Playground Strip (Dance / Flip / Roam Screen) */}
              {mascotState !== "listening" && (
                <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioOnGesture();
                      startDanceParty("dance");
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    <Music size={10} />
                    <span>ارقص</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioOnGesture();
                      startDanceParty("backflip");
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    <FlipHorizontal2 size={10} />
                    <span>شقلب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioOnGesture();
                      startPlaygroundTour();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    <Compass size={10} />
                    <span>العب في الشاشة</span>
                  </button>
                </div>
              )}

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
                    <>
                      <Send size={11} className="rtl:scale-x-[-1]" />
                      <span>خلصت؟ ابعت دلوقتي</span>
                    </>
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
            className="pointer-events-auto w-[92vw] sm:w-[380px] max-h-[85vh] flex flex-col rounded-3xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_24px_65px_rgba(0,0,0,0.28)] overflow-hidden"
          >
            {/* Header Bar */}
            <div className="px-3.5 py-3 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 flex-nowrap min-w-0">
                <button
                  type="button"
                  onClick={cycleHearingMode}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                  title="تبديل لغة السمع (AI ميكس / عربي / EN)"
                >
                  <Languages size={11} />
                  <span>{hearingLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleVoiceGender}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-[10px] font-bold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
                  title="تبديل نوع الصوت"
                >
                  <UserRound size={11} />
                  <span>{voiceGender === "female" ? "أنثوي" : "ذكوري"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    startDanceParty("dance");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-[10px] font-bold text-amber-800 dark:text-amber-300 transition-colors cursor-pointer"
                  title="خلي لوني يرقص ويلعب في الشاشة!"
                >
                  <Music size={11} />
                  <span>ارقص</span>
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
                  <Terminal size={12} />
                </button>
              </div>

              <div className="flex items-center gap-0.5 flex-shrink-0">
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
                  {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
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
                  title="خلي لوني يلعب في الشاشة"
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
                  <X size={14} />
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
                اتكلم عربي أو إنجليزي أو ميكس — ولوني هيفهمك ويتحكم بالموقع!
              </p>

              <button
                type="button"
                onClick={handleToggleVoiceCall}
                onPointerMove={handleMascotPointerMove}
                onPointerLeave={handleMascotPointerLeave}
                className="relative group focus:outline-none cursor-pointer my-1"
                aria-label="تحدث مع لوني أو زغزغه بالماوس"
              >
                <LunoVoiceMascot
                  state={mascotState}
                  size="lg"
                  lookDir={lookDir}
                  flyTilt={flyTilt}
                  trick={trick}
                  micLevel={micLevel}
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
                    <span>اضغط واتكلم مع {MASCOT_NAME} ({hearingLabel})</span>
                  </>
                )}
              </button>

              {/* Live Voice Energy Bar inside Expanded Card */}
              {mascotState === "listening" && (
                <div className="mt-2 w-48 h-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-emerald-500"
                    animate={{ width: `${Math.max(10, Math.round(micLevel * 100))}%` }}
                    transition={{ duration: 0.08, ease: "linear" }}
                  />
                </div>
              )}

              {/* 1-Tap Playground Controls inside Expanded Card */}
              <div className="mt-2 flex items-center justify-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    startDanceParty("dance");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold transition-colors cursor-pointer"
                >
                  <Music size={10} />
                  <span>ارقص</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    startDanceParty("backflip");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 text-[10px] font-bold transition-colors cursor-pointer"
                >
                  <FlipHorizontal2 size={10} />
                  <span>شقلب</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioOnGesture();
                    startPlaygroundTour();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold transition-colors cursor-pointer"
                >
                  <Compass size={10} />
                  <span>العب في الشاشة</span>
                </button>
              </div>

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
            <div className="flex-1 min-h-[84px] max-h-[175px] overflow-y-auto px-4 py-2 space-y-2 border-t border-zinc-100 dark:border-zinc-800/70 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                placeholder={`اسأل ${MASCOT_NAME} عربي أو English...`}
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
            ? { x: [0, 16, -10, 12, 0], y: [0, -10, 3, -7, 0] }
            : viewMode === "mini" && mascotState === "idle"
              ? { x: [0, 9, -9, 0], y: [0, -6, 3, 0] }
              : { x: 0, y: 0 }
        }
        transition={{
          duration: mascotState === "speaking" ? 2.0 : 3.2,
          repeat: viewMode === "mini" && mascotState !== "listening" ? Infinity : 0,
          ease: "easeInOut",
        }}
      >
        <motion.button
          type="button"
          onClick={() => {
            unlockAudioOnGesture();
            if (viewMode === "closed") {
              triggerTrick("wave", 900);
              setViewMode("expanded");
            } else if (viewMode === "mini") {
              handleToggleVoiceCall();
            } else {
              setViewMode("mini");
            }
          }}
          onPointerMove={handleMascotPointerMove}
          onPointerLeave={handleMascotPointerLeave}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.92 }}
          aria-label={`تحدث مع ${MASCOT_NAME}`}
          className="relative group flex items-center justify-center rounded-full focus:outline-none cursor-pointer"
        >
          {/* Floating Giggle Bubble when Tickled on Screen (closed state only so it never overlaps expanded input!) */}
          <AnimatePresence>
            {tickleBubble && viewMode === "closed" && (
              <motion.div
                key={tickleBubble}
                dir={hearingMode === "en" ? "ltr" : "rtl"}
                initial={{ opacity: 0, y: 10, scale: 0.8 }}
                animate={{ opacity: 1, y: -8, scale: 1 }}
                exit={{ opacity: 0, y: -14, scale: 0.85 }}
                className="pointer-events-none absolute -top-11 left-0 whitespace-nowrap px-3 py-1.5 rounded-2xl bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 shadow-xl text-[11px] font-black text-zinc-900 dark:text-white z-20"
              >
                {tickleBubble}
              </motion.div>
            )}
          </AnimatePresence>

          <LunoVoiceMascot
            state={viewMode === "closed" ? "idle" : mascotState}
            size="md"
            lookDir={lookDir}
            flyTilt={flyTilt}
            trick={trick}
            micLevel={micLevel}
            actionPulse={actionPulse}
          />

          <span
            className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full flex items-center justify-center border-2 border-white dark:border-zinc-950 shadow-md transition-colors ${
              mascotState === "listening"
                ? "bg-emerald-500 text-white"
                : mascotState === "speaking"
                  ? "bg-rose-500 text-white"
                  : trick === "dance"
                    ? "bg-amber-500 text-zinc-950"
                    : "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
            }`}
          >
            {mascotState === "listening" ? (
              <Mic size={11} />
            ) : trick === "dance" ? (
              <Music size={11} />
            ) : (
              <Volume2 size={11} />
            )}
          </span>
        </motion.button>

        {viewMode === "closed" && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.6 }}
            onClick={() => {
              unlockAudioOnGesture();
              triggerTrick("wave", 900);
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
    </>
  );
}
