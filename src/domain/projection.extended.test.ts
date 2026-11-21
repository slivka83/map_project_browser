import { describe, expect, it } from 'vitest';
import {
  defaultParamsForFamily,
  isDistortionModel,
  isNumericParam,
  isProjectionFamily,
  mergeProjectionParams,
  normalizeNumericParam,
  normalizePhiOrigin,
  normalizeProjectionParams,
} from './projection';

describe('projection domain extended', () => {
  describe('isProjectionFamily', () => {
    it('accepts each valid family', () => {
      expect(isProjectionFamily('cylindrical')).toBe(true);
      expect(isProjectionFamily('conic')).toBe(true);
      expect(isProjectionFamily('azimuthal')).toBe(true);
    });

    it('rejects invalid values', () => {
      expect(isProjectionFamily('mercator')).toBe(false);
      expect(isProjectionFamily('')).toBe(false);
      expect(isProjectionFamily(undefined)).toBe(false);
      expect(isProjectionFamily(42)).toBe(false);
      expect(isProjectionFamily(null)).toBe(false);
      expect(isProjectionFamily({})).toBe(false);
    });
  });

  describe('isDistortionModel', () => {
    it('accepts each valid model', () => {
      expect(isDistortionModel('conformal')).toBe(true);
      expect(isDistortionModel('equalArea')).toBe(true);
      expect(isDistortionModel('equidistant')).toBe(true);
    });

    it('rejects invalid values', () => {
      expect(isDistortionModel('equal-area')).toBe(false);
      expect(isDistortionModel('')).toBe(false);
      expect(isDistortionModel(undefined)).toBe(false);
      expect(isDistortionModel(42)).toBe(false);
      expect(isDistortionModel(null)).toBe(false);
    });
  });

  describe('isNumericParam', () => {
    it('accepts each valid numeric param', () => {
      expect(isNumericParam('lambda0')).toBe(true);
      expect(isNumericParam('phiOrigin')).toBe(true);
      expect(isNumericParam('scaleFactor')).toBe(true);
    });

    it('rejects invalid values', () => {
      expect(isNumericParam('family')).toBe(false);
      expect(isNumericParam('distortion')).toBe(false);
      expect(isNumericParam('')).toBe(false);
      expect(isNumericParam(undefined)).toBe(false);
      expect(isNumericParam(null)).toBe(false);
      expect(isNumericParam(42)).toBe(false);
    });
  });

  describe('normalizeNumericParam', () => {
    it('clamps lambda0 at boundaries', () => {
      expect(normalizeNumericParam('lambda0', 180)).toBe(180);
      expect(normalizeNumericParam('lambda0', -180)).toBe(-180);
      expect(normalizeNumericParam('lambda0', 181)).toBe(180);
      expect(normalizeNumericParam('lambda0', -181)).toBe(-180);
    });

    it('clamps phiOrigin at boundaries', () => {
      expect(normalizeNumericParam('phiOrigin', 90)).toBe(90);
      expect(normalizeNumericParam('phiOrigin', -90)).toBe(-90);
      expect(normalizeNumericParam('phiOrigin', 91)).toBe(90);
      expect(normalizeNumericParam('phiOrigin', -91)).toBe(-90);
    });

    it('clamps scaleFactor at boundaries', () => {
      expect(normalizeNumericParam('scaleFactor', 0.9)).toBe(0.9);
      expect(normalizeNumericParam('scaleFactor', 1.1)).toBe(1.1);
      expect(normalizeNumericParam('scaleFactor', 0.89)).toBe(0.9);
      expect(normalizeNumericParam('scaleFactor', 1.11)).toBe(1.1);
    });

    it('returns defaults for non-finite values', () => {
      expect(normalizeNumericParam('lambda0', Number.NaN)).toBe(0);
      expect(normalizeNumericParam('phiOrigin', Number.NaN)).toBe(0);
      expect(normalizeNumericParam('scaleFactor', Number.NaN)).toBe(1);
    });
  });

  describe('normalizePhiOrigin', () => {
    it('clamps cylinder/cone phiOrigin to ±85°', () => {
      expect(normalizePhiOrigin('cylindrical', 90)).toBe(85);
      expect(normalizePhiOrigin('cylindrical', -90)).toBe(-85);
      expect(normalizePhiOrigin('conic', 90)).toBe(85);
      expect(normalizePhiOrigin('conic', -90)).toBe(-85);
    });

    it('allows azimuthal phiOrigin to reach the poles', () => {
      expect(normalizePhiOrigin('azimuthal', 90)).toBe(90);
      expect(normalizePhiOrigin('azimuthal', -90)).toBe(-90);
      expect(normalizePhiOrigin('azimuthal', 100)).toBe(90);
    });

    it('uses family defaults for non-finite values', () => {
      expect(normalizePhiOrigin('conic', Number.NaN)).toBe(45);
      expect(normalizePhiOrigin('cylindrical', Number.NaN)).toBe(0);
      expect(normalizePhiOrigin('azimuthal', Number.NaN)).toBe(0);
    });
  });

  describe('normalizeProjectionParams', () => {
    it('falls back to a safe family for unknown families', () => {
      const params = normalizeProjectionParams({
        family: 'unknown' as never,
        distortion: 'conformal',
        lambda0: 0,
        phiOrigin: 0,
        scaleFactor: 1,
      });
      expect(params.family).toBe('cylindrical');
    });

    it('falls back to the family default distortion for unknown distortions', () => {
      const params = normalizeProjectionParams({
        family: 'azimuthal',
        distortion: 'unknown' as never,
        lambda0: 0,
        phiOrigin: 0,
        scaleFactor: 1,
      });
      expect(params.distortion).toBe('equalArea');
    });

    it('preserves valid values', () => {
      const params = normalizeProjectionParams({
        family: 'conic',
        distortion: 'equalArea',
        lambda0: 45,
        phiOrigin: 30,
        scaleFactor: 1.05,
      });
      expect(params).toEqual({
        family: 'conic',
        distortion: 'equalArea',
        lambda0: 45,
        phiOrigin: 30,
        scaleFactor: 1.05,
      });
    });
  });

  describe('mergeProjectionParams', () => {
    it('returns the base when the patch is empty', () => {
      const base = defaultParamsForFamily('cylindrical');
      expect(mergeProjectionParams(base, {})).toEqual(base);
    });

    it('returns the base when the patch is nullish', () => {
      const base = defaultParamsForFamily('cylindrical');
      expect(mergeProjectionParams(base, undefined as never)).toEqual(base);
    });

    it('clamps merged numeric values', () => {
      const base = defaultParamsForFamily('cylindrical');
      const merged = mergeProjectionParams(base, { lambda0: 200 });
      expect(merged.lambda0).toBe(180);
    });

    it('ignores non-finite patch values', () => {
      const base = defaultParamsForFamily('cylindrical');
      const merged = mergeProjectionParams(base, {
        lambda0: Number.NaN,
        phiOrigin: Number.POSITIVE_INFINITY,
        scaleFactor: Number.NEGATIVE_INFINITY,
      });
      expect(merged).toEqual(base);
    });

    it('ignores invalid family and distortion in the patch', () => {
      const base = defaultParamsForFamily('conic');
      const merged = mergeProjectionParams(base, {
        family: 'unknown' as never,
        distortion: 'unknown' as never,
      });
      expect(merged.family).toBe('conic');
      expect(merged.distortion).toBe('equidistant');
    });
  });

  describe('defaultParamsForFamily', () => {
    it('returns cylindrical defaults', () => {
      expect(defaultParamsForFamily('cylindrical')).toEqual({
        family: 'cylindrical',
        distortion: 'conformal',
        lambda0: 0,
        phiOrigin: 0,
        scaleFactor: 1,
      });
    });

    it('returns conic defaults', () => {
      expect(defaultParamsForFamily('conic')).toEqual({
        family: 'conic',
        distortion: 'equidistant',
        lambda0: 0,
        phiOrigin: 45,
        scaleFactor: 1,
      });
    });

    it('returns azimuthal defaults', () => {
      expect(defaultParamsForFamily('azimuthal')).toEqual({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 0,
        phiOrigin: 0,
        scaleFactor: 1,
      });
    });

    it('falls back to cylindrical for unknown families', () => {
      expect(defaultParamsForFamily('unknown' as never)).toEqual(
        defaultParamsForFamily('cylindrical'),
      );
    });
  });
});
