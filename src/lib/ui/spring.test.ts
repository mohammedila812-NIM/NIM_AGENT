import { describe, it, expect } from 'vitest';
import { projectMomentum, rubberband, stepSpring, resolveProjectedCorner } from './spring';

describe('Apple Fluid Physics spring helpers', () => {
  it('projects momentum forward proportional to velocity', () => {
    expect(projectMomentum(0)).toBe(0);
    expect(projectMomentum(500, 0.99)).toBeCloseTo(49.5, 1);
    expect(projectMomentum(-500, 0.99)).toBeCloseTo(-49.5, 1);
  });

  it('applies progressive rubber-band damping past boundaries', () => {
    const small = rubberband(20, 400);
    const large = rubberband(400, 400);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(20);
    expect(large).toBeLessThan(400);
    expect(large).toBeGreaterThan(small);
  });

  it('converges critically damped spring to target without runaway overshoot', () => {
    let state = { value: 0, velocity: 0 };
    let maxVal = 0;
    for (let i = 0; i < 60; i++) {
      const next = stepSpring(state, 100, 0.016, { dampingRatio: 1.0, response: 0.3 });
      state = { value: next.value, velocity: next.velocity };
      if (state.value > maxVal) maxVal = state.value;
    }
    expect(state.value).toBeCloseTo(100, 0);
    expect(maxVal).toBeLessThanOrEqual(101);
  });

  it('snaps widget to projected corner based on flick velocity', () => {
    // Gentle rightward flick stays on bottom-left (124 + 138.6 = 262.6 < 500)
    expect(resolveProjectedCorner(24, 600, 1400, 0, 1000, 800, 200, 50)).toBe('bottom-left');

    // Brisk rightward flick crosses viewport midpoint -> bottom-right (124 + 445.5 = 569.5 >= 500)
    expect(resolveProjectedCorner(24, 600, 4500, 0, 1000, 800, 200, 50)).toBe('bottom-right');

    // Brisk upward flick from bottom-left -> top-left
    expect(resolveProjectedCorner(24, 420, 0, -2000, 1000, 800, 200, 50)).toBe('top-left');
  });
});
