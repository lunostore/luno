"use client";

import { motion } from "framer-motion";

export type MascotState = "idle" | "listening" | "thinking" | "speaking" | "excited" | "calm";
export type MascotLookDir = "center" | "right" | "left" | "up";

interface LunoVoiceMascotProps {
  state: MascotState;
  size?: "sm" | "md" | "lg";
  lookDir?: MascotLookDir;
  actionPulse?: number;
  className?: string;
}

const SIZE_MAP = {
  sm: 58,
  md: 76,
  lg: 118,
};

/**
 * Custom expressive Luno Marshmallow Mascot — lively waving hands, eye-tracking,
 * fast squash-and-stretch lip-sync, arrival burst ring, and reactive audio aura.
 */
export function LunoVoiceMascot({
  state,
  size = "md",
  lookDir = "center",
  actionPulse = 0,
  className = "",
}: LunoVoiceMascotProps) {
  const px = SIZE_MAP[size];
  const isListening = state === "listening";
  const isSpeaking = state === "speaking";
  const isThinking = state === "thinking";
  const isExcited = state === "excited";

  const eyeShiftX = lookDir === "right" ? 4.5 : lookDir === "left" ? -4.5 : 0;
  const eyeShiftY = lookDir === "up" ? -3.5 : 0;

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
          initial={{ scale: 0.8, opacity: 0.9 }}
          animate={{ scale: 1.65, opacity: 0 }}
          transition={{ duration: 0.65, ease: "easeOut" }}
        />
      )}

      {/* Reactive Soundwave Halo Rings */}
      {(isListening || isSpeaking) && (
        <>
          <motion.span
            className={`absolute inset-0 rounded-full border-2 ${
              isListening
                ? "border-emerald-500/55"
                : "border-[#D4B886]/75"
            }`}
            initial={{ scale: 0.9, opacity: 0.75 }}
            animate={{ scale: [0.92, 1.32, 1.5], opacity: [0.75, 0.3, 0] }}
            transition={{ duration: isListening ? 1.1 : 0.72, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className={`absolute inset-0 rounded-full border ${
              isListening
                ? "border-emerald-400/40"
                : "border-zinc-900/25 dark:border-white/35"
            }`}
            initial={{ scale: 0.9, opacity: 0.65 }}
            animate={{ scale: [0.92, 1.24, 1.38], opacity: [0.55, 0.22, 0] }}
            transition={{
              duration: isListening ? 1.1 : 0.72,
              repeat: Infinity,
              delay: 0.28,
              ease: "easeOut",
            }}
          />
        </>
      )}

      {/* Soft Dynamic Ground Shadow */}
      <motion.div
        className="absolute -bottom-1.5 w-[64%] h-[13%] rounded-full bg-black/22 dark:bg-black/60 blur-[4px]"
        animate={
          isSpeaking
            ? { scaleX: [1, 0.82, 1.06, 0.86, 1], opacity: [0.5, 0.28, 0.55, 0.3, 0.5] }
            : isExcited
              ? { scaleX: [1, 0.72, 1], opacity: [0.5, 0.2, 0.5] }
              : { scaleX: [1, 0.92, 1], opacity: [0.45, 0.3, 0.45] }
        }
        transition={{
          duration: isSpeaking ? 0.38 : isExcited ? 0.55 : 2.1,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      />

      {/* Lively Squash-and-Stretch Floating Marshmallow Body */}
      <motion.div
        className="relative w-full h-full flex items-center justify-center"
        animate={
          isSpeaking
            ? {
                y: [0, -6, 0, -4, 0],
                scaleX: [1, 0.96, 1.05, 0.97, 1],
                scaleY: [1, 1.06, 0.95, 1.04, 1],
                rotate: [-3, 3.5, -2.5, 2.5, -3],
              }
            : isListening
              ? {
                  y: [0, -5, 0],
                  scale: [1, 1.06, 1],
                  rotate: [-2, 2, -2],
                }
              : isThinking
                ? {
                    y: [0, -3, 0],
                    rotate: [-6, 6, -6],
                  }
                : isExcited
                  ? {
                      y: [0, -11, 0, -6, 0],
                      scaleX: [1, 0.92, 1.08, 0.96, 1],
                      scaleY: [1, 1.1, 0.92, 1.05, 1],
                      rotate: [0, -8, 8, -4, 0],
                    }
                  : {
                      y: [0, -4.5, 0],
                      rotate: [-1.5, 1.5, -1.5],
                    }
        }
        transition={{
          duration: isSpeaking ? 0.42 : isListening ? 0.95 : isThinking ? 0.9 : isExcited ? 0.65 : 2.2,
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
            <radialGradient id="lunoMascotBody" cx="35%" cy="26%" r="72%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="66%" stopColor="#F5F3EE" />
              <stop offset="100%" stopColor="#D9D3C7" />
            </radialGradient>
            <radialGradient id="lunoMascotSheen" cx="30%" cy="20%" r="42%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Left Expressive Waving Hand */}
          <motion.ellipse
            cx="17"
            cy="72"
            rx="10"
            ry="7.5"
            fill="url(#lunoMascotBody)"
            stroke="#DFDAD0"
            strokeWidth="1.5"
            animate={
              isSpeaking
                ? { cy: [70, 58, 72, 60, 70], rotate: [-15, 24, -10, 20, -15] }
                : isExcited
                  ? { cy: [66, 48, 66], rotate: [-25, 35, -25] }
                  : isListening
                    ? { cy: [72, 66, 72], rotate: [-8, 10, -8] }
                    : { cy: [74, 70, 74], rotate: [-5, 5, -5] }
            }
            transition={{
              duration: isSpeaking ? 0.45 : isExcited ? 0.4 : 1.8,
              repeat: Infinity,
              ease: "easeInOut",
            }}
            style={{ transformOrigin: "26px 72px" }}
          />

          {/* Right Expressive Waving Hand */}
          <motion.ellipse
            cx="123"
            cy="72"
            rx="10"
            ry="7.5"
            fill="url(#lunoMascotBody)"
            stroke="#DFDAD0"
            strokeWidth="1.5"
            animate={
              isSpeaking
                ? { cy: [72, 60, 70, 57, 72], rotate: [15, -22, 10, -24, 15] }
                : isExcited
                  ? { cy: [66, 46, 66], rotate: [25, -35, 25] }
                  : isListening
                    ? { cy: [72, 66, 72], rotate: [8, -10, 8] }
                    : { cy: [74, 70, 74], rotate: [5, -5, 5] }
            }
            transition={{
              duration: isSpeaking ? 0.45 : isExcited ? 0.4 : 1.8,
              repeat: Infinity,
              ease: "easeInOut",
            }}
            style={{ transformOrigin: "114px 72px" }}
          />

          {/* Soft Pillow / Marshmallow Body */}
          <path
            d="M70 14 C101 14 118 31 118 61 C118 91 102 110 70 110 C38 110 22 91 22 61 C22 31 39 14 70 14 Z"
            fill="url(#lunoMascotBody)"
            stroke="#E5E0D6"
            strokeWidth="1.6"
          />

          {/* Top Gloss Highlight */}
          <ellipse cx="53" cy="33" rx="23" ry="11" fill="url(#lunoMascotSheen)" />

          {/* Subtle Rosy Cheeks */}
          <motion.ellipse
            cx="41"
            cy="69"
            rx="7.5"
            ry="4.2"
            fill="#F49AA5"
            animate={{
              opacity: isSpeaking || isExcited || isListening ? [0.45, 0.72, 0.45] : 0.35,
            }}
            transition={{ duration: 0.7, repeat: Infinity }}
          />
          <motion.ellipse
            cx="99"
            cy="69"
            rx="7.5"
            ry="4.2"
            fill="#F49AA5"
            animate={{
              opacity: isSpeaking || isExcited || isListening ? [0.45, 0.72, 0.45] : 0.35,
            }}
            transition={{ duration: 0.7, repeat: Infinity }}
          />

          {/* Expressive Eyes with Directional Tracking */}
          {isExcited ? (
            <motion.g animate={{ x: eyeShiftX, y: eyeShiftY }} transition={{ type: "spring", stiffness: 260, damping: 20 }}>
              <path d="M45 58 Q52 49 59 58" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" fill="none" />
              <path d="M81 58 Q88 49 95 58" stroke="#18181B" strokeWidth="4.4" strokeLinecap="round" fill="none" />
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
                  duration: isListening ? 2.6 : 3.4,
                  repeat: Infinity,
                  times: [0, 0.45, 0.88, 0.94, 1],
                  ease: "easeInOut",
                },
              }}
              style={{ transformOrigin: "70px 57px" }}
            >
              {/* Left Eye */}
              <circle cx="52" cy="57" r="6.8" fill="#18181B" />
              <circle cx="49.7" cy="54.4" r="2.3" fill="#FFFFFF" />
              <circle cx="54.4" cy="59.4" r="1.1" fill="#FFFFFF" opacity="0.7" />
              {/* Right Eye */}
              <circle cx="88" cy="57" r="6.8" fill="#18181B" />
              <circle cx="85.7" cy="54.4" r="2.3" fill="#FFFFFF" />
              <circle cx="90.4" cy="59.4" r="1.1" fill="#FFFFFF" opacity="0.7" />
            </motion.g>
          )}

          {/* Fast Reactive Mouth with Lip-Sync */}
          {isSpeaking ? (
            <g>
              <motion.ellipse
                cx="70"
                cy="75"
                rx="9.5"
                fill="#18181B"
                animate={{ ry: [3, 9.5, 4, 11, 2.8, 8.5, 3] }}
                transition={{ duration: 0.36, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.ellipse
                cx="70"
                cy="80"
                rx="5"
                fill="#F08A95"
                animate={{ ry: [1, 3.2, 1.5, 3.6, 1] }}
                transition={{ duration: 0.36, repeat: Infinity, ease: "easeInOut" }}
              />
            </g>
          ) : isListening ? (
            <motion.circle
              cx="70"
              cy="75"
              r="5"
              fill="#18181B"
              animate={{ r: [4, 6, 4] }}
              transition={{ duration: 0.7, repeat: Infinity, ease: "easeInOut" }}
            />
          ) : isThinking ? (
            <path
              d="M64 76 Q70 72 76 76"
              stroke="#18181B"
              strokeWidth="3.6"
              strokeLinecap="round"
              fill="none"
            />
          ) : (
            <path
              d="M59 72 Q70 83 81 72"
              stroke="#18181B"
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </svg>
      </motion.div>
    </div>
  );
}
