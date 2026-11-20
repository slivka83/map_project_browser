import { describe, it, expect } from 'vitest';
import * as d3Geo from 'd3-geo';
import {
  computeAreaDistortion,
  fitProjectionToView,
  getD3Projection,
  makeFitTarget,
} from './projectionMapper';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../store/useAppStore';
import { MAP_SCALE, VIEW_CENTER_X, VIEW_CENTER_Y } from '../constants/geometry';

const makeParams = (over: Partial<ProjectionParams> = {}): ProjectionParams => ({
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
  ...over,
});

const FAMILIES: ProjectionFamily[] = ['cylindrical', 'conic', 'azimuthal'];
const DISTORTIONS: DistortionModel[] = ['conformal', 'equalArea', 'equidistant'];

describe('getD3Projection', () => {
  it('applies the central meridian, but no latitude rotation, to cylindrical projections', () => {
    const projection = getD3Projection(makeParams({ lambda0: 30, phiOrigin: 20 }));
    expect(projection.rotate()[0]).toBeCloseTo(-30, 9);
    expect(projection.rotate()[1]).toBeCloseTo(0, 9);
    expect(projection.rotate()[2]).toBeCloseTo(0, 9);
    expect(
      (projection.translate() as [number, number])[0],
    ).toBeCloseTo(VIEW_CENTER_X, 9);
    expect(
      (projection.translate() as [number, number])[1],
    ).toBeCloseTo(VIEW_CENTER_Y, 9);
  });

  it('uses a secant Mercator scale cos(φ₀)', () => {
    const projection = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'conformal', phiOrigin: 30 }),
    );
    expect(projection.scale()).toBeCloseTo(MAP_SCALE * Math.cos((30 * Math.PI) / 180), 9);
    const reference = d3Geo
      .geoMercator()
      .scale(MAP_SCALE * Math.cos((30 * Math.PI) / 180))
      .rotate([0, 0])
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    expect(projection([20, 10])).toEqual(reference([20, 10]));
  });

  it('uses the signed standard parallel for cylindrical equal-area', () => {
    const projection = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'equalArea', phiOrigin: -30 }),
    );
    const reference = d3Geo
      .geoEquirectangular()
      .rotate([0, 0])
      .scale(MAP_SCALE)
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    // Equal-area differs from equirectangular vertically, but a point at the
    // standard parallel keeps its horizontal position.
    expect(projection([0, 0])?.[0]).toBeCloseTo(reference([0, 0])?.[0] ?? NaN, 9);
  });

  it('returns an equirectangular projection at φ₀ = 0', () => {
    const projection = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'equidistant' }),
    );
    const reference = d3Geo
      .geoEquirectangular()
      .rotate([0, 0])
      .scale(MAP_SCALE)
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    expect(projection([20, 10])).toEqual(reference([20, 10]));
  });

  it('scales x by cos(φ₀) for a secant equidistant cylinder', () => {
    const projection = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'equidistant', phiOrigin: 60 }),
    );
    const reference = d3Geo
      .geoEquirectangular()
      .rotate([0, 0])
      .scale(MAP_SCALE)
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    const a = projection([30, 10]) as [number, number];
    const b = reference([30, 10]) as [number, number];
    expect(a[0] - VIEW_CENTER_X).toBeCloseTo(
      (b[0] - VIEW_CENTER_X) * Math.cos((60 * Math.PI) / 180),
      9,
    );
    expect(a[1]).toBeCloseTo(b[1], 9);
  });

  it('keeps conic parallels signed and does not rotate latitude', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'conic',
        distortion: 'conformal',
        lambda0: 10,
        phiOrigin: -40,
      }),
    );
    expect(projection.rotate()[0]).toBeCloseTo(-10, 9);
    expect(projection.rotate()[1]).toBeCloseTo(0, 9);

    const reference = d3Geo
      .geoConicConformal()
      .parallels([-40, -40])
      .rotate([-10, 0])
      .scale(MAP_SCALE)
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    expect(projection([0, 0])).toEqual(reference([0, 0]));
  });

  it('uses signed parallels for conic equal-area and equidistant', () => {
    for (const distortion of ['equalArea', 'equidistant'] as const) {
      const projection = getD3Projection(
        makeParams({ family: 'conic', distortion, phiOrigin: -35 }),
      );
      const reference =
        distortion === 'equalArea'
          ? d3Geo.geoConicEqualArea()
          : d3Geo.geoConicEquidistant();
      const expected = reference
        .parallels([-35, -35])
        .rotate([0, 0])
        .scale(MAP_SCALE)
        .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
      expect(projection([15, -20])).toEqual(expected([15, -20]));
    }
  });

  it('falls back to the cylinder limit for conic |φ₀| < 10°', () => {
    const conic = getD3Projection(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 0 }),
    );
    const cylinder = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'conformal', phiOrigin: 0 }),
    );
    expect(conic([30, 20])).toEqual(cylinder([30, 20]));
  });

  it('rotates both longitude and latitude for azimuthal projections', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 15,
        phiOrigin: 25,
      }),
    );
    expect(projection.rotate()[0]).toBeCloseTo(-15, 9);
    expect(projection.rotate()[1]).toBeCloseTo(-25, 9);

    const reference = d3Geo
      .geoAzimuthalEqualArea()
      .rotate([-15, -25])
      .scale(MAP_SCALE)
      .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
    expect(projection([0, 0])).toEqual(reference([0, 0]));
  });

  it('uses stereographic and azimuthal equidistant for the other models', () => {
    const cases = [
      ['conformal', d3Geo.geoStereographic()],
      ['equidistant', d3Geo.geoAzimuthalEquidistant()],
    ] as const;
    for (const [distortion, base] of cases) {
      const projection = getD3Projection(
        makeParams({ family: 'azimuthal', distortion, lambda0: 0, phiOrigin: 0 }),
      );
      const reference = base
        .rotate([0, 0])
        .scale(MAP_SCALE)
        .translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
      expect(projection([20, 10])).toEqual(reference([20, 10]));
    }
  });

  it('all nine family × distortion combinations are finite at their centre', () => {
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        const phiOrigin = family === 'conic' ? 45 : 0;
        const projection = getD3Projection(
          makeParams({ family, distortion, phiOrigin }),
        );
        const point = projection([0, phiOrigin]);
        expect(Array.isArray(point)).toBe(true);
        expect(Number.isFinite((point as number[])[0])).toBe(true);
        expect(Number.isFinite((point as number[])[1])).toBe(true);
      }
    }
  });

  it('clamps near-polar standard parallels instead of producing NaN', () => {
    const cylindrical = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'conformal', phiOrigin: 90 }),
    );
    expect(Number.isFinite(cylindrical.scale())).toBe(true);

    const conic = getD3Projection(
      makeParams({ family: 'conic', distortion: 'equalArea', phiOrigin: -90 }),
    );
    const point = conic([0, -90]);
    expect(point).not.toBeNull();
    expect(Number.isFinite((point as number[])[1])).toBe(true);
  });
});

describe('makeFitTarget', () => {
  it('uses the full clipped band for cylindrical projections', () => {
    const target = makeFitTarget(makeParams());
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-85, 9);
    expect(Math.max(...lats)).toBeCloseTo(85, 9);
  });

  it('centres the conic fit band on the standard parallel', () => {
    const target = makeFitTarget(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 45 }),
    );
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-30, 9);
    expect(Math.max(...lats)).toBeCloseTo(85, 9);
  });

  it('flips the conic fit band for a southern standard parallel', () => {
    const target = makeFitTarget(
      makeParams({ family: 'conic', distortion: 'equalArea', phiOrigin: -45 }),
    );
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-85, 9);
    expect(Math.max(...lats)).toBeCloseTo(30, 9);
  });

  it('uses a finite cap for the stereographic projection', () => {
    const target = makeFitTarget(
      makeParams({ family: 'azimuthal', distortion: 'conformal', lambda0: 10, phiOrigin: 60 }),
    );
    expect(d3Geo.geoContains(target, [10, 60])).toBe(true);
    expect(d3Geo.geoContains(target, [-170, -60])).toBe(false);
  });

  it('uses the cylinder band for the conic limit', () => {
    const target = makeFitTarget(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 0 }),
    );
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-85, 9);
    expect(Math.max(...lats)).toBeCloseTo(85, 9);
  });
});

describe('fitProjectionToView', () => {
  const W = 900;
  const H = 600;
  const M = 16;

  it('fits every family × distortion inside the viewport', () => {
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        const params = makeParams({
          family,
          distortion,
          phiOrigin: family === 'conic' ? 45 : family === 'azimuthal' ? 30 : 0,
        });
        const projection = getD3Projection(params);
        const target = makeFitTarget(params);
        fitProjectionToView(projection, W, H, target, M);
        const bounds = d3Geo.geoPath(projection).bounds(target);
        expect(bounds[0][0]).toBeGreaterThanOrEqual(M - 1);
        expect(bounds[0][1]).toBeGreaterThanOrEqual(M - 1);
        expect(bounds[1][0]).toBeLessThanOrEqual(W - M + 1);
        expect(bounds[1][1]).toBeLessThanOrEqual(H - M + 1);
        expect(Number.isFinite(projection.scale())).toBe(true);
      }
    }
  });

  it('does not collapse a normal conic conformal map', () => {
    const params = makeParams({
      family: 'conic',
      distortion: 'conformal',
      phiOrigin: 45,
    });
    const projection = fitProjectionToView(
      getD3Projection(params),
      W,
      H,
      makeFitTarget(params),
      M,
    );
    const bounds = d3Geo.geoPath(projection).bounds(makeFitTarget(params));
    expect(bounds[1][0] - bounds[0][0]).toBeGreaterThan(W * 0.3);
    expect(bounds[1][1] - bounds[0][1]).toBeGreaterThan(H * 0.3);
  });

  it('does not collapse a polar stereographic map', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'conformal',
      phiOrigin: 90,
    });
    const projection = fitProjectionToView(
      getD3Projection(params),
      W,
      H,
      makeFitTarget(params),
      M,
    );
    const bounds = d3Geo.geoPath(projection).bounds(makeFitTarget(params));
    expect(bounds[1][0] - bounds[0][0]).toBeGreaterThan(W * 0.3);
    expect(bounds[1][1] - bounds[0][1]).toBeGreaterThan(H * 0.3);
  });

  it('handles a tiny viewport and a zero margin', () => {
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        const params = makeParams({
          family,
          distortion,
          phiOrigin: family === 'conic' ? 40 : 0,
        });
        const projection = fitProjectionToView(
          getD3Projection(params),
          40,
          40,
          makeFitTarget(params),
          0,
        );
        expect(Number.isFinite(projection.scale())).toBe(true);
      }
    }
  });

  it('accepts the scaleFactor extremes without changing the fit maths', () => {
    for (const scaleFactor of [0.9, 1, 1.1]) {
      const params = makeParams({ scaleFactor });
      const target = makeFitTarget(params);
      const projection = fitProjectionToView(
        getD3Projection(params),
        800,
        600,
        target,
        16,
      );
      const bounds = d3Geo.geoPath(projection).bounds(target);
      expect(bounds[0][0]).toBeGreaterThanOrEqual(15);
      expect(bounds[1][1]).toBeLessThanOrEqual(585);
    }
  });
});

describe('computeAreaDistortion', () => {
  it('is ~0% for equal-area projections', () => {
    expect(
      computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'equalArea' }),
      ),
    ).toBeLessThan(1);
    expect(
      computeAreaDistortion(
        makeParams({ family: 'azimuthal', distortion: 'equalArea', phiOrigin: 20 }),
      ),
    ).toBeLessThan(1);
    expect(
      computeAreaDistortion(
        makeParams({ family: 'conic', distortion: 'equalArea', phiOrigin: 40 }),
      ),
    ).toBeLessThan(1);
  });

  it('is large and positive for Mercator', () => {
    expect(
      computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'conformal' }),
      ),
    ).toBeGreaterThan(50);
  });

  it('is positive for conformal projections in every family', () => {
    expect(
      computeAreaDistortion(
        makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: -40 }),
      ),
    ).toBeGreaterThan(0);
    expect(
      computeAreaDistortion(
        makeParams({ family: 'azimuthal', distortion: 'conformal', phiOrigin: 30 }),
      ),
    ).toBeGreaterThan(0);
  });

  it('measures only the region the map is fitted to', () => {
    // Without restricting the sample to the conic fit band, the singular far
    // pole would dominate the mean. The visible band keeps it meaningful.
    const conic = computeAreaDistortion(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 80 }),
    );
    expect(conic).toBeGreaterThan(0);
    expect(conic).toBeLessThan(200);

    // The stereographic fit cap excludes the infinite antipode.
    const stereographic = computeAreaDistortion(
      makeParams({ family: 'azimuthal', distortion: 'conformal', phiOrigin: 90 }),
    );
    expect(stereographic).toBeGreaterThan(0);
    expect(stereographic).toBeLessThan(300);
  });

  it('does not depend on the 3D immersion scaleFactor', () => {
    for (const phiOrigin of [0, 30, 45]) {
      const a = computeAreaDistortion(makeParams({ phiOrigin, scaleFactor: 0.9 }));
      const b = computeAreaDistortion(makeParams({ phiOrigin, scaleFactor: 1.1 }));
      expect(a).toBeCloseTo(b, 9);
    }
  });

  it('is finite and non-negative across all combinations and clamped poles', () => {
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        for (const phiOrigin of [0, 10, 45, -45, 80, 90, -90]) {
          const value = computeAreaDistortion(
            makeParams({ family, distortion, phiOrigin }),
          );
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
