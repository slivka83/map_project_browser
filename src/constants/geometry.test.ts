import { describe, it, expect } from 'vitest';
import {
  AUX_SIZE_MARGIN,
  CLIP_LAT,
  CONE_MAX_PARALLEL,
  CONE_MAX_RADIUS_FACTOR,
  CONE_MIN_PARALLEL,
  CONE_SHIFT_PER_SCALE,
  CYLINDER_MAX_PARALLEL,
  CYLINDER_MIN_HEIGHT_FACTOR,
  MAP_SCALE,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  normalizeLongitude,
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

  it('wraps longitudes to [-180, 180)', () => {
    expect(normalizeLongitude(0)).toBe(0);
    expect(normalizeLongitude(180)).toBe(-180);
    expect(normalizeLongitude(-180)).toBe(-180);
    expect(normalizeLongitude(370)).toBe(10);
    expect(normalizeLongitude(-370)).toBe(-10);
    expect(normalizeLongitude(540)).toBe(-180);
    expect(normalizeLongitude(-540)).toBe(-180);
  });
});

describe('geometry constants are self-consistent', () => {
  it('has sane positive magnitudes', () => {
    expect(RADIUS).toBeGreaterThan(0);
    expect(RAY_COUNT).toBeGreaterThan(1);
    expect(MAP_SCALE).toBeGreaterThan(0);
    expect(CYLINDER_MIN_HEIGHT_FACTOR).toBeGreaterThan(2);
    expect(CONE_MAX_RADIUS_FACTOR).toBeGreaterThan(0);
    // The margin is the slack that keeps map points off the surface rim.
    expect(AUX_SIZE_MARGIN).toBeGreaterThan(1);
    expect(AUX_SIZE_MARGIN).toBeLessThan(1.1);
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
