// Pure deterministic easing & animation helpers driven strictly by t

export function clamp(x, min = 0, max = 1) {
  return Math.max(min, Math.min(max, x));
}

export function seg(t, start, dur) {
  return clamp((t - start) / dur, 0, 1);
}

export function easeOutCubic(x) {
  const p = clamp(x);
  return 1 - Math.pow(1 - p, 3);
}

export function easeOutQuint(x) {
  const p = clamp(x);
  return 1 - Math.pow(1 - p, 5);
}

export function easeOutBack(x, s = 1.35) {
  const p = clamp(x);
  const c = s + 1;
  return 1 + c * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);
}

export function easeInOutSine(x) {
  const p = clamp(x);
  return -(Math.cos(Math.PI * p) - 1) / 2;
}

export function lerp(a, b, x) {
  return a + (b - a) * x;
}

// Deterministic pseudo-random helper
export function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Create deterministic floating particles inside a container
export function buildParticles(container, count = 20, seed = 1) {
  const colors = [
    "rgba(16, 185, 129, 0.72)",
    "rgba(6, 182, 212, 0.68)",
    "rgba(139, 92, 246, 0.62)",
    "rgba(244, 247, 252, 0.55)",
  ];
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    el.className = "particle";
    const size = 2.5 + hash(i * 13 + seed) * 5.5;
    const x = hash(i * 7 + seed * 3) * 1920;
    const y = hash(i * 11 + seed * 5) * 1080;
    const speedY = 14 + hash(i * 19 + seed) * 28;
    const driftX = 12 + hash(i * 23 + seed) * 26;
    const phase = hash(i * 29 + seed) * Math.PI * 2;
    const color = colors[i % colors.length];
    const baseOpacity = 0.22 + hash(i * 31 + seed) * 0.45;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    el.style.background = color;
    el.style.boxShadow = `0 0 ${size * 3.5}px ${color}`;
    container.appendChild(el);
    nodes.push({ el, x, y, speedY, driftX, phase, baseOpacity });
  }
  return nodes;
}

export function updateParticles(nodes, t) {
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i];
    const px = p.x + Math.sin(t * 0.7 + p.phase) * p.driftX;
    let py = (p.y - t * p.speedY) % 1160;
    if (py < -40) py += 1160;
    const twinkle = 0.65 + 0.35 * Math.sin(t * 2.1 + p.phase * 2.0);
    p.el.style.transform = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0)`;
    p.el.style.opacity = (p.baseOpacity * twinkle).toFixed(3);
  }
}

// Update global film progress bar (offset = clip start in 24s film)
export function updateProgress(el, filmStart, t, totalFilm = 24) {
  const pct = clamp((filmStart + t) / totalFilm, 0, 1) * 100;
  el.style.width = `${pct.toFixed(3)}%`;
}

// Helper for staggered rise + fade reveal
export function applyReveal(el, p, opts = {}) {
  const {
    yFrom = 44,
    scaleFrom = 0.96,
    blurFrom = 0,
    opacity = 1,
  } = opts;
  const e = easeOutQuint(p);
  const y = lerp(yFrom, 0, e);
  const s = lerp(scaleFrom, 1, e);
  el.style.opacity = (e * opacity).toFixed(3);
  el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
  if (blurFrom > 0) {
    const b = lerp(blurFrom, 0, e);
    el.style.filter = b > 0.05 ? `blur(${b.toFixed(2)}px)` : "none";
  }
}
