"use client";

import { motion } from "framer-motion";

export type MascotState = "idle" | "listening" | "thinking" | "speaking" | "excited" | "calm";

interface LunoVoiceMascotProps {
  state: MascotState;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: 56,
  md: 72,
  lg: 112,
};

/**
 * Custom animated Luno Marshmallow Mascot — expressive eyes, lip-sync mouth,
 * soft 3D studio shading, and reactive audio aura.
 */
export function LunoVoiceMascot({
  state,
  size = "md",
  className = "",
}: LunoVoiceMascotProps) {
  const px = SIZE_MAP[size];
  const isListening = state === "listening";
  const isSpeaking = state === "speaking";
  const isThinking = state === "thinking";
  const isExcited = state === "excited";

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: px, height: px }}
    >
      {/* Reactive Soundwave Halo Rings */}
      {(isListening || isSpeaking) && (
        <>
          <motion.span
            className={`absolute inset-0 rounded-full border-2 ${
              isListening
                ? "border-emerald-500/45"
                : "border-[#D4B886]/65"
            }`}
            initial={{ scale: 0.92, opacity: 0.7 }}
            animate={{ scale: [0.95, 1.28, 1.42], opacity: [0.65, 0.25, 0] }}
            transition={{ duration: isListening ? 1.4 : 1.0, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className={`absolute inset-0 rounded-full border ${
              isListening
                ? "border-emerald-400/35"
                : "border-zinc-900/25 dark:border-white/30"
            }`}
            initial={{ scale: 0.92, opacity: 0.6 }}
            animate={{ scale: [0.95, 1.2, 1.32], opacity: [0.5, 0.2, 0] }}
            transition={{
              duration: isListening ? 1.4 : 1.0,
              repeat: Infinity,
              delay: 0.4,
              ease: "easeOut",
            }}
          />
        </>
      )}

      {/* Soft Ground Shadow */}
      <motion.div
        className="absolute -bottom-1 w-[62%] h-[12%] rounded-full bg-black/20 dark:bg-black/55 blur-[3px]"
        animate={{
          scaleX: isSpeaking || isExcited ? [1, 0.88, 1] : [1, 0.94, 1],
          opacity: [0.45, 0.3, 0.45],
        }}
        transition={{ duration: isSpeaking ? 0.6 : 2.6, repeat: Infinity, ease: "easeInOut" }}
      />

      {/* Animated Marshmallow Body */}
      <motion.div
        className="relative w-full h-full flex items-center justify-center"
        animate={
          isSpeaking
            ? { y: [0, -3.5, 0, -2, 0], scale: [1, 1.03, 0.99, 1.02, 1] }
            : isListening
              ? { y: [0, -3, 0], scale: [1, 1.04, 1] }
              : isThinking
                ? { y: [0, -2, 0], rotate: [-2.5, 2.5, -2.5] }
                : isExcited
                  ? { y: [0, -6, 0], scale: [1, 1.06, 1] }
                  : { y: [0, -3, 0] }
        }
        transition={{
          duration: isSpeaking ? 0.55 : isListening ? 1.3 : isThinking ? 1.6 : 2.8,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      >
        <svg
          viewBox="0 0 120 120"
          width={px}
          height={px}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="drop-shadow-[0_10px_22px_rgba(0,0,0,0.22)]"
        >
          <defs>
            <radialGradient id="lunoMascotBody" cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="68%" stopColor="#F5F3EF" />
              <stop offset="100%" stopColor="#DDD8CE" />
            </radialGradient>
            <radialGradient id="lunoMascotSheen" cx="32%" cy="22%" r="40%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Soft Pillow / Marshmallow Silhouette */}
          <path
            d="M60 12 C90 12 107 29 107 58 C107 87 91 105 60 105 C29 105 13 87 13 58 C13 29 30 12 60 12 Z"
            fill="url(#lunoMascotBody)"
            stroke="#E5E1D8"
            strokeWidth="1.5"
          />

          {/* Top Gloss Highlight */}
          <ellipse cx="44" cy="30" rx="22" ry="11" fill="url(#lunoMascotSheen)" />

          {/* Subtle Rosy Cheeks */}
          <ellipse
            cx="32"
            cy="66"
            rx="7"
            ry="4"
            fill="#F4A5AE"
            opacity={isSpeaking || isExcited || isListening ? 0.55 : 0.35}
          />
          <ellipse
            cx="88"
            cy="66"
            rx="7"
            ry="4"
            fill="#F4A5AE"
            opacity={isSpeaking || isExcited || isListening ? 0.55 : 0.35}
          />

          {/* Eyes */}
          {isExcited ? (
            <>
              <path
                d="M36 55 Q43 47 50 55"
                stroke="#18181B"
                strokeWidth="4.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M70 55 Q77 47 84 55"
                stroke="#18181B"
                strokeWidth="4.2"
                strokeLinecap="round"
                fill="none"
              />
            </>
          ) : (
            <motion.g
              animate={
                isThinking
                  ? { x: [-3, 3, -3], y: [-2, -2, -2] }
                  : isListening
                    ? { scaleY: [1, 1, 0.15, 1, 1] }
                    : { scaleY: [1, 1, 1, 0.12, 1] }
              }
              transition={{
                duration: isThinking ? 1.8 : 3.6,
                repeat: Infinity,
                times: isThinking ? undefined : [0, 0.44, 0.88, 0.94, 1],
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "60px 54px" }}
            >
              {/* Left Eye */}
              <circle cx="43" cy="54" r="6.4" fill="#18181B" />
              <circle cx="40.8" cy="51.6" r="2.1" fill="#FFFFFF" />
              {/* Right Eye */}
              <circle cx="77" cy="54" r="6.4" fill="#18181B" />
              <circle cx="74.8" cy="51.6" r="2.1" fill="#FFFFFF" />
            </motion.g>
          )}

          {/* Mouth — Reactive to state */}
          {isSpeaking ? (
            <motion.ellipse
              cx="60"
              cy="72"
              rx="8.5"
              fill="#18181B"
              animate={{ ry: [2.5, 8, 3.5, 9.5, 3] }}
              transition={{ duration: 0.45, repeat: Infinity, ease: "easeInOut" }}
            />
          ) : isListening ? (
            <motion.circle
              cx="60"
              cy="72"
              r="4.5"
              fill="#18181B"
              animate={{ r: [3.8, 5.2, 3.8] }}
              transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }}
            />
          ) : isThinking ? (
            <path
              d="M54 73 Q60 70 66 73"
              stroke="#18181B"
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
            />
          ) : (
            <path
              d="M50 69 Q60 79 70 69"
              stroke="#18181B"
              strokeWidth="3.8"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </svg>
      </motion.div>
    </div>
  );
}

