/**
 * Voice & Speech Synthesis Kernel (Phase 5)
 * Zero-dependency Web Speech API wrapper providing:
 *   1. Speech-to-Intent dictation (SpeechRecognition / webkitSpeechRecognition)
 *   2. On-device neural TTS exclusively via mesm-tts (Heart v2g+/v3/v4 + 9 Phonon voices)
 */
import {
  ParadeeTTS,
  MESM_TTS_VOICES,
  DEFAULT_MESM_VOICE_ID,
  LOCAL_HEART_VOICE_ID,
  normalizeMesmVoiceId,
  getMesmVoiceSpec,
  type MesmVoiceSpec,
} from './paradee-tts';
export {
  ParadeeTTS,
  MESM_TTS_VOICES,
  DEFAULT_MESM_VOICE_ID,
  LOCAL_HEART_VOICE_ID,
  normalizeMesmVoiceId,
  getMesmVoiceSpec,
  type MesmVoiceSpec,
};

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SpeechRecognitionOptions {
  lang?: string;
  interimResults?: boolean;
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (error: string, isFatal?: boolean) => void;
  onEnd?: (hadFatalError?: boolean) => void;
}

export interface SpeechSynthesisOptions {
  lang?: string;
  rate?: number;  // 0.8 to 1.5
  pitch?: number; // 0.8 to 1.2
  voiceName?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
  onStatus?: (message: string) => void;
}

interface IWindowWithSpeech extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

// ── Speech-to-Text Dictation ──────────────────────────────────────────────────

export class VoiceDictation {
  private recognition: any = null;
  private listening = false;
  private hadFatalError = false;

  public static isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as IWindowWithSpeech;
    return !!(win.SpeechRecognition || win.webkitSpeechRecognition);
  }

  /**
   * Tests or primes microphone access via getUserMedia.
   * In Chrome extensions, granting access on any extension tab enables microphone
   * across all extension pages including the Side Panel.
   */
  public static async primeMicrophone(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return true;
    } catch {
      return false;
    }
  }

  public isListening(): boolean {
    return this.listening;
  }

  public start(options: SpeechRecognitionOptions): boolean {
    if (this.listening) {
      this.stop();
    }

    if (typeof window === 'undefined') return false;
    const win = window as unknown as IWindowWithSpeech;
    const SpeechRecClass = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecClass) {
      options.onError?.('Speech recognition is not supported in this browser.');
      return false;
    }

    try {
      this.recognition = new SpeechRecClass();
      this.hadFatalError = false;
      // Continuous listening prevents premature shutdown during brief pauses
      this.recognition.continuous = true;
      this.recognition.interimResults = options.interimResults ?? true;
      this.recognition.maxAlternatives = 3;
      this.recognition.lang = options.lang && options.lang !== 'auto'
        ? options.lang
        : (navigator.language || 'en-US');

      this.recognition.onstart = () => {
        this.listening = true;
      };

      this.recognition.onresult = (event: any) => {
        let finalTranscript = '';
        let interimTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i];
          // Pick the highest-confidence alternative when the browser supplies multiple
          let bestAlt = item[0];
          if (item.length > 1) {
            for (let j = 1; j < item.length; j++) {
              const cand = item[j];
              if ((cand?.confidence ?? 0) > (bestAlt?.confidence ?? 0) && cand?.transcript) {
                bestAlt = cand;
              }
            }
          }
          const txt = bestAlt?.transcript || '';
          if (item.isFinal) {
            finalTranscript += txt;
          } else {
            interimTranscript += txt;
          }
        }

        const transcript = (finalTranscript || interimTranscript).trim();
        if (transcript) {
          options.onResult(transcript, !!finalTranscript);
        }
      };

      this.recognition.onerror = (event: any) => {
        const code: string = event?.error || '';
        // In continuous dictation mode, 'no-speech' is a harmless warning
        if (code === 'no-speech') {
          return;
        }
        const isFatal =
          code === 'not-allowed' ||
          code === 'service-not-allowed' ||
          code === 'audio-capture' ||
          code === 'network' ||
          code === 'language-not-supported';
        if (isFatal) {
          this.hadFatalError = true;
        }
        this.listening = false;
        options.onError?.(code || 'Speech recognition encountered an error.', isFatal);
      };

      this.recognition.onend = () => {
        this.listening = false;
        options.onEnd?.(this.hadFatalError);
      };

      this.recognition.start();
      return true;
    } catch (err) {
      this.listening = false;
      options.onError?.(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  public stop(): void {
    if (this.recognition && this.listening) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
    }
    this.listening = false;
  }
}

// ── Whisper & Local MediaRecorder Speech-to-Text ──────────────────────────────

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = reader.result as string;
      const base64 = res.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ── Audio Processing, WAV Encoding & Whisper Hallucination Guards ─────────────

export const AUDIO_CAPTURE_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

export const DEFAULT_WHISPER_PROMPT =
  'NIM Agent, browser automation, Playwright, GitHub, Sentinel, Workspace, CSV, Markdown, JSON, Groq, OpenAI, Gemini, Cloudflare, Ollama.';

export interface TranscribeOptions {
  /** BCP-47 language tag (e.g. 'en-US', 'en-IN', 'hi-IN') or 'auto'. */
  language?: string;
  /** Optional vocabulary hint passed to Whisper / Gemini for better technical accuracy. */
  prompt?: string;
  /** Request timeout in ms so slow/hung STT endpoints never lock the UI (default: 15000). */
  timeoutMs?: number;
}

const WHISPER_HALLUCINATION_RE = [
  /^\s*(thanks?\s+(you\s+)?for\s+watching|thank\s+you\.?|please\s+subscribe|subscribe\s+to\s+my\s+channel|like\s+and\s+subscribe)\s*[.!?]*\s*$/i,
  /^\s*(subtitles?\s+by|transcribed\s+by|captions?\s+by|amara\.org).*$/i,
  /^\s*\[(blank_audio|music|applause|laughter|silence|noise|inaudible)\]\s*$/i,
  /^\s*\((silence|music|laughter|applause|blank audio)\)\s*$/i,
  /^\s*[.\-_…♪♫\s]+\s*$/,
];

/**
 * Strips common Whisper silence hallucinations and normalizes whitespace.
 */
export function cleanWhisperTranscript(raw: string): string {
  const cleaned = (raw || '')
    .replace(/\[(blank_audio|music|applause|laughter|silence|noise|inaudible)\]/gi, ' ')
    .replace(/\((silence|music|laughter|applause)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  for (const re of WHISPER_HALLUCINATION_RE) {
    if (re.test(cleaned)) return '';
  }
  return cleaned;
}

/**
 * Joins transcript chunks while dropping adjacent duplicate phrases caused by
 * SpeechRecognition auto-restarts.
 */
export function dedupeTranscriptSegments(parts: string[]): string {
  const out: string[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const prev = out[out.length - 1];
    if (!prev) {
      out.push(part);
      continue;
    }
    const prevLower = prev.toLowerCase();
    const partLower = part.toLowerCase();
    if (partLower === prevLower || prevLower.endsWith(partLower)) {
      continue;
    }
    if (partLower.startsWith(prevLower)) {
      out[out.length - 1] = part;
      continue;
    }
    out.push(part);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** Linear-interpolation downsampler from device sampleRate (e.g. 48kHz) to 16kHz. */
export function downsampleFloat32(samples: Float32Array, fromRate: number, toRate = 16000): Float32Array {
  if (!samples.length || fromRate <= 0 || toRate <= 0 || fromRate === toRate) {
    return samples;
  }
  if (toRate > fromRate) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

/** Peak-normalizes quiet microphone audio cleanly without amplifying pure silence. */
export function normalizePcm(samples: Float32Array, targetPeak = 0.85, maxGain = 8): Float32Array {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  if (peak < 0.004 || peak >= targetPeak) {
    return samples;
  }
  const gain = Math.min(maxGain, targetPeak / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] * gain;
    out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
  return out;
}

/** Encodes normalized mono Float32 PCM as a standard 16 kHz 16-bit RIFF/WAVE Blob. */
export function encodeWav16kMono(samples: Float32Array, sampleRate: number): Blob {
  const resampled = downsampleFloat32(samples, sampleRate, 16000);
  const targetRate = sampleRate > 16000 ? 16000 : sampleRate;
  const normalized = normalizePcm(resampled);

  const bytesPerSample = 2;
  const dataSize = normalized.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < normalized.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, normalized[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function normalizeWhisperLang(lang?: string): string | undefined {
  if (!lang || lang === 'auto') return undefined;
  return lang.split('-')[0].toLowerCase() || undefined;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private recording = false;

  public isRecording(): boolean {
    return this.recording;
  }

  public async start(): Promise<boolean> {
    if (this.recording) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone audio capture is not supported in this browser context.');
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CAPTURE_CONSTRAINTS });
      this.audioChunks = [];

      let mimeType = 'audio/webm';
      if (typeof MediaRecorder !== 'undefined') {
        if (typeof MediaRecorder.isTypeSupported === 'function') {
          if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
            mimeType = 'audio/webm;codecs=opus';
          } else if (MediaRecorder.isTypeSupported('audio/webm')) {
            mimeType = 'audio/webm';
          } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
            mimeType = 'audio/ogg';
          }
        }
      }

      this.mediaRecorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);

      this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };

      this.mediaRecorder.start(250);
      this.recording = true;
      return true;
    } catch (err) {
      this.recording = false;
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      throw err;
    }
  }

  public async stop(): Promise<Blob | null> {
    if (!this.mediaRecorder || !this.recording) {
      return null;
    }

    return new Promise((resolve) => {
      this.mediaRecorder!.onstop = () => {
        const mimeType = this.mediaRecorder?.mimeType || 'audio/webm';
        const audioBlob = new Blob(this.audioChunks, { type: mimeType });
        this.audioChunks = [];
        this.recording = false;

        if (this.stream) {
          this.stream.getTracks().forEach((t) => t.stop());
          this.stream = null;
        }

        resolve(audioBlob);
      };

      try {
        this.mediaRecorder!.stop();
      } catch {
        this.recording = false;
        if (this.stream) {
          this.stream.getTracks().forEach((t) => t.stop());
          this.stream = null;
        }
        resolve(null);
      }
    });
  }
}

/**
 * Transcribes audio blob using AI Whisper (Groq, OpenAI, NIM, Custom/Cloudflare) or Gemini.
 * Includes AbortController timeout, language + vocabulary prompt hints, explicit error
 * diagnostics, and silence-hallucination filtering.
 */
export async function transcribeAudio(
  audioBlob: Blob,
  providerId: string,
  apiKey: string,
  customBaseUrl?: string,
  options?: TranscribeOptions,
  visitedProviders: Set<string> = new Set(),
): Promise<string> {
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const whisperLang = normalizeWhisperLang(options?.language);
  const promptHint = (options?.prompt ?? DEFAULT_WHISPER_PROMPT).trim();
  const fileName = audioBlob.type.includes('wav')
    ? 'audio.wav'
    : audioBlob.type.includes('ogg')
    ? 'audio.ogg'
    : 'audio.webm';
  const errors: string[] = [];

  visitedProviders.add(providerId);

  const buildOpenAiForm = (model: string): FormData => {
    const fd = new FormData();
    fd.append('file', audioBlob, fileName);
    fd.append('model', model);
    fd.append('response_format', 'json');
    fd.append('temperature', '0');
    if (whisperLang) fd.append('language', whisperLang);
    if (promptHint) fd.append('prompt', promptHint);
    return fd;
  };

  // 1. Groq Whisper (Ultra-fast ~200ms)
  if (providerId === 'groq' && apiKey) {
    try {
      const res = await fetchWithTimeout(
        'https://api.groq.com/openai/v1/audio/transcriptions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: buildOpenAiForm('whisper-large-v3-turbo'),
        },
        timeoutMs,
      );

      if (res.ok) {
        const data = await res.json();
        return cleanWhisperTranscript(data.text || '');
      }
      errors.push(`Groq HTTP ${res.status}`);
    } catch (err) {
      errors.push(`Groq: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. OpenAI Whisper
  if (providerId === 'openai' && apiKey) {
    try {
      const res = await fetchWithTimeout(
        'https://api.openai.com/v1/audio/transcriptions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: buildOpenAiForm('whisper-1'),
        },
        timeoutMs,
      );

      if (res.ok) {
        const data = await res.json();
        return cleanWhisperTranscript(data.text || '');
      }
      errors.push(`OpenAI HTTP ${res.status}`);
    } catch (err) {
      errors.push(`OpenAI: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. NVIDIA NIM Cloud/Local or Custom OpenAI-compatible Audio
  if ((providerId === 'nim-cloud' || providerId === 'nim-local' || providerId === 'custom') && apiKey) {
    const rawBase =
      customBaseUrl ||
      (providerId === 'nim-cloud' ? 'https://integrate.api.nvidia.com/v1' : 'http://localhost:8000/v1');
    const baseUrl = rawBase.replace(/\/+$/, '');
    const model = providerId === 'custom' ? 'whisper-1' : 'openai/whisper-large-v3';

    try {
      const res = await fetchWithTimeout(
        `${baseUrl}/audio/transcriptions`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: buildOpenAiForm(model),
        },
        timeoutMs,
      );
      if (res.ok) {
        const data = await res.json();
        // Return empty string cleanly on HTTP 200 silence (do NOT upload silent audio to fallback clouds!)
        return cleanWhisperTranscript(data.text || '');
      } else {
        errors.push(`${providerId} HTTP ${res.status}`);
      }
    } catch (err) {
      errors.push(`${providerId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 4. Gemini Multimodal Transcription
  if (providerId === 'gemini' && apiKey) {
    const base64Data = await blobToBase64(audioBlob);
    const langClause = options?.language && options.language !== 'auto'
      ? ` The spoken language is likely ${options.language}.`
      : '';
    for (const geminiModel of ['gemini-2.0-flash', 'gemini-1.5-flash']) {
      try {
        const res = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              generationConfig: { temperature: 0 },
              contents: [
                {
                  parts: [
                    {
                      text: `Transcribe the spoken audio verbatim into clean plain text with punctuation.${langClause} Vocabulary hints: ${promptHint}. If there is only silence or background noise, return an empty string. Return ONLY the transcribed words.`,
                    },
                    {
                      inlineData: {
                        mimeType: audioBlob.type || 'audio/wav',
                        data: base64Data,
                      },
                    },
                  ],
                },
              ],
            }),
          },
          timeoutMs,
        );

        if (res.ok) {
          const data = await res.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof text === 'string') return cleanWhisperTranscript(text);
        } else {
          errors.push(`Gemini(${geminiModel}) HTTP ${res.status}`);
        }
      } catch (err) {
        errors.push(`Gemini(${geminiModel}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 5. Fallback only for cloud providers (never silently upload audio from local/self-hosted providers!)
  const isPrivateProvider = providerId === 'nim-local' || providerId === 'ollama' || providerId === 'custom';
  if (!isPrivateProvider && typeof chrome !== 'undefined' && chrome.storage?.local) {
    const saved = await chrome.storage.local.get(['keys:groq', 'keys:openai', 'keys:gemini', 'keys:nim-cloud']);
    const fallbackChain: Array<{ id: string; key?: string }> = [
      { id: 'groq', key: saved['keys:groq']?.llmApiKey },
      { id: 'openai', key: saved['keys:openai']?.llmApiKey },
      { id: 'gemini', key: saved['keys:gemini']?.llmApiKey },
      { id: 'nim-cloud', key: saved['keys:nim-cloud']?.llmApiKey },
    ];
    for (const candidate of fallbackChain) {
      if (candidate.key && !visitedProviders.has(candidate.id)) {
        try {
          return await transcribeAudio(audioBlob, candidate.id, candidate.key, undefined, options, visitedProviders);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  const detail = errors.length > 0 ? ` (${errors[errors.length - 1]})` : '';
  throw new Error(
    `No compatible speech transcription endpoint succeeded${detail}. Add a Groq (Whisper-Turbo), OpenAI, or Gemini key in Settings for instant AI voice transcription.`,
  );
}

// ── Text-to-Speech Audio Briefing (Ranked Neural Voices & Natural Pauses) ─────

export interface SpeechClause {
  text: string;
  pauseAfterMs: number;
}

const FLAGSHIP_NATURAL_NAMES = [
  'aria',
  'ava',
  'andrew',
  'brian',
  'jenny',
  'emma',
  'sonia',
  'ryan',
  'guy',
  'libbi',
  'steffan',
  'natasha',
  'clara',
];

const SYNTHETIC_ROBOT_PATTERN =
  /\b(espeak|festival|fred|albert|bells|cellos|bad news|good news|zarvox|trinoids|boing|bubbles|deranged|hysterical|organ|pipe|whisper)\b/i;

const BASIC_OS_VOICE_PATTERN =
  /\b(microsoft david|microsoft zira|microsoft mark)\b/i;

/** Scores a browser SpeechSynthesisVoice by naturalness and language match (higher = better). */
export function scoreVoiceQuality(
  voice: { name: string; lang: string; localService?: boolean },
  preferredLang = 'en-US',
): number {
  const name = voice.name || '';
  const lower = name.toLowerCase();
  const voiceLang = (voice.lang || '').toLowerCase();
  const targetLang = (preferredLang && preferredLang !== 'auto' ? preferredLang : 'en-US').toLowerCase();
  const targetPrefix = targetLang.split('-')[0];
  let score = 0;

  // Language match — keep all English variants gently eligible so a natural/neural English voice
  // always beats a robotic OS voice when no neural voice exists for the exact sub-locale (e.g. en-IN).
  const isTargetEnglish = targetPrefix === 'en';
  const isVoiceEnglish = voiceLang.startsWith('en');
  if (voiceLang === targetLang) {
    score += 24;
  } else if (voiceLang.startsWith(`${targetPrefix}-`) || voiceLang === targetPrefix) {
    score += 18;
  } else if (isTargetEnglish && isVoiceEnglish) {
    score += 14;
  } else {
    score -= 35;
  }

  // Neural / Natural voice quality tiers (free built-in browser voices)
  const isOnlineNatural = lower.includes('online (natural)') || (lower.includes('natural') && lower.includes('microsoft'));
  if (isOnlineNatural) {
    score += 105;
    if (FLAGSHIP_NATURAL_NAMES.some((n) => lower.includes(n))) {
      score += 20;
    }
    if (lower.includes('multilingual')) {
      score += 8;
    }
  } else if (/\b(natural|neural|enhanced|premium|studio|wavenet|siri)\b/i.test(name)) {
    score += 85;
  } else if (/google\s+(uk|us)\s+english/i.test(name)) {
    score += 68;
    if (/female/i.test(name)) score += 4;
  } else if (lower.includes('google')) {
    score += 48;
  } else if (/\b(samantha|karen|daniel|moira|tessa|serena|oliver|ava|allison|kate)\b/i.test(name)) {
    score += 42;
  }

  if (SYNTHETIC_ROBOT_PATTERN.test(name)) {
    score -= 70;
  } else if (BASIC_OS_VOICE_PATTERN.test(name)) {
    score -= 25;
  }

  return score;
}

/** Splits cleaned prose into sentence/clause utterances with natural human pauses. */
export function splitSpeechClauses(text: string): SpeechClause[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  // Split after sentence-ending punctuation or semicolons/em-dashes followed by whitespace
  const rawParts = cleaned
    .split(/(?<=[.!?])\s+|(?<=[;:])\s+|\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (rawParts.length <= 1) {
    return [{ text: cleaned, pauseAfterMs: 0 }];
  }

  // Merge tiny period-terminated fragments (abbreviations like "Dr.", "e.g.", "1.") into the next chunk
  // Never merge across exclamation or question marks ("Done!" / "Ready?")
  const merged: string[] = [];
  for (const part of rawParts) {
    const prev = merged[merged.length - 1];
    const isShortAbbrev =
      prev &&
      prev.endsWith('.') &&
      (prev.length < 6 || /\b(mr|mrs|ms|dr|prof|vs|etc|e\.g|i\.e|st|no)\.$/i.test(prev));
    if (prev && isShortAbbrev) {
      merged[merged.length - 1] = `${prev} ${part}`;
    } else {
      merged.push(part);
    }
  }

  return merged.map((chunk, idx) => {
    if (idx === merged.length - 1) return { text: chunk, pauseAfterMs: 0 };
    if (/[!?]$/.test(chunk)) return { text: chunk, pauseAfterMs: 320 };
    if (/\.$/.test(chunk)) return { text: chunk, pauseAfterMs: 260 };
    return { text: chunk, pauseAfterMs: 180 };
  });
}

export interface NeuralVoicePreset {
  id: string;
  provider: 'paradee';
  voice: string;
  label: string;
  bundled: boolean;
}

export const AI_TTS_PRESETS: NeuralVoicePreset[] = MESM_TTS_VOICES.map((v) => ({
  id: v.id,
  provider: 'paradee',
  voice: v.modelKey,
  label: v.label,
  bundled: v.bundled,
}));

export class AudioBriefing {
  private static sessionId = 0;
  private static pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private static activeSpeaking = false;
  private static activeAudio: HTMLAudioElement | null = null;
  private static activeAudioUrl: string | null = null;
  private static activeAbort: AbortController | null = null;

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public static isSpeaking(): boolean {
    if (this.activeSpeaking || ParadeeTTS.isSpeaking() || (this.activeAudio && !this.activeAudio.paused)) return true;
    if (typeof window === 'undefined' || !window.speechSynthesis) return false;
    return !!window.speechSynthesis.speaking;
  }

  public static stop(): void {
    this.sessionId += 1;
    this.activeSpeaking = false;
    ParadeeTTS.stop();
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.activeAbort) {
      try { this.activeAbort.abort(); } catch { /* ignore */ }
      this.activeAbort = null;
    }
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.src = '';
      } catch { /* ignore */ }
      this.activeAudio = null;
    }
    if (this.activeAudioUrl) {
      try { URL.revokeObjectURL(this.activeAudioUrl); } catch { /* ignore */ }
      this.activeAudioUrl = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Synthesizes natural human neural speech using an already-configured Groq (free tier Orpheus)
   * or OpenAI (tts-1) API key. Returns null cleanly if no compatible key exists or request fails.
   */
  public static async synthesizeNeuralAudio(
    text: string,
    preferredVoiceId = 'auto',
    signal?: AbortSignal,
  ): Promise<{ blob: Blob; provider: 'groq' | 'openai'; voice: string } | null> {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
    const saved = await chrome.storage.local.get(['keys:groq', 'keys:openai']).catch(() => ({} as Record<string, any>));
    const groqKey = (saved['keys:groq'] as { llmApiKey?: string } | undefined)?.llmApiKey?.trim();
    const openaiKey = (saved['keys:openai'] as { llmApiKey?: string } | undefined)?.llmApiKey?.trim();

    const candidates: Array<{ provider: 'groq' | 'openai'; voice: string; key: string }> = [];
    if (preferredVoiceId.startsWith('groq:')) {
      if (groqKey) candidates.push({ provider: 'groq', voice: preferredVoiceId.slice(5) || 'autumn', key: groqKey });
    } else if (preferredVoiceId.startsWith('openai:')) {
      if (openaiKey) candidates.push({ provider: 'openai', voice: preferredVoiceId.slice(7) || 'nova', key: openaiKey });
    } else if (preferredVoiceId === 'auto') {
      // Auto mode prefers Groq Orpheus (free tier) first, then OpenAI tts-1
      if (groqKey) candidates.push({ provider: 'groq', voice: 'autumn', key: groqKey });
      if (openaiKey) candidates.push({ provider: 'openai', voice: 'nova', key: openaiKey });
    } else {
      // User explicitly chose a specific browser speechSynthesis voice
      return null;
    }

    const inputText = text.slice(0, 800).trim();
    if (!inputText) return null;

    for (const c of candidates) {
      if (signal?.aborted) return null;
      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const isGroq = c.provider === 'groq';
        const url = isGroq
          ? 'https://api.groq.com/openai/v1/audio/speech'
          : 'https://api.openai.com/v1/audio/speech';
        const payload = isGroq
          ? { model: 'canopylabs/orpheus-v1-english', input: inputText, voice: c.voice, response_format: 'wav' }
          : { model: 'tts-1', input: inputText, voice: c.voice, response_format: 'mp3' };

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${c.key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob && blob.size > 200) {
          return { blob, provider: c.provider, voice: c.voice };
        }
      } catch {
        // Fall through to next provider or browser speechSynthesis
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onParentAbort);
      }
    }
    return null;
  }

  /**
   * mesm-tts exclusive playback: speaks using only the selected mesm-tts voice
   * (Heart v2g+, Heart v3, Heart v4, or any of the 9 Phonon voices).
   * No cloud TTS or browser SpeechSynthesis fallback.
   */
  public static async speakSmart(
    text: string,
    options?: SpeechSynthesisOptions,
  ): Promise<'paradee' | 'none'> {
    this.stop();
    const spokenText = this.cleanForSpeech(text);
    if (!spokenText) return 'none';

    let savedVoiceName = options?.voiceName;
    if (!savedVoiceName && typeof window !== 'undefined') {
      try {
        savedVoiceName = window.localStorage?.getItem('nim_tts_voice_name') || DEFAULT_MESM_VOICE_ID;
      } catch {
        savedVoiceName = DEFAULT_MESM_VOICE_ID;
      }
    }
    const voiceId = normalizeMesmVoiceId(savedVoiceName);
    const mySession = this.sessionId;
    this.activeSpeaking = true;

    const ok = await ParadeeTTS.speak(spokenText, {
      voiceId,
      rate: options?.rate ?? 1.0,
      onStart: () => {
        if (this.sessionId === mySession) options?.onStart?.();
      },
      onEnd: () => {
        if (this.sessionId !== mySession) return;
        this.activeSpeaking = false;
        options?.onEnd?.();
      },
      onError: (err) => {
        if (this.sessionId !== mySession) return;
        this.activeSpeaking = false;
        options?.onError?.(err);
      },
      onStatus: options?.onStatus,
    });

    if (this.sessionId !== mySession) return 'none';
    if (!ok) {
      this.activeSpeaking = false;
      return 'none';
    }
    return 'paradee';
  }

  /** Warm up browser speech synthesis voices so first spoken reply picks a neural voice immediately. */
  public static preloadVoices(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // ignore
    }
  }

  /** Returns available voices ranked from most natural/neural to basic. */
  public static listRankedVoices(preferredLang = 'en-US'): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      return [...voices].sort(
        (a, b) => scoreVoiceQuality(b, preferredLang) - scoreVoiceQuality(a, preferredLang),
      );
    } catch {
      return [];
    }
  }

  /** Selects the saved user voice or the highest-ranked free natural/neural voice. */
  public static pickBestVoice(
    voices: SpeechSynthesisVoice[],
    preferredLang = 'en-US',
    preferredVoiceName?: string,
  ): SpeechSynthesisVoice | undefined {
    if (!voices || voices.length === 0) return undefined;
    if (preferredVoiceName && preferredVoiceName !== 'auto') {
      const exact = voices.find((v) => v.name === preferredVoiceName);
      if (exact) return exact;
    }
    return [...voices].sort(
      (a, b) => scoreVoiceQuality(b, preferredLang) - scoreVoiceQuality(a, preferredLang),
    )[0];
  }

  /**
   * Cleans raw markdown and technical syntax so the read-out sounds natural.
   */
  public static cleanForSpeech(raw: string): string {
    return raw
      // Remove code blocks
      .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
      // Remove inline code
      .replace(/`([^`]+)`/g, '$1')
      // Remove images and markdown links [text](url) -> text
      .replace(/!\[.*?\]\(.*?\)/g, '')
      .replace(/\[([^\]]+)\]\(.*?\)/g, '$1')
      // Remove table separator rows (e.g. |---|---| or |:---:|)
      .replace(/^\|?[\s\-:|]+\|?$/gm, '')
      // Convert table column pipe dividers to natural pauses
      .replace(/\|/g, ', ')
      // Remove headers (#, ##, ###)
      .replace(/^#{1,6}\s+/gm, '')
      // Remove bullet points and bold/italics
      .replace(/^[\*\-\+]\s+/gm, '')
      .replace(/[\*_~]{1,3}/g, '')
      // Remove HTML tags
      .replace(/<[^>]*>/g, '')
      // Normalize whitespace
      .replace(/\s+/g, ' ')
      .trim();
  }

  public static speak(text: string, options?: SpeechSynthesisOptions): boolean {
    if (!this.isSupported()) {
      options?.onError?.('Speech synthesis is not supported in this browser.');
      return false;
    }

    // Cancel any previous speech & pending inter-sentence pause
    this.stop();

    const spokenText = this.cleanForSpeech(text);
    if (!spokenText) return false;

    const mySession = this.sessionId;
    const clauses = splitSpeechClauses(spokenText);
    if (clauses.length === 0) return false;

    const lang = options?.lang && options.lang !== 'auto' ? options.lang : 'en-US';
    const rate = options?.rate ?? 0.98;
    const pitch = options?.pitch ?? 1.0;

    let savedVoiceName = options?.voiceName;
    if (!savedVoiceName && typeof window !== 'undefined') {
      try {
        savedVoiceName = window.localStorage?.getItem('nim_tts_voice_name') || undefined;
      } catch {
        // ignore storage errors
      }
    }

    try {
      const voices = window.speechSynthesis.getVoices() || [];
      const preferredVoice = this.pickBestVoice(voices, lang, savedVoiceName);
      this.activeSpeaking = true;

      let idx = 0;
      const speakNextClause = () => {
        if (this.sessionId !== mySession) return;
        const clause = clauses[idx];
        if (!clause) {
          this.activeSpeaking = false;
          options?.onEnd?.();
          return;
        }

        const utterance = new SpeechSynthesisUtterance(clause.text);
        utterance.lang = preferredVoice?.lang || lang;
        utterance.rate = rate;
        utterance.pitch = pitch;
        if (preferredVoice) {
          utterance.voice = preferredVoice;
        }

        if (idx === 0) {
          utterance.onstart = () => {
            if (this.sessionId === mySession) options?.onStart?.();
          };
        }

        utterance.onend = () => {
          if (this.sessionId !== mySession) return;
          idx += 1;
          if (idx >= clauses.length) {
            this.activeSpeaking = false;
            options?.onEnd?.();
            return;
          }
          const delayMs = clause.pauseAfterMs;
          if (delayMs > 0) {
            this.pauseTimer = setTimeout(() => {
              this.pauseTimer = null;
              speakNextClause();
            }, delayMs);
          } else {
            speakNextClause();
          }
        };

        utterance.onerror = (e) => {
          if (this.sessionId !== mySession) return;
          this.activeSpeaking = false;
          options?.onError?.(e.error);
        };

        window.speechSynthesis.speak(utterance);
      };

      speakNextClause();
      return true;
    } catch (err) {
      this.activeSpeaking = false;
      options?.onError?.(err instanceof Error ? err.message : String(err));
      return false;
    }
  }
}

// ── Shared Web Audio Alert Chime (Sentinel / Background Monitors) ─────────────

let sharedAlertAudioCtx: AudioContext | null = null;

/**
 * Plays a pleasant two-tone executive notification chime using Web Audio API.
 * Safe in sidepanel or webpage context; no-ops silently when AudioContext is unavailable.
 */
export async function playAlertChime(pattern: 'chime' | 'double' = 'chime'): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!sharedAlertAudioCtx || sharedAlertAudioCtx.state === 'closed') {
      sharedAlertAudioCtx = new AudioCtx();
    }
    if (sharedAlertAudioCtx.state === 'suspended') {
      await sharedAlertAudioCtx.resume().catch(() => {});
    }

    const playTone = (startTimeOffset: number, f1: number, f2: number) => {
      if (!sharedAlertAudioCtx) return;
      const t0 = sharedAlertAudioCtx.currentTime + startTimeOffset;
      const osc = sharedAlertAudioCtx.createOscillator();
      const gain = sharedAlertAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f1, t0);
      osc.frequency.setValueAtTime(f2, t0 + 0.12);
      gain.gain.setValueAtTime(0.25, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
      osc.connect(gain);
      gain.connect(sharedAlertAudioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.5);
    };

    playTone(0, 587.33, 880.0);
    if (pattern === 'double') {
      playTone(0.32, 659.25, 987.77);
    }
    return true;
  } catch {
    return false;
  }
}

// ── Continuous Voice Activity Detection (VAD) Controller ──────────────────────

export type VoiceActivityState = 'idle' | 'listening' | 'speaking' | 'processing' | 'paused_for_task';

export type MicrophonePermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

/**
 * Safely queries the browser's microphone permission state without triggering a prompt.
 */
export async function queryMicrophonePermission(): Promise<MicrophonePermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (status?.state === 'granted' || status?.state === 'denied' || status?.state === 'prompt') {
      return status.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

let captionsBlockedForSession = false;

/**
 * Clears the session-level block on SpeechRecognition live captions
 * (for example after the user grants microphone permission in options.html).
 */
export function resetCaptionsBlockedState(): void {
  captionsBlockedForSession = false;
}

export interface ContinuousVoiceOptions {
  lang?: string;
  /** Minimum RMS amplitude (0..1) above ambient noise to trigger speech start (default: 0.022). */
  speechThreshold?: number;
  /** Consecutive ms above threshold before starting recording (default: 150). */
  speechStartHoldMs?: number;
  /** Silence ms after speech stops to auto-detect speech end (default: 1200). */
  silenceEndMs?: number;
  /** Minimum spoken audio duration ms to avoid noise clicks triggering transcription (default: 350). */
  minSpeechDurationMs?: number;
  /** Hard ceiling on a single utterance in ms (default: 30000). */
  maxUtteranceMs?: number;
  /** VAD sample poll interval ms (default: 50). */
  pollIntervalMs?: number;
  onStateChange?: (state: VoiceActivityState) => void;
  onLevel?: (rms: number) => void;
  onInterimTranscript?: (text: string) => void;
  onUtterance: (audioBlob: Blob | null, fallbackTranscript: string) => Promise<void> | void;
  onError?: (error: string, errorName?: string) => void;
}

/** Compute normalized RMS amplitude [0..1] from 8-bit PCM time-domain bytes centered at 128. */
export function computeRmsFromTimeDomain(bytes: Uint8Array): number {
  if (!bytes || bytes.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < bytes.length; i++) {
    const normalized = (bytes[i] - 128) / 128;
    sumSq += normalized * normalized;
  }
  return Math.sqrt(sumSq / bytes.length);
}

/** Compute normalized RMS amplitude [0..1] from 32-bit float PCM time-domain samples [-1..1]. */
export function computeRmsFromFloatSamples(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Hands-free continuous voice listener with:
 *   - Speech-bandpass (220Hz–3800Hz) 32-bit Float32 VAD (ignores fan hum & keyboard thumps)
 *   - 600ms rolling PCM pre-roll ring buffer (NEVER clips opening words!)
 *   - Pure 16 kHz mono WAV encoding with gentle peak normalization (instant & codec-bug-free)
 *   - Live WebSpeech caption fallback with dedupe + fatal-error backoff
 *   - Task-aware pause() / resume() lifecycle
 */
export class ContinuousVoiceListener {
  private state: VoiceActivityState = 'idle';
  private options: ContinuousVoiceOptions | null = null;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highpassNode: BiquadFilterNode | null = null;
  private lowpassNode: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private dataArray: Uint8Array | null = null;
  private floatDataArray: Float32Array | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;

  private preRollChunks: Float32Array[] = [];
  private preRollSamples = 0;
  private utterancePcmChunks: Float32Array[] = [];
  private utterancePcmSamples = 0;
  private usingPcmCapture = false;
  private sampleRate = 48000;

  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private dictation: VoiceDictation | null = null;
  private captionRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private runGeneration = 0;
  private captionsDisabled = false;
  private captionErrorCount = 0;
  private utteranceFinalParts: string[] = [];
  private lastInterim = '';

  private noiseFloor = 0.005;
  private speechHoldMs = 0;
  private silenceAccumMs = 0;
  private speechActiveMs = 0;
  private totalSegmentMs = 0;
  private active = false;
  private paused = false;
  private finalizing = false;

  public getState(): VoiceActivityState {
    return this.state;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  private setState(next: VoiceActivityState): void {
    if (this.state !== next) {
      this.state = next;
      this.options?.onStateChange?.(next);
    }
  }

  public async start(options: ContinuousVoiceOptions): Promise<boolean> {
    if (this.active) {
      this.stop();
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      options.onError?.('Microphone audio capture is not supported in this browser context.');
      return false;
    }

    this.options = options;
    const myGen = ++this.runGeneration;
    this.noiseFloor = 0.005;
    this.speechHoldMs = 0;
    this.silenceAccumMs = 0;
    this.speechActiveMs = 0;
    this.totalSegmentMs = 0;
    this.utteranceFinalParts = [];
    this.lastInterim = '';
    this.preRollChunks = [];
    this.preRollSamples = 0;
    this.utterancePcmChunks = [];
    this.utterancePcmSamples = 0;
    this.usingPcmCapture = false;
    this.captionsDisabled = false;
    this.captionErrorCount = 0;
    this.paused = false;
    this.finalizing = false;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CAPTURE_CONSTRAINTS });
      } catch (constraintErr) {
        const name = constraintErr instanceof Error ? constraintErr.name : '';
        if (name === 'OverconstrainedError' || name === 'TypeError') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
      if (this.runGeneration !== myGen) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
        return false;
      }
      this.stream = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume().catch(() => {});
          if (this.runGeneration !== myGen) {
            return false;
          }
        }
        this.sampleRate = this.audioCtx.sampleRate || 48000;
        this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 1024;

        // Route VAD analyser through a 220Hz–3800Hz speech bandpass filter when supported
        if (typeof this.audioCtx.createBiquadFilter === 'function') {
          this.highpassNode = this.audioCtx.createBiquadFilter();
          this.highpassNode.type = 'highpass';
          this.highpassNode.frequency.value = 220;
          this.lowpassNode = this.audioCtx.createBiquadFilter();
          this.lowpassNode.type = 'lowpass';
          this.lowpassNode.frequency.value = 3800;
          this.sourceNode.connect(this.highpassNode);
          this.highpassNode.connect(this.lowpassNode);
          this.lowpassNode.connect(this.analyser);
        } else {
          this.sourceNode.connect(this.analyser);
        }

        if (typeof this.analyser.getFloatTimeDomainData === 'function') {
          this.floatDataArray = new Float32Array(this.analyser.fftSize);
        }
        this.dataArray = new Uint8Array(this.analyser.fftSize);

        // Pre-roll PCM capture (600ms ring buffer -> 16kHz WAV encoder)
        if (typeof this.audioCtx.createScriptProcessor === 'function' && typeof this.audioCtx.createGain === 'function') {
          const maxPreRollSamples = Math.round(this.sampleRate * 0.6);
          const maxUtteranceSamples = Math.round(this.sampleRate * 45);
          const proc = this.audioCtx.createScriptProcessor(2048, 1, 1);
          const silentGain = this.audioCtx.createGain();
          silentGain.gain.value = 0;

          proc.onaudioprocess = (ev: AudioProcessingEvent) => {
            if (!this.active || this.paused) return;
            const input = ev.inputBuffer.getChannelData(0);
            const copy = new Float32Array(input.length);
            copy.set(input);
            if (this.state === 'speaking') {
              if (this.utterancePcmSamples < maxUtteranceSamples) {
                this.utterancePcmChunks.push(copy);
                this.utterancePcmSamples += copy.length;
              }
            } else if (this.state === 'listening') {
              this.preRollChunks.push(copy);
              this.preRollSamples += copy.length;
              while (this.preRollSamples > maxPreRollSamples && this.preRollChunks.length > 1) {
                const dropped = this.preRollChunks.shift();
                if (dropped) this.preRollSamples -= dropped.length;
              }
            }
          };

          this.sourceNode.connect(proc);
          proc.connect(silentGain);
          silentGain.connect(this.audioCtx.destination);
          this.processorNode = proc;
          this.silentGainNode = silentGain;
          this.usingPcmCapture = true;
        }
      }

      this.active = true;
      this.setState('listening');
      this.startLiveCaptions();

      const pollMs = options.pollIntervalMs ?? 50;
      this.vadTimer = setInterval(() => {
        this.tickVad(pollMs);
      }, pollMs);

      return true;
    } catch (err) {
      this.stop();
      const errName = err instanceof Error ? err.name : undefined;
      options.onError?.(err instanceof Error ? err.message : String(err), errName);
      return false;
    }
  }

  private startLiveCaptions(): void {
    if (this.captionsDisabled || captionsBlockedForSession || !VoiceDictation.isSupported() || !this.options) return;
    if (!this.dictation) {
      this.dictation = new VoiceDictation();
    }
    this.dictation.start({
      lang: this.options.lang,
      interimResults: true,
      onResult: (transcript, isFinal) => {
        if (!this.active || this.paused) return;
        this.captionErrorCount = 0;
        if (isFinal) {
          this.utteranceFinalParts.push(transcript);
          this.lastInterim = '';
          this.options?.onInterimTranscript?.(dedupeTranscriptSegments(this.utteranceFinalParts));
        } else {
          this.lastInterim = transcript;
          const combined = dedupeTranscriptSegments([...this.utteranceFinalParts, transcript]);
          this.options?.onInterimTranscript?.(combined);
        }
      },
      onError: (err, isFatal) => {
        this.captionErrorCount += 1;
        // Disable auto-restart loop if browser blocks SpeechRecognition in extension origin
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          captionsBlockedForSession = true;
          this.captionsDisabled = true;
        } else if (isFatal || this.captionErrorCount >= 3) {
          this.captionsDisabled = true;
        }
      },
      onEnd: (hadFatalError) => {
        if (hadFatalError || this.captionsDisabled) return;
        // Auto-restart WebSpeech captions with backoff if still actively listening
        if (this.active && !this.paused && this.state !== 'processing') {
          const delayMs = Math.min(2500, 350 * Math.pow(2, this.captionErrorCount));
          if (this.captionRestartTimer) clearTimeout(this.captionRestartTimer);
          this.captionRestartTimer = setTimeout(() => {
            this.captionRestartTimer = null;
            if (this.active && !this.paused && !this.captionsDisabled && this.dictation && !this.dictation.isListening()) {
              this.startLiveCaptions();
            }
          }, delayMs);
        }
      },
    });
  }

  private stopLiveCaptions(): void {
    if (this.captionRestartTimer) {
      clearTimeout(this.captionRestartTimer);
      this.captionRestartTimer = null;
    }
    try {
      this.dictation?.stop();
    } catch {
      // ignore
    }
  }

  private tickVad(pollMs: number): void {
    if (!this.active || this.paused || this.finalizing || this.state === 'processing') return;
    if (!this.analyser || !this.options) return;

    let rms = 0;
    if (this.floatDataArray && typeof this.analyser.getFloatTimeDomainData === 'function') {
      this.analyser.getFloatTimeDomainData(this.floatDataArray as Float32Array<ArrayBuffer>);
      rms = computeRmsFromFloatSamples(this.floatDataArray);
    } else if (this.dataArray) {
      this.analyser.getByteTimeDomainData(this.dataArray as Uint8Array<ArrayBuffer>);
      rms = computeRmsFromTimeDomain(this.dataArray);
    }
    this.processRmsSample(rms, pollMs);
  }

  /**
   * Processes one RMS energy frame; public for deterministic unit testing.
   */
  public processRmsSample(rms: number, elapsedMs = 50): void {
    if (!this.active || this.paused || this.finalizing || this.state === 'processing' || !this.options) {
      return;
    }

    this.options.onLevel?.(rms);

    const baseThreshold = this.options.speechThreshold ?? 0.022;
    const startHoldTarget = this.options.speechStartHoldMs ?? 150;
    const silenceEndTarget = this.options.silenceEndMs ?? 1200;
    const maxUtteranceTarget = this.options.maxUtteranceMs ?? 30_000;
    const dynamicThreshold = Math.max(baseThreshold, this.noiseFloor * 2.2);

    if (this.state === 'listening') {
      if (rms >= dynamicThreshold) {
        this.speechHoldMs += elapsedMs;
        if (this.speechHoldMs >= startHoldTarget) {
          this.beginSpeechSegment();
        }
      } else {
        this.speechHoldMs = 0;
        // Slowly adapt ambient noise floor while quiet
        this.noiseFloor = Math.min(0.03, Math.max(0.002, this.noiseFloor * 0.95 + rms * 0.05));
      }
      return;
    }

    if (this.state === 'speaking') {
      this.totalSegmentMs += elapsedMs;
      // Hysteresis: release threshold is slightly lower so trailing words are captured
      const releaseThreshold = dynamicThreshold * 0.8;
      if (rms >= releaseThreshold) {
        this.silenceAccumMs = 0;
        this.speechActiveMs += elapsedMs;
      } else {
        this.silenceAccumMs += elapsedMs;
      }

      if (this.silenceAccumMs >= silenceEndTarget || this.totalSegmentMs >= maxUtteranceTarget) {
        void this.endSpeechSegment();
      }
    }
  }

  private beginSpeechSegment(): void {
    this.speechActiveMs = this.speechHoldMs;
    this.totalSegmentMs = this.speechHoldMs;
    this.speechHoldMs = 0;
    this.silenceAccumMs = 0;
    // Preserve any live caption words already heard right before VAD latched (prevents losing word #1!)
    this.audioChunks = [];
    this.utterancePcmChunks = [...this.preRollChunks];
    this.utterancePcmSamples = this.preRollSamples;
    this.preRollChunks = [];
    this.preRollSamples = 0;
    this.setState('speaking');

    // Fall back to MediaRecorder only when Web Audio PCM capture isn't available
    if (!this.usingPcmCapture && this.stream && typeof MediaRecorder !== 'undefined') {
      try {
        let mimeType = 'audio/webm';
        if (typeof MediaRecorder.isTypeSupported === 'function') {
          if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
            mimeType = 'audio/webm;codecs=opus';
          } else if (MediaRecorder.isTypeSupported('audio/webm')) {
            mimeType = 'audio/webm';
          } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
            mimeType = 'audio/ogg';
          }
        }
        this.mediaRecorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
        this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            this.audioChunks.push(event.data);
          }
        };
        this.mediaRecorder.start(200);
      } catch {
        this.mediaRecorder = null;
      }
    }
  }

  /**
   * Stops the active MediaRecorder segment and returns a complete audio Blob, if any.
   */
  private stopSegmentRecorder(): Promise<Blob | null> {
    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    if (!rec) {
      return Promise.resolve(null);
    }

    return new Promise<Blob | null>((resolve) => {
      let resolved = false;
      const done = (blob: Blob | null) => {
        if (!resolved) {
          resolved = true;
          resolve(blob);
        }
      };

      const safety = setTimeout(() => {
        const mimeType = rec.mimeType || 'audio/webm';
        done(this.audioChunks.length > 0 ? new Blob(this.audioChunks, { type: mimeType }) : null);
      }, 1500);

      rec.onstop = () => {
        clearTimeout(safety);
        const mimeType = rec.mimeType || 'audio/webm';
        const blob = this.audioChunks.length > 0 ? new Blob(this.audioChunks, { type: mimeType }) : null;
        this.audioChunks = [];
        done(blob);
      };

      try {
        if (rec.state !== 'inactive') {
          rec.stop();
        } else {
          clearTimeout(safety);
          done(null);
        }
      } catch {
        clearTimeout(safety);
        done(null);
      }
    });
  }

  /** Force-finish current utterance immediately (e.g. when user wants to submit early). */
  public async flushCurrentUtterance(): Promise<void> {
    if (this.state === 'speaking') {
      await this.endSpeechSegment();
    }
  }

  private buildPcmWavBlob(): Blob | null {
    if (this.utterancePcmChunks.length === 0) return null;
    let totalLen = 0;
    for (const c of this.utterancePcmChunks) totalLen += c.length;
    if (totalLen === 0) return null;

    const merged = new Float32Array(totalLen);
    let pos = 0;
    for (const c of this.utterancePcmChunks) {
      merged.set(c, pos);
      pos += c.length;
    }
    this.utterancePcmChunks = [];
    this.utterancePcmSamples = 0;

    // Trim excessive trailing silence while keeping ~180ms tail padding for Whisper accuracy
    const silenceWindow = Math.max(1, Math.round(this.sampleRate * 0.03));
    const tailPad = Math.round(this.sampleRate * 0.18);
    let endIdx = merged.length;
    for (let i = merged.length - silenceWindow; i >= 0; i -= silenceWindow) {
      let sumSq = 0;
      for (let j = i; j < i + silenceWindow; j++) {
        sumSq += merged[j] * merged[j];
      }
      const winRms = Math.sqrt(sumSq / silenceWindow);
      if (winRms >= Math.max(0.008, this.noiseFloor * 1.6)) {
        endIdx = Math.min(merged.length, i + silenceWindow + tailPad);
        break;
      }
    }

    const trimmed = endIdx < merged.length ? merged.subarray(0, endIdx) : merged;
    return encodeWav16kMono(trimmed, this.sampleRate);
  }

  private async endSpeechSegment(): Promise<void> {
    if (this.finalizing || this.state !== 'speaking') return;
    this.finalizing = true;

    const spokenDuration = this.speechActiveMs;
    const minSpeechMs = this.options?.minSpeechDurationMs ?? 350;
    const fallbackTranscript = dedupeTranscriptSegments([...this.utteranceFinalParts, this.lastInterim]);

    this.utteranceFinalParts = [];
    this.lastInterim = '';
    this.options?.onInterimTranscript?.('');

    const audioBlob = this.usingPcmCapture
      ? this.buildPcmWavBlob()
      : await this.stopSegmentRecorder();

    const hasUsableAudio = !!(audioBlob && audioBlob.size > 400 && spokenDuration >= minSpeechMs);
    const hasUsableText = fallbackTranscript.length > 0;

    if (!hasUsableAudio && !hasUsableText) {
      this.finalizing = false;
      if (this.active && !this.paused) {
        this.setState('listening');
      }
      return;
    }

    this.setState('processing');
    try {
      await this.options?.onUtterance(audioBlob, fallbackTranscript);
    } catch (err) {
      this.options?.onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      this.finalizing = false;
      this.speechHoldMs = 0;
      this.silenceAccumMs = 0;
      if (this.active) {
        this.setState(this.paused ? 'paused_for_task' : 'listening');
      }
    }
  }

  /**
   * Pause listening while an agent task is running (keeps session armed for auto-resume).
   */
  public pause(): void {
    if (!this.active || this.paused) return;
    this.paused = true;
    this.speechHoldMs = 0;
    this.silenceAccumMs = 0;
    this.utteranceFinalParts = [];
    this.lastInterim = '';
    this.options?.onInterimTranscript?.('');
    this.options?.onLevel?.(0);

    // Discard any partial recorder segment in progress
    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    if (rec) {
      try {
        rec.onstop = null;
        if (rec.state !== 'inactive') rec.stop();
      } catch { /* ignore */ }
    }
    this.audioChunks = [];
    this.preRollChunks = [];
    this.preRollSamples = 0;
    this.utterancePcmChunks = [];
    this.utterancePcmSamples = 0;
    this.stopLiveCaptions();

    if (this.audioCtx && this.audioCtx.state === 'running') {
      void this.audioCtx.suspend().catch(() => {});
    }
    this.setState('paused_for_task');
  }

  /**
   * Resume continuous listening after task completion.
   */
  public async resume(): Promise<void> {
    if (!this.active || !this.paused) return;
    this.paused = false;
    this.speechHoldMs = 0;
    this.silenceAccumMs = 0;
    this.utteranceFinalParts = [];
    this.lastInterim = '';

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    this.startLiveCaptions();
    this.setState('listening');
  }

  /**
   * Completely stops continuous voice listening and releases microphone hardware tracks.
   */
  public stop(): void {
    this.runGeneration += 1;
    this.active = false;
    this.paused = false;
    this.finalizing = false;

    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }

    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    if (rec) {
      try {
        rec.onstop = null;
        if (rec.state !== 'inactive') rec.stop();
      } catch { /* ignore */ }
    }
    this.audioChunks = [];
    this.preRollChunks = [];
    this.preRollSamples = 0;
    this.utterancePcmChunks = [];
    this.utterancePcmSamples = 0;
    this.stopLiveCaptions();

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch { /* ignore */ }
      this.processorNode = null;
    }
    if (this.silentGainNode) {
      try { this.silentGainNode.disconnect(); } catch { /* ignore */ }
      this.silentGainNode = null;
    }
    if (this.lowpassNode) {
      try { this.lowpassNode.disconnect(); } catch { /* ignore */ }
      this.lowpassNode = null;
    }
    if (this.highpassNode) {
      try { this.highpassNode.disconnect(); } catch { /* ignore */ }
      this.highpassNode = null;
    }
    this.floatDataArray = null;

    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch { /* ignore */ }
      this.sourceNode = null;
    }
    if (this.analyser) {
      try { this.analyser.disconnect(); } catch { /* ignore */ }
      this.analyser = null;
    }
    this.dataArray = null;

    if (this.audioCtx) {
      if (this.audioCtx.state !== 'closed') {
        void this.audioCtx.close().catch(() => {});
      }
      this.audioCtx = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      this.stream = null;
    }

    this.options?.onLevel?.(0);
    this.options?.onInterimTranscript?.('');
    this.setState('idle');
  }
}
