/**
 * Zero-dependency Apple Fluid Physics & Damped Spring Engine
 *
 * Implements Apple WWDC 2018 *Designing Fluid Interfaces* primitives:
 * - Designer-friendly spring parameterization (dampingRatio, responseSeconds)
 * - Exponential momentum projection (`project`)
 * - Progressive soft-boundary resistance (`rubberband`)
 * - Nearest-corner projection snapper for floating corner widgets
 */

export type CornerAnchor = 'bottom-left' | 'top-left' | 'bottom-right' | 'top-right';

export interface SpringConfig {
  /** 1.0 = critically damped (no overshoot), ~0.8 = light physical bounce after flicks. */
  dampingRatio?: number;
  /** Response time in seconds (lower = snappier). Default: 0.34s. */
  response?: number;
  /** Precision threshold to settle. */
  epsilon?: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

/**
 * Apple's exact exponential-decay momentum projection.
 * `velocity` is in px/s, `decelerationRate` ≈ 0.99 for crisp PiP/widget snaps.
 */
export function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.99): number {
  const clampedRate = Math.min(0.9999, Math.max(0.5, decelerationRate));
  return ((velocityPxPerSec / 1000) * clampedRate) / (1 - clampedRate);
}

/**
 * Soft rubber-band resistance beyond viewport bounds.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Steps a 1D damped harmonic oscillator forward by `dtSeconds`.
 * Interruptible: always continues cleanly from the live (value, velocity) pair.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = {},
): SpringState & { settled: boolean } {
  const zeta = Math.max(0.2, config.dampingRatio ?? 1.0);
  const response = Math.max(0.05, config.response ?? 0.34);
  const epsilon = config.epsilon ?? 0.25;
  const omega = (2 * Math.PI) / response;
  const stiffness = omega * omega;
  const damping = 2 * zeta * omega;

  // Sub-step large frame gaps to remain unconditionally stable
  const clampedDt = Math.min(0.05, Math.max(0, dtSeconds));
  const steps = Math.max(1, Math.ceil(clampedDt / 0.008));
  const h = clampedDt / steps;

  let x = state.value;
  let v = state.velocity;

  for (let i = 0; i < steps; i++) {
    const accel = -stiffness * (x - target) - damping * v;
    v += accel * h;
    x += v * h;
  }

  const settled = Math.abs(x - target) < epsilon && Math.abs(v) < epsilon * 2;
  return settled
    ? { value: target, velocity: 0, settled: true }
    : { value: x, velocity: v, settled: false };
}

/**
 * Projects a dragged floating widget's release point + velocity onto the nearest
 * of the four viewport corners.
 */
export function resolveProjectedCorner(
  currentX: number,
  currentY: number,
  velocityX: number,
  velocityY: number,
  viewportW: number,
  viewportH: number,
  widgetW: number,
  widgetH: number,
  decelerationRate = 0.99,
): CornerAnchor {
  const projectedCenterX = currentX + widgetW / 2 + projectMomentum(velocityX, decelerationRate);
  const projectedCenterY = currentY + widgetH / 2 + projectMomentum(velocityY, decelerationRate);
  const isRight = projectedCenterX >= viewportW / 2;
  const isTop = projectedCenterY < viewportH / 2;
  if (isTop) return isRight ? 'top-right' : 'top-left';
  return isRight ? 'bottom-right' : 'bottom-left';
}
