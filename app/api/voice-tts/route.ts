import { NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HF_EGYPTIAN_TTS_HOST =
  "https://oddadmix-tiny-voca-neural-egyptian-code-switching.hf.space";

// In-memory LRU audio cache so greetings & common replies return in < 30ms!
const ttsRamCache = new Map<string, { audio: Buffer; mimeType: string; voiceName: string }>();
const MAX_TTS_CACHE_ITEMS = 45;

function setTtsCache(key: string, val: { audio: Buffer; mimeType: string; voiceName: string }) {
  if (ttsRamCache.size >= MAX_TTS_CACHE_ITEMS) {
    const oldestKey = ttsRamCache.keys().next().value;
    if (oldestKey) ttsRamCache.delete(oldestKey);
  }
  ttsRamCache.set(key, val);
}

function prepareEgyptianCodeSwitchText(text: string): string {
  return (text || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\[.*?\]/g, "")
    .replace(/[\u2013\u2014\u0640]/g, " ")
    .replace(/[*_`#~•|]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/ج\.م/g, "جنيه")
    // Ensure crisp Cairo brand, mascot name (Luni / لوني) & code-switching pronunciation
    .replace(/لونو ستور/g, "Luno Store")
    .replace(/لونو/g, "Luno")
    .replace(/لوني/g, "لُوني")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);
}

function isMostlyEnglish(text: string): boolean {
  const arChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (text.match(/[a-zA-Z]/g) || []).length;
  return enChars > arChars * 1.5;
}

/**
 * Tier 1 (PRIMARY — 100% ALWAYS FREE, ZERO API KEY):
 * Dedicated Egyptian Arabic + English Code-Switching Neural TTS on Hugging Face
 * (oddadmix/tiny-voca-neural-egyptian-code-switching) — real Cairo Egyptian Female & Male voices!
 */
async function synthesizeWithHuggingFaceEgyptian(
  text: string,
  gender: "female" | "male"
): Promise<{ audio: Buffer; mimeType: string; voiceName: string } | null> {
  const voice = gender === "male" ? "Male" : "Female";
  const speed = 1.24;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);

  try {
    // 1. Submit job to Gradio 5 queue API
    const submitRes = await fetch(`${HF_EGYPTIAN_TTS_HOST}/gradio_api/call/speak`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "LunoStore-VoiceCopilot/1.0",
      },
      body: JSON.stringify({ data: [text, voice, speed] }),
      signal: controller.signal,
    });

    if (!submitRes.ok) {
      return null;
    }

    const submitData = (await submitRes.json()) as { event_id?: string };
    if (!submitData?.event_id) {
      return null;
    }

    // 2. Read SSE stream for generated WAV URL
    const sseRes = await fetch(
      `${HF_EGYPTIAN_TTS_HOST}/gradio_api/call/speak/${encodeURIComponent(submitData.event_id)}`,
      {
        headers: { "User-Agent": "LunoStore-VoiceCopilot/1.0" },
        signal: controller.signal,
      }
    );

    if (!sseRes.ok) {
      return null;
    }

    const sseBody = await sseRes.text();
    let audioUrl: string | null = null;

    for (const rawLine of sseBody.split("\n")) {
      const line = rawLine.trim();
      if (!line.startsWith("data: ")) continue;
      try {
        const parsed = JSON.parse(line.slice(6));
        if (Array.isArray(parsed) && parsed[0] && typeof parsed[0] === "object" && parsed[0].url) {
          audioUrl = String(parsed[0].url);
          break;
        }
      } catch {
        // continue scanning SSE events
      }
    }

    if (!audioUrl) {
      return null;
    }

    // 3. Download generated WAV binary
    const audioRes = await fetch(audioUrl, {
      headers: { "User-Agent": "LunoStore-VoiceCopilot/1.0" },
      signal: controller.signal,
    });

    if (!audioRes.ok) {
      return null;
    }

    const arrayBuf = await audioRes.arrayBuffer();
    const audioBuf = Buffer.from(arrayBuf);
    if (audioBuf.length < 1000) {
      return null;
    }

    return {
      audio: audioBuf,
      mimeType: "audio/wav",
      voiceName: `hf-tiny-voca-egyptian:${voice}`,
    };
  } catch (err) {
    console.warn("Hugging Face Egyptian TTS failed:", err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** Wrap raw 16-bit mono PCM bytes into a standard RIFF WAV container */
function wrapPcmAsWav(pcmData: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  if (pcmData.length >= 4 && pcmData.subarray(0, 4).toString("ascii") === "RIFF") {
    return pcmData;
  }
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]);
}

/**
 * Tier 2 (Optional backup if GEMINI_API_KEY is configured)
 */
async function synthesizeWithGeminiBackup(
  apiKey: string,
  text: string,
  gender: "female" | "male"
): Promise<{ audio: Buffer; mimeType: string; voiceName: string } | null> {
  const voiceName = gender === "male" ? "Puck" : "Aoede";
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `انطق الجملة التالية باللهجة المصرية القاهرية العامية الطبيعية الودودة بدون فصحى: ${text}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
          },
        }),
      }
    );

    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
      }>;
    };
    const inline = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) return null;

    const raw = Buffer.from(inline.data, "base64");
    const rateMatch = inline.mimeType?.match(/rate=(\d+)/);
    const wav = wrapPcmAsWav(raw, rateMatch ? Number(rateMatch[1]) : 24000);
    return { audio: wav, mimeType: "audio/wav", voiceName: `gemini-tts:${voiceName}` };
  } catch {
    return null;
  }
}

/**
 * Tier 3 (Emergency fallback only if HF Space is restarting)
 */
async function synthesizeWithEdgeEmergency(voice: string, text: string): Promise<Buffer> {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 10000 });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate: "+4%" });
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const result = Buffer.concat(chunks);
    if (result.length < 512) throw new Error("Empty audio");
    return result;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore
    }
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      text?: string;
      gender?: "female" | "male";
    };

    const cleaned = prepareEgyptianCodeSwitchText(body.text || "");
    if (!cleaned) {
      return NextResponse.json({ error: "No text provided" }, { status: 400 });
    }

    const gender = body.gender === "male" ? "male" : "female";
    const english = isMostlyEnglish(cleaned);
    const cacheKey = `${gender}:${cleaned}`;

    // 0. INSTANT RAM CACHE HIT (< 20ms!)
    const cached = ttsRamCache.get(cacheKey);
    if (cached) {
      return new NextResponse(new Uint8Array(cached.audio), {
        status: 200,
        headers: {
          "Content-Type": cached.mimeType,
          "Cache-Control": "public, max-age=3600",
          "X-Voice-Name": `${cached.voiceName}:cache`,
        },
      });
    }

    // 1. PRIMARY FOR PURE ENGLISH: Ultra-fast Natural Native US Neural Voices (Andrew / Aria)
    if (english) {
      const enVoices = gender === "male" ? ["en-US-AndrewNeural", "en-US-GuyNeural"] : ["en-US-AriaNeural", "en-US-JennyNeural"];
      for (const voice of enVoices) {
        try {
          const mp3 = await synthesizeWithEdgeEmergency(voice, cleaned);
          const payload = { audio: mp3, mimeType: "audio/mpeg", voiceName: voice };
          setTtsCache(cacheKey, payload);
          return new NextResponse(new Uint8Array(mp3), {
            status: 200,
            headers: {
              "Content-Type": "audio/mpeg",
              "Cache-Control": "public, max-age=3600",
              "X-Voice-Name": voice,
            },
          });
        } catch {
          // fall through
        }
      }
    }

    // 2. PRIMARY FOR ARABIC & MIXED AR+EN: Always-Free Hugging Face Egyptian Colloquial Neural TTS (Cairo Female & Male!)
    const hfResult = await synthesizeWithHuggingFaceEgyptian(cleaned, gender);
    if (hfResult) {
      setTtsCache(cacheKey, hfResult);
      return new NextResponse(new Uint8Array(hfResult.audio), {
        status: 200,
        headers: {
          "Content-Type": hfResult.mimeType,
          "Cache-Control": "public, max-age=3600",
          "X-Voice-Name": hfResult.voiceName,
        },
      });
    }

    // 2. BACKUP: Gemini Native TTS if key exists
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      const g = await synthesizeWithGeminiBackup(geminiKey, cleaned, gender);
      if (g) {
        return new NextResponse(new Uint8Array(g.audio), {
          status: 200,
          headers: {
            "Content-Type": g.mimeType,
            "Cache-Control": "no-store",
            "X-Voice-Name": g.voiceName,
          },
        });
      }
    }

    // 3. EMERGENCY FALLBACK: Edge Neural TTS
    const candidates = english
      ? gender === "male"
        ? ["en-US-AndrewNeural"]
        : ["en-US-AriaNeural"]
      : gender === "male"
        ? ["ar-JO-TaimNeural", "ar-SA-HamedNeural"]
        : ["ar-EG-SalmaNeural"];

    for (const voice of candidates) {
      try {
        const mp3 = await synthesizeWithEdgeEmergency(voice, cleaned);
        return new NextResponse(new Uint8Array(mp3), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
            "X-Voice-Name": voice,
          },
        });
      } catch {
        // continue
      }
    }

    return NextResponse.json({ error: "All TTS engines unavailable" }, { status: 503 });
  } catch (err) {
    console.error("Voice TTS API error:", err);
    return NextResponse.json({ error: "TTS failed" }, { status: 500 });
  }
}
