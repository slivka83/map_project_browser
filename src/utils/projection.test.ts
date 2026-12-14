import { describe, it, expect } from 'vitest';
import * as d3Geo from 'd3-geo';
import {
  createFitPredicate,
  createProjectionModel,
  fitLatitudeBand,
  fitLatitudeSpan,
  fitProjectionToView,
  getD3Projection,
  isInsideFitTarget,
  makeFitTarget,
  rayLatitudeRange,
} from './projection';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
import {
  AZIMUTHAL_FIT_CAP_DEG,
  MAP_SCALE,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
} from '../constants/geometry';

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

const translated = (projection: d3Geo.GeoProjection) =>
  projection.center([0, 0]).translate([VIEW_CENTER_X, VIEW_CENTER_Y]);

describe('getD3Projection', () => {
  it('applies the central meridian, but no latitude rotation, to cylindrical projections', () => {
    const projection = getD3Projection(
      makeParams({ lambda0: 30, phiOrigin: 20 }),
    );
    expect(projection.rotate()[0]).toBeCloseTo(-30, 9);
    expect(projection.rotate()[1]).toBeCloseTo(0, 9);
    expect(projection.rotate()[2]).toBeCloseTo(0, 9);
    expect((projection.translate() as [number, number])[0]).toBeCloseTo(
      VIEW_CENTER_X,
      9,
    );
    expect((projection.translate() as [number, number])[1]).toBeCloseTo(
      VIEW_CENTER_Y,
      9,
    );
  });

  it('uses a secant Mercator scale cos(φ₀)', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'cylindrical',
        distortion: 'conformal',
        phiOrigin: 30,
      }),
    );
    expect(projection.scale()).toBeCloseTo(
      MAP_SCALE * Math.cos((30 * Math.PI) / 180),
      9,
    );
    const reference = translated(
      d3Geo
        .geoMercator()
        .scale(MAP_SCALE * Math.cos((30 * Math.PI) / 180))
        .rotate([0, 0]),
    );
    expect(projection([20, 10])).toEqual(reference([20, 10]));
  });

  it('uses the signed standard parallel for cylindrical equal-area', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'cylindrical',
        distortion: 'equalArea',
        phiOrigin: -30,
      }),
    );
    const reference = translated(
      d3Geo.geoEquirectangular().rotate([0, 0]).scale(MAP_SCALE),
    );
    // Equal-area differs from equirectangular vertically; on the equator its
    // horizontal scale is λ·cos(φ₀).
    const a = projection([20, 0]) as [number, number];
    const b = reference([20, 0]) as [number, number];
    expect(a[0] - VIEW_CENTER_X).toBeCloseTo(
      (b[0] - VIEW_CENTER_X) * Math.cos((30 * Math.PI) / 180),
      9,
    );
  });

  it('returns an equirectangular projection at φ₀ = 0', () => {
    const projection = getD3Projection(
      makeParams({ family: 'cylindrical', distortion: 'equidistant' }),
    );
    const reference = translated(
      d3Geo.geoEquirectangular().rotate([0, 0]).scale(MAP_SCALE),
    );
    expect(projection([20, 10])).toEqual(reference([20, 10]));
  });

  it('scales x by cos(φ₀) for a secant equidistant cylinder', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'cylindrical',
        distortion: 'equidistant',
        phiOrigin: 60,
      }),
    );
    const reference = translated(
      d3Geo.geoEquirectangular().rotate([0, 0]).scale(MAP_SCALE),
    );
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

    const reference = translated(
      d3Geo
        .geoConicConformal()
        .parallels([-40, -40])
        .rotate([-10, 0])
        .scale(MAP_SCALE),
    );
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
      const expected = translated(
        reference.parallels([-35, -35]).rotate([0, 0]).scale(MAP_SCALE),
      );
      expect(projection([15, -20])).toEqual(expected([15, -20]));
    }
  });

  it('falls back to the exact cylinder limit for conic |φ₀| < 10°', () => {
    for (const distortion of DISTORTIONS) {
      for (const phiOrigin of [0, 5, -5, 9.5, -9.5]) {
        const conic = getD3Projection(
          makeParams({ family: 'conic', distortion, phiOrigin }),
        );
        const cylinder = getD3Projection(
          makeParams({ family: 'cylindrical', distortion, phiOrigin }),
        );
        expect(conic([30, 20]), `${distortion}/${phiOrigin}`).toEqual(
          cylinder([30, 20]),
        );
      }
    }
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

    const reference = translated(
      d3Geo
        .geoAzimuthalEqualArea()
        .rotate([-15, -25])
        .scale(MAP_SCALE),
    );
    expect(projection([0, 0])).toEqual(reference([0, 0]));
  });

  it('falls back to the conic default for a non-finite phiOrigin', () => {
    const broken = getD3Projection(
      makeParams({ family: 'conic', phiOrigin: Number.NaN }),
    );
    const expected = getD3Projection(
      makeParams({ family: 'conic', phiOrigin: 45 }),
    );
    expect(broken.rotate()).toEqual(expected.rotate());
    expect(broken([20, 10])).toEqual(expected([20, 10]));
  });

  it('normalizes the stereographic half-scale convention', () => {
    const stereographic = getD3Projection(
      makeParams({ family: 'azimuthal', distortion: 'conformal' }),
    );
    const equidistant = getD3Projection(
      makeParams({ family: 'azimuthal', distortion: 'equidistant' }),
    );
    expect(stereographic.scale()).toBeCloseTo(2 * MAP_SCALE, 9);
    expect(equidistant.scale()).toBeCloseTo(MAP_SCALE, 9);

    const reference = translated(
      d3Geo
        .geoStereographic()
        .rotate([0, 0])
        .scale(2 * MAP_SCALE),
    );
    expect(stereographic([20, 10])).toEqual(reference([20, 10]));
  });

  it('uses azimuthal equidistant for the equidistant model', () => {
    const projection = getD3Projection(
      makeParams({
        family: 'azimuthal',
        distortion: 'equidistant',
        lambda0: 0,
        phiOrigin: 0,
      }),
    );
    const reference = translated(
      d3Geo
        .geoAzimuthalEquidistant()
        .rotate([0, 0])
        .scale(MAP_SCALE),
    );
    expect(projection([20, 10])).toEqual(reference([20, 10]));
  });

  it('has the normalized local scale at the reference point in all families', () => {
    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        const parallels =
          family === 'conic'
            ? [10.5, 45, 60, 85]
            : family === 'azimuthal'
              ? [0, 30, 90]
              : [0, 30, 60, 85];
        for (const phiOrigin of parallels) {
          const projection = getD3Projection(
            makeParams({ family, distortion, lambda0: 17, phiOrigin }),
          );
          const h = 1e-5;
          const center = projection([17, phiOrigin]) as [number, number];
          const east = projection([17 + h, phiOrigin]) as [number, number];
          const north = projection([17, phiOrigin + h]) as [number, number];
          const cosLat = Math.cos((phiOrigin * Math.PI) / 180);
          const trueEast = (h * Math.PI / 180) * cosLat;
          const trueNorth = (h * Math.PI) / 180;

          if (Math.abs(cosLat) > 1e-6) {
            expect(
              Math.hypot(east[0] - center[0], east[1] - center[1]) / trueEast,
              `${family}/${distortion}/${phiOrigin} east`,
            ).toBeCloseTo(MAP_SCALE, 2);
          }
          expect(
            Math.hypot(north[0] - center[0], north[1] - center[1]) / trueNorth,
            `${family}/${distortion}/${phiOrigin} north`,
          ).toBeCloseTo(MAP_SCALE, 2);
        }
      }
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
      makeParams({
        family: 'cylindrical',
        distortion: 'conformal',
        phiOrigin: 90,
      }),
    );
    expect(Number.isFinite(cylindrical.scale())).toBe(true);

    const conic = getD3Projection(
      makeParams({
        family: 'conic',
        distortion: 'equalArea',
        phiOrigin: -90,
      }),
    );
    const point = conic([0, -90]);
    expect(point).not.toBeNull();
    expect(Number.isFinite((point as number[])[1])).toBe(true);
  });

  it('normalizes out-of-range direct inputs to the documented ranges', () => {
    const clamped = getD3Projection(
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 240,
        phiOrigin: -120,
        scaleFactor: 5,
      }),
    );
    const expected = getD3Projection(
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 180,
        phiOrigin: -90,
        scaleFactor: 1.1,
      }),
    );
    expect(clamped.rotate()).toEqual(expected.rotate());
    expect(clamped([20, 30])).toEqual(expected([20, 30]));
  });
});

describe('fitLatitudeSpan and createFitPredicate', () => {
  it('returns the fitted band for band families and the cap span for azimuthal', () => {
    expect(fitLatitudeSpan(makeParams())).toEqual({ minLat: -85, maxLat: 85 });
    expect(
      fitLatitudeSpan(makeParams({ family: 'conic', phiOrigin: 45 })),
    ).toEqual({ minLat: -30, maxLat: 85 });
    expect(
      fitLatitudeSpan(makeParams({ family: 'conic', phiOrigin: -45 })),
    ).toEqual({ minLat: -85, maxLat: 30 });
    expect(
      fitLatitudeSpan(makeParams({ family: 'azimuthal', phiOrigin: 0 })),
    ).toEqual({ minLat: -90, maxLat: 90 });
    expect(
      fitLatitudeSpan(makeParams({ family: 'azimuthal', phiOrigin: 45 })),
    ).toEqual({ minLat: -55, maxLat: 90 });
    expect(
      fitLatitudeSpan(makeParams({ family: 'azimuthal', phiOrigin: -90 })),
    ).toEqual({ minLat: -90, maxLat: 10 });
  });

  it('builds a predicate that agrees with isInsideFitTarget', () => {
    const cases = [
      makeParams(),
      makeParams({ family: 'conic', phiOrigin: -30 }),
      makeParams({ family: 'azimuthal', lambda0: 30, phiOrigin: 45 }),
      makeParams({ family: 'azimuthal', phiOrigin: 90 }),
    ];
    const points: Array<[number, number]> = [
      [0, 0],
      [30, 45],
      [100, -20],
      [0, 90],
      [0, -90],
      [30, 100],
      [Number.NaN, 0],
      [0, Number.NaN],
    ];
    for (const params of cases) {
      const model = createProjectionModel(params);
      const inside = createFitPredicate(model);
      for (const [lon, lat] of points) {
        expect(inside(lon, lat), `${params.family}/${lon}/${lat}`).toBe(
          isInsideFitTarget(params, lon, lat),
        );
      }
    }
  });

  it('honours an overridden cap radius in the predicate', () => {
    const model = createProjectionModel(
      makeParams({ family: 'azimuthal', phiOrigin: 0 }),
    );
    const insideHalfCap = createFitPredicate({ ...model, capRadiusDeg: 50 });
    expect(insideHalfCap(0, 49)).toBe(true);
    expect(insideHalfCap(0, 51)).toBe(false);
  });
});

describe('fitLatitudeBand', () => {
  it('uses the full clipped band for cylindrical projections', () => {
    expect(fitLatitudeBand(makeParams())).toEqual({ minLat: -85, maxLat: 85 });
  });

  it('centres the conic band on the signed standard parallel', () => {
    expect(
      fitLatitudeBand(
        makeParams({ family: 'conic', phiOrigin: 45 }),
      ),
    ).toEqual({ minLat: -30, maxLat: 85 });
    expect(
      fitLatitudeBand(makeParams({ family: 'conic', phiOrigin: -45 })),
    ).toEqual({ minLat: -85, maxLat: 30 });
  });

  it('uses the cylinder band for the conic limit', () => {
    expect(
      fitLatitudeBand(makeParams({ family: 'conic', phiOrigin: 5 })),
    ).toEqual({ minLat: -85, maxLat: 85 });
  });
});

describe('rayLatitudeRange', () => {
  it('uses the clipped band for cylindrical projections', () => {
    expect(rayLatitudeRange(makeParams())).toEqual({
      minLat: -85,
      maxLat: 85,
    });
  });

  it('uses the fitted conic band and its cylinder limit', () => {
    expect(
      rayLatitudeRange(makeParams({ family: 'conic', phiOrigin: 45 })),
    ).toEqual({ minLat: -30, maxLat: 85 });
    expect(
      rayLatitudeRange(makeParams({ family: 'conic', phiOrigin: -45 })),
    ).toEqual({ minLat: -85, maxLat: 30 });
    expect(
      rayLatitudeRange(makeParams({ family: 'conic', phiOrigin: 85 })),
    ).toEqual({ minLat: 10, maxLat: 85 });
    expect(
      rayLatitudeRange(makeParams({ family: 'conic', phiOrigin: 5 })),
    ).toEqual({ minLat: -85, maxLat: 85 });
  });

  it('intersects the azimuthal cap with the pole-free range', () => {
    expect(
      rayLatitudeRange(makeParams({ family: 'azimuthal', phiOrigin: 25 })),
    ).toEqual({ minLat: -75, maxLat: 85 });
    expect(
      rayLatitudeRange(makeParams({ family: 'azimuthal', phiOrigin: -25 })),
    ).toEqual({ minLat: -85, maxLat: 75 });
    expect(
      rayLatitudeRange(makeParams({ family: 'azimuthal', phiOrigin: 90 })),
    ).toEqual({ minLat: -10, maxLat: 85 });
    expect(
      rayLatitudeRange(makeParams({ family: 'azimuthal', phiOrigin: -90 })),
    ).toEqual({ minLat: -85, maxLat: 10 });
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
      makeParams({ family: 'conic', phiOrigin: 45 }),
    );
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-30, 9);
    expect(Math.max(...lats)).toBeCloseTo(85, 9);
  });

  it('uses a finite cap for every azimuthal model', () => {
    for (const distortion of DISTORTIONS) {
      const target = makeFitTarget(
        makeParams({
          family: 'azimuthal',
          distortion,
          lambda0: 10,
          phiOrigin: 60,
        }),
      );
      expect(d3Geo.geoContains(target, [10, 60])).toBe(true);
      expect(d3Geo.geoContains(target, [-170, -60])).toBe(false);
      expect(
        d3Geo.geoContains(target, [10, 60 - AZIMUTHAL_FIT_CAP_DEG + 1]),
      ).toBe(true);
      expect(
        d3Geo.geoContains(target, [10, 60 - AZIMUTHAL_FIT_CAP_DEG - 1]),
      ).toBe(false);
    }
  });

  it('uses the cylinder band for the conic limit', () => {
    const target = makeFitTarget(
      makeParams({ family: 'conic', phiOrigin: 0 }),
    );
    const lats = target.coordinates[0].map(([, lat]) => lat);
    expect(Math.min(...lats)).toBeCloseTo(-85, 9);
    expect(Math.max(...lats)).toBeCloseTo(85, 9);
  });
});

describe('isInsideFitTarget', () => {
  it('includes the cylindrical band boundaries', () => {
    const params = makeParams();
    expect(isInsideFitTarget(params, 0, 85)).toBe(true);
    expect(isInsideFitTarget(params, 0, -85)).toBe(true);
    expect(isInsideFitTarget(params, 0, 85.1)).toBe(false);
  });

  it('uses the conic band', () => {
    const params = makeParams({ family: 'conic', phiOrigin: 45 });
    expect(isInsideFitTarget(params, 0, -30)).toBe(true);
    expect(isInsideFitTarget(params, 0, 85)).toBe(true);
    expect(isInsideFitTarget(params, 0, 86)).toBe(false);
  });

  it('uses the angular cap for azimuthal projections', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'conformal',
      lambda0: 30,
      phiOrigin: 50,
    });
    expect(isInsideFitTarget(params, 30, 50)).toBe(true);
    // 100° due south of the centre.
    expect(isInsideFitTarget(params, 30, -50)).toBe(true);
    expect(isInsideFitTarget(params, 30, -51)).toBe(false);
  });

  it('includes the full 100° ring around a pole', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'equalArea',
      lambda0: 0,
      phiOrigin: 90,
    });
    expect(isInsideFitTarget(params, 0, -10)).toBe(true);
    expect(isInsideFitTarget(params, 180, -10)).toBe(true);
    expect(isInsideFitTarget(params, 0, -11)).toBe(false);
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
    const target = makeFitTarget(params);
    const projection = fitProjectionToView(
      getD3Projection(params),
      W,
      H,
      target,
      M,
    );
    const bounds = d3Geo.geoPath(projection).bounds(target);
    expect(bounds[1][0] - bounds[0][0]).toBeGreaterThan(W * 0.3);
    expect(bounds[1][1] - bounds[0][1]).toBeGreaterThan(H * 0.3);
  });

  it('does not collapse a polar stereographic map', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'conformal',
      phiOrigin: 90,
    });
    const target = makeFitTarget(params);
    const projection = fitProjectionToView(
      getD3Projection(params),
      W,
      H,
      target,
      M,
    );
    const bounds = d3Geo.geoPath(projection).bounds(target);
    expect(bounds[1][0] - bounds[0][0]).toBeGreaterThan(W * 0.3);
    expect(bounds[1][1] - bounds[0][1]).toBeGreaterThan(H * 0.3);
  });

  it('does not collapse a near-polar secant cylinder', () => {
    const params = makeParams({
      family: 'cylindrical',
      distortion: 'conformal',
      phiOrigin: 90,
    });
    const target = makeFitTarget(params);
    const projection = fitProjectionToView(
      getD3Projection(params),
      W,
      H,
      target,
      M,
    );
    const bounds = d3Geo.geoPath(projection).bounds(target);
    expect(Number.isFinite(bounds[0][0])).toBe(true);
    expect(bounds[1][0] - bounds[0][0]).toBeGreaterThan(W * 0.3);
    expect(bounds[1][1] - bounds[0][1]).toBeGreaterThan(H * 0.3);
  });

  it('fits extreme but valid standard parallels without collapsing', () => {
    const cases: ProjectionParams[] = [
      makeParams({
        family: 'cylindrical',
        distortion: 'conformal',
        phiOrigin: 85,
      }),
      makeParams({
        family: 'cylindrical',
        distortion: 'equalArea',
        phiOrigin: -85,
      }),
      makeParams({ family: 'conic', distortion: 'conformal', phiOrigin: 10 }),
      makeParams({ family: 'conic', distortion: 'equalArea', phiOrigin: -85 }),
      makeParams({
        family: 'conic',
        distortion: 'equidistant',
        phiOrigin: 85,
      }),
      makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        phiOrigin: -90,
      }),
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: 90,
      }),
    ];

    for (const params of cases) {
      const projection = fitProjectionToView(
        getD3Projection(params),
        W,
        H,
        makeFitTarget(params),
        M,
      );
      const bounds = d3Geo.geoPath(projection).bounds(makeFitTarget(params));
      expect(Number.isFinite(bounds[0][0])).toBe(true);
      expect(Number.isFinite(bounds[0][1])).toBe(true);
      expect(Number.isFinite(bounds[1][0])).toBe(true);
      expect(Number.isFinite(bounds[1][1])).toBe(true);

      const width = bounds[1][0] - bounds[0][0];
      const height = bounds[1][1] - bounds[0][1];
      // Some extreme secant cylinders are legitimately very narrow (e.g.
      // equal-area at φ₀ = 85°), so require a real map plus one filled axis
      // rather than a square-ish viewport.
      expect(width).toBeGreaterThan(1);
      expect(height).toBeGreaterThan(1);
      expect(Math.max(width / W, height / H)).toBeGreaterThan(0.5);
    }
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

  it('handles non-finite viewport values', () => {
    const params = makeParams();
    const projection = fitProjectionToView(
      getD3Projection(params),
      Number.NaN,
      Number.POSITIVE_INFINITY,
      makeFitTarget(params),
      Number.NaN,
    );
    expect(Number.isFinite(projection.scale())).toBe(true);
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

describe('scale normalization', () => {
  /**
   * Local linear scale factors at (lon, lat), in units of MAP_SCALE. Measured
   * by finite differences along the meridian and the parallel: a value of 1
   * means "projected distance = true spherical distance × MAP_SCALE".
   */
  const localScales = (
    params: ProjectionParams,
    lon: number,
    lat: number,
  ): { meridian: number; parallel: number } => {
    const projection = getD3Projection(params);
    const step = 0.01;
    const stepRad = (step * Math.PI) / 180;
    const at = (a: number, b: number) =>
      projection([a, b]) as [number, number];
    const dLat: [number, number] = [
      (at(lon, lat + step)[0] - at(lon, lat - step)[0]) / (2 * stepRad),
      (at(lon, lat + step)[1] - at(lon, lat - step)[1]) / (2 * stepRad),
    ];
    const dLon: [number, number] = [
      (at(lon + step, lat)[0] - at(lon - step, lat)[0]) / (2 * stepRad),
      (at(lon + step, lat)[1] - at(lon - step, lat)[1]) / (2 * stepRad),
    ];
    return {
      meridian: Math.hypot(dLat[0], dLat[1]) / MAP_SCALE,
      parallel:
        Math.hypot(dLon[0], dLon[1]) /
        (MAP_SCALE * Math.cos((lat * Math.PI) / 180)),
    };
  };

  // Latitude of the natural reference point of each family: the (signed)
  // standard parallel for a cylinder/cone — a southern cone is true at its own
  // negative parallel — and the tangent point for an azimuthal map.
  const referenceLatitude = (params: ProjectionParams): number =>
    params.family === 'cylindrical'
      ? Math.abs(params.phiOrigin)
      : params.phiOrigin;

  it('is true (1×MAP_SCALE) at the reference point of every model', () => {
    const parallels: Record<ProjectionFamily, number[]> = {
      cylindrical: [0, 30, 60, -45],
      conic: [10, 45, -45, 85],
      azimuthal: [0, 30, -30],
    };

    for (const family of FAMILIES) {
      for (const distortion of DISTORTIONS) {
        for (const phiOrigin of parallels[family]) {
          const label = `${family}/${distortion}/${phiOrigin}`;
          const params = makeParams({
            family,
            distortion,
            lambda0: 17,
            phiOrigin,
          });
          const lat = referenceLatitude(params);
          const { meridian, parallel } = localScales(params, 17, lat);
          expect(meridian, `${label} meridian`).toBeCloseTo(1, 3);
          expect(parallel, `${label} parallel`).toBeCloseTo(1, 3);
        }
      }
    }
  });

  it('keeps conformal models conformal away from the reference point', () => {
    const parallels: Record<ProjectionFamily, number[]> = {
      cylindrical: [0, 45],
      conic: [45],
      azimuthal: [0, 30],
    };
    for (const family of FAMILIES) {
      for (const phiOrigin of parallels[family]) {
        const label = `${family}/${phiOrigin}`;
        const params = makeParams({
          family,
          distortion: 'conformal',
          lambda0: -25,
          phiOrigin,
        });
        const lat = referenceLatitude(params) + 25;
        const { meridian, parallel } = localScales(params, -25, lat);
        expect(meridian, label).toBeCloseTo(parallel, 6);
      }
    }
  });

  it('keeps equal-area models at unit area scale everywhere', () => {
    const parallels: Record<ProjectionFamily, number[]> = {
      cylindrical: [0, 45],
      conic: [45, -45],
      azimuthal: [0, 30],
    };
    for (const family of FAMILIES) {
      for (const phiOrigin of parallels[family]) {
        const label = `${family}/${phiOrigin}`;
        const params = makeParams({
          family,
          distortion: 'equalArea',
          lambda0: 120,
          phiOrigin,
        });
        for (const offset of [0, 25]) {
          const lat = referenceLatitude(params) + offset;
          const { meridian, parallel } = localScales(params, 120, lat);
          expect(meridian * parallel, `${label} at ${lat}`).toBeCloseTo(
            1,
            6,
          );
        }
      }
    }
  });
});
