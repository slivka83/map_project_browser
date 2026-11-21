import { describe, it, expect } from 'vitest';
import {
  CYLINDER_MIN_HEIGHT_FACTOR,
  MAP_SCALE,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import { computeAuxSurfaceParams } from './auxSurface';
import {
  fitLatitudeBand,
  getD3Projection,
  rayLatitudeRange,
} from './projection';
import { computeCentralMeridianRays } from './rays';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';
import type { ProjectionParams } from '../domain/projection';

const base: ProjectionParams = {
  family: 'cylindrical',
  distortion: 'equalArea',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
};

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

describe('computeCentralMeridianRays', () => {
  it('returns RAY_COUNT segments, each starting on the globe surface', () => {
    const rays = computeCentralMeridianRays(base);
    expect(rays).toHaveLength(RAY_COUNT);
    for (const [start] of rays) {
      closeTo(Math.hypot(start[0], start[1], start[2]), RADIUS, 1e-9);
    }
    const firstLat = (Math.asin(rays[0][0][1] / RADIUS) * 180) / Math.PI;
    const lastLat =
      (Math.asin(rays[rays.length - 1][0][1] / RADIUS) * 180) / Math.PI;
    closeTo(firstLat, -RAY_LAT_MAX, 1e-9);
    closeTo(lastLat, RAY_LAT_MAX, 1e-9);
  });

  it('keeps the fan inside the fitted conic band', () => {
    const params: ProjectionParams = {
      ...base,
      family: 'conic',
      phiOrigin: 45,
    };
    const range = rayLatitudeRange(params);
    expect(range).not.toBeNull();
    if (!range) return;
    const rays = computeCentralMeridianRays(params);
    for (const [start] of rays) {
      const lat = radToDeg(Math.asin(start[1] / RADIUS));
      expect(lat).toBeGreaterThanOrEqual(range.minLat - 1e-9);
      expect(lat).toBeLessThanOrEqual(range.maxLat + 1e-9);
    }
    const firstLat = radToDeg(Math.asin(rays[0][0][1] / RADIUS));
    const lastLat = radToDeg(
      Math.asin(rays[rays.length - 1][0][1] / RADIUS),
    );
    closeTo(firstLat, range.minLat, 1e-9);
    closeTo(lastLat, range.maxLat, 1e-9);
  });

  it('keeps the fan inside the fitted azimuthal cap', () => {
    const params: ProjectionParams = {
      ...base,
      family: 'azimuthal',
      phiOrigin: 90,
    };
    const range = rayLatitudeRange(params);
    expect(range).toEqual({ minLat: -10, maxLat: 85 });
    if (!range) return;
    const rays = computeCentralMeridianRays(params);
    for (const [start] of rays) {
      const lat = radToDeg(Math.asin(start[1] / RADIUS));
      expect(lat).toBeGreaterThanOrEqual(-10 - 1e-9);
      expect(lat).toBeLessThanOrEqual(range.maxLat + 1e-9);
    }
  });

  it('keeps cylindrical ray endpoints on the cylinder', () => {
    const scaleFactor = 0.9;
    const surface = computeAuxSurfaceParams({ ...base, scaleFactor });
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const rays = computeCentralMeridianRays({ ...base, scaleFactor });
    for (const [, end] of rays) {
      closeTo(radiusFromY(end), surface.radius, 1e-9);
      expect(Math.abs(end[1])).toBeLessThanOrEqual(
        surface.height / 2 + 1e-9,
      );
    }
  });

  it('keeps azimuthal ray endpoints in the tangent plane and inside its size', () => {
    const lambda0 = 15;
    const phiOrigin = 25;
    const surface = computeAuxSurfaceParams({
      ...base,
      family: 'azimuthal',
      lambda0,
      phiOrigin,
    });
    if (surface.kind !== 'plane') throw new Error('expected plane');
    const rays = computeCentralMeridianRays({
      ...base,
      family: 'azimuthal',
      lambda0,
      phiOrigin,
    });
    for (const [, end] of rays) {
      closeTo(dot(end, surface.normal), RADIUS, 1e-6);
      const delta: Vec3 = [
        end[0] - surface.center[0],
        end[1] - surface.center[1],
        end[2] - surface.center[2],
      ];
      expect(Math.hypot(delta[0], delta[1], delta[2])).toBeLessThanOrEqual(
        surface.size / 2 + 1e-6,
      );
    }
  });

  it('normalizes the stereographic ray scale to the tangent plane', () => {
    const params: ProjectionParams = {
      ...base,
      family: 'azimuthal',
      distortion: 'conformal',
      phiOrigin: 30,
    };
    const surface = computeAuxSurfaceParams({
      ...params,
      scaleFactor: 1,
    });
    if (surface.kind !== 'plane') throw new Error('expected plane');
    const rays = computeCentralMeridianRays(params);
    const projection = getD3Projection(params);
    const center = projection([0, 30]) as [number, number];
    const wpp = RADIUS / MAP_SCALE;

    for (const [start, end] of rays) {
      const lat = (Math.asin(start[1] / RADIUS) * 180) / Math.PI;
      const projected = projection([0, lat]) as [number, number];
      const delta: Vec3 = [
        end[0] - surface.center[0],
        end[1] - surface.center[1],
        end[2] - surface.center[2],
      ];
      const expected = Math.min(
        Math.abs(projected[1] - center[1]) * wpp,
        surface.size / 2,
      );
      closeTo(Math.hypot(delta[0], delta[1], delta[2]), expected, 1e-6);
    }
  });

  it('keeps conic ray endpoints on the cone', () => {
    const phiOrigin = 40;
    const surface = computeAuxSurfaceParams({
      ...base,
      family: 'conic',
      phiOrigin,
    });
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const rays = computeCentralMeridianRays({
      ...base,
      family: 'conic',
      phiOrigin,
    });
    for (const [, end] of rays) {
      const expectedRadius =
        Math.abs(surface.apexY - end[1]) * Math.tan(degToRad(phiOrigin));
      closeTo(radiusFromY(end), expectedRadius, 1e-6);
      expect(end[1]).toBeGreaterThanOrEqual(
        Math.min(surface.apexY, surface.baseY) - 1e-9,
      );
      expect(end[1]).toBeLessThanOrEqual(
        Math.max(surface.apexY, surface.baseY) + 1e-9,
      );
    }
  });

  it('maps conic projection distance to slant distance along the generator', () => {
    const phiOrigin = 40;
    const params: ProjectionParams = {
      ...base,
      family: 'conic',
      distortion: 'equidistant',
      phiOrigin,
    };
    const surface = computeAuxSurfaceParams(params);
    if (surface.kind !== 'cone') throw new Error('expected cone');

    const projection = getD3Projection(params);
    const center = projection([0, phiOrigin]) as [number, number];
    const wpp = RADIUS / MAP_SCALE;
    const rays = computeCentralMeridianRays(params);

    rays.forEach(([start, end]) => {
      const lat = radToDeg(Math.asin(start[1] / RADIUS));
      const projected = projection([0, lat]) as [number, number];
      const mapDistance = Math.abs(projected[1] - center[1]) * wpp;
      const axialDistance = Math.abs(end[1] - surface.tangentY);
      const towardsBase = projected[1] >= center[1];
      const maxAxial = towardsBase
        ? Math.abs(surface.tangentY - surface.baseY)
        : Math.abs(surface.apexY - surface.tangentY);
      closeTo(
        axialDistance,
        Math.min(
          mapDistance * Math.cos(surface.standardParallelRad),
          maxAxial,
        ),
        1e-6,
      );
    });
  });

  it('keeps southern conic ray endpoints on the southern cone', () => {
    const phiOrigin = -40;
    const surface = computeAuxSurfaceParams({
      ...base,
      family: 'conic',
      phiOrigin,
    });
    if (surface.kind !== 'cone') throw new Error('expected cone');
    expect(surface.sign).toBe(-1);
    const rays = computeCentralMeridianRays({
      ...base,
      family: 'conic',
      phiOrigin,
    });
    for (const [, end] of rays) {
      closeTo(
        radiusFromY(end),
        Math.abs(surface.apexY - end[1]) * Math.tan(degToRad(40)),
        1e-6,
      );
    }
  });

  it('handles a single requested ray and a custom count', () => {
    const single = computeCentralMeridianRays({ ...base, rayCount: 1 });
    expect(single).toHaveLength(1);
    closeTo(single[0][0][1], 0, 1e-9);

    const seven = computeCentralMeridianRays({ ...base, rayCount: 7 });
    expect(seven).toHaveLength(7);

    const fallback = computeCentralMeridianRays({
      ...base,
      rayCount: Number.POSITIVE_INFINITY,
    });
    expect(fallback).toHaveLength(RAY_COUNT);
  });

  it('holds the whole fitted Mercator band without clamping', () => {
    const params: ProjectionParams = { ...base, distortion: 'conformal' };
    const surface = computeAuxSurfaceParams(params);
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const rays = computeCentralMeridianRays(params);
    const projection = getD3Projection(params);
    const equator = projection([0, 0]) as [number, number];

    // The ±85° Mercator band is far taller than the minimum cylinder: its
    // extremes used to be pressed onto the rim. Every endpoint must now be the
    // projection's own y, exactly.
    expect(Math.abs(surface.height)).toBeGreaterThan(
      CYLINDER_MIN_HEIGHT_FACTOR * RADIUS,
    );
    let widest = 0;
    for (const [start, end] of rays) {
      const lat = radToDeg(Math.asin(clamp(start[1] / RADIUS, -1, 1)));
      const projected = projection([0, lat]) as [number, number];
      const expected = -((projected[1] - equator[1]) * RADIUS) / MAP_SCALE;
      closeTo(end[1], expected, 1e-6);
      widest = Math.max(widest, Math.abs(end[1]));
    }
    expect(widest).toBeGreaterThan(
      (CYLINDER_MIN_HEIGHT_FACTOR * RADIUS) / 2,
    );
    expect(widest).toBeLessThan(surface.height / 2);
  });

  it('never clamps a conic ray onto the base rim', () => {
    for (const phiOrigin of [10, 15, 45, 85, -15, -45]) {
      for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
        const label = `${phiOrigin}/${distortion}`;
        const params: ProjectionParams = {
          ...base,
          family: 'conic',
          distortion,
          phiOrigin,
        };
        const surface = computeAuxSurfaceParams(params);
        if (surface.kind !== 'cone') throw new Error(`expected cone ${label}`);
        const low = Math.min(surface.baseY, surface.apexY);
        const high = Math.max(surface.baseY, surface.apexY);

        const rays = computeCentralMeridianRays(params);
        expect(rays.length).toBeGreaterThan(1);
        for (const [, end] of rays) {
          // A clamped endpoint would sit exactly on one of the bounds.
          expect(end[1], label).toBeGreaterThan(low);
          expect(end[1], label).toBeLessThan(high);
        }
      }
    }
  });

  it('follows lambda0 and the world convention', () => {
    const rays = computeCentralMeridianRays({ ...base, lambda0: 90 });
    for (const [start, end] of rays) {
      closeTo(Math.atan2(start[0], start[2]), Math.PI / 2, 1e-9);
      closeTo(Math.atan2(end[0], end[2]), Math.PI / 2, 1e-9);
      expect(start[0]).toBeGreaterThan(0);
    }
  });

  it('uses the requested world radius for the fan', () => {
    const rays = computeCentralMeridianRays({ ...base, radius: 2.5 });
    for (const [start] of rays) {
      closeTo(Math.hypot(start[0], start[1], start[2]), 2.5, 1e-9);
    }
  });

  it('keeps every endpoint finite for all family × distortion combinations', () => {
    const families = ['cylindrical', 'conic', 'azimuthal'] as const;
    const distortions = ['conformal', 'equalArea', 'equidistant'] as const;
    const parallels = [0, 5, 10, 45, 85, 90, -5, -10, -45, -85, -90];
    for (const family of families) {
      for (const distortion of distortions) {
        for (const phiOrigin of parallels) {
          const rays = computeCentralMeridianRays({
            ...base,
            family,
            distortion,
            phiOrigin,
          });
          for (const [start, end] of rays) {
            for (const point of [start, end]) {
              for (const value of point) {
                expect(
                  Number.isFinite(value),
                  `${family}/${distortion}/${phiOrigin}`,
                ).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  it('uses the clamped parallel as the cylindrical ray anchor', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      const at90 = computeCentralMeridianRays({
        ...base,
        family: 'cylindrical',
        distortion,
        phiOrigin: 90,
      });
      const at85 = computeCentralMeridianRays({
        ...base,
        family: 'cylindrical',
        distortion,
        phiOrigin: 85,
      });
      expect(at90).toEqual(at85);
    }
  });

  it('uses the clamped standard parallel as the conic ray anchor', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      const at90 = computeCentralMeridianRays({
        ...base,
        family: 'conic',
        distortion,
        phiOrigin: 90,
      });
      const at85 = computeCentralMeridianRays({
        ...base,
        family: 'conic',
        distortion,
        phiOrigin: 85,
      });
      expect(at90).toEqual(at85);
    }
  });

  it('normalizes out-of-range direct inputs', () => {
    const clamped = computeCentralMeridianRays({
      ...base,
      family: 'conic',
      distortion: 'conformal',
      lambda0: 300,
      phiOrigin: -120,
      scaleFactor: 5,
    });
    const expected = computeCentralMeridianRays({
      ...base,
      family: 'conic',
      distortion: 'conformal',
      lambda0: 180,
      phiOrigin: -90,
      scaleFactor: 1.1,
    });
    expect(clamped).toEqual(expected);
  });

  it('falls back to a sensible ray count and radius for invalid extras', () => {
    const rays = computeCentralMeridianRays({
      ...base,
      radius: Number.NaN,
      rayCount: Number.NaN,
    });
    expect(rays).toHaveLength(RAY_COUNT);
    for (const [start] of rays) {
      closeTo(Math.hypot(start[0], start[1], start[2]), RADIUS, 1e-9);
    }

    const zeroRadius = computeCentralMeridianRays({
      ...base,
      radius: 0,
      rayCount: -3,
    });
    expect(zeroRadius).toHaveLength(1);
    closeTo(Math.hypot(zeroRadius[0][0][0], zeroRadius[0][0][1], zeroRadius[0][0][2]), RADIUS, 1e-9);
  });

  it('starts rays on the globe surface, not on a light source', () => {
    const params = { ...base, family: 'conic' as const, phiOrigin: 45 };
    const rays = computeCentralMeridianRays(params);
    for (const [start] of rays) {
      closeTo(Math.hypot(start[0], start[1], start[2]), RADIUS, 1e-9);
    }
    // The fan is limited to the fitted conic band, and its endpoints still
    // use the true globe latitudes (not a shifted light-source position).
    const range = rayLatitudeRange(params);
    expect(range).not.toBeNull();
    if (!range) return;
    expect(range.minLat).toBeGreaterThan(-RAY_LAT_MAX);
    const first = lonLatToVec3(0, range.minLat, RADIUS);
    const last = lonLatToVec3(0, range.maxLat, RADIUS);
    for (let i = 0; i < 3; i++) {
      closeTo(rays[0][0][i], first[i], 1e-9);
      closeTo(rays[rays.length - 1][0][i], last[i], 1e-9);
    }
  });

  it('has a non-empty, pole-free range for every reachable parameter set', () => {
    // The contract of rayLatitudeRange: whenever the fitted region overlaps
    // the pole-free band (always, given the current fit spans), the fan
    // covers exactly that intersection — never a made-up full range.
    const families = ['cylindrical', 'conic', 'azimuthal'] as const;
    for (const family of families) {
      for (let phiOrigin = -90; phiOrigin <= 90; phiOrigin += 5) {
        const params: ProjectionParams = { ...base, family, phiOrigin };
        const range = rayLatitudeRange(params);
        expect(range, `${family}/${phiOrigin}`).not.toBeNull();
        if (!range) continue;
        expect(range.minLat, `${family}/${phiOrigin}`).toBeGreaterThanOrEqual(
          -RAY_LAT_MAX,
        );
        expect(range.maxLat, `${family}/${phiOrigin}`).toBeLessThanOrEqual(
          RAY_LAT_MAX,
        );
        expect(range.minLat).toBeLessThan(range.maxLat);
        // Inside the fitted region itself: a latitude band, or the
        // central-meridian slice of the azimuthal cap.
        if (family === 'azimuthal') {
          expect(range.minLat).toBeGreaterThanOrEqual(phiOrigin - 100);
          expect(range.maxLat).toBeLessThanOrEqual(phiOrigin + 100);
        } else if (family === 'conic' && Math.abs(phiOrigin) >= 10) {
          const band = fitLatitudeBand(params);
          expect(band).not.toBeNull();
          if (!band) continue;
          expect(range.minLat).toBeGreaterThanOrEqual(band.minLat);
          expect(range.maxLat).toBeLessThanOrEqual(band.maxLat);
        }
      }
    }
  });
});
