/**
 * Pure Browser 16kHz Mono 16-bit PCM WAV Recorder + Adaptive VAD.
 * Guarantees 100% compatibility with Nawah-ASR, Whisper, and all server ASR engines
 * across Chrome, Edge, Safari, iOS, Android, and Firefox (zero WebM/Opus codec failures!).
 */

export interface WavRecorderOptions {
  onLevel?: (level01: number) => void;
  onVoiceDetected?: () => void;
  onComplete: (wavBlob: Blob, stats: { durationMs: number; maxRms: number; spoke: boolean }) => void;
  onError: (message: string) => void;
  silenceStopMs?: number;
  maxDurationMs?: number;
  noSpeechTimeoutMs?: number;
}

export interface WavRecorderController {
  stopAndFinish: () => void;
  cancel: () => void;
}

function downsampleAndNormalizeBuffer(
  samples: Float32Array,
  inputRate: number,
  outputRate = 16000
): Int16Array {
  // Auto-gain normalization for quiet laptop mics (boosts quiet speech cleanly without clipping)
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const gain = peak > 0.003 && peak < 0.65 ? Math.min(8, 0.78 / peak) : 1;

  if (inputRate <= outputRate) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i] * gain));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputRate / outputRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Int16Array(newLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < samples.length; i++) {
      accum += samples[i];
      count++;
    }
    const avg = (count > 0 ? accum / count : 0) * gain;
    const clamped = Math.max(-1, Math.min(1, avg));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWavFromInt16(pcm16: Int16Array, sampleRate = 16000): Blob {
  const byteLength = pcm16.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + byteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < pcm16.length; i++, offset += 2) {
    view.setInt16(offset, pcm16[i], true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function startWavMicRecording(options: WavRecorderOptions): Promise<WavRecorderController> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("المتصفح لا يدعم الوصول للميكروفون");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtxCtor();
  if (audioCtx.state === "suspended") {
    await audioCtx.resume().catch(() => {});
  }

  const source = audioCtx.createMediaStreamSource(stream);
  // ScriptProcessorNode works reliably across all browsers (Chrome, Edge, Safari, Firefox)
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  // Silent sink prevents mic echo feedback through speakers
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  let closed = false;
  let hasSpoken = false;
  let maxRms = 0;
  let noiseFloorSum = 0;
  let noiseFloorFrames = 0;

  const startedAt = performance.now();
  let lastVoiceAt = startedAt;

  const silenceStopMs = options.silenceStopMs ?? 950;
  const maxDurationMs = options.maxDurationMs ?? 9000;
  const noSpeechTimeoutMs = options.noSpeechTimeoutMs ?? 6000;

  const cleanup = () => {
    try {
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      silentGain.disconnect();
    } catch {
      // ignore
    }
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    audioCtx.close().catch(() => {});
    options.onLevel?.(0);
  };

  const finish = (cancelled: boolean) => {
    if (closed) return;
    closed = true;
    const sampleRate = audioCtx.sampleRate || 48000;
    const durationMs = Math.round(performance.now() - startedAt);
    cleanup();

    if (cancelled) return;

    // Concatenate recorded float samples
    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const pcm16 = downsampleAndNormalizeBuffer(merged, sampleRate, 16000);
    const wavBlob = encodeWavFromInt16(pcm16, 16000);
    options.onComplete(wavBlob, { durationMs, maxRms, spoke: hasSpoken || maxRms > 0.008 });
  };

  processor.onaudioprocess = (e) => {
    if (closed) return;
    const input = e.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    chunks.push(copy);
    totalSamples += copy.length;

    // Compute RMS loudness
    let sumSq = 0;
    for (let i = 0; i < copy.length; i++) {
      sumSq += copy[i] * copy[i];
    }
    const rms = Math.sqrt(sumSq / copy.length);
    if (rms > maxRms) maxRms = rms;

    const now = performance.now();
    const elapsed = now - startedAt;

    // Adaptive ambient noise calibration ONLY on quiet frames so immediate speech never raises threshold!
    if (elapsed < 350 && noiseFloorFrames < 4 && rms < 0.018) {
      noiseFloorSum += rms;
      noiseFloorFrames += 1;
    }
    const avgNoise = noiseFloorFrames > 0 ? noiseFloorSum / noiseFloorFrames : 0.004;
    // Sensitive adaptive threshold so quiet laptop mics AND headsets both trigger cleanly
    const speechThreshold = Math.max(0.01, Math.min(0.032, avgNoise * 2.1 + 0.006));

    const visualLevel = Math.min(1, rms * 11);
    options.onLevel?.(visualLevel);

    if (rms > speechThreshold) {
      if (!hasSpoken) {
        hasSpoken = true;
        options.onVoiceDetected?.();
      }
      lastVoiceAt = now;
    }

    if (hasSpoken && now - lastVoiceAt >= silenceStopMs && elapsed >= 1100) {
      finish(false);
    } else if (elapsed >= maxDurationMs) {
      finish(false);
    } else if (!hasSpoken && elapsed >= noSpeechTimeoutMs) {
      finish(false);
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  return {
    stopAndFinish: () => finish(false),
    cancel: () => finish(true),
  };
}
