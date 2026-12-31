"use client";

import { motion } from "framer-motion";

export type MascotState = "idle" | "listening" | "thinking" | "speaking" | "excited" | "calm";
export type MascotLookDir = "center" | "right" | "left" | "up";
export type MascotTrick =
  | "none"
  | "spin"
  | "backflip"
  | "hop"
  | "wave"
  | "wink"
  | "dance"
  | "moonwalk"
  | "tickle"
  | "zoom"
  | "walk";

interface LunoVoiceMascotProps {
  state: MascotState;
  size?: "sm" | "md" | "lg";
  lookDir?: MascotLookDir;
  flyTilt?: number;
  trick?: MascotTrick;
  micLevel?: number; // 0..1 live microphone voice energy
  actionPulse?: number;
  className?: string;
}

const SIZE_MAP = {
  sm: 58,
  md: 80,
  lg: 120,
};

/**
 * "Luni" (لوني) — Ultra-expressive animated marshmallow companion for Luno Store.
 * Supports full Dance Party mode (cool shades, disco groove, floating ♪ ♫ notes, confetti dots),
 * 360° backflips, moonwalk slides, rubber hops, live mic-level reaction, and smooth lip-sync.
 */
export function LunoVoiceMascot({
  state,
  size = "md",
  lookDir = "center",
  flyTilt = 0,
  trick = "none",
  micLevel = 0,
  actionPulse = 0,
  className = "",
}: LunoVoiceMascotProps) {
  const px = SIZE_MAP[size];
  const isListening = state === "listening";
  const isSpeaking = state === "speaking";
  const isThinking = state === "thinking";
  const isExcited = state === "excited";
  const isDancing = trick === "dance" || trick === "moonwalk";
  const isTickled = trick === "tickle";
  const isZooming = trick === "zoom";
  const isWalking = trick === "walk" || trick === "moonwalk";
  const isFlipping = trick === "backflip" || trick === "spin";
  const isFlying = Math.abs(flyTilt) > 1 || isZooming;

  const eyeShiftX = lookDir === "right" ? 5 : lookDir === "left" ? -5 : 0;
  const eyeShiftY = lookDir === "up" ? -4 : 0;
  const liveScaleBoost = isListening ? 1 + Math.min(0.14, micLevel * 0.22) : 1;

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: px, height: px }}
    >
      {/* Celebratory Arrival / Action Burst Ring */}
      {actionPulse > 0 && (
        <motion.span
          key={actionPulse}
          className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#D4B886]"
          initial={{ scale: 0.78, opacity: 0.95 }}
          animate={{ scale: 1.85, opacity: 0 }}
          transition={{ duration: 0.65, ease: "easeOut" }}
        />
      )}

      {/* Floating Laugh Bubbles ("ههه" / "هاها") When Tickled! */}
      {isTickled && (
        <div className="pointer-events-none absolute -inset-6 overflow-visible" aria-hidden="true">
          <motion.span
            className="absolute -left-2 top-0 text-[11px] font-black text-rose-500 bg-white/90 dark:bg-zinc-900/90 px-1.5 py-0.5 rounded-full shadow-sm"
            animate={{ y: [6, -24], x: [0, -10], opacity: [0, 1, 0], rotate: [-14, 10] }}
            transition={{ duration: 0.75, repeat: Infinity, ease: "easeOut" }}
          >
            ههه
          </motion.span>
          <motion.span
            className="absolute -right-3 top-1 text-[11px] font-black text-amber-500 bg-white/90 dark:bg-zinc-900/90 px-1.5 py-0.5 rounded-full shadow-sm"
            animate={{ y: [8, -26], x: [0, 12], opacity: [0, 1, 0], rotate: [12, -12] }}
            transition={{ duration: 0.8, repeat: Infinity, delay: 0.22, ease: "easeOut" }}
          >
            هاها!
          </motion.span>
          <motion.span
            className="absolute left-1/2 -top-3 text-[10px] font-black text-pink-500 bg-white/90 dark:bg-zinc-900/90 px-1.5 py-0.5 rounded-full shadow-sm"
            animate={{ y: [4, -22], x: [-6, 6], opacity: [0, 1, 0] }}
            transition={{ duration: 0.7, repeat: Infinity, delay: 0.42, ease: "easeOut" }}
          >
            بسس!
          </motion.span>
        </div>
      )}

      {/* Floating Musical Notes & Confetti Dots During Dance Party */}
      {isDancing && (
        <div className="pointer-events-none absolute -inset-5 overflow-visible" aria-hidden="true">
          <motion.span
            className="absolute left-0 top-2 text-sm font-black text-amber-500 drop-shadow"
            animate={{ y: [6, -22, -32], x: [0, -8, -12], opacity: [0, 1, 0], rotate: [-12, 14, -8] }}
            transition={{ duration: 1.15, repeat: Infinity, ease: "easeOut" }}
          >
            ♪
          </motion.span>
          <motion.span
            className="absolute right-0 top-1 text-base font-black text-emerald-500 drop-shadow"
            animate={{ y: [8, -24, -36], x: [0, 9, 14], opacity: [0, 1, 0], rotate: [10, -16, 12] }}
            transition={{ duration: 1.25, repeat: Infinity, delay: 0.35, ease: "easeOut" }}
          >
            ♫
          </motion.span>
          <motion.span
            className="absolute left-1/2 -top-2 text-xs font-black text-rose-500 drop-shadow"
            animate={{ y: [4, -26], x: [-6, 8], opacity: [0, 1, 0] }}
            transition={{ duration: 1.0, repeat: Infinity, delay: 0.65, ease: "easeOut" }}
          >
            ♪
          </motion.span>
          {/* Tiny Confetti Dots */}
          {[
            { c: "bg-amber-400", x: -24, y: -18, d: 0 },
            { c: "bg-emerald-400", x: 26, y: -16, d: 0.25 },
            { c: "bg-rose-400", x: -18, y: 18, d: 0.5 },
            { c: "bg-sky-400", x: 22, y: 16, d: 0.7 },
          ].map((dot, idx) => (
            <motion.span
              key={idx}
              className={`absolute left-1/2 top-1/2 w-2 h-2 rounded-full ${dot.c}`}
              animate={{
                x: [0, dot.x, dot.x * 1.25],
                y: [0, dot.y, dot.y * 1.3],
                scale: [0.4, 1.1, 0],
                opacity: [0, 1, 0],
              }}
              transition={{ duration: 0.95, repeat: Infinity, delay: dot.d, ease: "easeOut" }}
            />
          ))}
        </div>
      )}

      {/* Soft Motion Trail Puffs & Cartoon Speed Lines When Flying / Zooming */}
      {isFlying && (
        <>
          <motion.span
            className="pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-white/85 dark:bg-zinc-200/55 blur-[1px]"
            style={{ left: flyTilt >= 0 ? -12 : undefined, right: flyTilt < 0 ? -12 : undefined, bottom: 14 }}
            initial={{ scale: 0.95, opacity: 0.9, x: 0 }}
            animate={{ scale: 0.2, opacity: 0, x: flyTilt >= 0 ? -30 : 30, y: 6 }}
            transition={{ duration: 0.45, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className="pointer-events-none absolute w-2.5 h-2.5 rounded-full bg-[#D4B886]/85 blur-[0.5px]"
            style={{ left: flyTilt >= 0 ? -4 : undefined, right: flyTilt < 0 ? -4 : undefined, bottom: 26 }}
            initial={{ scale: 0.85, opacity: 0.8, x: 0 }}
            animate={{ scale: 0.15, opacity: 0, x: flyTilt >= 0 ? -24 : 24, y: -5 }}
            transition={{ duration: 0.38, repeat: Infinity, delay: 0.14, ease: "easeOut" }}
          />
          <motion.span
            className="pointer-events-none absolute h-[2px] w-6 rounded-full bg-[#D4B886]/80"
            style={{ left: flyTilt >= 0 ? -22 : undefined, right: flyTilt < 0 ? -22 : undefined, top: "42%" }}
            animate={{ x: [0, flyTilt >= 0 ? -16 : 16], opacity: [0.9, 0] }}
            transition={{ duration: 0.32, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className="pointer-events-none absolute h-[2px] w-4 rounded-full bg-zinc-400/70"
            style={{ left: flyTilt >= 0 ? -18 : undefined, right: flyTilt < 0 ? -18 : undefined, top: "58%" }}
            animate={{ x: [0, flyTilt >= 0 ? -14 : 14], opacity: [0.75, 0] }}
            transition={{ duration: 0.36, repeat: Infinity, delay: 0.12, ease: "easeOut" }}
          />
        </>
      )}

      {/* Live Audio / Disco Aura Rings */}
      {(isListening || isSpeaking || isDancing) && (
        <>
          <motion.span
            className={`pointer-events-none absolute inset-0 rounded-full border-2 ${
              isDancing
                ? "border-amber-400/80"
                : isListening
                  ? "border-emerald-500/65"
                  : "border-[#D4B886]/80"
            }`}
            initial={{ scale: 0.9, opacity: 0.8 }}
            animate={{ scale: [0.92, 1.36, 1.56], opacity: [0.8, 0.3, 0] }}
            transition={{ duration: isDancing ? 0.62 : isListening ? 1.0 : 0.72, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className={`pointer-events-none absolute inset-0 rounded-full border ${
              isDancing
                ? "border-rose-400/50"
                : isListening
                  ? "border-emerald-400/45"
                  : "border-zinc-900/20 dark:border-white/30"
            }`}
            initial={{ scale: 0.9, opacity: 0.65 }}
            animate={{ scale: [0.92, 1.26, 1.42], opacity: [0.55, 0.2, 0] }}
            transition={{
              duration: isDancing ? 0.62 : isListening ? 1.0 : 0.72,
              repeat: Infinity,
              delay: 0.25,
              ease: "easeOut",
            }}
          />
        </>
      )}

      {/* Ground Shadow / Disco Floor Spotlight */}
      <motion.div
        className={`pointer-events-none absolute -bottom-1.5 rounded-full blur-[4px] ${
          isDancing
            ? "w-[82%] h-[18%] bg-gradient-to-r from-amber-400/65 via-rose-400/60 to-emerald-400/65"
            : "w-[64%] h-[13%] bg-black/22 dark:bg-black/60"
        }`}
        animate={
          isFlipping || trick === "hop"
            ? { scaleX: [1, 0.52, 1.08, 1], opacity: [0.5, 0.15, 0.55, 0.45] }
            : isDancing
              ? { scaleX: [0.85, 1.18, 0.85], opacity: [0.6, 0.95, 0.6] }
              : isSpeaking
                ? { scaleX: [1, 0.84, 1.05, 0.88, 1], opacity: [0.48, 0.28, 0.52, 0.3, 0.48] }
                : { scaleX: [1, 0.92, 1], opacity: [0.45, 0.3, 0.45] }
        }
        transition={{
          duration: isFlipping ? 0.7 : isDancing ? 0.48 : isSpeaking ? 0.4 : 2.0,
          repeat: isFlipping ? 0 : Infinity,
          ease: "easeInOut",
        }}
      />

      {/* Playful Trick & Flight-Banking Wrapper */}
      <motion.div
        className="relative w-full h-full flex items-center justify-center"
        animate={
          isTickled
            ? {
                x: [-5, 5, -6, 6, -4, 4, 0],
                y: [0, -8, -2, -10, -3, -7, 0],
                rotate: [-13, 13, -15, 14, -10, 10, 0],
                scaleX: [1.1, 0.88, 1.12, 0.9, 1.08, 0.92, 1],
                scaleY: [0.9, 1.12, 0.88, 1.1, 0.92, 1.08, 1],
              }
            : trick === "backflip"
            ? { rotate: [0, -360], y: [0, -28, -32, 0], scale: [1, 1.14, 1.06, 1] }
            : trick === "spin"
              ? { rotate: [0, 360], y: [0, -20, 0], scale: [1, 1.12, 1] }
              : trick === "dance"
                ? {
                    x: [-10, 10, -10],
                    y: [0, -14, 0, -11, 0],
                    rotate: [-14, 14, -14],
                    scaleX: [1.06, 0.92, 1.08, 0.92, 1.06],
                    scaleY: [0.94, 1.08, 0.92, 1.08, 0.94],
                  }
                : trick === "moonwalk"
                  ? {
                      x: [-22, 22, -22],
                      y: [0, -6, 0, -6, 0],
                      rotate: [-10, 10, -10],
                    }
                  : trick === "zoom"
                    ? {
                        y: [0, -14, -6, -16, 0],
                        rotate: [flyTilt || 16, (flyTilt || 16) * 1.18, flyTilt || 14],
                        scaleX: [1.08, 1.14, 1.06],
                        scaleY: [0.92, 0.88, 0.94],
                      }
                    : trick === "walk"
                      ? {
                          y: [0, -9, 0, -9, 0],
                          rotate: [-9, 9, -9],
                        }
                      : trick === "hop"
                        ? {
                            y: [0, -24, 0, -14, 0],
                            scaleX: [1, 0.86, 1.14, 0.94, 1],
                            scaleY: [1, 1.16, 0.86, 1.08, 1],
                          }
                        : { rotate: flyTilt, scale: liveScaleBoost }
        }
        transition={
          isTickled
            ? { duration: 0.34, repeat: Infinity, ease: "easeInOut" }
            : trick === "backflip" || trick === "spin"
            ? { duration: 0.72, ease: [0.34, 1.56, 0.64, 1] }
            : trick === "dance"
              ? { duration: 0.62, repeat: Infinity, ease: "easeInOut" }
              : trick === "moonwalk"
                ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" }
                : trick === "zoom"
                  ? { duration: 0.55, repeat: Infinity, ease: "easeInOut" }
                  : trick === "walk"
                    ? { duration: 0.52, repeat: Infinity, ease: "easeInOut" }
                    : trick === "hop"
                      ? { duration: 0.68, ease: "easeInOut" }
                      : { type: "spring", stiffness: 240, damping: 18 }
        }
      >
        {/* Continuous Alive Breathing / Talking / Listening Motion */}
        <motion.div
          className="relative w-full h-full flex items-center justify-center"
          animate={
            isDancing
              ? { y: 0, rotate: 0 }
              : isSpeaking
                ? {
                    y: [0, -6, 0, -4, 0],
                    scaleX: [1, 0.96, 1.04, 0.97, 1],
                    scaleY: [1, 1.05, 0.96, 1.04, 1],
                    rotate: [-3, 3.5, -2.5, 2.5, -3],
                  }
                : isListening
                  ? {
                      y: [0, -4.5, 0],
                      rotate: [-6, -3, -6],
                    }
                  : isThinking
                    ? {
                        y: [0, -3, 0],
                        rotate: [-7, 7, -7],
                      }
                    : isExcited
                      ? {
                          y: [0, -11, 0, -6, 0],
                          scaleX: [1, 0.92, 1.08, 0.96, 1],
                          scaleY: [1, 1.1, 0.92, 1.05, 1],
                          rotate: [0, -8, 8, -4, 0],
                        }
                      : {
                          y: [0, -5, 0],
                          rotate: [-2.5, 2.5, -2.5],
                        }
          }
          transition={{
            duration: isSpeaking ? 0.42 : isListening ? 0.95 : isThinking ? 0.85 : isExcited ? 0.62 : 2.1,
            repeat: isDancing ? 0 : Infinity,
            ease: "easeInOut",
          }}
        >
          <svg
            viewBox="0 0 140 130"
            width={px}
            height={px}
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="drop-shadow-[0_12px_24px_rgba(0,0,0,0.24)] overflow-visible"
          >
            <defs>
              <radialGradient id="luniBodyGrad" cx="34%" cy="25%" r="74%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="65%" stopColor="#F6F4EF" />
                <stop offset="100%" stopColor="#D8D2C5" />
              </radialGradient>
              <radialGradient id="luniSheenGrad" cx="30%" cy="20%" r="42%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Left Expressive Waving / Party-Pumping / Tickle-Flapping Hand */}
            <motion.ellipse
              cx="16"
              cy="72"
              rx="10.5"
              ry="7.5"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                isTickled
                  ? { y: [6, -28, 4, -24, 6], rotate: [-42, 52, -38, 48, -42] }
                  : isDancing
                    ? { y: [6, -34, 6], rotate: [-35, 48, -35] }
                    : trick === "wave" || isExcited
                      ? { y: [-4, -30, -4, -30, -4], rotate: [-28, 42, -28, 42, -28] }
                      : isSpeaking
                        ? { y: [-2, -16, 0, -14, -2], rotate: [-18, 28, -12, 24, -18] }
                        : isListening
                          ? { y: [-2, -10, -2], rotate: [-10, 14, -10] }
                          : { y: [2, -4, 2], rotate: [-6, 6, -6] }
              }
              transition={{
                duration: isTickled ? 0.22 : isDancing ? 0.38 : trick === "wave" ? 0.5 : isSpeaking ? 0.42 : 1.7,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "26px 72px" }}
            />

            {/* Right Expressive Waving / Alternating Party / Tickle Hand */}
            <motion.ellipse
              cx="124"
              cy="72"
              rx="10.5"
              ry="7.5"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                isTickled
                  ? { y: [-26, 6, -28, 4, -26], rotate: [52, -42, 48, -38, 52] }
                  : isDancing
                    ? { y: [-34, 6, -34], rotate: [48, -35, 48] }
                    : trick === "wave" || isExcited
                      ? { y: [-4, -30, -4, -30, -4], rotate: [28, -42, 28, -42, 28] }
                      : isSpeaking
                        ? { y: [0, -14, -2, -16, 0], rotate: [18, -26, 12, -28, 18] }
                        : isListening
                          ? { y: [-2, -10, -2], rotate: [10, -14, 10] }
                          : { y: [2, -4, 2], rotate: [6, -6, 6] }
              }
              transition={{
                duration: isTickled ? 0.22 : isDancing ? 0.38 : trick === "wave" ? 0.5 : isSpeaking ? 0.42 : 1.7,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "114px 72px" }}
            />

            {/* Cute Bouncing Marshmallow Feet (animate y/x/rotate only — zero SVG warnings!) */}
            <motion.ellipse
              cx="51"
              cy="112"
              rx="10.5"
              ry="6.8"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                isTickled
                  ? { y: [0, -10, 2, -9, 0], rotate: [-28, 32, -24, 28, -28] }
                  : isDancing
                    ? { y: [0, -11, 0], x: [-5, 5, -5], rotate: [-18, 18, -18] }
                    : isWalking || isFlying
                      ? { y: [0, -9, 0], x: [-6, 6, -6], rotate: [-20, 16, -20] }
                      : isFlipping || trick === "hop"
                        ? { y: [0, -10, 0], rotate: [-12, 12, 0] }
                        : isSpeaking
                          ? { y: [0, -4, 0], rotate: [-6, 6, -6] }
                          : { y: [0, -2, 0] }
              }
              transition={{
                duration: isTickled ? 0.2 : isDancing ? 0.36 : isWalking || isFlying ? 0.28 : 0.9,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "51px 112px" }}
            />
            <motion.ellipse
              cx="89"
              cy="112"
              rx="10.5"
              ry="6.8"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                isTickled
                  ? { y: [-9, 2, -10, 0, -9], rotate: [32, -28, 28, -24, 32] }
                  : isDancing
                    ? { y: [-11, 0, -11], x: [5, -5, 5], rotate: [18, -18, 18] }
                    : isWalking || isFlying
                      ? { y: [-9, 0, -9], x: [6, -6, 6], rotate: [16, -20, 16] }
                      : isFlipping || trick === "hop"
                        ? { y: [0, -10, 0], rotate: [12, -12, 0] }
                        : isSpeaking
                          ? { y: [-4, 0, -4], rotate: [6, -6, 6] }
                          : { y: [-2, 0, -2] }
              }
              transition={{
                duration: isTickled ? 0.2 : isDancing ? 0.36 : isWalking || isFlying ? 0.28 : 0.9,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "89px 112px" }}
            />

            {/* Soft Marshmallow Body */}
            <path
              d="M70 14 C101 14 118 31 118 61 C118 91 102 110 70 110 C38 110 22 91 22 61 C22 31 39 14 70 14 Z"
              fill="url(#luniBodyGrad)"
              stroke="#E5E0D6"
              strokeWidth="1.6"
            />

            {/* Top Gloss Highlight */}
            <ellipse cx="53" cy="33" rx="23" ry="11" fill="url(#luniSheenGrad)" />

            {/* Rosy Cheeks (extra rosy when tickled!) */}
            <motion.ellipse
              cx="41"
              cy="69"
              rx={isTickled ? "10" : "7.5"}
              ry={isTickled ? "5.8" : "4.2"}
              fill={isTickled ? "#FB7185" : "#F49AA5"}
              animate={{
                opacity: isTickled ? [0.75, 0.98, 0.75] : isDancing || isSpeaking || isExcited || isListening ? [0.5, 0.82, 0.5] : 0.36,
              }}
              transition={{ duration: isTickled ? 0.28 : 0.55, repeat: Infinity }}
            />
            <motion.ellipse
              cx="99"
              cy="69"
              rx={isTickled ? "10" : "7.5"}
              ry={isTickled ? "5.8" : "4.2"}
              fill={isTickled ? "#FB7185" : "#F49AA5"}
              animate={{
                opacity: isTickled ? [0.75, 0.98, 0.75] : isDancing || isSpeaking || isExcited || isListening ? [0.5, 0.82, 0.5] : 0.36,
              }}
              transition={{ duration: isTickled ? 0.28 : 0.55, repeat: Infinity }}
            />

            {/* Tickled > < Laughing Eyes / Cool Dance Shades / Normal Eyes */}
            {isTickled ? (
              <g>
                <path d="M44 52 L56 57 L44 62" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M96 52 L84 57 L96 62" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </g>
            ) : isDancing ? (
              <g>
                <rect x="33" y="47" width="32" height="19" rx="7" fill="#111111" stroke="#D4B886" strokeWidth="1.6" />
                <rect x="75" y="47" width="32" height="19" rx="7" fill="#111111" stroke="#D4B886" strokeWidth="1.6" />
                <line x1="65" y1="55" x2="75" y2="55" stroke="#D4B886" strokeWidth="2.4" />
                <line x1="39" y1="52" x2="47" y2="52" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
                <line x1="81" y1="52" x2="89" y2="52" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
              </g>
            ) : isExcited ? (
              <motion.g animate={{ x: eyeShiftX, y: eyeShiftY }} transition={{ type: "spring", stiffness: 260, damping: 20 }}>
                <path d="M45 58 Q52 49 59 58" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" fill="none" />
                <path d="M81 58 Q88 49 95 58" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" fill="none" />
              </motion.g>
            ) : trick === "wink" ? (
              <motion.g animate={{ x: eyeShiftX, y: eyeShiftY }}>
                <circle cx="52" cy="57" r="6.8" fill="#18181B" />
                <circle cx="49.7" cy="54.4" r="2.3" fill="#FFFFFF" />
                <path d="M81 57 Q88 50 95 57" stroke="#18181B" strokeWidth="4.2" strokeLinecap="round" fill="none" />
              </motion.g>
            ) : (
              <motion.g
                animate={
                  isThinking
                    ? { x: [-4, 4, -4], y: [-3, -3, -3] }
                    : {
                        x: eyeShiftX,
                        y: eyeShiftY,
                        scaleY: [1, 1, 1, 0.12, 1],
                      }
                }
                transition={{
                  x: { type: "spring", stiffness: 260, damping: 20 },
                  y: { type: "spring", stiffness: 260, damping: 20 },
                  scaleY: {
                    duration: isListening ? 2.4 : 3.2,
                    repeat: Infinity,
                    times: [0, 0.45, 0.88, 0.94, 1],
                    ease: "easeInOut",
                  },
                }}
                style={{ transformOrigin: "70px 57px" }}
              >
                <circle cx="52" cy="57" r="6.8" fill="#18181B" />
                <circle cx="49.7" cy="54.4" r="2.3" fill="#FFFFFF" />
                <circle cx="54.4" cy="59.4" r="1.1" fill="#FFFFFF" opacity="0.7" />
                <circle cx="88" cy="57" r="6.8" fill="#18181B" />
                <circle cx="85.7" cy="54.4" r="2.3" fill="#FFFFFF" />
                <circle cx="90.4" cy="59.4" r="1.1" fill="#FFFFFF" opacity="0.7" />
              </motion.g>
            )}

            {/* Smooth Reactive Lip-Sync / Tickle Giggle / Party Smile Mouth */}
            {isTickled ? (
              <g>
                <motion.path
                  d="M54 71 Q70 92 86 71 Z"
                  fill="#18181B"
                  animate={{ scaleY: [0.85, 1.15, 0.88, 1.12, 0.85] }}
                  transition={{ duration: 0.25, repeat: Infinity }}
                  style={{ transformOrigin: "70px 76px" }}
                />
                <ellipse cx="70" cy="82" rx="7" ry="3.5" fill="#FB7185" />
              </g>
            ) : isSpeaking ? (
              <g>
                <motion.ellipse
                  cx="70"
                  cy="76"
                  rx="9.5"
                  ry="8"
                  fill="#18181B"
                  animate={{ scaleY: [0.38, 1.18, 0.5, 1.28, 0.35, 1.06, 0.38] }}
                  transition={{ duration: 0.34, repeat: Infinity, ease: "easeInOut" }}
                  style={{ transformOrigin: "70px 76px" }}
                />
                <motion.ellipse
                  cx="70"
                  cy="80"
                  rx="5"
                  ry="2.6"
                  fill="#F08A95"
                  animate={{ scaleY: [0.4, 1.15, 0.55, 1.25, 0.4] }}
                  transition={{ duration: 0.34, repeat: Infinity, ease: "easeInOut" }}
                  style={{ transformOrigin: "70px 80px" }}
                />
              </g>
            ) : isDancing ? (
              <g>
                <path d="M56 72 Q70 88 84 72 Z" fill="#18181B" />
                <ellipse cx="70" cy="79" rx="6" ry="2.8" fill="#F08A95" />
              </g>
            ) : isListening ? (
              <motion.circle
                cx="70"
                cy="75"
                r="5.2"
                fill="#18181B"
                animate={{ scale: [0.85, 1.12 + Math.min(0.7, micLevel * 1.1), 0.85] }}
                transition={{ duration: 0.45, repeat: Infinity, ease: "easeInOut" }}
                style={{ transformOrigin: "70px 75px" }}
              />
            ) : isThinking ? (
              <path d="M64 76 Q70 72 76 76" stroke="#18181B" strokeWidth="3.6" strokeLinecap="round" fill="none" />
            ) : (
              <path d="M58 72 Q70 84 82 72" stroke="#18181B" strokeWidth="4" strokeLinecap="round" fill="none" />
            )}
          </svg>
        </motion.div>
      </motion.div>
    </div>
  );
}
