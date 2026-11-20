import { describe, it, expect } from 'vitest';
import {
  AUX_LENGTH,
  CLIP_LAT,
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  CONE_SHIFT_PER_SCALE,
  CYLINDER_MAX_PARALLEL,
  MAP_SCALE,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  radToDeg,
} from './geometry';

describe('clamp / angle helpers', () => {
  it('clamps to the inclusive bounds', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('converts degrees and radians round-trip', () => {
    for (const deg of [-180, -45, 0, 30, 90]) {
      expect(radToDeg(degToRad(deg))).toBeCloseTo(deg, 12);
    }
    expect(degToRad(180)).toBeCloseTo(Math.PI, 12);
  });
});

describe('geometry constants are self-consistent', () => {
  it('has sane positive magnitudes', () => {
    expect(RADIUS).toBeGreaterThan(0);
    expect(RAY_COUNT).toBeGreaterThan(1);
    expect(MAP_SCALE).toBeGreaterThan(0);
    expect(AUX_LENGTH).toBeGreaterThan(2);
    expect(CLIP_LAT).toBeGreaterThan(0);
    expect(CLIP_LAT).toBeLessThan(90);
    expect(RAY_LAT_MAX).toBeGreaterThan(0);
    expect(RAY_LAT_MAX).toBeLessThanOrEqual(CLIP_LAT);
  });

  it('keeps the parallel clamps inside the sphere', () => {
    expect(CYLINDER_MAX_PARALLEL).toBeGreaterThan(0);
    expect(CYLINDER_MAX_PARALLEL).toBeLessThan(90);
    expect(CONE_MIN_PARALLEL).toBeGreaterThan(0);
    expect(CONE_MIN_PARALLEL).toBeLessThan(CONE_MAX_PARALLEL);
    expect(CONE_MAX_PARALLEL).toBeLessThan(90);
  });

  it('uses a positive cone immersion shift', () => {
    expect(CONE_SHIFT_PER_SCALE).toBeGreaterThan(0);
  });

  it('places the raw view centre inside a plausible 800×600 canvas', () => {
    expect(VIEW_CENTER_X).toBe(400);
    expect(VIEW_CENTER_Y).toBe(300);
  });
});
