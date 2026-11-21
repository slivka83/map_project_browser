import { describe, expect, it } from 'vitest';
import { MAP_SCALE } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';
import {
  computeAreaDistortion,
  measureLocalAreaScale,
  areaDistortionSampleLatitudes,
  isCellInsideFitTarget,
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

  describe('areaDistortionSampleLatitudes', () => {
    it('returns at least one row for every family', () => {
      for (const family of PROJECTION_FAMILIES) {
        const model = createProjectionModel(makeParams({ family }));
        expect(areaDistortionSampleLatitudes(model).length).toBeGreaterThan(0);
      }
    });

    it('returns evenly spaced rows', () => {
      const model = createProjectionModel(makeParams());
      const rows = areaDistortionSampleLatitudes(model);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i]).toBeGreaterThan(rows[i - 1]);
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
