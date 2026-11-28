import type { SpeechTone } from '../hooks/useSpeech';

export interface GeminiVoiceOption {
  id: string;
  label: string;
}

export const GEMINI_VOICES: readonly GeminiVoiceOption[] = [
  { id: 'Puck', label: 'Puck (Upbeat Host)' },
  { id: 'Fenrir', label: 'Fenrir (Hype Announcer)' },
  { id: 'Kore', label: 'Kore (Sassy Host)' },
  { id: 'Charon', label: 'Charon (Smooth MC)' },
] as const;

const GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function getGeminiApiKey(): string {
  return (import.meta.env.VITE_GEMINI_API_KEY || '').trim();
}

export function isGeminiTtsConfigured(): boolean {
  return getGeminiApiKey().length > 0;
}

function buildStyledPrompt(text: string, tone: SpeechTone): string {
  switch (tone) {
    case 'hype':
      return `Say with big, infectious enthusiasm like a live TV comedy party game host hyping up the room: ${text}`;
    case 'quip':
      return `Deliver like a cheeky, witty comedy host landing a playful punchline with a smile: ${text}`;
    case 'dramatic':
      return `Read aloud like an animated game show host revealing a hilarious contestant answer on stage: ${text}`;
    default:
      return `Say warmly and energetically like a fun party game host: ${text}`;
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseSampleRate(mimeType: string | undefined): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  return match ? Number(match[1]) || 24000 : 24000;
}

interface CachedPcm {
  pcmBytes: Uint8Array;
  sampleRate: number;
}

const audioCache = new Map<string, CachedPcm>();
const MAX_CACHE_ENTRIES = 60;

async function fetchGeminiPcm(
  text: string,
  tone: SpeechTone,
  voiceName: string,
  signal?: AbortSignal
): Promise<CachedPcm> {
  const cacheKey = `${voiceName}|${tone}|${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('VITE_GEMINI_API_KEY is not configured');
  }

  const res = await fetch(
    `${GEMINI_API_BASE}/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: buildStyledPrompt(text, tone) }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini TTS HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
        }>;
      };
    }>;
  };

  const inlineData = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
    ?.inlineData;
  if (!inlineData?.data) {
    throw new Error('Gemini TTS returned no audio payload');
  }

  const result: CachedPcm = {
    pcmBytes: base64ToUint8Array(inlineData.data),
    sampleRate: parseSampleRate(inlineData.mimeType),
  };

  if (audioCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = audioCache.keys().next().value;
    if (firstKey) audioCache.delete(firstKey);
  }
  audioCache.set(cacheKey, result);
  return result;
}

class GeminiSpeechPlayer {
  private ctx: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private abortController: AbortController | null = null;
  private queue: Array<{
    text: string;
    tone: SpeechTone;
    voiceName: string;
    onFallback: () => void;
  }> = [];
  private processing = false;

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!this.ctx) {
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  stop(): void {
    this.queue = [];
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop();
      } catch {
        // Ignore already-stopped source
      }
      this.currentSource = null;
    }
    this.processing = false;
  }

  enqueue(
    text: string,
    tone: SpeechTone,
    voiceName: string,
    flush: boolean,
    onFallback: () => void
  ): void {
    if (flush) {
      this.stop();
    }
    this.queue.push({ text, tone, voiceName, onFallback });
    if (!this.processing) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.processing = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      const controller = new AbortController();
      this.abortController = controller;

      try {
        const { pcmBytes, sampleRate } = await fetchGeminiPcm(
          item.text,
          item.tone,
          item.voiceName,
          controller.signal
        );
        if (controller.signal.aborted) break;
        await this.playPcm(pcmBytes, sampleRate, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) break;
        console.warn('[QuipNight GeminiTTS] Falling back to native TTS:', err);
        item.onFallback();
      } finally {
        if (this.abortController === controller) {
          this.abortController = null;
        }
      }
    }
    this.processing = false;
  }

  private playPcm(pcmBytes: Uint8Array, sampleRate: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const ctx = this.getAudioContext();
      if (!ctx) {
        reject(new Error('AudioContext unavailable'));
        return;
      }

      // 16-bit signed little-endian mono PCM -> Float32Array [-1, 1]
      const sampleCount = Math.floor(pcmBytes.byteLength / 2);
      const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
      const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }

      if (signal.aborted) {
        resolve();
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      this.currentSource = source;

      source.onended = () => {
        if (this.currentSource === source) {
          this.currentSource = null;
        }
        resolve();
      };

      source.start(0);
    });
  }
}

export const geminiSpeechPlayer = new GeminiSpeechPlayer();
