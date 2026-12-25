import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  AudioBriefing,
  ParadeeTTS,
  MESM_TTS_VOICES,
  DEFAULT_MESM_VOICE_ID,
  normalizeMesmVoiceId,
  AI_TTS_PRESETS,
  VoiceDictation,
  VoiceRecorder,
  ContinuousVoiceListener,
  queryMicrophonePermission,
  resetCaptionsBlockedState,
  scoreVoiceQuality,
  splitSpeechClauses,
  computeRmsFromTimeDomain,
  computeRmsFromFloatSamples,
  cleanWhisperTranscript,
  dedupeTranscriptSegments,
  downsampleFloat32,
  normalizePcm,
  encodeWav16kMono,
  transcribeAudio,
} from './speech';

describe('Voice & Audio Synthesis Kernel', () => {
  describe('AudioBriefing.cleanForSpeech', () => {
    it('removes code blocks and inserts snippet disclaimer', () => {
      const raw = 'Here is the fix:\n```typescript\nconst a = 10;\n```\nIt works!';
      const cleaned = AudioBriefing.cleanForSpeech(raw);
      expect(cleaned).toContain('Here is the fix:');
      expect(cleaned).toContain('Code snippet omitted.');
      expect(cleaned).toContain('It works!');
      expect(cleaned).not.toContain('const a = 10');
    });

    it('strips markdown headers, bold, italics, and inline code', () => {
      const raw = '### Executive Summary\nThis is **crucial** and *urgent* with `config.json`.';
      const cleaned = AudioBriefing.cleanForSpeech(raw);
      expect(cleaned).toBe('Executive Summary This is crucial and urgent with config.json.');
    });

    it('strips markdown links keeping link text, and removes image embeds', () => {
      const raw = 'Visit [NVIDIA Developer](https://developer.nvidia.com) for details. ![Logo](https://img.png)';
      const cleaned = AudioBriefing.cleanForSpeech(raw);
      expect(cleaned).toBe('Visit NVIDIA Developer for details.');
    });

    it('cleans markdown tables into comma-separated phrases', () => {
      const raw = '| Metric | Value |\n|---|---|\n| Accuracy | 98% |';
      const cleaned = AudioBriefing.cleanForSpeech(raw);
      expect(cleaned).toContain('Metric , Value');
      expect(cleaned).toContain('Accuracy , 98%');
    });

    it('removes bullet point symbols and HTML tags', () => {
      const raw = '- First point <span class="badge">new</span>\n* Second point';
      const cleaned = AudioBriefing.cleanForSpeech(raw);
      expect(cleaned).toBe('First point new Second point');
    });
  });

  describe('AudioBriefing Web Speech synthesis API integration', () => {
    const originalSpeechSynthesis = window.speechSynthesis;

    afterEach(() => {
      window.speechSynthesis = originalSpeechSynthesis;
      vi.restoreAllMocks();
    });

    it('detects lack of speech synthesis if missing from window', () => {
      // @ts-expect-error test mock
      delete window.speechSynthesis;
      expect(AudioBriefing.isSupported()).toBe(false);
      expect(AudioBriefing.isSpeaking()).toBe(false);
    });

    it('calls speak on window.speechSynthesis when supported', () => {
      const mockSpeak = vi.fn();
      const mockCancel = vi.fn();
      const mockGetVoices = vi.fn().mockReturnValue([
        { name: 'Google US English Natural', lang: 'en-US' },
      ]);

      window.speechSynthesis = {
        speak: mockSpeak,
        cancel: mockCancel,
        getVoices: mockGetVoices,
        speaking: false,
      } as any;

      // Mock SpeechSynthesisUtterance if not defined in jsdom
      if (typeof window.SpeechSynthesisUtterance === 'undefined') {
        (window as any).SpeechSynthesisUtterance = function (text: string) {
          return { text, lang: 'en-US', rate: 1, pitch: 1 };
        };
      }

      expect(AudioBriefing.isSupported()).toBe(true);
      const started = AudioBriefing.speak('# Hello World\nThis is an executive test.');
      expect(started).toBe(true);
      expect(mockCancel).toHaveBeenCalled();
      expect(mockSpeak).toHaveBeenCalled();
    });

    it('ranks natural/neural voices above robotic OS defaults', () => {
      const david = { name: 'Microsoft David - English (United States)', lang: 'en-US' };
      const aria = { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' };
      const googleUk = { name: 'Google UK English Female', lang: 'en-GB' };
      const espeak = { name: 'eSpeak English', lang: 'en-US' };

      expect(scoreVoiceQuality(aria, 'en-US')).toBeGreaterThan(scoreVoiceQuality(googleUk, 'en-US'));
      expect(scoreVoiceQuality(googleUk, 'en-US')).toBeGreaterThan(scoreVoiceQuality(david, 'en-US'));
      expect(scoreVoiceQuality(david, 'en-US')).toBeGreaterThan(scoreVoiceQuality(espeak, 'en-US'));

      const picked = AudioBriefing.pickBestVoice([david, espeak, googleUk, aria] as SpeechSynthesisVoice[], 'en-US');
      expect(picked?.name).toBe(aria.name);

      // Even for en-IN where no neural en-IN voice exists, a neural English voice beats robotic Microsoft Heera
      const heera = { name: 'Microsoft Heera - English (India)', lang: 'en-IN' };
      expect(scoreVoiceQuality(aria, 'en-IN')).toBeGreaterThan(scoreVoiceQuality(heera, 'en-IN'));
      expect(AudioBriefing.pickBestVoice([heera, aria] as SpeechSynthesisVoice[], 'en-IN')?.name).toBe(aria.name);
    });

    it('splits text into clauses with natural prosody pauses', () => {
      const clauses = splitSpeechClauses('Done! I closed two tabs. What should I do next?');
      expect(clauses.length).toBe(3);
      expect(clauses[0]).toEqual({ text: 'Done!', pauseAfterMs: 320 });
      expect(clauses[1]).toEqual({ text: 'I closed two tabs.', pauseAfterMs: 260 });
      expect(clauses[2]).toEqual({ text: 'What should I do next?', pauseAfterMs: 0 });
    });
  });

  describe('VoiceDictation', () => {
    it('detects whether SpeechRecognition is available', () => {
      const origSR = (window as any).SpeechRecognition;
      const origWSR = (window as any).webkitSpeechRecognition;

      delete (window as any).SpeechRecognition;
      delete (window as any).webkitSpeechRecognition;
      expect(VoiceDictation.isSupported()).toBe(false);

      (window as any).webkitSpeechRecognition = vi.fn();
      expect(VoiceDictation.isSupported()).toBe(true);

      (window as any).SpeechRecognition = origSR;
      (window as any).webkitSpeechRecognition = origWSR;
    });

    it('gracefully reports error when start is called without browser support', () => {
      const origSR = (window as any).SpeechRecognition;
      const origWSR = (window as any).webkitSpeechRecognition;
      delete (window as any).SpeechRecognition;
      delete (window as any).webkitSpeechRecognition;

      const dictation = new VoiceDictation();
      const onError = vi.fn();
      const started = dictation.start({
        onResult: vi.fn(),
        onError,
      });

      expect(started).toBe(false);
      expect(onError).toHaveBeenCalledWith(expect.stringContaining('not supported'));
      expect(dictation.isListening()).toBe(false);

      (window as any).SpeechRecognition = origSR;
      (window as any).webkitSpeechRecognition = origWSR;
    });

    it('handles primeMicrophone correctly across success and failure', async () => {
      const origMediaDevices = navigator.mediaDevices;

      // When mediaDevices is missing
      // @ts-expect-error test mock
      delete navigator.mediaDevices;
      const deniedWithoutApi = await VoiceDictation.primeMicrophone();
      expect(deniedWithoutApi).toBe(false);

      // When getUserMedia resolves
      const mockStop = vi.fn();
      const mockGetUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: mockStop }],
      });
      // @ts-expect-error test mock
      navigator.mediaDevices = { getUserMedia: mockGetUserMedia };

      const granted = await VoiceDictation.primeMicrophone();
      expect(granted).toBe(true);
      expect(mockGetUserMedia).toHaveBeenCalledWith({ audio: true });
      expect(mockStop).toHaveBeenCalled();

      // When getUserMedia rejects (permission denied / not-allowed)
      mockGetUserMedia.mockRejectedValue(new Error('Permission denied'));
      const denied = await VoiceDictation.primeMicrophone();
      expect(denied).toBe(false);

      // Restore
      // @ts-expect-error test mock
      navigator.mediaDevices = origMediaDevices;
    });

    it('initializes SpeechRecognition with continuous: true and processes speech results', () => {
      let instanceCreated: any = null;
      class MockSpeechRecognition {
        continuous = false;
        interimResults = false;
        lang = '';
        onstart: any = null;
        onresult: any = null;
        onerror: any = null;
        onend: any = null;
        start = vi.fn().mockImplementation(() => {
          this.onstart?.();
        });
        stop = vi.fn().mockImplementation(() => {
          this.onend?.();
        });
        constructor() {
          // eslint-disable-next-line @typescript-eslint/no-this-alias
          instanceCreated = this;
        }
      }

      (window as any).SpeechRecognition = MockSpeechRecognition;
      const dictation = new VoiceDictation();
      const onResult = vi.fn();
      const onError = vi.fn();

      const started = dictation.start({ onResult, onError });
      expect(started).toBe(true);
      expect(dictation.isListening()).toBe(true);
      expect(instanceCreated.continuous).toBe(true);

      // Simulate interim and final results
      const mockResultItem: any = [{ transcript: 'open github' }];
      mockResultItem.isFinal = true;
      const mockEvent = {
        resultIndex: 0,
        results: [mockResultItem],
      };

      instanceCreated.onresult(mockEvent);
      expect(onResult).toHaveBeenCalledWith('open github', true);

      // Ignore harmless 'no-speech' in continuous mode
      instanceCreated.onerror({ error: 'no-speech' });
      expect(dictation.isListening()).toBe(true);
      expect(onError).not.toHaveBeenCalled();

      // Stop dictation
      dictation.stop();
      expect(dictation.isListening()).toBe(false);
    });
  });

  describe('VoiceRecorder & AI Whisper Audio Transcriber', () => {
    it('records audio chunks and produces a blob upon stop', async () => {
      const mockStopTrack = vi.fn();

      class MockMediaRecorder {
        mimeType = 'audio/webm';
        ondataavailable: any = null;
        onstop: any = null;
        start = vi.fn().mockImplementation(() => {
          setTimeout(() => {
            this.ondataavailable?.({ data: new Blob(['fake audio'], { type: 'audio/webm' }) });
          }, 0);
        });
        stop = vi.fn().mockImplementation(() => {
          this.onstop?.();
        });
        static isTypeSupported = vi.fn().mockReturnValue(true);
      }

      (window as any).MediaRecorder = MockMediaRecorder;

      const mockGetUserMedia = vi.fn().mockResolvedValue({
        getTracks: () => [{ stop: mockStopTrack }],
      });
      // @ts-expect-error test mock
      navigator.mediaDevices = { getUserMedia: mockGetUserMedia };

      const recorder = new VoiceRecorder();
      const started = await recorder.start();
      expect(started).toBe(true);
      expect(recorder.isRecording()).toBe(true);

      // Small yield to let ondataavailable fire
      await new Promise((r) => setTimeout(r, 10));

      const blob = await recorder.stop();
      expect(blob).toBeInstanceOf(Blob);
      expect(recorder.isRecording()).toBe(false);
      expect(mockStopTrack).toHaveBeenCalled();
    });

    it('transcribes audio via Groq Whisper API endpoint', async () => {
      const fakeBlob = new Blob(['sample audio data'], { type: 'audio/webm' });
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: 'navigate to github' }),
      });
      global.fetch = mockFetch;

      const text = await transcribeAudio(fakeBlob, 'groq', 'gsk_test123');
      expect(text).toBe('navigate to github');
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.groq.com/openai/v1/audio/transcriptions',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer gsk_test123' },
        }),
      );
    });

    it('transcribes audio via OpenAI Whisper API endpoint', async () => {
      const fakeBlob = new Blob(['sample audio data'], { type: 'audio/webm' });
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: 'scroll down the page' }),
      });
      global.fetch = mockFetch;

      const text = await transcribeAudio(fakeBlob, 'openai', 'sk-test123');
      expect(text).toBe('scroll down the page');
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/audio/transcriptions',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer sk-test123' },
        }),
      );
    });
  });

  describe('ContinuousVoiceListener (VAD Auto-Detect & Task Pause/Resume)', () => {
    it('computes accurate RMS levels from PCM time-domain frames', () => {
      const silence = new Uint8Array(64).fill(128);
      expect(computeRmsFromTimeDomain(silence)).toBe(0);

      const tone = new Uint8Array(64).map((_, i) => (i % 2 === 0 ? 192 : 64));
      expect(computeRmsFromTimeDomain(tone)).toBeCloseTo(0.5, 2);
    });

    it('auto-detects voice start, auto-detects speech end, resumes listening, and pauses/resumes around tasks', async () => {
      const mockStopTrack = vi.fn();
      const mockCloseCtx = vi.fn().mockResolvedValue(undefined);
      const mockSuspendCtx = vi.fn().mockResolvedValue(undefined);
      const mockResumeCtx = vi.fn().mockResolvedValue(undefined);

      class MockMediaRecorder {
        mimeType = 'audio/webm';
        state: 'inactive' | 'recording' = 'inactive';
        ondataavailable: any = null;
        onstop: any = null;
        start = vi.fn().mockImplementation(() => {
          this.state = 'recording';
          this.ondataavailable?.({ data: new Blob(['a'.repeat(600)], { type: 'audio/webm' }) });
        });
        stop = vi.fn().mockImplementation(() => {
          this.state = 'inactive';
          this.onstop?.();
        });
        static isTypeSupported = vi.fn().mockReturnValue(true);
      }

      class MockAudioContext {
        state = 'running';
        createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
        createAnalyser = () => ({
          fftSize: 1024,
          getByteTimeDomainData: (arr: Uint8Array) => arr.fill(128),
          disconnect: vi.fn(),
        });
        suspend = mockSuspendCtx;
        resume = mockResumeCtx;
        close = mockCloseCtx;
      }

      (window as any).MediaRecorder = MockMediaRecorder;
      (window as any).AudioContext = MockAudioContext;

      const origMediaDevices = navigator.mediaDevices;
      // @ts-expect-error test mock
      navigator.mediaDevices = {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: mockStopTrack }],
        }),
      };

      const states: string[] = [];
      const onUtterance = vi.fn().mockResolvedValue(undefined);
      const listener = new ContinuousVoiceListener();

      const started = await listener.start({
        speechThreshold: 0.05,
        speechStartHoldMs: 100,
        silenceEndMs: 200,
        minSpeechDurationMs: 0,
        pollIntervalMs: 5000, // drive VAD deterministically via processRmsSample
        onStateChange: (s) => states.push(s),
        onUtterance,
      });

      expect(started).toBe(true);
      expect(listener.getState()).toBe('listening');

      // 1. Sub-threshold ambient noise does NOT trigger speaking
      listener.processRmsSample(0.01, 50);
      listener.processRmsSample(0.015, 50);
      expect(listener.getState()).toBe('listening');

      // 2. Sustained voice above threshold triggers speaking
      listener.processRmsSample(0.12, 50);
      listener.processRmsSample(0.12, 50);
      expect(listener.getState()).toBe('speaking');

      // 3. Brief dip doesn't prematurely end speech, sustained silence triggers end-of-speech
      listener.processRmsSample(0.01, 100);
      expect(listener.getState()).toBe('speaking');
      listener.processRmsSample(0.01, 100);

      // Wait for async endSpeechSegment -> onUtterance completion
      await new Promise((r) => setTimeout(r, 20));
      expect(onUtterance).toHaveBeenCalledTimes(1);
      expect(onUtterance.mock.calls[0][0]).toBeInstanceOf(Blob);

      // 4. Automatically returns to continuous listening after utterance
      expect(listener.getState()).toBe('listening');

      // 5. Task starts -> pauses listening and ignores audio
      listener.pause();
      expect(listener.getState()).toBe('paused_for_task');
      expect(listener.isPaused()).toBe(true);
      expect(mockSuspendCtx).toHaveBeenCalled();

      listener.processRmsSample(0.25, 200);
      expect(listener.getState()).toBe('paused_for_task');

      // 6. Task completes -> resumes continuous listening
      await listener.resume();
      expect(listener.isPaused()).toBe(false);
      expect(listener.getState()).toBe('listening');

      // 7. Stop releases mic tracks
      listener.stop();
      expect(listener.getState()).toBe('idle');
      expect(mockStopTrack).toHaveBeenCalled();
      expect(mockCloseCtx).toHaveBeenCalled();

      // Restore
      // @ts-expect-error test mock
      navigator.mediaDevices = origMediaDevices;
    });
  });

  describe('Upgraded PCM/WAV, Hallucination Filter & Dedupe Helpers', () => {
    it('strips common Whisper silence hallucinations and bracketed tags', () => {
      expect(cleanWhisperTranscript('Thank you.')).toBe('');
      expect(cleanWhisperTranscript('Thanks for watching!')).toBe('');
      expect(cleanWhisperTranscript('[BLANK_AUDIO]')).toBe('');
      expect(cleanWhisperTranscript('Open GitHub [Music] please')).toBe('Open GitHub please');
    });

    it('deduplicates overlapping transcript chunks from SpeechRecognition restarts', () => {
      expect(dedupeTranscriptSegments(['open github', 'open github repo', 'open github repo'])).toBe('open github repo');
      expect(dedupeTranscriptSegments(['search flights', 'to Tokyo'])).toBe('search flights to Tokyo');
    });

    it('computes Float32 RMS, downsamples to 16kHz, normalizes quiet mics, and encodes valid WAV', async () => {
      const floatTone = new Float32Array([0.5, -0.5, 0.5, -0.5]);
      expect(computeRmsFromFloatSamples(floatTone)).toBeCloseTo(0.5, 3);

      const quiet = new Float32Array(4800).fill(0.05);
      const norm = normalizePcm(quiet, 0.85, 8);
      expect(norm[0]).toBeCloseTo(0.4, 2); // capped at 8x

      const ds = downsampleFloat32(quiet, 48000, 16000);
      expect(ds.length).toBe(1600);

      const wav = encodeWav16kMono(quiet, 48000);
      expect(wav.type).toBe('audio/wav');
      const header = new Uint8Array(await wav.slice(0, 12).arrayBuffer());
      const ascii = String.fromCharCode(...header);
      expect(ascii.startsWith('RIFF')).toBe(true);
      expect(ascii.endsWith('WAVE')).toBe(true);
    });

    it('sends language & prompt hint and surfaces concrete HTTP error when Whisper fails', async () => {
      const wavBlob = new Blob([new Uint8Array(64)], { type: 'audio/wav' });
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: 'open Sentinel watch' }),
      });
      global.fetch = mockFetch;

      const text = await transcribeAudio(wavBlob, 'groq', 'gsk_key', undefined, { language: 'en-IN' });
      expect(text).toBe('open Sentinel watch');
      const sentBody = mockFetch.mock.calls[0][1].body as FormData;
      expect(sentBody.get('language')).toBe('en');
      expect(String(sentBody.get('prompt'))).toContain('Sentinel');

      // Surface HTTP status instead of swallowing silently
      vi.stubGlobal('chrome', undefined);
      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 401 });
      await expect(transcribeAudio(wavBlob, 'groq', 'bad_key')).rejects.toThrow('Groq HTTP 401');
    });
  });

  describe('mesm-tts Exclusive Voices (Heart v3-gen + 9 Phonon Voices)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('exposes only mesm-tts presets (3 bundled Heart + 9 Phonon = 12 total)', () => {
      expect(MESM_TTS_VOICES).toHaveLength(12);
      expect(MESM_TTS_VOICES.filter((v) => v.bundled).map((v) => v.modelKey)).toEqual(['v2g_v3', 'v3', 'v4']);
      expect(MESM_TTS_VOICES.filter((v) => !v.bundled)).toHaveLength(9);
      expect(AI_TTS_PRESETS).toHaveLength(12);
      expect(AI_TTS_PRESETS.every((p) => p.provider === 'paradee')).toBe(true);
      expect(AI_TTS_PRESETS[0].id).toBe(DEFAULT_MESM_VOICE_ID);
    });

    it('normalizes legacy Groq, OpenAI, browser, and auto voice IDs to Heart v2g+', () => {
      expect(normalizeMesmVoiceId('auto')).toBe(DEFAULT_MESM_VOICE_ID);
      expect(normalizeMesmVoiceId('groq:autumn')).toBe(DEFAULT_MESM_VOICE_ID);
      expect(normalizeMesmVoiceId('openai:nova')).toBe(DEFAULT_MESM_VOICE_ID);
      expect(normalizeMesmVoiceId('Microsoft David - English (United States)')).toBe(DEFAULT_MESM_VOICE_ID);
      expect(normalizeMesmVoiceId('mesm:heart:v4')).toBe('mesm:heart:v4');
      expect(normalizeMesmVoiceId('mesm:hadley')).toBe('mesm:hadley');
    });

    it('routes speakSmart exclusively through ParadeeTTS and stops it on AudioBriefing.stop()', async () => {
      const speakSpy = vi.spyOn(ParadeeTTS, 'speak').mockResolvedValue(true);
      const stopSpy = vi.spyOn(ParadeeTTS, 'stop').mockImplementation(() => {});

      const engine = await AudioBriefing.speakSmart('Hello from mesm-tts.', {
        voiceName: 'mesm:miles',
      });
      expect(engine).toBe('paradee');
      expect(speakSpy).toHaveBeenCalledWith(
        'Hello from mesm-tts.',
        expect.objectContaining({ voiceId: 'mesm:miles' }),
      );

      AudioBriefing.stop();
      expect(stopSpy).toHaveBeenCalled();
    });

    it('returns none without falling back to cloud or browser voices if ParadeeTTS fails', async () => {
      vi.spyOn(ParadeeTTS, 'speak').mockResolvedValue(false);
      const cloudSpy = vi.spyOn(AudioBriefing, 'synthesizeNeuralAudio');
      const browserSpy = vi.spyOn(AudioBriefing, 'speak');

      const engine = await AudioBriefing.speakSmart('No fallback test.', {
        voiceName: 'groq:autumn',
      });
      expect(engine).toBe('none');
      expect(cloudSpy).not.toHaveBeenCalled();
      expect(browserSpy).not.toHaveBeenCalled();
    });
  });

  describe('Microphone permission handling', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      resetCaptionsBlockedState();
    });

    it('queryMicrophonePermission handles granted, denied, prompt, missing, and error safely', async () => {
      const origPerms = navigator.permissions;
      try {
        // @ts-expect-error test mock
        delete navigator.permissions;
        expect(await queryMicrophonePermission()).toBe('unknown');

        for (const state of ['granted', 'denied', 'prompt'] as const) {
          // @ts-expect-error test mock
          navigator.permissions = { query: vi.fn().mockResolvedValue({ state }) };
          expect(await queryMicrophonePermission()).toBe(state);
        }

        // @ts-expect-error test mock
        navigator.permissions = { query: vi.fn().mockRejectedValue(new Error('unsupported')) };
        expect(await queryMicrophonePermission()).toBe('unknown');
      } finally {
        // @ts-expect-error test mock
        navigator.permissions = origPerms;
      }
    });

    it('ContinuousVoiceListener retries with { audio: true } on OverconstrainedError and reports errorName', async () => {
      const origMediaDevices = navigator.mediaDevices;
      const origAudioCtx = (window as any).AudioContext;
      const origSR = (window as any).SpeechRecognition;
      const origWSR = (window as any).webkitSpeechRecognition;

      try {
        delete (window as any).SpeechRecognition;
        delete (window as any).webkitSpeechRecognition;
        delete (window as any).AudioContext;

        const mockStop = vi.fn();
        const overconstrained = new Error('Constraint not satisfied');
        overconstrained.name = 'OverconstrainedError';

        const mockGetUserMedia = vi.fn()
          .mockRejectedValueOnce(overconstrained)
          .mockResolvedValueOnce({ getTracks: () => [{ stop: mockStop }] });
        // @ts-expect-error test mock
        navigator.mediaDevices = { getUserMedia: mockGetUserMedia };

        const listener = new ContinuousVoiceListener();
        const ok = await listener.start({ onUtterance: vi.fn() });
        expect(ok).toBe(true);
        expect(mockGetUserMedia).toHaveBeenCalledTimes(2);
        expect(mockGetUserMedia).toHaveBeenLastCalledWith({ audio: true });
        listener.stop();
        expect(mockStop).toHaveBeenCalled();

        // NotAllowedError must NOT retry and must forward errorName
        const notAllowed = new Error('Permission dismissed');
        notAllowed.name = 'NotAllowedError';
        mockGetUserMedia.mockReset().mockRejectedValueOnce(notAllowed);
        const onError = vi.fn();
        const ok2 = await listener.start({ onUtterance: vi.fn(), onError });
        expect(ok2).toBe(false);
        expect(mockGetUserMedia).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith('Permission dismissed', 'NotAllowedError');
      } finally {
        // @ts-expect-error test mock
        navigator.mediaDevices = origMediaDevices;
        (window as any).AudioContext = origAudioCtx;
        (window as any).SpeechRecognition = origSR;
        (window as any).webkitSpeechRecognition = origWSR;
      }
    });

    it('stops restarting blocked SpeechRecognition across stop/start until resetCaptionsBlockedState', async () => {
      const origMediaDevices = navigator.mediaDevices;
      const origAudioCtx = (window as any).AudioContext;
      const origSR = (window as any).SpeechRecognition;
      let startCalls = 0;

      class BlockedSpeechRecognition {
        continuous = false;
        interimResults = false;
        maxAlternatives = 1;
        lang = '';
        onstart: (() => void) | null = null;
        onerror: ((e: any) => void) | null = null;
        onend: (() => void) | null = null;
        onresult: ((e: any) => void) | null = null;
        start() {
          startCalls += 1;
          this.onerror?.({ error: 'not-allowed' });
          this.onend?.();
        }
        stop() {}
      }

      try {
        delete (window as any).AudioContext;
        (window as any).SpeechRecognition = BlockedSpeechRecognition;
        // @ts-expect-error test mock
        navigator.mediaDevices = {
          getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
        };

        const listener = new ContinuousVoiceListener();
        await listener.start({ onUtterance: vi.fn() });
        expect(startCalls).toBe(1);
        listener.stop();

        // Second start() must NOT re-trigger blocked SpeechRecognition
        await listener.start({ onUtterance: vi.fn() });
        expect(startCalls).toBe(1);
        listener.stop();

        // After permission re-grant reset, SpeechRecognition is attempted again
        resetCaptionsBlockedState();
        await listener.start({ onUtterance: vi.fn() });
        expect(startCalls).toBe(2);
        listener.stop();
      } finally {
        // @ts-expect-error test mock
        navigator.mediaDevices = origMediaDevices;
        (window as any).AudioContext = origAudioCtx;
        (window as any).SpeechRecognition = origSR;
      }
    });
  });
});
