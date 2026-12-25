/**
 * Local On-Device Neural TTS — mesm-tts (ALL 12 voices: 3 Heart v3-gen + 9 Phonon voices)
 *
 * - Heart v2g+, Heart v3, and Heart v4 are bundled 100% locally in public/paradee/models/
 *   (zero download, offline immediately, Apache-2.0).
 * - The 9 Phonon voices (Wren, Everly, Hadley, Bryony, Maeve, Miles, Trevor, Edwin, Hugh)
 *   use the bundled public/paradee-pv/ WASM engine + shared lossless PLX2 US phonemizer.
 *   Their .pdn weights (~5.6 MB each) download on first use from Hugging Face, are SHA-256
 *   verified, and persist offline in CacheStorage (in-memory only in incognito).
 * - Zero API keys, zero cloud speech servers, zero browser SpeechSynthesis voices.
 */

export const PARADEE_SAMPLE_RATE = 24000;
export const DEFAULT_MESM_VOICE_ID = 'mesm:heart:v2g_v3';
export const LOCAL_HEART_VOICE_ID = DEFAULT_MESM_VOICE_ID;

const HF_VOICE_BASE = 'https://huggingface.co/mesmertech/mesm-tts/resolve/main/web/voices/';
const VOICE_CACHE_NAME = 'nim-mesm-tts-voices-v1';

export type MesmEngineKind = 'v3' | 'pv';

export interface MesmVoiceSpec {
  id: string;
  label: string;
  shortName: string;
  engine: MesmEngineKind;
  /** Model filename for bundled v3 models ('v2g_v3' | 'v3' | 'v4') or voice name for pv voices. */
  modelKey: string;
  accent: 'US' | 'UK';
  gender: 'female' | 'male';
  tag: string;
  bundled: boolean;
  sizeLabel: string;
  sha256?: string;
  join?: { gapScale: number; leadKeepS: number };
}

export const MESM_TTS_VOICES: readonly MesmVoiceSpec[] = [
  // Heart v3 generation — bundled offline inside public/paradee/models/
  {
    id: 'mesm:heart:v2g_v3',
    label: 'Heart v2g+ · US female (Max quality · Offline)',
    shortName: 'Heart v2g+',
    engine: 'v3',
    modelKey: 'v2g_v3',
    accent: 'US',
    gender: 'female',
    tag: 'Max quality',
    bundled: true,
    sizeLabel: '1.9 MB',
  },
  {
    id: 'mesm:heart:v3',
    label: 'Heart v3 · US female (Balanced · Fast · Offline)',
    shortName: 'Heart v3',
    engine: 'v3',
    modelKey: 'v3',
    accent: 'US',
    gender: 'female',
    tag: 'Balanced',
    bundled: true,
    sizeLabel: '0.9 MB',
  },
  {
    id: 'mesm:heart:v4',
    label: 'Heart v4 · US female (Fastest · Tiny · Offline)',
    shortName: 'Heart v4',
    engine: 'v3',
    modelKey: 'v4',
    accent: 'US',
    gender: 'female',
    tag: 'Fastest',
    bundled: true,
    sizeLabel: '0.6 MB',
  },
  // 9 Phonon voices — on-demand download once, SHA-256 verified, cached offline
  {
    id: 'mesm:wren',
    label: 'Wren · US female (Natural · 5.6 MB DL)',
    shortName: 'Wren',
    engine: 'pv',
    modelKey: 'wren',
    accent: 'US',
    gender: 'female',
    tag: 'Natural',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '9a48ecf23b295d7d1c6f5f59d87bcf88fa0b8d43b88d2f04bc77530e4b6b6340',
    join: { gapScale: 0.787, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:everly',
    label: 'Everly · US female (Soft · 5.6 MB DL)',
    shortName: 'Everly',
    engine: 'pv',
    modelKey: 'everly',
    accent: 'US',
    gender: 'female',
    tag: 'Soft',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: 'a3a06359a091039a0e4a18822a93b9da7819b87e8ec8ef7be30cae32ad7b05ec',
    join: { gapScale: 0.741, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:hadley',
    label: 'Hadley · US female (Calm · 5.6 MB DL)',
    shortName: 'Hadley',
    engine: 'pv',
    modelKey: 'hadley',
    accent: 'US',
    gender: 'female',
    tag: 'Calm',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '585aea65fef7f6b7482b738da9810c60424c41d2ded416e558a21911ab01b4d4',
    join: { gapScale: 0.496, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:bryony',
    label: 'Bryony · UK female (Warm · 5.6 MB DL)',
    shortName: 'Bryony',
    engine: 'pv',
    modelKey: 'bryony',
    accent: 'UK',
    gender: 'female',
    tag: 'Warm',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '78e91f5027a260912d360632f7e72f5e1121b69f3a371a3b520a48c893e25c32',
    join: { gapScale: 0.75, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:maeve',
    label: 'Maeve · UK female (Bright · 5.6 MB DL)',
    shortName: 'Maeve',
    engine: 'pv',
    modelKey: 'maeve',
    accent: 'UK',
    gender: 'female',
    tag: 'Bright',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: 'ae22f81f29eef92d9908fff3b57ee1a293fd3a32de558bedc8768905005b4b90',
    join: { gapScale: 0.756, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:miles',
    label: 'Miles · US male (Resonant · 5.6 MB DL)',
    shortName: 'Miles',
    engine: 'pv',
    modelKey: 'miles',
    accent: 'US',
    gender: 'male',
    tag: 'Resonant',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '6a7d64b949e11cc03d6997f723c6cc4c431a9d8e337efc41e0e7c796d89db54e',
    join: { gapScale: 0.597, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:trevor',
    label: 'Trevor · US male (Lively · 5.6 MB DL)',
    shortName: 'Trevor',
    engine: 'pv',
    modelKey: 'trevor',
    accent: 'US',
    gender: 'male',
    tag: 'Lively',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '44423ad1ebf9bbcd50fd10abc5b7718d26edecf2a7875eed0b32dfbbd4129055',
    join: { gapScale: 0.905, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:edwin',
    label: 'Edwin · UK male (Crisp · 6.8 MB DL)',
    shortName: 'Edwin',
    engine: 'pv',
    modelKey: 'edwin',
    accent: 'UK',
    gender: 'male',
    tag: 'Crisp',
    bundled: false,
    sizeLabel: '6.8 MB',
    sha256: '504402db4acb29f69e73247a8782b13d9ef22a881de94f53c2f6802c51f5d38c',
    join: { gapScale: 0.92, leadKeepS: 0.02 },
  },
  {
    id: 'mesm:hugh',
    label: 'Hugh · UK male (Gentle · 5.6 MB DL)',
    shortName: 'Hugh',
    engine: 'pv',
    modelKey: 'hugh',
    accent: 'UK',
    gender: 'male',
    tag: 'Gentle',
    bundled: false,
    sizeLabel: '5.6 MB',
    sha256: '4d6e7ec992c973ef097fbc08b838367160708f6f1a1ce0ddc31eef086f94e328',
    join: { gapScale: 0.898, leadKeepS: 0.02 },
  },
] as const;

export function normalizeMesmVoiceId(voiceId?: string | null): string {
  if (!voiceId || voiceId === 'auto' || voiceId === 'local:heart-v2g+') {
    return DEFAULT_MESM_VOICE_ID;
  }
  if (MESM_TTS_VOICES.some((v) => v.id === voiceId)) {
    return voiceId;
  }
  return DEFAULT_MESM_VOICE_ID;
}

export function getMesmVoiceSpec(voiceId?: string | null): MesmVoiceSpec {
  const normalized = normalizeMesmVoiceId(voiceId);
  return MESM_TTS_VOICES.find((v) => v.id === normalized) ?? MESM_TTS_VOICES[0];
}

export interface ParadeeSpeakOptions {
  voiceId?: string;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
  onStatus?: (message: string) => void;
}

interface SharedFrontend {
  splitSentences: (text: string) => string[];
  g2p: (text: string) => Promise<string>;
  tokenize: (phonemes: string) => Int32Array;
}

interface PdnEngineInstance {
  stream: (ids: Int32Array, speed?: number, first?: number, chunk?: number) => Generator<Float32Array>;
  synth: (ids: Int32Array, speed?: number) => Float32Array;
  memoryBytes: () => number;
}

interface LoadedVoice {
  spec: MesmVoiceSpec;
  engine: PdnEngineInstance;
  join?: { gapScale: number; leadKeepS: number };
}

function getExtUrl(path: string): string | null {
  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function') {
    return chrome.runtime.getURL(path);
  }
  return null;
}

function isIncognitoContext(): boolean {
  try {
    return typeof chrome !== 'undefined' && chrome.extension?.inIncognitoContext === true;
  } catch {
    return false;
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function splitPhonemes(ps: string, max = 500): string[] {
  const out: string[] = [];
  let s = ps;
  while ([...s].length > max) {
    const head = [...s].slice(0, max).join('');
    let k = Math.max(...[', ', '; ', ': ', '— ', '… '].map((p) => head.lastIndexOf(p)));
    k = k > max / 3 ? k + 1 : head.lastIndexOf(' ');
    if (k <= 0) k = head.length;
    out.push(s.slice(0, k).trim());
    s = s.slice(k).trim();
  }
  if (s) out.push(s);
  return out;
}

export class ParadeeTTS {
  private static frontendPromise: Promise<SharedFrontend> | null = null;
  private static loadedVoices = new Map<string, LoadedVoice>();
  private static loadingPromises = new Map<string, Promise<LoadedVoice>>();
  private static memoryWeights = new Map<string, Uint8Array>();
  private static audioCtx: AudioContext | null = null;
  private static activeSources = new Set<AudioBufferSourceNode>();
  private static sessionId = 0;
  private static speaking = false;
  private static endTimer: ReturnType<typeof setTimeout> | null = null;

  public static isSupported(): boolean {
    if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return false;
    if (!getExtUrl('paradee/')) return false;
    return (
      typeof window.AudioContext === 'function' ||
      typeof (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext === 'function'
    );
  }

  public static isSpeaking(): boolean {
    return this.speaking;
  }

  private static async loadSharedFrontend(): Promise<SharedFrontend> {
    if (this.frontendPromise) return this.frontendPromise;

    const base = getExtUrl('paradee/');
    if (!base) {
      throw new Error('mesm-tts assets are unavailable outside the extension context.');
    }

    this.frontendPromise = (async () => {
      const [paradeeMod, plxMod, tokMod, misakiMod, espeakMod, lexRes, g2pRes, tokRes] = await Promise.all([
        import(/* @vite-ignore */ `${base}paradee.mjs`),
        import(/* @vite-ignore */ `${base}frontend/plx2.mjs`),
        import(/* @vite-ignore */ `${base}frontend/tokenizer.mjs`),
        import(/* @vite-ignore */ `${base}frontend/misaki_lite.mjs`),
        import(/* @vite-ignore */ `${base}frontend/espeak_chain.mjs`),
        fetch(`${base}frontend/us.plx2`),
        fetch(`${base}frontend/plx2_nn.wasm`).catch(() => null),
        fetch(`${base}frontend/tokenizer.json`),
      ]);

      if (!lexRes.ok) throw new Error(`us.plx2: HTTP ${lexRes.status}`);
      if (!tokRes.ok) throw new Error(`tokenizer.json: HTTP ${tokRes.status}`);

      espeakMod.setEspeak(async () => ({ phonemize: async (t: string) => t }));
      tokMod.loadTokenizer(await tokRes.json());
      const lexBytes = new Uint8Array(await lexRes.arrayBuffer());
      const g2pWasm = g2pRes && g2pRes.ok ? new Uint8Array(await g2pRes.arrayBuffer()) : null;
      const lex = plxMod.parsePlx2(lexBytes, { wasmBytes: g2pWasm });
      misakiMod.useFullLexicon(lex, { get: () => undefined, has: () => false, raw: () => undefined });

      return {
        splitSentences: paradeeMod.splitSentences,
        g2p: misakiMod.g2p,
        tokenize: tokMod.tokenize,
      };
    })().catch((err) => {
      this.frontendPromise = null;
      throw err;
    });

    return this.frontendPromise;
  }

  private static async fetchPhononWeights(
    spec: MesmVoiceSpec,
    onStatus?: (message: string) => void,
  ): Promise<Uint8Array> {
    const cachedMem = this.memoryWeights.get(spec.id);
    if (cachedMem) return cachedMem;

    const url = `${HF_VOICE_BASE}${spec.modelKey}.pdn`;
    const incognito = isIncognitoContext();

    if (!incognito && typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(VOICE_CACHE_NAME);
        const hit = await cache.match(url);
        if (hit) {
          const bytes = new Uint8Array(await hit.arrayBuffer());
          this.memoryWeights.set(spec.id, bytes);
          return bytes;
        }
      } catch {
        // Proceed to network fetch
      }
    }

    onStatus?.(`Downloading ${spec.shortName} voice (${spec.sizeLabel}, one-time)...`);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to download ${spec.shortName} voice (HTTP ${res.status}).`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());

    if (spec.sha256 && typeof crypto?.subtle?.digest === 'function') {
      const actual = await sha256Hex(bytes);
      if (actual !== spec.sha256.toLowerCase()) {
        throw new Error(`${spec.shortName} voice checksum mismatch — download rejected.`);
      }
    }

    this.memoryWeights.set(spec.id, bytes);
    if (!incognito && typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(VOICE_CACHE_NAME);
        await cache.put(url, new Response(bytes as BodyInit, { headers: { 'Content-Type': 'application/octet-stream' } }));
      } catch {
        // Non-fatal: still usable in memory for this session
      }
    }
    return bytes;
  }

  private static async loadVoice(
    spec: MesmVoiceSpec,
    onStatus?: (message: string) => void,
  ): Promise<LoadedVoice> {
    const cached = this.loadedVoices.get(spec.id);
    if (cached) return cached;
    const inflight = this.loadingPromises.get(spec.id);
    if (inflight) return inflight;

    const task = (async () => {
      if (spec.engine === 'v3') {
        const base = getExtUrl('paradee/');
        if (!base) throw new Error('paradee assets unavailable');
        const engineMod = await import(/* @vite-ignore */ `${base}engine/pdn.mjs`);
        const relaxed = engineMod.relaxedSimdSupported();
        const wasmUrl = `${base}engine/${relaxed ? 'pdn_r' : 'pdn'}.wasm`;
        const modelUrl = `${base}models/${spec.modelKey}.pdn`;
        const engine: PdnEngineInstance = await engineMod.createEngine(modelUrl, {
          int8: 2,
          relaxed,
          warmup: true,
          wasm: wasmUrl,
        });
        const loaded: LoadedVoice = { spec, engine };
        this.loadedVoices.set(spec.id, loaded);
        return loaded;
      }

      const pvBase = getExtUrl('paradee-pv/');
      if (!pvBase) throw new Error('paradee-pv assets unavailable');
      const [engineMod, weights] = await Promise.all([
        import(/* @vite-ignore */ `${pvBase}engine/pdn.mjs`),
        this.fetchPhononWeights(spec, onStatus),
      ]);
      const relaxed = engineMod.relaxedSimdSupported();
      const wasmUrl = `${pvBase}engine/${relaxed ? 'pdn_r' : 'pdn'}.wasm`;
      const engine: PdnEngineInstance = await engineMod.createEngine(weights, {
        int8: false,
        relaxed,
        warmup: true,
        wasm: wasmUrl,
      });
      const loaded: LoadedVoice = { spec, engine, join: spec.join };
      this.loadedVoices.set(spec.id, loaded);
      return loaded;
    })().finally(() => {
      this.loadingPromises.delete(spec.id);
    });

    this.loadingPromises.set(spec.id, task);
    return task;
  }

  public static preload(voiceId?: string): void {
    if (!this.isSupported()) return;
    const spec = getMesmVoiceSpec(voiceId);
    if (!spec.bundled) return;
    void Promise.all([this.loadSharedFrontend(), this.loadVoice(spec)]).catch(() => {
      // Non-fatal preload
    });
  }

  private static getAudioContext(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API is unavailable.');
      this.audioCtx = new AudioCtx();
    }
    return this.audioCtx;
  }

  public static stop(): void {
    this.sessionId += 1;
    this.speaking = false;
    if (this.endTimer) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
  }

  /** Streams 24 kHz mono audio directly from the selected mesm-tts voice. */
  public static async speak(
    text: string,
    options?: ParadeeSpeakOptions,
  ): Promise<boolean> {
    if (!this.isSupported()) {
      options?.onError?.('WebAssembly or Web Audio is unavailable in this browser.');
      return false;
    }
    const cleaned = text.trim();
    if (!cleaned) return false;

    const spec = getMesmVoiceSpec(options?.voiceId);
    this.stop();
    const mySession = this.sessionId;
    this.speaking = true;

    try {
      const [frontend, loaded] = await Promise.all([
        this.loadSharedFrontend(),
        this.loadVoice(spec, options?.onStatus),
      ]);
      if (this.sessionId !== mySession) return false;

      const ctx = this.getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (this.sessionId !== mySession) return false;

      const speed = Math.max(0.8, Math.min(1.5, options?.rate ?? 1.0));
      let nextPlayTime = ctx.currentTime + 0.02;
      let started = false;
      let lastEndTime = nextPlayTime;

      const sentences = frontend.splitSentences(cleaned);
      for (let si = 0; si < sentences.length; si++) {
        if (this.sessionId !== mySession) return false;
        const ps = await frontend.g2p(sentences[si]);
        const pieces = splitPhonemes(ps);
        for (const piece of pieces) {
          const ids = frontend.tokenize(piece);
          for (const chunk of loaded.engine.stream(ids, speed, 16, 40)) {
            if (this.sessionId !== mySession) return false;
            if (!chunk || chunk.length === 0) continue;

            const buffer = ctx.createBuffer(1, chunk.length, PARADEE_SAMPLE_RATE);
            buffer.getChannelData(0).set(chunk);

            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.connect(ctx.destination);

            const startAt = Math.max(ctx.currentTime + 0.01, nextPlayTime);
            nextPlayTime = startAt + buffer.duration;
            lastEndTime = nextPlayTime;

            this.activeSources.add(src);
            src.onended = () => {
              this.activeSources.delete(src);
              try { src.disconnect(); } catch { /* ignore */ }
            };

            if (!started) {
              started = true;
              options?.onStart?.();
            }
            src.start(startAt);
          }
        }
        // Subtle natural pause between sentences for Phonon voices
        if (si < sentences.length - 1 && loaded.join) {
          nextPlayTime += Math.max(0.08, 0.16 * loaded.join.gapScale);
        }
      }

      if (!started) {
        if (this.sessionId === mySession) this.speaking = false;
        return false;
      }

      const remainingMs = Math.max(20, Math.ceil((lastEndTime - ctx.currentTime) * 1000) + 40);
      this.endTimer = setTimeout(() => {
        if (this.sessionId !== mySession) return;
        this.endTimer = null;
        this.speaking = false;
        this.activeSources.clear();
        options?.onEnd?.();
      }, remainingMs);

      return true;
    } catch (err) {
      if (this.sessionId !== mySession) return false;
      this.speaking = false;
      const msg = err instanceof Error ? err.message : String(err);
      options?.onError?.(msg);
      return false;
    }
  }
}
