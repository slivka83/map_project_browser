import { describe, expect, it } from 'vitest';
import {
  conicStandardParallel,
  cylindricalStandardParallel,
  familyStandardParallel,
  isConicCylinderLimit,
  mapAnchorLatitude,
  referenceLatitude,
  usesCylinderSurface,
} from './parallels';

describe('parallels extended', () => {
  describe('cylindricalStandardParallel', () => {
    it('handles boundary values', () => {
      expect(cylindricalStandardParallel(85)).toBe(85);
      expect(cylindricalStandardParallel(-85)).toBe(85);
      expect(cylindricalStandardParallel(85.1)).toBe(85);
      expect(cylindricalStandardParallel(-85.1)).toBe(85);
    });

    it('handles non-finite values', () => {
      expect(cylindricalStandardParallel(Number.POSITIVE_INFINITY)).toBe(0);
      expect(cylindricalStandardParallel(Number.NEGATIVE_INFINITY)).toBe(0);
    });

    it('ignores the sign for all values', () => {
      for (const value of [-60, -30, -10, 10, 30, 60]) {
        expect(cylindricalStandardParallel(value)).toBe(Math.abs(value));
      }
    });
  });

  describe('conicStandardParallel', () => {
    it('keeps the sign at boundary values', () => {
      expect(conicStandardParallel(85)).toBe(85);
      expect(conicStandardParallel(-85)).toBe(-85);
      expect(conicStandardParallel(85.1)).toBe(85);
      expect(conicStandardParallel(-85.1)).toBe(-85);
    });

    it('handles non-finite values', () => {
      expect(conicStandardParallel(Number.POSITIVE_INFINITY)).toBe(0);
      expect(conicStandardParallel(Number.NEGATIVE_INFINITY)).toBe(0);
    });

    it('keeps the sign for intermediate values', () => {
      for (const value of [-60, -45, -30, -10.5, 10.5, 30, 45, 60]) {
        expect(Math.sign(conicStandardParallel(value))).toBe(Math.sign(value));
      }
    });
  });

  describe('isConicCylinderLimit', () => {
    it('is true at 0', () => {
      expect(isConicCylinderLimit(0)).toBe(true);
    });

    it('is true just below the threshold', () => {
      expect(isConicCylinderLimit(9.9999)).toBe(true);
      expect(isConicCylinderLimit(-9.9999)).toBe(true);
    });

    it('is false at and above the threshold', () => {
      expect(isConicCylinderLimit(10)).toBe(false);
      expect(isConicCylinderLimit(-10)).toBe(false);
      expect(isConicCylinderLimit(85)).toBe(false);
    });

    it('handles non-finite values safely', () => {
      expect(isConicCylinderLimit(Number.NaN)).toBe(true);
      expect(isConicCylinderLimit(Number.POSITIVE_INFINITY)).toBe(true);
    });
  });

  describe('usesCylinderSurface', () => {
    it('is true for the cylindrical family regardless of phiOrigin', () => {
      for (const phiOrigin of [-90, -45, 0, 45, 90]) {
        expect(usesCylinderSurface('cylindrical', phiOrigin)).toBe(true);
      }
    });

    it('is true for conic near the equator', () => {
      expect(usesCylinderSurface('conic', 0)).toBe(true);
      expect(usesCylinderSurface('conic', 5)).toBe(true);
      expect(usesCylinderSurface('conic', -5)).toBe(true);
    });

    it('is false for conic away from the equator', () => {
      expect(usesCylinderSurface('conic', 45)).toBe(false);
      expect(usesCylinderSurface('conic', -45)).toBe(false);
      expect(usesCylinderSurface('conic', 85)).toBe(false);
    });
  });

  describe('familyStandardParallel', () => {
    it('returns null for azimuthal family', () => {
      for (const phiOrigin of [-90, 0, 90]) {
        expect(familyStandardParallel('azimuthal', phiOrigin)).toBeNull();
      }
    });

    it('returns the absolute value for cylindrical', () => {
      expect(familyStandardParallel('cylindrical', 30)).toBe(30);
      expect(familyStandardParallel('cylindrical', -30)).toBe(30);
    });

    it('returns the signed value for conic outside the limit', () => {
      expect(familyStandardParallel('conic', 45)).toBe(45);
      expect(familyStandardParallel('conic', -45)).toBe(-45);
    });

    it('falls back to cylindrical rule for conic inside the limit', () => {
      expect(familyStandardParallel('conic', 0)).toBe(0);
      expect(familyStandardParallel('conic', 5)).toBe(5);
      expect(familyStandardParallel('conic', -5)).toBe(5);
    });
  });

  describe('referenceLatitude', () => {
    it('equals phiOrigin for azimuthal maps', () => {
      for (const phiOrigin of [-90, -45, 0, 45, 90]) {
        expect(referenceLatitude('azimuthal', phiOrigin)).toBe(phiOrigin);
      }
    });

    it('equals the magnitude for cylindrical maps', () => {
      expect(referenceLatitude('cylindrical', 30)).toBe(30);
      expect(referenceLatitude('cylindrical', -30)).toBe(30);
    });

    it('equals the signed standard parallel for conic maps', () => {
      expect(referenceLatitude('conic', 45)).toBe(45);
      expect(referenceLatitude('conic', -45)).toBe(-45);
    });

    it('falls back to magnitude for conic cylinder limit', () => {
      expect(referenceLatitude('conic', 5)).toBe(5);
      expect(referenceLatitude('conic', -5)).toBe(5);
    });
  });

  describe('mapAnchorLatitude', () => {
    it('is 0 for cylindrical maps', () => {
      for (const phiOrigin of [-85, 0, 85]) {
        expect(mapAnchorLatitude('cylindrical', phiOrigin)).toBe(0);
      }
    });

    it('is 0 for conic cylinder limit', () => {
      expect(mapAnchorLatitude('conic', 0)).toBe(0);
      expect(mapAnchorLatitude('conic', 5)).toBe(0);
    });

    it('is the signed standard parallel for real cones', () => {
      expect(mapAnchorLatitude('conic', 45)).toBe(45);
      expect(mapAnchorLatitude('conic', -45)).toBe(-45);
    });

    it('is 0 for azimuthal maps', () => {
      for (const phiOrigin of [-90, 0, 90]) {
        expect(mapAnchorLatitude('azimuthal', phiOrigin)).toBe(0);
      }
    });
  });
});
