import { describe, it, expect } from 'vitest';
import {
  computeAreaDistortion,
  isCellInsideFitTarget,
  measureLocalAreaScale,
} from './areaDistortion';
import { getD3Projection } from './projection';
import { MAP_SCALE } from '../constants/geometry';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';

const makeParams = (over: Partial<ProjectionParams> = {}): ProjectionParams => ({
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
  ...over,
});

const FAMILIES: ProjectionFamily[] = ['cylindrical', 'conic', 'azimuthal'];
const DISTORTIONS: DistortionModel[] = [
  'conformal',
  'equalArea',
  'equidistant',
];

const metric = (params: ProjectionParams): number => {
  const value = computeAreaDistortion(params);
  expect(value).not.toBeNull();
  return value as number;
};

describe('isCellInsideFitTarget', () => {
  it('requires the whole cell to be inside a cylindrical band', () => {
    expect(isCellInsideFitTarget(makeParams(), 0, 85, 0.1)).toBe(false);
    expect(isCellInsideFitTarget(makeParams(), 0, 84.8, 0.1)).toBe(true);
    expect(isCellInsideFitTarget(makeParams(), 0, -85, 0.1)).toBe(false);
    expect(isCellInsideFitTarget(makeParams(), 0, -84.8, 0.1)).toBe(true);
  });

  it('uses the signed conic fit band', () => {
    const params = makeParams({ family: 'conic', phiOrigin: 45 });
    expect(isCellInsideFitTarget(params, 0, -30, 0.1)).toBe(false);
    expect(isCellInsideFitTarget(params, 0, -29.8, 0.1)).toBe(true);
    expect(isCellInsideFitTarget(params, 0, 84.8, 0.1)).toBe(true);
    expect(isCellInsideFitTarget(params, 0, 85, 0.1)).toBe(false);
  });

  it('checks all four corners of the azimuthal cap', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'equalArea',
      phiOrigin: 0,
    });
    expect(isCellInsideFitTarget(params, 0, 0, 0.1)).toBe(true);
    expect(isCellInsideFitTarget(params, 99.8, 0, 0.1)).toBe(true);
    expect(isCellInsideFitTarget(params, 100, 0, 0.1)).toBe(false);
  });
});

describe('computeAreaDistortion', () => {
  it('normalizes every projection to the same reference area scale', () => {
    const nominal = MAP_SCALE * MAP_SCALE;
    const cases: ProjectionParams[] = [];
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        const phiOrigin =
          family === 'cylindrical' ? 30 : family === 'conic' ? 45 : 30;
        cases.push(makeParams({ family, distortion, phiOrigin }));
      }
    }
    // Southern cone, conic cylinder limit and a polar azimuthal map.
    cases.push(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: -45 }),
      makeParams({ family: 'conic', distortion: 'equidistant', phiOrigin: 5 }),
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: 90,
      }),
    );

    for (const params of cases) {
      const latitude =
        params.family === 'conic' && params.phiOrigin === 5
          ? 5
          : params.family === 'azimuthal' && params.phiOrigin === 90
            ? 85
            : params.phiOrigin;
      const scale = measureLocalAreaScale(
        getD3Projection(params),
        0,
        latitude,
        0.05,
      );
      expect(scale).not.toBeNull();
      expect((scale ?? 0) / nominal).toBeCloseTo(1, 3);
    }
  });

  it('uses the exact spherical cell area, not a cos φ approximation', () => {
    // Equirectangular has unit local scale in both directions, so its area
    // scale is 1 / cos φ. At 60° the exact value is 2·MAP_SCALE².
    const scale = measureLocalAreaScale(
      getD3Projection(makeParams({ distortion: 'equidistant' })),
      0,
      60,
      0.1,
    );
    expect(scale).not.toBeNull();
    expect(scale as number).toBeCloseTo(
      (MAP_SCALE * MAP_SCALE) / Math.cos((60 * Math.PI) / 180),
      0,
    );
  });

  it('rejects degenerate sampling sizes', () => {
    const projection = getD3Projection(makeParams());
    expect(measureLocalAreaScale(projection, 0, 0, 0)).toBeNull();
    expect(measureLocalAreaScale(projection, 0, 0, -0.1)).toBeNull();
    expect(
      measureLocalAreaScale(projection, 0, 0, Number.NaN),
    ).toBeNull();
  });

  it('is ~0% for equal-area projections in every family', () => {
    expect(
      computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'equalArea' }),
      ),
    ).toBeLessThan(0.01);
    expect(
      computeAreaDistortion(
        makeParams({
          family: 'azimuthal',
          distortion: 'equalArea',
          phiOrigin: 20,
        }),
      ),
    ).toBeLessThan(0.01);
    expect(
      computeAreaDistortion(
        makeParams({
          family: 'conic',
          distortion: 'equalArea',
          phiOrigin: 40,
        }),
      ),
    ).toBeLessThan(0.01);
    expect(
      computeAreaDistortion(
        makeParams({
          family: 'cylindrical',
          distortion: 'equalArea',
          phiOrigin: 85,
        }),
      ),
    ).toBeLessThan(0.01);

    // Cylinder limit of the conic family, southern cones and a polar plane.
    for (const params of [
      makeParams({
        family: 'conic',
        distortion: 'equalArea',
        phiOrigin: 0,
      }),
      makeParams({
        family: 'conic',
        distortion: 'equalArea',
        phiOrigin: -85,
      }),
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: 90,
      }),
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: -90,
      }),
    ]) {
      expect(
        computeAreaDistortion(params),
        `${params.family}/${params.phiOrigin}`,
      ).toBeLessThan(0.01);
    }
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
        makeParams({
          family: 'conic',
          distortion: 'conformal',
          phiOrigin: -40,
        }),
      ),
    ).toBeGreaterThan(0);
    expect(
      computeAreaDistortion(
        makeParams({
          family: 'azimuthal',
          distortion: 'conformal',
          phiOrigin: 30,
        }),
      ),
    ).toBeGreaterThan(0);
  });

  it('counts compression as well as stretching', () => {
    // A secant equidistant cylinder is at true area scale on its standard
    // parallel but strongly compressed near the equator, so the mean absolute
    // deviation must stay well above zero.
    expect(
      computeAreaDistortion(
        makeParams({
          family: 'cylindrical',
          distortion: 'equidistant',
          phiOrigin: 60,
        }),
      ),
    ).toBeGreaterThan(10);
  });

  it('is invariant to the central meridian for normal projections', () => {
    for (const family of ['cylindrical', 'conic'] as const) {
      const base = makeParams({
        family,
        distortion: 'conformal',
        phiOrigin: family === 'conic' ? 45 : 30,
      });
      const rotated = { ...base, lambda0: 90 };
      expect(metric(rotated)).toBeCloseTo(metric(base), 6);
    }
  });

  it('measures only the region the map is fitted to', () => {
    const conic = computeAreaDistortion(
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 80 }),
    );
    expect(conic).toBeGreaterThan(0);
    expect(conic).toBeLessThan(200);

    const stereographic = computeAreaDistortion(
      makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        phiOrigin: 90,
      }),
    );
    expect(stereographic).toBeGreaterThan(0);
    expect(stereographic).toBeLessThan(300);
  });

  it('does not depend on the 3D immersion scaleFactor', () => {
    for (const phiOrigin of [0, 30, 45]) {
      const a = metric(makeParams({ phiOrigin, scaleFactor: 0.9 }));
      const b = metric(makeParams({ phiOrigin, scaleFactor: 1.1 }));
      expect(a).toBeCloseTo(b, 9);
    }
  });

  it('normalizes out-of-range direct inputs', () => {
    const clamped = metric(
      makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        lambda0: 300,
        phiOrigin: -120,
        scaleFactor: 5,
      }),
    );
    const expected = metric(
      makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        lambda0: 180,
        phiOrigin: -90,
        scaleFactor: 1.1,
      }),
    );
    expect(clamped).toBeCloseTo(expected, 12);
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
