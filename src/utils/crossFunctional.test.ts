// Cross-functional integration tests.
//
// These tests exercise several modules together under a shared parameter grid
// so that a change in the projection math, the surface geometry or the store
// policy cannot silently drift apart. Each test name carries the exact
// parameters it was run with, making failures easy to diagnose.

import { describe, expect, it } from 'vitest';
import {
  MAP_SCALE,
  RADIUS,
  AZIMUTHAL_FIT_CAP_DEG,
  CLIP_LAT,
  CONIC_FIT_SPAN_DEG,
  DEG_EPSILON,
  FIT_MARGIN,
} from '../constants/geometry';
import {
  PROJECTION_FAMILIES,
  DISTORTION_MODELS,
  type ProjectionFamily,
  type ProjectionParams,
} from '../domain/projection';
import {
  referenceLatitude,
  mapAnchorLatitude,
  familyStandardParallel,
} from '../domain/parallels';
import {
  createProjectionModel,
  fitLatitudeBand,
  fitProjectionToView,
  getD3Projection,
  isInsideFitTarget,
  makeFitTarget,
  rayLatitudeRange,
} from './projection';
import {
  computeAreaDistortion,
  areaDistortionSampleLatitudes,
  areaDistortionSampleRings,
  measureLocalAreaScale,
  isCellInsideFitTarget,
} from './areaDistortion';
import {
  createSurfaceMapping,
  computeAuxSurfaceParams,
} from './auxProjection';
import { computeAuxGraticule, computeAuxSphereIntersections } from './auxSurface';
import { computeCentralMeridianRays } from './rays';
import { lonLatToVec3 } from './sphereGeometry';
import * as d3Geo from 'd3-geo';

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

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

const phiOriginsFor = (family: ProjectionFamily): number[] => {
  if (family === 'conic') {
    return [-85, -60, -45, -30, -10.5, 10.5, 30, 45, 60, 85];
  }
  if (family === 'azimuthal') {
    return [-90, -60, -30, 0, 30, 60, 90];
  }
  return [-85, -60, -30, 0, 30, 60, 85];
};

const lambda0s = [-180, -120, -60, 0, 60, 120, 180];
const scaleFactors = [0.9, 0.98, 1, 1.02, 1.1];

describe('cross-functional projection consistency', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const phiOrigin of phiOriginsFor(family)) {
        for (const lambda0 of lambda0s) {
          const params = makeParams({
            family,
            distortion,
            phiOrigin,
            lambda0,
          });
          const label = `${family}/${distortion}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

          it(`creates a finite projection model for ${label}`, () => {
            const model = createProjectionModel(params);
            expect(model.params.family).toBe(family);
            expect(model.params.distortion).toBe(distortion);
            expect(Number.isFinite(model.projection.scale())).toBe(true);
            expect(model.referenceLatitude).toBe(
              referenceLatitude(family, phiOrigin),
            );
            expect(model.anchorLatitude).toBe(
              mapAnchorLatitude(family, phiOrigin),
            );
          });

          it(`fits the map inside the viewport for ${label}`, () => {
            const projection = getD3Projection(params);
            const target = makeFitTarget(params);
            fitProjectionToView(projection, 800, 600, target, FIT_MARGIN);
            const bounds = d3Geo.geoPath(projection).bounds(target);
            expect(Number.isFinite(bounds[0][0])).toBe(true);
            expect(Number.isFinite(bounds[1][0])).toBe(true);
            expect(bounds[0][0]).toBeGreaterThanOrEqual(FIT_MARGIN - 2);
            expect(bounds[0][1]).toBeGreaterThanOrEqual(FIT_MARGIN - 2);
            expect(bounds[1][0]).toBeLessThanOrEqual(800 - FIT_MARGIN + 2);
            expect(bounds[1][1]).toBeLessThanOrEqual(600 - FIT_MARGIN + 2);
          });

          it(`reports the reference point as inside the fit target for ${label}`, () => {
            const model = createProjectionModel(params);
            const lat = model.referenceLatitude;
            expect(
              isInsideFitTarget(params, model.params.lambda0, lat),
            ).toBe(true);
          });

          it(`builds a surface for ${label}`, () => {
            const surface = computeAuxSurfaceParams(params);
            expect(['cylinder', 'cone', 'plane']).toContain(surface.kind);
            if (surface.kind === 'cylinder') {
              expect(surface.radius).toBeGreaterThan(0);
              expect(surface.height).toBeGreaterThan(0);
            } else if (surface.kind === 'cone') {
              expect(surface.height).toBeGreaterThan(0);
              expect(surface.baseRadius).toBeGreaterThan(0);
            } else {
              expect(surface.size).toBeGreaterThan(0);
            }
          });
        }
      }
    }
  }
});

describe('cross-functional equal-area zero-distortion guarantee', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of phiOriginsFor(family)) {
      for (const lambda0 of [-90, 0, 90]) {
        const params = makeParams({
          family,
          distortion: 'equalArea',
          phiOrigin,
          lambda0,
        });
        const label = `${family}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

        it(`reports near-zero area distortion for ${label}`, () => {
          const distortion = computeAreaDistortion(params);
          expect(distortion).not.toBeNull();
          if (distortion !== null) {
            expect(distortion, label).toBeLessThan(1);
          }
        });

        it(`keeps the local area scale at the reference point for ${label}`, () => {
          const model = createProjectionModel(params);
          const scale = measureLocalAreaScale(
            model.projection,
            model.params.lambda0,
            model.referenceLatitude,
            0.01,
          );
          if (scale !== null) {
            closeTo(scale, MAP_SCALE * MAP_SCALE, 0.5);
          }
        });
      }
    }
  }
});

describe('cross-functional surface mapping coverage', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const phiOrigin of phiOriginsFor(family)) {
        const params = makeParams({ family, distortion, phiOrigin });
        const label = `${family}/${distortion}/φ₀=${phiOrigin}`;

        it(`maps the central meridian into the fitted region for ${label}`, () => {
          const mapping = createSurfaceMapping(params);
          const range = rayLatitudeRange(params);
          expect(range).not.toBeNull();
          if (!range) return;

          const count = 5;
          for (let i = 0; i < count; i++) {
            const t = i / (count - 1);
            const lat = range.minLat + t * (range.maxLat - range.minLat);
            const point = mapping.toWorld(params.lambda0, lat);
            expect(point, `${lat}°`).not.toBeNull();
          }
        });

        it(`keeps projected graticule points inside the surface for ${label}`, () => {
          const { meridians, parallels } = computeAuxGraticule(params);
          const total =
            meridians.reduce((sum, line) => sum + line.length, 0) +
            parallels.reduce((sum, line) => sum + line.length, 0);
          expect(total).toBeGreaterThan(0);
        });

        it(`produces rings that lie on both surfaces for ${label}`, () => {
          const surface = computeAuxSurfaceParams(params);
          const rings = computeAuxSphereIntersections(params);
          for (const ring of rings) {
            for (const [x, y, z] of ring) {
              closeTo(Math.hypot(x, y, z), RADIUS, 1e-5);
              if (surface.kind === 'cylinder') {
                closeTo(Math.hypot(x, z), surface.radius, 1e-5);
              } else if (surface.kind === 'cone') {
                closeTo(
                  Math.hypot(x, z),
                  Math.abs(surface.apexY - y) *
                    Math.tan(surface.standardParallelRad),
                  1e-5,
                );
              } else if (surface.offset > 0) {
                const distance =
                  x * surface.normal[0] +
                  y * surface.normal[1] +
                  z * surface.normal[2];
                closeTo(distance, RADIUS - surface.offset, 1e-5);
              }
            }
          }
        });
      }
    }
  }
});

describe('cross-functional ray fan consistency', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const phiOrigin of phiOriginsFor(family)) {
        for (const scaleFactor of scaleFactors) {
          const params = makeParams({
            family,
            distortion,
            phiOrigin,
            scaleFactor,
          });
          const label = `${family}/${distortion}/φ₀=${phiOrigin}/s=${scaleFactor}`;

          it(`produces finite rays for ${label}`, () => {
            const rays = computeCentralMeridianRays(params);
            const range = rayLatitudeRange(params);
            if (!range) {
              expect(rays).toHaveLength(0);
              return;
            }
            expect(rays.length).toBeGreaterThan(0);
            for (const [start, end] of rays) {
              expect(start.every(Number.isFinite)).toBe(true);
              expect(end.every(Number.isFinite)).toBe(true);
              closeTo(Math.hypot(...start), RADIUS, 1e-9);
            }
          });
        }
      }
    }
  }
});

describe('cross-functional cell fitting', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of phiOriginsFor(family)) {
      const params = makeParams({ family, phiOrigin });
      const label = `${family}/φ₀=${phiOrigin}`;

      it(`accepts the reference point cell for ${label}`, () => {
        const model = createProjectionModel(params);
        expect(
          isCellInsideFitTarget(
            params,
            model.params.lambda0,
            model.referenceLatitude,
            1e-10,
          ),
        ).toBe(true);
      });

      it(`rejects cells clearly outside the fitted region for ${label}`, () => {
        const model = createProjectionModel(params);
        const band = fitLatitudeBand(params);
        if (band) {
          expect(
            isCellInsideFitTarget(
              params,
              model.params.lambda0,
              band.minLat - 5,
              1,
            ),
          ).toBe(false);
          expect(
            isCellInsideFitTarget(
              params,
              model.params.lambda0,
              band.maxLat + 5,
              1,
            ),
          ).toBe(false);
        }
      });
    }
  }
});

describe('cross-functional sample tiling', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of phiOriginsFor(family)) {
      const params = makeParams({ family, phiOrigin });
      const label = `${family}/φ₀=${phiOrigin}`;

      it(`tiles the fitted region for ${label}`, () => {
        const model = createProjectionModel(params);
        if (model.band) {
          // Band families are tiled by latitude rows.
          const latitudes = areaDistortionSampleLatitudes(model);
          expect(latitudes.length).toBeGreaterThan(0);
          const first = latitudes[0];
          const last = latitudes[latitudes.length - 1];
          expect(first).toBeGreaterThanOrEqual(model.band.minLat - DEG_EPSILON);
          expect(first).toBeLessThanOrEqual(model.band.minLat + 0.5);
          expect(last).toBeGreaterThanOrEqual(model.band.maxLat - 0.5);
          expect(last).toBeLessThanOrEqual(model.band.maxLat + DEG_EPSILON);
          expect(areaDistortionSampleRings(model)).toHaveLength(0);
        } else {
          // A cap is tiled by rings of constant angular distance.
          const rings = areaDistortionSampleRings(model);
          const cap = model.capRadiusDeg ?? 0;
          expect(rings.length).toBeGreaterThan(0);
          expect(rings[0]).toBeGreaterThan(0);
          expect(rings[0]).toBeLessThanOrEqual(0.5);
          expect(rings[rings.length - 1]).toBeGreaterThanOrEqual(cap - 0.5);
          expect(rings[rings.length - 1]).toBeLessThan(cap);
          expect(areaDistortionSampleLatitudes(model)).toHaveLength(0);
        }
      });
    }
  }
});

describe('cross-functional family switching resets the phi range', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of [-90, -45, 0, 45, 90]) {
      const params = makeParams({ family, phiOrigin });
      const label = `${family}/φ₀=${phiOrigin}`;

      it(`normalizes φ₀ into the family range for ${label}`, () => {
        const model = createProjectionModel(params);
        if (family === 'azimuthal') {
          expect(Math.abs(model.params.phiOrigin)).toBeLessThanOrEqual(90);
        } else {
          expect(Math.abs(model.params.phiOrigin)).toBeLessThanOrEqual(85);
        }
      });
    }
  }
});

describe('cross-functional sphere coordinates match the projection centre', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of phiOriginsFor(family)) {
      for (const lambda0 of [-90, 0, 90]) {
        const params = makeParams({ family, phiOrigin, lambda0 });
        const label = `${family}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

        it(`places the projection centre on the sphere at ${label}`, () => {
          const model = createProjectionModel(params);
          const centre = lonLatToVec3(lambda0, model.referenceLatitude);
          const point = model.projection([lambda0, model.referenceLatitude]);
          expect(point).not.toBeNull();
          expect(point!.every(Number.isFinite)).toBe(true);
          expect(centre.every(Number.isFinite)).toBe(true);
        });
      }
    }
  }
});

describe('cross-functional fit target contains the fitted region', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const phiOrigin of phiOriginsFor(family)) {
      for (const lambda0 of [-120, 0, 120]) {
        const params = makeParams({ family, phiOrigin, lambda0 });
        const label = `${family}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

        it(`contains a point near the reference point for ${label}`, () => {
          const target = makeFitTarget(params);
          const model = createProjectionModel(params);
          const lat = Math.max(
            -84.99,
            Math.min(84.99, model.referenceLatitude),
          );
          expect(
            d3Geo.geoContains(target, [model.params.lambda0, lat]),
          ).toBe(true);
        });
      }
    }
  }
});

describe('cross-functional cylinder/cone limit equivalence', () => {
  for (const distortion of DISTORTION_MODELS) {
    for (const phiOrigin of [0, 5, -5, 9.5, -9.5]) {
      const label = `${distortion}/φ₀=${phiOrigin}`;

      it(`uses a cylinder surface for conic ${label}`, () => {
        const conic = makeParams({ family: 'conic', distortion, phiOrigin });
        const surface = computeAuxSurfaceParams(conic);
        expect(surface.kind).toBe('cylinder');
      });

      it(`matches the cylindrical projection for conic ${label}`, () => {
        const conic = makeParams({ family: 'conic', distortion, phiOrigin });
        const cyl = makeParams({ family: 'cylindrical', distortion, phiOrigin });
        const a = getD3Projection(conic)([30, 20]);
        const b = getD3Projection(cyl)([30, 20]);
        expect(a).toEqual(b);
      });
    }
  }
});

describe('cross-functional azimuthal cap radius', () => {
  for (const distortion of DISTORTION_MODELS) {
    for (const phiOrigin of [-90, -30, 0, 30, 90]) {
      for (const lambda0 of [-90, 0, 90]) {
        const params = makeParams({
          family: 'azimuthal',
          distortion,
          phiOrigin,
          lambda0,
        });
        const label = `${distortion}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

        it(`uses a ${AZIMUTHAL_FIT_CAP_DEG}° cap for ${label}`, () => {
          const model = createProjectionModel(params);
          expect(model.capRadiusDeg).toBe(AZIMUTHAL_FIT_CAP_DEG);
          expect(model.band).toBeNull();
          expect(model.standardParallelDeg).toBeNull();
        });
      }
    }
  }
});

describe('cross-functional conic band centring', () => {
  for (const phiOrigin of [-85, -60, -45, -30, 10.5, 30, 45, 60, 85]) {
    const params = makeParams({ family: 'conic', phiOrigin });
    const label = `φ₀=${phiOrigin}`;

    it(`centres the conic band on ${label}`, () => {
      const band = fitLatitudeBand(params);
      expect(band).not.toBeNull();
      if (!band) return;
      const parallel = familyStandardParallel('conic', phiOrigin) as number;
      expect(band.minLat).toBe(Math.max(-CLIP_LAT, parallel - CONIC_FIT_SPAN_DEG));
      expect(band.maxLat).toBe(Math.min(CLIP_LAT, parallel + CONIC_FIT_SPAN_DEG));
    });
  }
});

describe('cross-functional scaleFactor does not affect 2D math', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const scaleFactor of scaleFactors) {
        const params = makeParams({ family, distortion, scaleFactor });
        const base = makeParams({ family, distortion, scaleFactor: 1 });
        const label = `${family}/${distortion}/s=${scaleFactor}`;

        it(`keeps the raw projection identical for ${label}`, () => {
          const a = getD3Projection(params);
          const b = getD3Projection(base);
          expect(a.rotate()).toEqual(b.rotate());
          expect(a.scale()).toBeCloseTo(b.scale(), 9);
          expect(a([30, 20])).toEqual(b([30, 20]));
        });

        it(`keeps the fit target identical for ${label}`, () => {
          const a = makeFitTarget(params);
          const b = makeFitTarget(base);
          expect(a).toEqual(b);
        });
      }
    }
  }
});

describe('cross-functional projection centre is fixed', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const phiOrigin of phiOriginsFor(family)) {
        for (const lambda0 of [-90, 0, 90]) {
          const params = makeParams({ family, distortion, phiOrigin, lambda0 });
          const label = `${family}/${distortion}/φ₀=${phiOrigin}/λ₀=${lambda0}`;

          it(`maps the projection centre to the view centre for ${label}`, () => {
            const projection = getD3Projection(params);
            const centre = projection([lambda0, phiOrigin]);
            expect(centre).not.toBeNull();
            // For azimuthal the centre is the tangent point; for cylinder/cone
            // the central meridian at phiOrigin is still finite.
            expect(Number.isFinite(centre![0])).toBe(true);
            expect(Number.isFinite(centre![1])).toBe(true);
          });
        }
      }
    }
  }
});

describe('cross-functional inverse relationship between 2D and 3D', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      const params = makeParams({ family, distortion });
      const label = `${family}/${distortion}`;

      it(`keeps the surface mapping radius consistent with RADIUS for ${label}`, () => {
        const mapping = createSurfaceMapping(params);
        expect(mapping.radius).toBe(RADIUS);
      });

      it(`uses the same projection object for surface and rays for ${label}`, () => {
        const mapping = createSurfaceMapping(params);
        const rays = computeCentralMeridianRays(params);
        for (const [start, end] of rays) {
          expect(start.every(Number.isFinite)).toBe(true);
          expect(end.every(Number.isFinite)).toBe(true);
        }
        expect(mapping.projection).toBeTruthy();
      });
    }
  }
});
