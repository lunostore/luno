import { NextResponse } from "next/server";
import { repairMixedArabicEnglish } from "@/features/voice-assistant/storefront-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const WHISPER_V3_HOST = "https://hf-audio-whisper-large-v3.hf.space";
const NAWAH_ASR_HOST = "https://oddadmix-nawah-asr-60m-max-arabic-demo.hf.space";

async function callGradioTranscribe(
  host: string,
  rawBytes: Buffer,
  mimeType: string,
  ext: string,
  buildPayload: (uploadedPath: string) => unknown,
  timeoutMs: number
): Promise<{ transcript: string; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const uploadForm = new FormData();
    uploadForm.append("files", new Blob([new Uint8Array(rawBytes)], { type: mimeType }), `speech.${ext}`);

    const upRes = await fetch(`${host}/gradio_api/upload`, {
      method: "POST",
      body: uploadForm,
      signal: controller.signal,
    });
    if (!upRes.ok) {
      return { transcript: "", error: `upload HTTP ${upRes.status}` };
    }

    const uploadedPaths = (await upRes.json()) as string[];
    if (!Array.isArray(uploadedPaths) || !uploadedPaths[0]) {
      return { transcript: "", error: "empty upload path" };
    }

    const callRes = await fetch(`${host}/gradio_api/call/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: buildPayload(uploadedPaths[0]) }),
      signal: controller.signal,
    });
    if (!callRes.ok) {
      return { transcript: "", error: `call HTTP ${callRes.status}` };
    }

    const { event_id: eventId } = (await callRes.json()) as { event_id?: string };
    if (!eventId) {
      return { transcript: "", error: "missing event_id" };
    }

    const sseRes = await fetch(`${host}/gradio_api/call/transcribe/${encodeURIComponent(eventId)}`, {
      signal: controller.signal,
    });
    const sseText = await sseRes.text();

    let rawTranscript = "";
    let sseHadError = false;
    for (const rawLine of sseText.split("\n")) {
      const line = rawLine.trim();
      if (line.startsWith("event: error")) sseHadError = true;
      if (!line.startsWith("data: ")) continue;
      try {
        const parsed = JSON.parse(line.slice(6));
        if (Array.isArray(parsed) && typeof parsed[0] === "string") {
          rawTranscript = parsed[0];
          break;
        }
      } catch {
        // continue scanning
      }
    }

    if (sseHadError && !rawTranscript) {
      return { transcript: "", error: "Gradio SSE error / quota" };
    }
    return { transcript: rawTranscript.trim() };
  } catch (err) {
    return { transcript: "", error: err instanceof Error ? err.message : "timeout/fetch error" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Always-Free High-Accuracy Mixed Egyptian Arabic + English Speech-to-Text API!
 * Tier 1: Groq Whisper Large v3 Turbo (if GROQ_API_KEY is configured — ~300ms!)
 * Tier 2: Hugging Face Whisper Large v3 (1.55B params! 25x smarter than 60M models, 100% Free!)
 * Tier 3: Hugging Face Nawah-ASR-60M (cpu-basic fallback with zero GPU quota)
 */
export async function POST(req: Request) {
  const t0 = Date.now();
  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;

    if (!audioFile || audioFile.size < 400) {
      return NextResponse.json({ error: "No audio captured", transcript: "" }, { status: 400 });
    }

    const rawBytes = Buffer.from(await audioFile.arrayBuffer());
    const mimeType = audioFile.type || "audio/wav";
    const ext = mimeType.includes("wav") ? "wav" : mimeType.includes("mp4") ? "m4a" : "webm";

    // ── Tier 1: Groq Whisper Large v3 Turbo (if GROQ_API_KEY exists) ──
    const groqKey = process.env.GROQ_API_KEY || process.env.GROK_API_KEY;
    if (groqKey) {
      try {
        const gForm = new FormData();
        gForm.append("file", new Blob([new Uint8Array(rawBytes)], { type: mimeType }), `voice.${ext}`);
        gForm.append("model", "whisper-large-v3-turbo");
        gForm.append(
          "prompt",
          "Luno Store, Yaqeen, Egypt, Blueberry, T-Shirt, Hoodie, Oversized, Baby Blue, Black, XL, 2XL, XXL, لوني, يقين, تيشيرت, السلة"
        );

        const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}` },
          body: gForm,
        });

        if (res.ok) {
          const data = (await res.json()) as { text?: string };
          const cleaned = repairMixedArabicEnglish(data.text || "");
          if (cleaned) {
            return NextResponse.json({
              transcript: cleaned,
              raw: data.text || "",
              provider: "Groq Whisper-v3-Turbo",
              latencyMs: Date.now() - t0,
            });
          }
        }
      } catch (e) {
        console.warn("Groq Whisper STT failed, trying HF Whisper Large v3:", e);
      }
    }

    // ── Tier 2: Always-Free HF Whisper Large v3 (1.55B params — High Accuracy AR+EN!) ──
    const whisperRes = await callGradioTranscribe(
      WHISPER_V3_HOST,
      rawBytes,
      mimeType,
      ext,
      (path) => [{ path, meta: { _type: "gradio.FileData" } }, "transcribe"],
      11000
    );
    if (whisperRes.transcript) {
      const repaired = repairMixedArabicEnglish(whisperRes.transcript);
      return NextResponse.json({
        transcript: repaired,
        raw: whisperRes.transcript,
        provider: "HF Whisper-Large-v3",
        latencyMs: Date.now() - t0,
      });
    }

    // ── Tier 3: Always-Free HF Nawah-ASR-60M Fallback (cpu-basic, zero GPU quota) ──
    const nawahRes = await callGradioTranscribe(
      NAWAH_ASR_HOST,
      rawBytes,
      mimeType,
      ext,
      (path) => [{ path, meta: { _type: "gradio.FileData" } }],
      10000
    );
    if (nawahRes.transcript) {
      const repaired = repairMixedArabicEnglish(nawahRes.transcript);
      return NextResponse.json({
        transcript: repaired,
        raw: nawahRes.transcript,
        provider: "HF Nawah-ASR-60M",
        latencyMs: Date.now() - t0,
      });
    }

    return NextResponse.json(
      {
        error: `All STT tiers returned empty (Whisper: ${whisperRes.error || "empty"} | Nawah: ${nawahRes.error || "empty"})`,
        transcript: "",
        latencyMs: Date.now() - t0,
      },
      { status: 422 }
    );
  } catch (err) {
    console.error("Voice STT API error:", err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "STT failed",
        transcript: "",
        latencyMs: Date.now() - t0,
      },
      { status: 500 }
    );
  }
}
