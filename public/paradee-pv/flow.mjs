// Natural sentence joins for the Phonon students (pv "flow", adopted 2026-10-27 for all 9 voices): the browser synthesises text sentence
// by sentence, and each lone sentence carries Phonon's ~0.55 s tail and its own onset. This is the reference join() (tts.py's join), sample for sample:
//   per sentence y (10 ms = 240-sample frames, level = 10 log10(mean(frame^2) + 1e-12) in float32 as numpy computes it, speech = frames
//   above the sentence's max - 35 dB): sentences 2..n keep leadKeepS of their leading silence (the cut gets a 10 ms linear fade-in);
//   sentences 1..n-1 keep int(tail * gapScale) samples of their trailing silence (10 ms linear fade-out at the cut); the last sentence's
//   tail is untouched; gapScale 1 = plain concatenation.
// Per-voice parameters: voices.json voices.V.join ({gap_scale, lead_keep_s}) -> load option { join: { gapScale, leadKeepS } }.
// Streaming (joinStream): sentence 1 is emitted while it is synthesised, up to its last 10 ms frame within 35 dB of the loudest frame so
// far: if no louder frame follows, the final threshold is the current one, so the final cut lies at or after that frame's end; if a louder
// one follows, the cut lies at or after that later frame. So these samples are never cut or faded, and during speech the emission keeps
// up with synthesis; only the trailing silence waits for the end of the sentence. Sentences 2..n are joined whole (their lead trim needs the sentence maximum) while the previous one plays.
// The only possible difference from numpy: a frame level within ~1 float32 ulp of the threshold, where numpy's float32 log10 (not
// correctly rounded on ~3% of inputs) could decide the other way.
export const SR = 24000;
const FR = 240, f = Math.fround, EPS = f(1e-12);
const FADE = Float32Array.from({ length: FR }, (_, k) => (k === FR - 1 ? 1 : k * (1 / (FR - 1))));   // np.linspace(0, 1, 240, float32)

// { gapScale, leadKeepS } or shipped.json's { gap_scale, lead_keep_s } -> normalised, or null (no join processing)
export function normJoin(j) {
  if (j == null || j === false) return null;
  const gapScale = +(j.gapScale ?? j.gap_scale), leadKeepS = +(j.leadKeepS ?? j.lead_keep_s ?? 0.02);
  if (!(gapScale > 0) || !(leadKeepS >= 0)) throw new Error(`join: bad parameters ${JSON.stringify(j)}`);
  if (gapScale === 1) return null;   // pv_flow.join: gap_scale 1 = plain concatenation (no lead trim either)
  return { gapScale, leadKeepS, leadKeep: Math.round(leadKeepS * SR) };
}

// numpy's float32 pairwise sum (8 accumulators per <= 128 block) of the squares of y[o, o + n)
function psum(y, o, n) {
  if (n > 128) { let n2 = Math.floor(n / 2); n2 -= n2 % 8; return f(psum(y, o, n2) + psum(y, o + n2, n - n2)); }
  if (n < 8) { let r = 0; for (let i = 0; i < n; i++) r = f(r + f(y[o + i] * y[o + i])); return r; }
  const r = new Float64Array(8); for (let j = 0; j < 8; j++) r[j] = f(y[o + j] * y[o + j]);
  let i = 8; for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] = f(r[j] + f(y[o + i + j] * y[o + i + j]));
  let s = f(f(f(r[0] + r[1]) + f(r[2] + r[3])) + f(f(r[4] + r[5]) + f(r[6] + r[7])));
  for (; i < n; i++) s = f(s + f(y[o + i] * y[o + i]));
  return s;
}
const frameDb = (y, o) => f(10 * f(Math.log10(f(f(psum(y, o, FR) / FR) + EPS))));

// pv_flow._edges: [first speech sample, end of the last speech frame]
export function edges(y) {
  const n = Math.floor(y.length / FR), db = new Float32Array(n); let mx = -Infinity;
  for (let k = 0; k < n; k++) { db[k] = frameDb(y, k * FR); if (db[k] > mx) mx = db[k]; }
  const thr = f(mx - 35); let a = -1, b = -1;
  for (let k = 0; k < n; k++) if (db[k] > thr) { if (a < 0) a = k; b = k; }
  return [a * FR, (b + 1) * FR];
}

// one sentence of pv_flow.join (i: its index, last: no sentence follows); returns a new array
function joinOne(y, i, last, J) {
  y = Float32Array.from(y); let [a] = edges(y);
  if (i > 0 && a > J.leadKeep) { y = y.slice(a - J.leadKeep); for (let k = 0; k < FR; k++) y[k] = f(y[k] * FADE[k]); }
  const b = edges(y)[1], tail = y.length - b, keep = Math.trunc(tail * J.gapScale);
  if (!last && keep < tail) { y = y.slice(0, b + keep); const L = y.length; for (let k = 0; k < FR; k++) y[L - FR + k] = f(y[L - FR + k] * FADE[FR - 1 - k]); }
  return y;
}

function concat(parts) {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

// pv_flow.join(parts, gap_scale) with the lead keep as a parameter (pv_flow: 20 ms)
export function joinParts(parts, J) {
  if (!J) return concat(parts);
  return concat(parts.map((y, i) => joinOne(y, i, i === parts.length - 1, J)));
}

// Sentence i of a streamed text: chunks = the engine's stream for it (sync iterable of Float32Array); isLast = async () => whether no
// sentence follows (asked only when this sentence is done, so the caller can phonemise ahead lazily). Concatenating every sentence's
// output gives exactly joinParts(all sentences, J).
export async function* joinStream(i, chunks, J, isLast, piece = 12000) {
  if (!J) { yield* chunks; return; }
  if (i > 0) {   // lead trim needs the sentence's maximum: join it whole (the previous sentence is playing meanwhile)
    const y = joinOne(concat([...chunks]), i, await isLast(), J);
    for (let o = 0; o < y.length; o += piece) yield y.slice(o, o + piece);
    return;
  }
  let buf = new Float32Array(1 << 16), n = 0, emitted = 0, nf = 0, mx = -Infinity, thr = -Infinity, last = 0;
  for (const c of chunks) {
    if (n + c.length > buf.length) { const b = new Float32Array(Math.max(2 * buf.length, n + c.length)); b.set(buf.subarray(0, n)); buf = b; }
    buf.set(c, n); n += c.length;
    for (; (nf + 1) * FR <= n; nf++) { const d = frameDb(buf, nf * FR); if (d > mx) { mx = d; thr = f(mx - 35); last = nf; } else if (d > thr) last = nf; }
    if (last * FR > emitted) { yield buf.slice(emitted, last * FR); emitted = last * FR; }   // before the last speech frame so far: final
  }
  const y = joinOne(buf.subarray(0, n), 0, await isLast(), J);
  if (y.length < emitted || (y.length < n && y.length - FR < emitted)) throw new Error("join: streamed samples were cut (bug)");
  if (y.length > emitted) yield y.slice(emitted);
}
