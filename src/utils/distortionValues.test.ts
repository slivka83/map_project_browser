// «Искажение площади: NN%» is checked against closed-form integrals, and the 3D
// scene for internal agreement.
//
// These are the numbers the map actually displays, so they must not drift: a
// change in the sampler, in a projection or in the fitted region would move
// them silently. Every expectation is computed from the projection's own
// analytic scale factors, independently of the metric's implementation.

import { describe, expect, it } from 'vitest';
import { RADIUS, degToRad } from '../constants/geometry';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
import { computeAreaDistortion } from './areaDistortion';
import { createSceneGeometry } from './sceneGeometry';

const FAMILIES: ProjectionFamily[] = ['cylindrical', 'conic', 'azimuthal'];
const MODELS: DistortionModel[] = ['conformal', 'equalArea', 'equidistant'];

const params = (
  family: ProjectionFamily,
  distortion: DistortionModel,
  phiOrigin = 0,
): ProjectionParams => ({ family, distortion, lambda0: 0, phiOrigin, scaleFactor: 1 });

const withinOnePercent = (actual: number | null, expected: number) => {
  expect(actual).not.toBeNull();
  expect(Math.abs((actual as number) - expected) / expected).toBeLessThan(0.01);
};

/** Area-weighted mean of |f(θ) − 1| over a spherical cap of radius `cap`. */
function capMean(f: (theta: number) => number, cap: number): number {
  const steps = 20000;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < steps; i++) {
    const mid = (cap * (i + 0.5)) / steps;
    const weight = Math.sin(mid) * (cap / steps);
    numerator += weight * Math.abs(f(mid) - 1);
    denominator += weight;
  }
  return (numerator / denominator) * 100;
}

/** Area-weighted mean of |f(φ) − 1| over a latitude band. */
function bandMean(
  f: (lat: number) => number,
  minLat: number,
  maxLat: number,
): number {
  const steps = 20000;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < steps; i++) {
    const south = minLat + ((maxLat - minLat) * i) / steps;
    const north = minLat + ((maxLat - minLat) * (i + 1)) / steps;
    const weight = Math.sin(degToRad(north)) - Math.sin(degToRad(south));
    numerator += weight * Math.abs(f((south + north) / 2) - 1);
    denominator += weight;
  }
  return (numerator / denominator) * 100;
}

describe('the area-distortion metric matches closed forms', () => {
  it('reports 214% for Mercator over the ±85° band', () => {
    // Area scale sec²φ, so the mean of tan²φ weighted by cos φ is
    // (ln|sec φ + tan φ| − sin φ) / sin φ at the band edge.
    const phi = degToRad(85);
    const expected =
      (100 * (Math.log(1 / Math.cos(phi) + Math.tan(phi)) - Math.sin(phi))) /
      Math.sin(phi);
    withinOnePercent(
      computeAreaDistortion(params('cylindrical', 'conformal', 0)),
      expected,
    );
  });

  it('reports ~0% for every equal-area model', () => {
    for (const family of FAMILIES) {
      const value = computeAreaDistortion(
        params(family, 'equalArea', family === 'azimuthal' ? 25 : 45),
      );
      expect(value).not.toBeNull();
      expect(value as number).toBeLessThan(0.01);
    }
  });

  it('reports 142% for stereographic over its 100° cap', () => {
    // Both linear scales are sec²(θ/2), so the area scale is sec⁴(θ/2).
    withinOnePercent(
      computeAreaDistortion(params('azimuthal', 'conformal', 25)),
      capMean((t) => Math.pow(1 / Math.cos(t / 2), 4), degToRad(100)),
    );
  });

  it('reports 29.8% for azimuthal equidistant over its 100° cap', () => {
    // Radial scale 1, azimuthal scale θ/sin θ, so the area scale is θ/sin θ.
    withinOnePercent(
      computeAreaDistortion(params('azimuthal', 'equidistant', 25)),
      capMean((t) => t / Math.sin(t), degToRad(100)),
    );
  });

  it('reports 77.7% and 23.8% for the tangent conic models at φ₀ = 45°', () => {
    // Cone constant n = sin φ₀; both linear scales are n·ρ / cos φ.
    const phi0 = 45;
    const n = Math.sin(degToRad(phi0));
    const areaScale = (phi: number, model: DistortionModel): number => {
      const cosPhi = Math.cos(degToRad(phi));
      if (model === 'conformal') {
        const rho =
          (Math.cos(degToRad(phi0)) / n) *
          Math.pow(
            Math.tan(Math.PI / 4 + degToRad(phi0) / 2) /
             Math.tan(Math.PI / 4 + degToRad(phi) / 2), n,
          );
        const linear = (rho * n) / cosPhi;
        return linear * linear;
      }
      const rho =
        Math.cos(degToRad(phi0)) / n + degToRad(phi0) - degToRad(phi);
      return (rho * n) / cosPhi;
    };

    // The conic band is φ₀ ± 75°, clipped to ±85°.
    const minLat = Math.max(-85, phi0 - 75);
    const maxLat = Math.min(85, phi0 + 75);
    for (const model of ['conformal', 'equidistant'] as const) {
      withinOnePercent(
        computeAreaDistortion(params('conic', model, phi0)),
        bandMean((lat) => areaScale(lat, model), minLat, maxLat),
      );
    }
  });
});

describe('the 3D scene geometry', () => {
  interface SurfaceLike {
    kind: string;
    radius?: number;
    apexY?: number;
    standardParallelRad?: number;
    center?: [number, number, number];
    normal?: [number, number, number];
    offset?: number;
  }

  const onSurface = (
    surface: SurfaceLike,
    point: [number, number, number],
  ): boolean => {
    if (surface.kind === 'cylinder') {
      return Math.abs(Math.hypot(point[0], point[2]) - surface.radius!) < 1e-6;
    }
    if (surface.kind === 'cone') {
      return (
        Math.abs(
          Math.hypot(point[0], point[2]) -
            Math.abs(surface.apexY! - point[1]) *
              Math.tan(surface.standardParallelRad!),
        ) < 1e-6
      );
    }
    const c = surface.center!;
    const nrm = surface.normal!;
    const off = surface.offset ?? 0;
    const d = [
      point[0] - (c[0] - nrm[0] * off),
      point[1] - (c[1] - nrm[1] * off),
      point[2] - (c[2] - nrm[2] * off),
    ];
    return Math.abs(d[0] * nrm[0] + d[1] * nrm[1] + d[2] * nrm[2]) < 1e-6;
  };

  it('draws every layer on the same surface and globe', () => {
    for (const family of FAMILIES) {
      for (const distortion of MODELS) {
        const scene = createSceneGeometry(params(family, distortion, 45));

        // One model, one surface — shared by all three layers.
        expect(scene.params).toEqual(scene.model.params);
        expect(scene.mapping.surface).toBe(scene.surface);

        for (const line of [
          ...scene.graticule.meridians,
          ...scene.graticule.parallels,
        ]) {
          expect(line.length).toBeGreaterThan(1);
          for (const point of line) {
            expect(Number.isFinite(point[0])).toBe(true);
            expect(onSurface(scene.surface as SurfaceLike, point)).toBe(true);
          }
        }

        for (const ring of scene.rings) {
          for (const point of ring) {
            expect(Math.hypot(point[0], point[1], point[2])).toBeCloseTo(
              RADIUS,
              6,
            );
          }
        }

        expect(scene.rays.length).toBeGreaterThan(1);
        for (const [start, end] of scene.rays) {
          expect(Math.hypot(start[0], start[1], start[2])).toBeCloseTo(
            RADIUS,
            6,
          );
          expect(onSurface(scene.surface as SurfaceLike, end)).toBe(true);
        }
      }
    }
  });
});
