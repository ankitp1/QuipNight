import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GEMINI_VOICES,
  geminiSpeechPlayer,
  isGeminiTtsConfigured,
} from '../lib/geminiTts';

export type SpeechTone = 'normal' | 'hype' | 'quip' | 'dramatic';

const GEMINI_VOICE_STORAGE_KEY = 'quipnight_gemini_voice_v1';

interface AndroidTtsBridge {
  isReady: () => boolean;
  speak: (text: string, rate: number, pitch: number, flush: boolean) => void;
  stop: () => void;
}

function getAndroidTts(): AndroidTtsBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AndroidTTS?: AndroidTtsBridge }).AndroidTTS;
  return bridge && typeof bridge.speak === 'function' ? bridge : null;
}

const VOICE_STORAGE_KEY = 'quipnight_host_voice_uri_v1';

const PREFERRED_VOICE_PATTERNS = [
  /natural/i,
  /enhanced/i,
  /premium/i,
  /google us english/i,
  /google uk english/i,
  /samantha/i,
  /daniel/i,
  /karen/i,
  /moira/i,
  /alex/i,
  /aaron/i,
  /nicky/i,
  /aria/i,
  /jenny/i,
  /guy/i,
];

function scoreVoice(v: SpeechSynthesisVoice): number {
  let score = 0;
  if (/^en[-_]/i.test(v.lang)) score += 100;
  else return -1;

  if (/^en[-_]US/i.test(v.lang)) score += 15;
  if (!v.localService) score += 10; // cloud/enhanced voices often sound livelier

  for (let i = 0; i < PREFERRED_VOICE_PATTERNS.length; i++) {
    if (PREFERRED_VOICE_PATTERNS[i].test(v.name)) {
      score += 50 - i * 2;
      break;
    }
  }
  return score;
}

function pickBestDefaultVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const english = voices
    .map((v) => ({ v, score: scoreVoice(v) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score);
  return english[0]?.v ?? voices[0] ?? null;
}

function getToneParams(tone: SpeechTone): { rate: number; pitch: number } {
  switch (tone) {
    case 'hype':
      return { rate: 1.12, pitch: 1.16 };
    case 'quip':
      return { rate: 1.07, pitch: 1.12 };
    case 'dramatic':
      return { rate: 1.0, pitch: 1.04 };
    default:
      return { rate: 1.05, pitch: 1.08 };
  }
}

export function useSpeech() {
  const geminiEnabled = isGeminiTtsConfigured();
  const hasAndroidTts = Boolean(getAndroidTts());
  const supported =
    geminiEnabled ||
    hasAndroidTts ||
    (typeof window !== 'undefined' && 'speechSynthesis' in window);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [geminiVoice, setGeminiVoiceState] = useState<string>(() => {
    try {
      return localStorage.getItem(GEMINI_VOICE_STORAGE_KEY) || GEMINI_VOICES[0].id;
    } catch {
      return GEMINI_VOICES[0].id;
    }
  });
  const [selectedVoiceURI, setSelectedVoiceURIState] = useState<string>(() => {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const selectedURIRef = useRef<string>(selectedVoiceURI);
  selectedURIRef.current = selectedVoiceURI;
  const geminiVoiceRef = useRef<string>(geminiVoice);
  geminiVoiceRef.current = geminiVoice;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length === 0) return;

      const englishFirst = [...list]
        .filter((v) => /^en/i.test(v.lang))
        .sort((a, b) => scoreVoice(b) - scoreVoice(a));

      voicesRef.current = englishFirst.length > 0 ? englishFirst : list;
      setVoices(voicesRef.current);

      if (
        !selectedURIRef.current ||
        !voicesRef.current.some((v) => v.voiceURI === selectedURIRef.current)
      ) {
        const best = pickBestDefaultVoice(voicesRef.current);
        if (best) {
          selectedURIRef.current = best.voiceURI;
          setSelectedVoiceURIState(best.voiceURI);
        }
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  const setSelectedVoiceURI = useCallback((uri: string) => {
    setSelectedVoiceURIState(uri);
    selectedURIRef.current = uri;
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, uri);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setGeminiVoice = useCallback((voiceId: string) => {
    setGeminiVoiceState(voiceId);
    geminiVoiceRef.current = voiceId;
    try {
      localStorage.setItem(GEMINI_VOICE_STORAGE_KEY, voiceId);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const stop = useCallback(() => {
    geminiSpeechPlayer.stop();
    const androidTts = getAndroidTts();
    if (androidTts) {
      try {
        androidTts.stop();
      } catch {
        // Ignore bridge errors
      }
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const speakNativeFallback = useCallback(
    (spoken: string, tone: SpeechTone, queue: boolean) => {
      const { rate, pitch } = getToneParams(tone);

      const androidTts = getAndroidTts();
      if (androidTts && androidTts.isReady()) {
        try {
          androidTts.speak(spoken, rate, pitch, !queue);
          return;
        } catch {
          // Fall through to Web Speech API
        }
      }

      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      const synth = window.speechSynthesis;
      if (!queue) {
        synth.cancel();
      }
      if (synth.paused) {
        synth.resume();
      }

      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.rate = rate;
      utterance.pitch = pitch;
      utterance.volume = 1;

      const chosen =
        voicesRef.current.find((v) => v.voiceURI === selectedURIRef.current) ??
        pickBestDefaultVoice(voicesRef.current);
      if (chosen) {
        utterance.voice = chosen;
        utterance.lang = chosen.lang;
      }

      synth.speak(utterance);
    },
    []
  );

  const speak = useCallback(
    (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => {
      if (!supported || !enabled || !text.trim()) return;
      const spoken = text.replace(/_{2,}/g, 'blank');
      const tone = options?.tone ?? 'normal';
      const queue = Boolean(options?.queue);

      // Prefer Gemini 2.5 Flash TTS when VITE_GEMINI_API_KEY is configured
      if (geminiEnabled) {
        geminiSpeechPlayer.enqueue(spoken, tone, geminiVoiceRef.current, !queue, () =>
          speakNativeFallback(spoken, tone, queue)
        );
        return;
      }

      speakNativeFallback(spoken, tone, queue);
    },
    [supported, enabled, geminiEnabled, speakNativeFallback]
  );

  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);

  useEffect(() => () => stop(), [stop]);

  return {
    supported,
    geminiEnabled,
    geminiVoice,
    setGeminiVoice,
    enabled,
    setEnabled,
    voices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    speak,
    stop,
  };
}
