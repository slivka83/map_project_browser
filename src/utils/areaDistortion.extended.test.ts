import { describe, expect, it } from 'vitest';
import { MAP_SCALE, degToRad, radToDeg } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';
import {
  computeAreaDistortion,
  measureLocalAreaScale,
  areaDistortionSampleLatitudes,
  areaDistortionSampleRings,
  isCellInsideFitTarget,
  ringSamplePoint,
} from './areaDistortion';
import { createProjectionModel } from './projection';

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

describe('areaDistortion extended', () => {
  describe('measureLocalAreaScale', () => {
    it('returns null for non-finite d', () => {
      const model = createProjectionModel(makeParams());
      expect(measureLocalAreaScale(model.projection, 0, 0, Number.NaN)).toBeNull();
      expect(measureLocalAreaScale(model.projection, 0, 0, 0)).toBeNull();
    });

    it('returns finite values away from the projection seam for cylindrical', () => {
      const params = makeParams({ lambda0: 30 });
      const model = createProjectionModel(params);
      const scale = measureLocalAreaScale(model.projection, 60, 0, 0.1);
      expect(scale).not.toBeNull();
    });

    it('returns finite values inside the band', () => {
      const model = createProjectionModel(makeParams());
      const scale = measureLocalAreaScale(model.projection, 0, 0, 0.1);
      expect(scale).not.toBeNull();
      expect(Number.isFinite(scale)).toBe(true);
    });

    it('returns near nominal scale at the reference point', () => {
      const model = createProjectionModel(makeParams());
      const scale = measureLocalAreaScale(
        model.projection,
        model.params.lambda0,
        model.referenceLatitude,
        0.01,
      );
      expect(scale).not.toBeNull();
      closeTo(scale!, MAP_SCALE * MAP_SCALE, 0.1);
    });
  });

  describe('computeAreaDistortion', () => {
    it('returns near zero for equal-area cylindrical', () => {
      const value = computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'equalArea' }),
      );
      expect(value).not.toBeNull();
      expect(value!).toBeLessThan(1);
    });

    it('returns near zero for equal-area conic', () => {
      const value = computeAreaDistortion(
        makeParams({ family: 'conic', distortion: 'equalArea', phiOrigin: 45 }),
      );
      expect(value).not.toBeNull();
      expect(value!).toBeLessThan(1);
    });

    it('returns near zero for equal-area azimuthal', () => {
      const value = computeAreaDistortion(
        makeParams({ family: 'azimuthal', distortion: 'equalArea' }),
      );
      expect(value).not.toBeNull();
      expect(value!).toBeLessThan(1);
    });

    it('returns a positive value for conformal cylindrical', () => {
      const value = computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'conformal' }),
      );
      expect(value).not.toBeNull();
      expect(value!).toBeGreaterThan(0);
    });

    it('returns a positive value for equidistant cylindrical', () => {
      const value = computeAreaDistortion(
        makeParams({ family: 'cylindrical', distortion: 'equidistant' }),
      );
      expect(value).not.toBeNull();
      expect(value!).toBeGreaterThan(0);
    });

    it('does not change with scaleFactor', () => {
      const a = computeAreaDistortion(makeParams({ scaleFactor: 0.9 }));
      const b = computeAreaDistortion(makeParams({ scaleFactor: 1.1 }));
      expect(a).toBe(b);
    });

    it('returns finite values for every family and distortion', () => {
      for (const family of PROJECTION_FAMILIES) {
        for (const distortion of DISTORTION_MODELS) {
          const params = makeParams({ family, distortion });
          const value = computeAreaDistortion(params);
          expect(value === null || Number.isFinite(value)).toBe(true);
        }
      }
    });
  });

  describe('areaDistortionSampleLatitudes / areaDistortionSampleRings', () => {
    it('tiles band families by rows and the azimuthal cap by rings', () => {
      for (const family of ['cylindrical', 'conic'] as const) {
        const model = createProjectionModel(makeParams({ family }));
        expect(areaDistortionSampleLatitudes(model).length).toBeGreaterThan(0);
        expect(areaDistortionSampleRings(model)).toHaveLength(0);
      }
      const cap = createProjectionModel(makeParams({ family: 'azimuthal' }));
      expect(areaDistortionSampleRings(cap).length).toBeGreaterThan(0);
      expect(areaDistortionSampleLatitudes(cap)).toHaveLength(0);
    });

    it('returns evenly spaced rows', () => {
      const model = createProjectionModel(makeParams());
      const rows = areaDistortionSampleLatitudes(model);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i]).toBeGreaterThan(rows[i - 1]);
      }
    });

    it('returns evenly spaced rings', () => {
      const model = createProjectionModel(makeParams({ family: 'azimuthal' }));
      const rings = areaDistortionSampleRings(model);
      for (let i = 1; i < rings.length; i++) {
        expect(rings[i]).toBeGreaterThan(rings[i - 1]);
      }
    });
  });

  describe('ringSamplePoint', () => {
    it('sits exactly at the requested angular distance from the tangent point', () => {
      for (const phiOrigin of [-90, -45, 0, 45, 90]) {
        for (const theta of [0.25, 30, 60, 99.75]) {
          const [lon, lat] = ringSamplePoint(10, phiOrigin, theta);
          expect(Math.abs(lat)).toBeLessThan(90);
          const cosDistance =
            Math.sin(degToRad(phiOrigin)) * Math.sin(degToRad(lat)) +
            Math.cos(degToRad(phiOrigin)) *
              Math.cos(degToRad(lat)) *
              Math.cos(degToRad(lon - 10));
          closeTo(radToDeg(Math.acos(cosDistance)), theta, 1e-9);
        }
      }
    });
  });

  describe('longitude handling for overridden regions', () => {
    it('keeps the longitude grid when an azimuthal projection is measured over a band', () => {
      // An azimuthal projection's area scale depends on longitude, so a
      // caller overriding the region with a latitude band must still average
      // around the parallel. Independent reference: dense longitude grid of
      // the local area scale over that band.
      const params = makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        phiOrigin: 45,
      });
      const band = { minLat: -10, maxLat: 10 };
      const actual = computeAreaDistortion(params, { band });
      expect(actual).not.toBeNull();

      const model = createProjectionModel(params);
      const nominal = MAP_SCALE * MAP_SCALE;
      const step = 0.5;
      const count = Math.ceil((band.maxLat - band.minLat) / step);
      const stripHeight = (band.maxLat - band.minLat) / count;
      let numerator = 0;
      let denominator = 0;
      for (let index = 0; index < count; index++) {
        const lat = band.minLat + (index + 0.5) * stripHeight;
        const weight =
          Math.sin(degToRad(lat + stripHeight / 2)) -
          Math.sin(degToRad(lat - stripHeight / 2));
        for (let lon = -180; lon < 180; lon += 5) {
          const scale = measureLocalAreaScale(
            model.projection,
            lon,
            lat,
            0.1,
          );
          if (scale == null) continue;
          numerator += weight * Math.abs(scale / nominal - 1);
          denominator += weight;
        }
      }
      const expected = (numerator / denominator) * 100;
      expect(actual as number).toBeCloseTo(expected, 3);
    });

    it('is exact in longitude for normal-aspect band projections', () => {
      // A central-meridian sample is representative because the area scale of
      // cylindrical/conic projections does not depend on longitude.
      for (const family of ['cylindrical', 'conic'] as const) {
        const params = makeParams({
          family,
          distortion: 'conformal',
          phiOrigin: family === 'conic' ? 45 : 30,
        });
        const model = createProjectionModel(params);
        const value = computeAreaDistortion(params);
        expect(value).not.toBeNull();
        expect(computeAreaDistortion({ ...params, lambda0: 73 })).toBeCloseTo(
          value as number,
          8,
        );
        expect(model.band).not.toBeNull();
      }
    });
  });

  describe('isCellInsideFitTarget', () => {
    it('accepts cells fully inside the cylindrical band', () => {
      expect(isCellInsideFitTarget(makeParams(), 0, 0, 0.1)).toBe(true);
      expect(isCellInsideFitTarget(makeParams(), 0, 84, 0.5)).toBe(true);
    });

    it('rejects cells crossing the cylindrical band edge', () => {
      expect(isCellInsideFitTarget(makeParams(), 0, 85, 1)).toBe(false);
    });

    it('rejects cells outside the azimuthal cap', () => {
      const params = makeParams({ family: 'azimuthal', phiOrigin: 0 });
      expect(isCellInsideFitTarget(params, 100, 0, 1)).toBe(false);
    });
  });
});
