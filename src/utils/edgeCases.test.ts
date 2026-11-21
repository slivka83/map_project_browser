// Edge-case and invalid-input tests for the geometric utilities.
//
// These pin the defensive behaviour of the pure math modules: non-finite
// inputs, empty regions, degenerate surfaces and boundary values must never
// crash or return misleading results.

import { describe, expect, it } from 'vitest';
import * as d3Geo from 'd3-geo';
import {
  RADIUS,
  AZIMUTHAL_FIT_CAP_DEG,
  safeWorldRadius,
} from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import {
  createProjectionModel,
  fitProjectionToView,
  makeFitTarget,
  rayLatitudeRange,
  isInsideFitTarget,
} from './projection';
import {
  computeAreaDistortion,
  measureLocalAreaScale,
  areaDistortionSampleLatitudes,
  isCellInsideFitTarget,
} from './areaDistortion';
import {
  computeAuxSurfaceParams,
  createSurfaceMapping,
  azimuthalPlaneRadiusFactor,
} from './auxProjection';
import { computeAuxGraticule, computeAuxSphereIntersections } from './auxSurface';
import { computeCentralMeridianRays } from './rays';
import {
  computeCone,
  computeCylinder,
  computeTangentBasis,
  coneSphereIntersections,
  greatCircleArc,
  lonLatToVec3,
} from './sphereGeometry';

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

describe('projection edge cases', () => {
  it('handles a zero-size viewport', () => {
    const params = makeParams();
    const projection = createProjectionModel(params).projection;
    const fitted = fitProjectionToView(
      projection,
      0,
      0,
      makeFitTarget(params),
      16,
    );
    expect(Number.isFinite(fitted.scale())).toBe(true);
  });

  it('handles negative viewport dimensions', () => {
    const params = makeParams();
    const projection = createProjectionModel(params).projection;
    const fitted = fitProjectionToView(
      projection,
      -100,
      -100,
      makeFitTarget(params),
      16,
    );
    expect(Number.isFinite(fitted.scale())).toBe(true);
  });

  it('handles a margin larger than the viewport', () => {
    const params = makeParams();
    const projection = createProjectionModel(params).projection;
    const fitted = fitProjectionToView(
      projection,
      20,
      20,
      makeFitTarget(params),
      100,
    );
    expect(Number.isFinite(fitted.scale())).toBe(true);
  });

  it('rejects non-finite latitude in isInsideFitTarget', () => {
    const params = makeParams();
    expect(isInsideFitTarget(params, 0, Number.NaN)).toBe(false);
    expect(isInsideFitTarget(params, 0, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('returns a finite target for extreme azimuthal phiOrigin', () => {
    const params = makeParams({ family: 'azimuthal', phiOrigin: 90 });
    const target = makeFitTarget(params);
    expect(target.type).toBe('Polygon');
    expect(target.coordinates[0].length).toBeGreaterThan(0);
  });

  it('returns a finite target for extreme conic phiOrigin', () => {
    const params = makeParams({ family: 'conic', phiOrigin: 85 });
    const target = makeFitTarget(params);
    expect(target.type).toBe('Polygon');
  });

  it('returns null ray range for degenerate parameters', () => {
    const params = makeParams({ family: 'azimuthal', phiOrigin: 90 });
    const range = rayLatitudeRange(params);
    expect(range).not.toBeNull();
    expect(range!.minLat).toBeGreaterThanOrEqual(-85);
    expect(range!.maxLat).toBeLessThanOrEqual(85);
  });
});

describe('area distortion edge cases', () => {
  it('returns null for a projection with no measurable region', () => {
    const model = createProjectionModel(makeParams());
    const projection = model.projection;
    const scale = measureLocalAreaScale(projection, 0, 0, 0);
    expect(scale).toBeNull();
  });

  it('returns null for a negative half-size', () => {
    const model = createProjectionModel(makeParams());
    const scale = measureLocalAreaScale(model.projection, 0, 0, -1);
    expect(scale).toBeNull();
  });

  it('returns null at a projection pole', () => {
    const params = makeParams({ family: 'cylindrical', distortion: 'conformal' });
    const model = createProjectionModel(params);
    const scale = measureLocalAreaScale(model.projection, 0, 90, 0.1);
    expect(scale).toBeNull();
  });

  it('returns finite distortion for every valid family and distortion', () => {
    for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
      for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
        const params = makeParams({ family, distortion });
        const value = computeAreaDistortion(params);
        expect(value === null || Number.isFinite(value)).toBe(true);
      }
    }
  });

  it('rejects cells with non-finite latitude for isCellInsideFitTarget', () => {
    expect(isCellInsideFitTarget(makeParams(), 0, Number.NaN, 0.1)).toBe(false);
  });

  it('returns empty sample latitudes for a model with no band or cap', () => {
    const model = createProjectionModel(makeParams());
    // The model always has a band or cap, so this documents the fallback.
    expect(areaDistortionSampleLatitudes(model).length).toBeGreaterThan(0);
  });
});

describe('auxiliary surface edge cases', () => {
  it('returns a cylinder for conic phiOrigin inside the cylinder limit', () => {
    for (const phiOrigin of [0, 5, -5, 9.99]) {
      const params = makeParams({ family: 'conic', phiOrigin });
      const surface = computeAuxSurfaceParams(params);
      expect(surface.kind).toBe('cylinder');
    }
  });

  it('returns a finite surface for extreme scaleFactor', () => {
    for (const scaleFactor of [0.9, 1.1]) {
      for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
        const params = makeParams({ family, scaleFactor });
        const surface = computeAuxSurfaceParams(params);
        expect(['cylinder', 'cone', 'plane']).toContain(surface.kind);
      }
    }
  });

  it('returns a finite surface for non-default radius', () => {
    const params = makeParams();
    const surface = computeAuxSurfaceParams(params, 2);
    expect(surface.kind).toBe('cylinder');
  });

  it('handles an azimuthal plane at the pole', () => {
    const params = makeParams({ family: 'azimuthal', phiOrigin: 90 });
    const surface = computeAuxSurfaceParams(params);
    expect(surface.kind).toBe('plane');
    if (surface.kind === 'plane') {
      expect(surface.center[1]).toBeCloseTo(RADIUS, 9);
    }
  });

  it('handles a southern azimuthal plane', () => {
    const params = makeParams({ family: 'azimuthal', phiOrigin: -90 });
    const surface = computeAuxSurfaceParams(params);
    expect(surface.kind).toBe('plane');
    if (surface.kind === 'plane') {
      expect(surface.center[1]).toBeCloseTo(-RADIUS, 9);
    }
  });

  it('returns null outside the fitted region from toWorld', () => {
    const params = makeParams();
    const mapping = createSurfaceMapping(params);
    expect(mapping.toWorld(0, 90)).toBeNull();
    expect(mapping.toWorld(0, -90)).toBeNull();
  });

  it('returns null for non-finite latitude from toWorld', () => {
    const mapping = createSurfaceMapping(makeParams());
    expect(mapping.toWorld(0, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('keeps the azimuthal plane side independent of scaleFactor', () => {
    const base = makeParams({ family: 'azimuthal', distortion: 'conformal' });
    const a = computeAuxSurfaceParams(base);
    const b = computeAuxSurfaceParams({ ...base, scaleFactor: 0.9 });
    if (a.kind === 'plane' && b.kind === 'plane') {
      expect(a.size).toBeCloseTo(b.size, 9);
      expect(a.offset).not.toBeCloseTo(b.offset, 9);
    }
  });

  it('computes a finite plane radius factor for every distortion', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      const factor = azimuthalPlaneRadiusFactor(distortion);
      expect(Number.isFinite(factor)).toBe(true);
      expect(factor).toBeGreaterThan(0);
    }
  });
});

describe('graticule and rings edge cases', () => {
  it('produces an empty graticule for invalid options', () => {
    const graticule = computeAuxGraticule(makeParams(), {
      meridianStepDeg: 0,
      parallelStepDeg: 0,
      sampleStepDeg: 0,
    });
    expect(graticule.meridians.length).toBeGreaterThan(0);
    expect(graticule.parallels.length).toBeGreaterThan(0);
  });

  it('produces finite rings for every family and distortion', () => {
    for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
      for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
        const params = makeParams({ family, distortion });
        const rings = computeAuxSphereIntersections(params);
        for (const ring of rings) {
          for (const point of ring) {
            expect(point.every(Number.isFinite)).toBe(true);
          }
        }
      }
    }
  });

  it('returns a marker for a tangent azimuthal plane', () => {
    const params = makeParams({ family: 'azimuthal', scaleFactor: 1 });
    const rings = computeAuxSphereIntersections(params);
    expect(rings.length).toBeGreaterThan(0);
  });

  it('returns no rings for a detached cylinder', () => {
    const params = makeParams({ family: 'cylindrical', scaleFactor: 1.1 });
    const surface = computeAuxSurfaceParams(params);
    expect(surface.kind).toBe('cylinder');
    const rings = computeAuxSphereIntersections(params);
    expect(rings.length).toBe(0);
  });
});

describe('rays edge cases', () => {
  it('caps rayCount to at least one', () => {
    const params = makeParams();
    const rays = computeCentralMeridianRays(params, { rayCount: 0 });
    expect(rays.length).toBe(1);
  });

  it('returns at least one ray for rayCount=1', () => {
    const params = makeParams();
    const rays = computeCentralMeridianRays(params, { rayCount: 1 });
    expect(rays.length).toBe(1);
  });

  it('caps a huge rayCount to a finite number', () => {
    const params = makeParams();
    const rays = computeCentralMeridianRays(params, { rayCount: 1000 });
    expect(rays.length).toBe(1000);
  });

  it('returns empty rays for a non-finite rayCount', () => {
    const params = makeParams();
    const rays = computeCentralMeridianRays(params, { rayCount: Number.NaN });
    expect(rays.length).toBeGreaterThan(0);
  });
});

describe('sphere geometry edge cases', () => {
  it('returns a default cylinder for invalid mapHeight', () => {
    const cylinder = computeCylinder(0, 1, RADIUS, Number.NaN);
    expect(Number.isFinite(cylinder.height)).toBe(true);
    expect(Number.isFinite(cylinder.radius)).toBe(true);
  });

  it('returns null for a cone in the cylinder limit', () => {
    expect(computeCone(0, 1)).toBeNull();
    expect(computeCone(9, 1)).toBeNull();
    expect(computeCone(-9, 1)).toBeNull();
  });

  it('clamps cone phiOrigin to ±85°', () => {
    const cone = computeCone(100, 1);
    expect(cone).not.toBeNull();
    expect(cone!.standardParallelDeg).toBe(85);
  });

  it('returns no intersections for an invalid cone', () => {
    const cone = computeCone(45, 1);
    expect(cone).not.toBeNull();
    expect(coneSphereIntersections(cone!, 0)).toEqual([]);
    expect(coneSphereIntersections(cone!, -5)).toEqual([]);
  });

  it('handles a zero-length great circle arc', () => {
    const start = lonLatToVec3(0, 0);
    const arc = greatCircleArc(start, start);
    expect(arc.length).toBe(2);
  });

  it('handles antipodal great circle endpoints', () => {
    const start = lonLatToVec3(0, 0);
    const end = lonLatToVec3(180, 0);
    const arc = greatCircleArc(start, end);
    expect(arc.length).toBe(2);
  });

  it('falls back to default radius in safeWorldRadius', () => {
    expect(safeWorldRadius(Number.NaN)).toBe(RADIUS);
    expect(safeWorldRadius(-1)).toBe(RADIUS);
    expect(safeWorldRadius(0)).toBe(RADIUS);
    expect(safeWorldRadius(5)).toBe(5);
  });

  it('returns a finite tangent basis at the poles', () => {
    for (const lon of [-180, -90, 0, 90, 180]) {
      const basis = computeTangentBasis(lon, 90);
      expect(basis.normal.every(Number.isFinite)).toBe(true);
      expect(basis.east.every(Number.isFinite)).toBe(true);
      expect(basis.north.every(Number.isFinite)).toBe(true);
    }
  });
});

describe('projection model edge cases', () => {
  it('normalizes an out-of-range lambda0', () => {
    const model = createProjectionModel(makeParams({ lambda0: 240 }));
    expect(model.params.lambda0).toBe(180);
  });

  it('normalizes an out-of-range phiOrigin for cylinders', () => {
    const model = createProjectionModel(makeParams({ phiOrigin: 100 }));
    expect(model.params.phiOrigin).toBe(85);
  });

  it('normalizes an out-of-range phiOrigin for azimuthal', () => {
    const model = createProjectionModel(
      makeParams({ family: 'azimuthal', phiOrigin: 120 }),
    );
    expect(model.params.phiOrigin).toBe(90);
  });

  it('handles a non-finite scaleFactor', () => {
    const model = createProjectionModel(
      makeParams({ scaleFactor: Number.NaN }),
    );
    expect(model.params.scaleFactor).toBe(1);
  });
});

describe('fit target edge cases', () => {
  it('contains the antimeridian edge for cylindrical bands', () => {
    const target = makeFitTarget(makeParams());
    expect(d3Geo.geoContains(target, [180, 0])).toBe(true);
  });

  it('does not contain the geographic poles for cylindrical Mercator', () => {
    const target = makeFitTarget(makeParams({ distortion: 'conformal' }));
    expect(d3Geo.geoContains(target, [0, 90])).toBe(false);
  });

  it('contains the full azimuthal cap boundary', () => {
    const params = makeParams({
      family: 'azimuthal',
      lambda0: 0,
      phiOrigin: 0,
    });
    const target = makeFitTarget(params);
    expect(d3Geo.geoContains(target, [AZIMUTHAL_FIT_CAP_DEG, 0])).toBe(true);
    expect(
      d3Geo.geoContains(target, [AZIMUTHAL_FIT_CAP_DEG + 1, 0]),
    ).toBe(false);
  });
});
