import { NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function cleanTextForSpeech(text: string): string {
  return (text || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\[.*?\]/g, "")
    .replace(/[*_`#~•|]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/ج\.م/g, "جنيه")
    .replace(/\bXXL\b/gi, "إكس إكس لارج")
    .replace(/\bXL\b/gi, "إكس لارج")
    .replace(/\b3XL\b/gi, "ثري إكس لارج")
    .replace(/\b2XL\b/gi, "تو إكس لارج")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);
}

function isMostlyEnglish(text: string): boolean {
  const arChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (text.match(/[a-zA-Z]/g) || []).length;
  return enChars > arChars * 1.5;
}

async function synthesizeWithVoice(voice: string, text: string): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 7000,
    synthesisTimeoutMs: 12000,
  });

  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate: "+6%" });
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const result = Buffer.concat(chunks);
    if (result.length < 512) {
      throw new Error("Empty audio buffer");
    }
    return result;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      text?: string;
      gender?: "female" | "male";
    };

    const cleaned = cleanTextForSpeech(body.text || "");
    if (!cleaned) {
      return NextResponse.json({ error: "No text provided" }, { status: 400 });
    }

    const gender = body.gender === "male" ? "male" : "female";
    const english = isMostlyEnglish(cleaned);

    const candidates = english
      ? gender === "male"
        ? ["en-US-AndrewNeural", "en-US-GuyNeural"]
        : ["en-US-AriaNeural", "en-US-JennyNeural"]
      : gender === "male"
        ? ["ar-JO-TaimNeural", "ar-SA-HamedNeural", "ar-AE-HamdanNeural"]
        : ["ar-EG-SalmaNeural", "ar-AE-FatimaNeural", "ar-SA-ZariyahNeural"];

    for (const voice of candidates) {
      try {
        const mp3Buffer = await synthesizeWithVoice(voice, cleaned);
        return new NextResponse(new Uint8Array(mp3Buffer), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
            "X-Voice-Name": voice,
          },
        });
      } catch (voiceErr) {
        console.warn(`TTS voice [${voice}] failed, trying fallback:`, voiceErr);
      }
    }

    return NextResponse.json({ error: "All neural TTS voices unavailable" }, { status: 503 });
  } catch (err) {
    console.error("Voice TTS API error:", err);
    return NextResponse.json({ error: "TTS failed" }, { status: 500 });
  }
}

