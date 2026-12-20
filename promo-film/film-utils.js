// Pure deterministic motion, camera, cursor, and text helpers driven strictly by t.
// Zero Math.random, zero Date.now, zero timers, zero RAF.

export function clamp(x, min = 0, max = 1) {
  return Math.max(min, Math.min(max, x));
}

export function seg(t, start, dur) {
  if (dur <= 0) return t >= start ? 1 : 0;
  return clamp((t - start) / dur, 0, 1);
}

export function lerp(a, b, x) {
  return a + (b - a) * x;
}

export function easeOutCubic(x) {
  const p = clamp(x);
  return 1 - Math.pow(1 - p, 3);
}

export function easeInCubic(x) {
  const p = clamp(x);
  return p * p * p;
}

export function easeInOutCubic(x) {
  const p = clamp(x);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

export function easeOutQuint(x) {
  const p = clamp(x);
  return 1 - Math.pow(1 - p, 5);
}

export function easeOutExpo(x) {
  const p = clamp(x);
  return p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
}

export function easeOutBack(x, s = 1.2) {
  const p = clamp(x);
  const c = s + 1;
  return 1 + c * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);
}

export function easeInOutSine(x) {
  const p = clamp(x);
  return -(Math.cos(Math.PI * p) - 1) / 2;
}

// Analytical damped harmonic spring (0 -> 1 with crisp overshoot)
export function spring(t, start = 0, opts = {}) {
  const { stiffness = 190, damping = 20, mass = 1 } = opts;
  const elapsed = t - start;
  if (elapsed <= 0) return 0;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * w0 * elapsed);
    return 1 - decay * (Math.cos(wd * elapsed) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * elapsed));
  }
  const decay = Math.exp(-w0 * elapsed);
  return 1 - decay * (1 + w0 * elapsed);
}

// Deterministic hash [0..1)
export function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Smooth 1D value noise for organic waveform / micro-drift
export function noise1D(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(i + seed * 37.3), hash(i + 1 + seed * 37.3), u);
}

// Masked editorial line reveal (overflow hidden parent > inner span)
export function maskedLineReveal(spanEl, t, start, dur = 0.62, opts = {}) {
  const { exitStart = null, exitDur = 0.28, yFrom = 112 } = opts;
  const pIn = easeOutExpo(seg(t, start, dur));
  let yPct = lerp(yFrom, 0, pIn);
  let opacity = clamp(pIn * 1.45, 0, 1);

  if (exitStart !== null && t >= exitStart) {
    const pOut = easeInCubic(seg(t, exitStart, exitDur));
    yPct = lerp(0, -105, pOut);
    opacity = 1 - pOut;
  }

  spanEl.style.transform = `translate3d(0, ${yPct.toFixed(2)}%, 0)`;
  spanEl.style.opacity = opacity.toFixed(3);
}

// Variable-cadence deterministic typewriter + blinking caret
export function typewriter(text, t, start, charsPerSec = 26, seed = 1) {
  const elapsed = t - start;
  if (elapsed <= 0) {
    return { text: "", done: false, count: 0, caretOn: Math.floor(t * 2.1) % 2 === 0 };
  }
  const avg = 1 / charsPerSec;
  let acc = 0;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const jitter = lerp(0.58, 1.42, hash(i * 17.3 + seed * 11.7));
    const pause = ch === " " ? 1.28 : ch === "." || ch === "," ? 2.4 : 1;
    acc += avg * jitter * pause;
    if (acc <= elapsed) count = i + 1;
    else break;
  }
  const done = count >= text.length;
  const caretOn = done ? Math.floor((elapsed - acc) * 2.2) % 2 === 0 : true;
  return { text: text.slice(0, count), done, count, caretOn };
}

// Cubic bezier evaluator
function bezier(p0, p1, p2, p3, u) {
  const m = 1 - u;
  return (
    m * m * m * p0 +
    3 * m * m * u * p1 +
    3 * m * u * u * p2 +
    u * u * u * p3
  );
}

// Curved pointer cursor path across keyframes: [{ t, x, y, click?: true }]
export function applyCursor(cursorEl, rippleEl, t, keys) {
  if (!keys || keys.length === 0) return;

  let x = keys[0].x;
  let y = keys[0].y;
  let scale = 1;
  let rippleOp = 0;
  let rippleScale = 0.25;

  if (t <= keys[0].t) {
    x = keys[0].x;
    y = keys[0].y;
  } else if (t >= keys[keys.length - 1].t) {
    const last = keys[keys.length - 1];
    x = last.x + Math.sin(t * 1.1) * 1.8;
    y = last.y + Math.cos(t * 0.9) * 1.4;
  } else {
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (t >= a.t && t <= b.t) {
        const u = easeInOutCubic(seg(t, a.t, b.t - a.t));
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const bend = (hash(i * 19 + 5) - 0.5) * 2;
        const cx1 = a.x + dx * 0.28 - dy * 0.14 * bend;
        const cy1 = a.y + dy * 0.28 + dx * 0.14 * bend;
        const cx2 = a.x + dx * 0.72 + dy * 0.08 * bend;
        const cy2 = a.y + dy * 0.72 - dx * 0.08 * bend;
        x = bezier(a.x, cx1, cx2, b.x, u);
        y = bezier(a.y, cy1, cy2, b.y, u);
        break;
      }
    }
  }

  // Click press scale & ripple
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!k.click) continue;
    const dt = t - k.t;
    if (dt >= -0.02 && dt <= 0.16) {
      const press = dt < 0.05 ? seg(dt, -0.02, 0.07) : 1 - seg(dt, 0.05, 0.11);
      scale = Math.min(scale, lerp(1, 0.79, press));
    }
    if (dt >= 0 && dt <= 0.42) {
      const rp = easeOutExpo(seg(dt, 0, 0.42));
      rippleScale = lerp(0.28, 1.45, rp);
      rippleOp = (1 - rp) * 0.75;
    }
  }

  cursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  if (rippleEl) {
    rippleEl.style.opacity = rippleOp.toFixed(3);
    rippleEl.style.transform = `scale(${rippleScale.toFixed(3)})`;
  }
}

export function countUp(t, start, dur, from, to) {
  return Math.round(lerp(from, to, easeOutExpo(seg(t, start, dur))));
}

// Virtual camera transform with subtle organic drift
export function applyCamera(el, { scale = 1, x = 0, y = 0, rotate = 0 }) {
  el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${rotate.toFixed(3)}deg)`;
}

// Static deterministic SVG film grain layer
export function mountGrain(stageEl, opacity = 0.04) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "grain");
  svg.setAttribute("viewBox", "0 0 1920 1080");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.style.opacity = String(opacity);
  svg.innerHTML =
    '<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="2" seed="7" stitchTiles="stitch"/></filter>' +
    '<rect width="100%" height="100%" filter="url(#g)"/>';
  stageEl.appendChild(svg);
}

// Legacy exports kept working for compatibility
export function buildParticles() {
  return [];
}
export function updateParticles() {}
export function updateProgress() {}
export function applyReveal(el, p, opts = {}) {
  const { yFrom = 24, scaleFrom = 0.98, opacity = 1 } = opts;
  const e = easeOutExpo(p);
  el.style.opacity = (e * opacity).toFixed(3);
  el.style.transform = `translate3d(0, ${lerp(yFrom, 0, e).toFixed(2)}px, 0) scale(${lerp(scaleFrom, 1, e).toFixed(4)})`;
}
