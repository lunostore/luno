import { NextResponse } from "next/server";
import { repairMixedArabicEnglish } from "@/features/voice-assistant/storefront-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NAWAH_ASR_HOST = "https://oddadmix-nawah-asr-60m-max-arabic-demo.hf.space";

/**
 * Always-Free Mixed Egyptian Arabic + English Speech-to-Text API!
 * Tier 1: Groq Whisper Large v3 Turbo (if GROQ_API_KEY is configured — 99% AR+EN code-switching!)
 * Tier 2: Hugging Face Nawah-ASR-60M-Max-Arabic (100% Free, Zero Key, 19x realtime on CPU!)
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
    const mimeType = audioFile.type || "audio/webm";
    const ext = mimeType.includes("wav") ? "wav" : mimeType.includes("mp4") ? "m4a" : "webm";

    // ── Tier 1: Groq Whisper Large v3 Turbo (if GROQ_API_KEY exists) ──
    const groqKey = process.env.GROQ_API_KEY || process.env.GROK_API_KEY;
    if (groqKey) {
      try {
        const gForm = new FormData();
        gForm.append("file", new Blob([rawBytes], { type: mimeType }), `voice.${ext}`);
        gForm.append("model", "whisper-large-v3-turbo");
        gForm.append(
          "prompt",
          "Luno Store, Yaqeen, Egypt, Blueberry, Hoodie, T-Shirt, Oversized, Baby Blue, Black, XL, XXL, لوني, السلة, هودي, تيشيرت"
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
        console.warn("Groq Whisper STT failed, falling back to HF Nawah-ASR:", e);
      }
    }

    // ── Tier 2: Always-Free Hugging Face Nawah-ASR-60M (AR + EN Code-Switching) ──
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);

    try {
      // 1. Upload recorded audio blob to Gradio
      const uploadForm = new FormData();
      uploadForm.append("files", new Blob([rawBytes], { type: mimeType }), `speech.${ext}`);

      const upRes = await fetch(`${NAWAH_ASR_HOST}/gradio_api/upload`, {
        method: "POST",
        body: uploadForm,
        signal: controller.signal,
      });

      if (!upRes.ok) {
        return NextResponse.json(
          { error: `ASR upload HTTP ${upRes.status}`, transcript: "" },
          { status: 502 }
        );
      }

      const uploadedPaths = (await upRes.json()) as string[];
      if (!Array.isArray(uploadedPaths) || !uploadedPaths[0]) {
        return NextResponse.json({ error: "ASR upload returned empty path", transcript: "" }, { status: 502 });
      }

      // 2. Call /transcribe
      const callRes = await fetch(`${NAWAH_ASR_HOST}/gradio_api/call/transcribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: [{ path: uploadedPaths[0], meta: { _type: "gradio.FileData" } }],
        }),
        signal: controller.signal,
      });

      if (!callRes.ok) {
        return NextResponse.json(
          { error: `ASR call HTTP ${callRes.status}`, transcript: "" },
          { status: 502 }
        );
      }

      const { event_id: eventId } = (await callRes.json()) as { event_id?: string };
      if (!eventId) {
        return NextResponse.json({ error: "Missing ASR event_id", transcript: "" }, { status: 502 });
      }

      // 3. Read SSE result
      const sseRes = await fetch(`${NAWAH_ASR_HOST}/gradio_api/call/transcribe/${encodeURIComponent(eventId)}`, {
        signal: controller.signal,
      });
      const sseText = await sseRes.text();

      let rawTranscript = "";
      let sseHadError = false;
      for (const rawLine of sseText.split("\n")) {
        const line = rawLine.trim();
        if (line.startsWith("event: error")) {
          sseHadError = true;
        }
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
        return NextResponse.json(
          {
            error: `HF Nawah-ASR rejected audio format (${mimeType}, ${rawBytes.length}B)`,
            transcript: "",
            provider: "HF Nawah-ASR-60M",
            latencyMs: Date.now() - t0,
          },
          { status: 422 }
        );
      }

      const repaired = repairMixedArabicEnglish(rawTranscript);
      return NextResponse.json({
        transcript: repaired,
        raw: rawTranscript,
        provider: "HF Nawah-ASR-60M",
        latencyMs: Date.now() - t0,
      });
    } finally {
      clearTimeout(timer);
    }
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
