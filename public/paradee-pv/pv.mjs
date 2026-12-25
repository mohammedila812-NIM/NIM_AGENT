// Phonon voices (pv) in the browser (or Node): text -> misaki-lite phonemes -> pdn (WebAssembly, the build with the
// PText text side) -> 24 kHz mono audio. Same API shape as ../v2/paradee.mjs (load / synth / stream / plan / phonemize), and the
// same misaki-lite front end (copied: the students read the same Kokoro-vocab misaki ids).
//
//   import { loadParadee } from "./pv.mjs";                      // also exported as loadPhononVoice
//   const tts = await loadParadee({ model: "/path/hadley.pdn" });  // URL | name under models/ ("default") | Uint8Array of a .pdn
//   const audio = await tts.synth("Hello there. How are you?");  // Float32Array @ tts.sampleRate (24000)
//   for await (const chunk of tts.stream(longText)) player.push(chunk);
//
// Phonon flow (pv, 2026-10-27; flow.mjs): join: { gapScale, leadKeepS } (or voices.json's { gap_scale, lead_keep_s }) = natural sentence
// joins, the reference join() sample for sample; absent = off (plain concatenation, as before): fill it per voice from voices.json.
// alpha: intonation expansion on the decoder's F0 (pv_flow.expand, in the engine); absent / 1 = off.
// Options as paradee.mjs: int8 (default false here: the decoder's dynamic-int8 numerics, faster; see README for its DEV check),
// relaxed (default: auto-detect relaxed SIMD, else SIMD128), frontend ("misaki-lite" | "espeak"), espeak / espeakUrl (eSpeak NG
// fallback loader for unknown words), lexicon ("sharded" | "full"), text (first text, phonemised while the weights load), warmup
// (default true), base (URL of this bundle's directory; default: next to this file).
import { createEngine, relaxedSimdSupported } from "./engine/pdn.mjs";
import { loadTokenizer, tokenize } from "./frontend/tokenizer.mjs";
import { setEspeak, loadEspeak, textToPhonemes as espeakChain } from "./frontend/espeak_chain.mjs";
import { loadShardedLexicon, useFullLexicon, parseLexicon, g2p } from "./frontend/misaki_lite.mjs";
import { normJoin, joinParts, joinStream } from "./flow.mjs";

export const SAMPLE_RATE = 24000;
export { relaxedSimdSupported };
const isNode = typeof process !== "undefined" && !!process.versions?.node;
const MAX_IDS = 512;

// Node reads files, the browser fetches URLs
const loc = (u) => (isNode && u.protocol === "file:" ? decodeURIComponent(u.pathname) : u.href);
async function readText(u) {
  if (isNode && u.protocol === "file:") { const fs = await import("node:fs"); return fs.readFileSync(decodeURIComponent(u.pathname), "utf8"); }
  const r = await fetch(u.href); if (!r.ok) throw new Error(`${u.href}: HTTP ${r.status}`); return r.text();
}

// Sentences: split after . ! ? … (and any closing quotes / brackets) followed by a capital, digit, quote or bracket (the unit the
// model was trained on), except after titles, common abbreviations and initials ("Dr. Smith", "J. R. R. Tolkien", "U.S. Army").
const ABBREV = /(?:^|[\s"“(])(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Rev|Gen|Gov|Sen|Rep|Capt|Lt|Col|Sgt|Adm|Mt|Ft|No|Nos|vs|etc|Inc|Ltd|Co|Corp|Bros|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|[A-Z]|(?:[A-Za-z]\.)+[A-Za-z])\.$/;
export function splitSentences(text) {
  const out = [];
  for (const p of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…]["”’')\]]*)\s+(?=[A-Z"“(\d])/)) {
    if (out.length && ABBREV.test(out[out.length - 1])) out[out.length - 1] += " " + p; else out.push(p);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}
// A phoneme string longer than the model's 512-id window is cut at the last clause punctuation, else the last word break,
// before the limit (each piece keeps its own '$' ends).
function splitPhonemes(ps, max = MAX_IDS - 12) {
  const out = []; let s = ps;
  while ([...s].length > max) {
    const head = [...s].slice(0, max).join("");
    let k = Math.max(...[", ", "; ", ": ", "— ", "… "].map((p) => head.lastIndexOf(p)));
    k = k > max / 3 ? k + 1 : head.lastIndexOf(" "); if (k <= 0) k = head.length;
    out.push(s.slice(0, k).trim()); s = s.slice(k).trim();
  }
  if (s) out.push(s); return out;
}

export async function loadParadee(opts = {}) {
  const base = new URL(opts.base ?? "./", import.meta.url);
  const { model = "default", int8 = false, frontend = "misaki-lite", lexicon = "sharded", warmup = true } = opts;
  const lite = frontend !== "espeak";
  const t0 = performance.now();
  setEspeak(opts.espeak ?? (opts.espeakUrl ? () => import(new URL(opts.espeakUrl, base).href) : () => import("./frontend/kokoro-phonemize.mjs")));
  const pdnSrc = model instanceof Uint8Array || model instanceof ArrayBuffer ? model
    : loc(/^[\w-]+$/.test(model) ? new URL(`models/${model}.pdn`, base) : new URL(model, base));
  const relaxed = opts.relaxed ?? relaxedSimdSupported();
  const J = normJoin(opts.join), alpha = opts.alpha == null ? 1 : +opts.alpha;
  // misaki-lite's lexicon. Sharded: an index + the always-needed entries now (2 kB), the shards a sentence needs when it is
  // phonemised (~90 kB for a typical first sentence instead of 0.5-1 MB; the output is exactly the complete lexicon's), the
  // complete lexicons in the background once the first sentence is done. Full: both complete files before ready.
  const full = () => Promise.all([readText(new URL("frontend/us_gold.fc.txt", base)), readText(new URL("frontend/us_silver.fc.txt", base))])
    .then(([g, s]) => useFullLexicon(parseLexicon(g), parseLexicon(s)));
  const lexSetup = !lite ? null : lexicon === "full" ? full() : loadShardedLexicon((f) => readText(new URL(`frontend/lex/${f}`, base)));
  // the caller's first text: phonemise its first sentences while the engine and weights load
  const early = new Map();
  if (lite && opts.text) for (const s of splitSentences(opts.text).slice(0, 2)) { const p = lexSetup.then(() => g2p(s)); p.catch(() => {}); early.set(s, p); }
  const [engine] = await Promise.all([
    createEngine(pdnSrc, { int8, relaxed, warmup, alpha, wasm: opts.wasm ?? loc(new URL(`engine/${relaxed ? "pdn_r" : "pdn"}.wasm`, base)) }),
    readText(new URL("frontend/tokenizer.json", base)).then((t) => loadTokenizer(JSON.parse(t))),
    lexSetup,
  ]);
  // Background work (the complete lexicons, eSpeak NG) starts once the first audio chunk exists (or 2 s after load if nothing is
  // said), so its download and parsing never delay the first sound; a sentence that needs eSpeak NG still loads it at once.
  // The eSpeak chain needs eSpeak NG for everything, so there loading waits for it.
  let bg = null; const ready = { lex: null, esp: null }; const lexiconReady = new Promise((r) => (ready.lex = r)), espeakReady = new Promise((r) => (ready.esp = r));
  const background = () => bg ??= Promise.all([
    (lite && lexicon !== "full" ? full() : Promise.resolve()).then(ready.lex, ready.lex),
    loadEspeak().then(() => ready.esp(performance.now() - t0), (e) => ready.esp(Promise.reject(e))),
  ]);
  if (!lite) { background(); await espeakReady; } else { const tm = setTimeout(background, 2000); tm.unref?.(); }
  espeakReady.catch(() => {});
  const phonemize = lite ? g2p : espeakChain;

  async function sentenceIds(sentence) {
    const p = early.get(sentence); early.delete(sentence);
    const ps = await (p ?? phonemize(sentence));
    return splitPhonemes(ps).map((p) => ({ phonemes: p, ids: tokenize(p) }));
  }
  return {
    sampleRate: SAMPLE_RATE,
    info: { model: typeof model === "string" ? model : "(bytes)", runtime: "pv-pdn", build: engine.relaxed ? "relaxed-simd" : "simd128", int8, frontend: lite ? "misaki-lite" : "espeak",
            join: J && { gapScale: J.gapScale, leadKeepS: J.leadKeepS }, alpha, load_ms: performance.now() - t0, memory_bytes: engine.memoryBytes() },
    espeakReady, lexiconReady, silverReady: lexiconReady, engine, splitSentences,
    // one sentence -> misaki-style phoneme string
    phonemize,
    // text -> [{ sentence, phonemes, ids }] (sentences, long ones split to fit the model)
    async plan(text) {
      const out = [];
      for (const s of splitSentences(text)) for (const p of await sentenceIds(s)) out.push({ sentence: s, ...p });
      return out;
    },
    // whole text -> one Float32Array (sentences back to back; with `join`, natural sentence joins as pv_flow.join)
    async synth(text, { speed = 1 } = {}) {
      const parts = [];
      for (const s of splitSentences(text)) for (const { ids } of await sentenceIds(s)) { parts.push(engine.synth(ids, speed)); background(); }
      return joinParts(parts, J);
    },
    // text -> Float32Array chunks as soon as they are ready: per sentence, the text side + trunk run first, then the head / DSP
    // in chunks of `first`, then `chunk` 80-fps frames (bit-identical in total to synth in fp32; int8 within DEV noise).
    // onSentence(i, sentence, phonemes) fires before each sentence's first chunk (for highlighting). With `join`: the same total as
    // synth (flow.joinStream: sentence 1 streams as before up to its loudest frame so far, its tail when it is done; later sentences
    // whole, while the previous one plays); whether another sentence follows is found by phonemising ahead only when needed.
    async *stream(text, { speed = 1, first = 16, chunk = 40, onSentence } = {}) {
      const S = splitSentences(text), P = [];   // P[si]: pieces of sentence si (phonemised on demand, once)
      const pieces = async (si) => (P[si] ??= await sentenceIds(S[si]));
      let i = 0;
      for (let si = 0; si < S.length; si++) {
        const ps = await pieces(si);
        for (let pi = 0; pi < ps.length; pi++) {
          const { phonemes, ids } = ps[pi]; onSentence?.(i, S[si], phonemes);
          const isLast = async () => { if (pi < ps.length - 1) return false; for (let k = si + 1; k < S.length; k++) if ((await pieces(k)).length) return false; return true; };
          for await (const c of joinStream(i, engine.stream(ids, speed, first, chunk), J, isLast)) { yield c; background(); }
          i++;
        }
      }
    },
  };
}
export const loadPhononVoice = loadParadee;
