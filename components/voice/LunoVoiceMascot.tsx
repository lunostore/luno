"use client";

import { motion } from "framer-motion";

export type MascotState = "idle" | "listening" | "thinking" | "speaking" | "excited" | "calm";
export type MascotLookDir = "center" | "right" | "left" | "up";
export type MascotTrick = "none" | "spin" | "hop" | "wave" | "wink";

interface LunoVoiceMascotProps {
  state: MascotState;
  size?: "sm" | "md" | "lg";
  lookDir?: MascotLookDir;
  flyTilt?: number; // banking tilt in degrees while flying left/right across the screen
  trick?: MascotTrick;
  actionPulse?: number;
  className?: string;
}

const SIZE_MAP = {
  sm: 58,
  md: 78,
  lg: 118,
};

/**
 * "Luni" (لوني) — Expressive animated marshmallow companion for Luno Store.
 * Features waving hands, directional eye-tracking, playful tricks (spin, hop, wink),
 * flight banking tilt, motion puffs, and smooth lip-sync.
 */
export function LunoVoiceMascot({
  state,
  size = "md",
  lookDir = "center",
  flyTilt = 0,
  trick = "none",
  actionPulse = 0,
  className = "",
}: LunoVoiceMascotProps) {
  const px = SIZE_MAP[size];
  const isListening = state === "listening";
  const isSpeaking = state === "speaking";
  const isThinking = state === "thinking";
  const isExcited = state === "excited";
  const isFlying = Math.abs(flyTilt) > 1;

  const eyeShiftX = lookDir === "right" ? 5 : lookDir === "left" ? -5 : 0;
  const eyeShiftY = lookDir === "up" ? -4 : 0;

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: px, height: px }}
    >
      {/* Celebratory Arrival / Action Ring Burst */}
      {actionPulse > 0 && (
        <motion.span
          key={actionPulse}
          className="absolute inset-0 rounded-full border-2 border-[#D4B886]"
          initial={{ scale: 0.78, opacity: 0.92 }}
          animate={{ scale: 1.72, opacity: 0 }}
          transition={{ duration: 0.65, ease: "easeOut" }}
        />
      )}

      {/* Subtle Soft Floating Trail Puffs When Flying Across Screen */}
      {isFlying && (
        <>
          <motion.span
            className="absolute w-3 h-3 rounded-full bg-white/80 dark:bg-zinc-200/50 blur-[1px] shadow-sm"
            style={{ left: flyTilt > 0 ? -10 : undefined, right: flyTilt < 0 ? -10 : undefined, bottom: 14 }}
            initial={{ scale: 0.9, opacity: 0.85, x: 0 }}
            animate={{ scale: 0.2, opacity: 0, x: flyTilt > 0 ? -24 : 24, y: 6 }}
            transition={{ duration: 0.55, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className="absolute w-2 h-2 rounded-full bg-[#D4B886]/70 blur-[0.5px]"
            style={{ left: flyTilt > 0 ? -4 : undefined, right: flyTilt < 0 ? -4 : undefined, bottom: 22 }}
            initial={{ scale: 0.8, opacity: 0.75, x: 0 }}
            animate={{ scale: 0.15, opacity: 0, x: flyTilt > 0 ? -18 : 18, y: -4 }}
            transition={{ duration: 0.48, repeat: Infinity, delay: 0.18, ease: "easeOut" }}
          />
        </>
      )}

      {/* Reactive Soundwave Halo Rings */}
      {(isListening || isSpeaking) && (
        <>
          <motion.span
            className={`absolute inset-0 rounded-full border-2 ${
              isListening ? "border-emerald-500/55" : "border-[#D4B886]/75"
            }`}
            initial={{ scale: 0.9, opacity: 0.75 }}
            animate={{ scale: [0.92, 1.32, 1.5], opacity: [0.75, 0.28, 0] }}
            transition={{ duration: isListening ? 1.15 : 0.75, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className={`absolute inset-0 rounded-full border ${
              isListening ? "border-emerald-400/40" : "border-zinc-900/20 dark:border-white/30"
            }`}
            initial={{ scale: 0.9, opacity: 0.6 }}
            animate={{ scale: [0.92, 1.24, 1.38], opacity: [0.5, 0.2, 0] }}
            transition={{
              duration: isListening ? 1.15 : 0.75,
              repeat: Infinity,
              delay: 0.3,
              ease: "easeOut",
            }}
          />
        </>
      )}

      {/* Soft Dynamic Ground Shadow */}
      <motion.div
        className="absolute -bottom-1.5 w-[64%] h-[13%] rounded-full bg-black/22 dark:bg-black/60 blur-[4px]"
        animate={
          trick === "hop" || trick === "spin"
            ? { scaleX: [1, 0.6, 1.05, 1], opacity: [0.45, 0.15, 0.5, 0.45] }
            : isSpeaking
              ? { scaleX: [1, 0.84, 1.05, 0.88, 1], opacity: [0.48, 0.28, 0.52, 0.3, 0.48] }
              : { scaleX: [1, 0.92, 1], opacity: [0.45, 0.3, 0.45] }
        }
        transition={{
          duration: trick !== "none" ? 0.65 : isSpeaking ? 0.42 : 2.1,
          repeat: trick !== "none" ? 0 : Infinity,
          ease: "easeInOut",
        }}
      />

      {/* Playful Flight-Banking & Trick Wrapper */}
      <motion.div
        className="relative w-full h-full flex items-center justify-center"
        animate={
          trick === "spin"
            ? { rotate: [0, 360], y: [0, -18, 0], scale: [1, 1.12, 1] }
            : trick === "hop"
              ? { y: [0, -18, 0, -9, 0], scaleX: [1, 0.9, 1.1, 0.96, 1], scaleY: [1, 1.12, 0.9, 1.04, 1] }
              : { rotate: flyTilt }
        }
        transition={
          trick === "spin"
            ? { duration: 0.72, ease: [0.34, 1.56, 0.64, 1] }
            : trick === "hop"
              ? { duration: 0.68, ease: "easeInOut" }
              : { type: "spring", stiffness: 220, damping: 18 }
        }
      >
        {/* Continuous Alive Breathing / Talking / Listening Motion */}
        <motion.div
          className="relative w-full h-full flex items-center justify-center"
          animate={
            isSpeaking
              ? {
                  y: [0, -6, 0, -4, 0],
                  scaleX: [1, 0.96, 1.04, 0.97, 1],
                  scaleY: [1, 1.05, 0.96, 1.04, 1],
                  rotate: [-3, 3.5, -2.5, 2.5, -3],
                }
              : isListening
                ? {
                    y: [0, -4.5, 0],
                    scale: [1, 1.05, 1],
                    rotate: [-6, -4, -6], // curious attentive head tilt!
                  }
                : isThinking
                  ? {
                      y: [0, -3, 0],
                      rotate: [-6, 6, -6],
                    }
                  : isExcited
                    ? {
                        y: [0, -10, 0, -5, 0],
                        scaleX: [1, 0.93, 1.07, 0.96, 1],
                        scaleY: [1, 1.09, 0.93, 1.04, 1],
                        rotate: [0, -7, 7, -3, 0],
                      }
                    : {
                        y: [0, -5, 0],
                        rotate: [-2, 2, -2],
                      }
          }
          transition={{
            duration: isSpeaking ? 0.44 : isListening ? 1.05 : isThinking ? 0.95 : isExcited ? 0.65 : 2.3,
            repeat: Infinity,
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

            {/* Left Expressive Waving Hand */}
            <motion.ellipse
              cx="16"
              cy="72"
              rx="10.5"
              ry="7.5"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                trick === "wave" || isExcited
                  ? { cy: [66, 44, 66, 44, 66], rotate: [-28, 38, -28, 38, -28] }
                  : isSpeaking
                    ? { cy: [70, 56, 72, 58, 70], rotate: [-16, 26, -12, 22, -16] }
                    : isListening
                      ? { cy: [70, 64, 70], rotate: [-10, 12, -10] }
                      : { cy: [74, 69, 74], rotate: [-6, 6, -6] }
              }
              transition={{
                duration: trick === "wave" ? 0.55 : isSpeaking ? 0.45 : isExcited ? 0.45 : 1.9,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "26px 72px" }}
            />

            {/* Right Expressive Waving Hand */}
            <motion.ellipse
              cx="124"
              cy="72"
              rx="10.5"
              ry="7.5"
              fill="url(#luniBodyGrad)"
              stroke="#DFDAD0"
              strokeWidth="1.5"
              animate={
                trick === "wave" || isExcited
                  ? { cy: [66, 44, 66, 44, 66], rotate: [28, -38, 28, -38, 28] }
                  : isSpeaking
                    ? { cy: [72, 58, 70, 56, 72], rotate: [16, -24, 12, -26, 16] }
                    : isListening
                      ? { cy: [70, 64, 70], rotate: [10, -12, 10] }
                      : { cy: [74, 69, 74], rotate: [6, -6, 6] }
              }
              transition={{
                duration: trick === "wave" ? 0.55 : isSpeaking ? 0.45 : isExcited ? 0.45 : 1.9,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "114px 72px" }}
            />

            {/* Soft Pillow / Marshmallow Body */}
            <path
              d="M70 14 C101 14 118 31 118 61 C118 91 102 110 70 110 C38 110 22 91 22 61 C22 31 39 14 70 14 Z"
              fill="url(#luniBodyGrad)"
              stroke="#E5E0D6"
              strokeWidth="1.6"
            />

            {/* Top Gloss Highlight */}
            <ellipse cx="53" cy="33" rx="23" ry="11" fill="url(#luniSheenGrad)" />

            {/* Rosy Cheeks */}
            <motion.ellipse
              cx="41"
              cy="69"
              rx="7.5"
              ry="4.2"
              fill="#F49AA5"
              animate={{
                opacity: isSpeaking || isExcited || isListening ? [0.48, 0.74, 0.48] : 0.36,
              }}
              transition={{ duration: 0.75, repeat: Infinity }}
            />
            <motion.ellipse
              cx="99"
              cy="69"
              rx="7.5"
              ry="4.2"
              fill="#F49AA5"
              animate={{
                opacity: isSpeaking || isExcited || isListening ? [0.48, 0.74, 0.48] : 0.36,
              }}
              transition={{ duration: 0.75, repeat: Infinity }}
            />

            {/* Expressive Eyes with Directional Tracking & Playful Wink */}
            {isExcited ? (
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
                    duration: isListening ? 2.5 : 3.3,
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

            {/* Smooth Reactive Lip-Sync Mouth */}
            {isSpeaking ? (
              <g>
                <motion.ellipse
                  cx="70"
                  cy="75"
                  rx="9.5"
                  fill="#18181B"
                  animate={{ ry: [3, 9.5, 4, 10.5, 2.8, 8.5, 3] }}
                  transition={{ duration: 0.38, repeat: Infinity, ease: "easeInOut" }}
                />
                <motion.ellipse
                  cx="70"
                  cy="80"
                  rx="5"
                  fill="#F08A95"
                  animate={{ ry: [1, 3, 1.5, 3.4, 1] }}
                  transition={{ duration: 0.38, repeat: Infinity, ease: "easeInOut" }}
                />
              </g>
            ) : isListening ? (
              <motion.circle
                cx="70"
                cy="75"
                r="4.8"
                fill="#18181B"
                animate={{ r: [4, 5.8, 4] }}
                transition={{ duration: 0.72, repeat: Infinity, ease: "easeInOut" }}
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
