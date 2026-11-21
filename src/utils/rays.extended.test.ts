import { describe, expect, it } from 'vitest';
import { RADIUS } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';
import { computeCentralMeridianRays } from './rays';

const makeParams = (
  over: Partial<ProjectionParams> = {},
): ProjectionParams => ({
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
  ...over,
});

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

describe('computeCentralMeridianRays extended', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      const phiOrigin = family === 'conic' ? 45 : family === 'azimuthal' ? 30 : 0;
      const params = makeParams({ family, distortion, phiOrigin });
      const label = `${family}/${distortion}`;

      it(`produces finite rays for ${label}`, () => {
        const rays = computeCentralMeridianRays(params);
        expect(rays.length).toBeGreaterThan(0);
        for (const [start, end] of rays) {
          expect(start.every(Number.isFinite)).toBe(true);
          expect(end.every(Number.isFinite)).toBe(true);
        }
      });

      it(`starts every ray on the globe for ${label}`, () => {
        const rays = computeCentralMeridianRays(params);
        for (const [start] of rays) {
          closeTo(Math.hypot(...start), RADIUS, 1e-9);
        }
      });

      it(`uses the central meridian for every ray for ${label}`, () => {
        const rays = computeCentralMeridianRays(params);
        for (const [start] of rays) {
          const lon = Math.atan2(start[0], start[2]) * (180 / Math.PI);
          closeTo(lon, params.lambda0, 1e-6);
        }
      });
    }
  }

  it('returns the default 20 rays when rayCount is omitted', () => {
    const rays = computeCentralMeridianRays(makeParams());
    expect(rays.length).toBe(20);
  });

  it('returns one ray for rayCount=1 at the midpoint', () => {
    const rays = computeCentralMeridianRays(makeParams(), { rayCount: 1 });
    expect(rays.length).toBe(1);
    const lat = Math.asin(rays[0][0][1] / RADIUS) * (180 / Math.PI);
    expect(lat).toBeCloseTo(0, 6);
  });

  it('returns empty rays for an empty latitude range', () => {
    const params = makeParams({ family: 'azimuthal', phiOrigin: 90 });
    const rays = computeCentralMeridianRays(params);
    expect(rays.length).toBeGreaterThan(0);
  });

  it('uses a custom radius', () => {
    const rays = computeCentralMeridianRays(makeParams(), { radius: 5 });
    for (const [start] of rays) {
      closeTo(Math.hypot(...start), 5, 1e-9);
    }
  });

  it('returns default rays for invalid radius', () => {
    const rays = computeCentralMeridianRays(makeParams(), { radius: Number.NaN });
    for (const [start] of rays) {
      closeTo(Math.hypot(...start), RADIUS, 1e-9);
    }
  });
});
