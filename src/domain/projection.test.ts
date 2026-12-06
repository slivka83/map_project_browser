import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISTORTION,
  NUMERIC_PARAM_RANGES,
  PHI_ORIGIN_RANGES,
  defaultParamsForFamily,
  isDistortionModel,
  isNumericParam,
  isProjectionFamily,
  mergeProjectionParams,
  normalizeNumericParam,
  normalizeProjectionParams,
} from './projection';

describe('projection domain', () => {
  it('provides family defaults', () => {
    expect(defaultParamsForFamily('cylindrical')).toEqual({
      family: 'cylindrical',
      distortion: 'conformal',
      lambda0: 0,
      phiOrigin: 0,
      scaleFactor: 1,
    });
    expect(defaultParamsForFamily('conic').distortion).toBe('equidistant');
    expect(defaultParamsForFamily('conic').phiOrigin).toBe(45);
    expect(defaultParamsForFamily('azimuthal').distortion).toBe('equalArea');
    expect(defaultParamsForFamily('azimuthal').phiOrigin).toBe(0);
    expect(DEFAULT_DISTORTION).toEqual({
      cylindrical: 'conformal',
      conic: 'equidistant',
      azimuthal: 'equalArea',
    });
  });

  it('clamps numeric parameters to the documented ranges', () => {
    expect(normalizeNumericParam('lambda0', 200)).toBe(180);
    expect(normalizeNumericParam('lambda0', -200)).toBe(-180);
    expect(normalizeNumericParam('scaleFactor', 0.5)).toBe(0.9);
    expect(normalizeNumericParam('scaleFactor', 2)).toBe(1.1);
    expect(normalizeNumericParam('scaleFactor', 1.05)).toBe(1.05);
  });

  it('replaces non-finite numeric values with defaults', () => {
    expect(normalizeNumericParam('lambda0', Number.NaN)).toBe(0);
    expect(normalizeNumericParam('scaleFactor', Number.NEGATIVE_INFINITY)).toBe(1);
  });

  it('keeps the origin latitude out of the global numeric ranges', () => {
    // φ₀ has a family-dependent range, so it must not be listed twice.
    expect(Object.keys(NUMERIC_PARAM_RANGES).sort()).toEqual([
      'lambda0',
      'scaleFactor',
    ]);
    expect(PHI_ORIGIN_RANGES.cylindrical).toEqual({
      min: -85,
      max: 85,
      step: 0.5,
    });
    expect(PHI_ORIGIN_RANGES.azimuthal).toEqual({
      min: -90,
      max: 90,
      step: 0.5,
    });
  });

  it('normalizes a full parameter set', () => {
    expect(
      normalizeProjectionParams({
        family: 'conic',
        distortion: 'equalArea',
        lambda0: 300,
        phiOrigin: -100,
        scaleFactor: 2,
      }),
    ).toEqual({
      family: 'conic',
      distortion: 'equalArea',
      lambda0: 180,
      // A conic standard parallel is limited to ±85°.
      phiOrigin: -85,
      scaleFactor: 1.1,
    });
  });

  it('limits the origin latitude by family', () => {
    // A standard parallel beyond 85° is meaningless for a cylinder/cone …
    for (const family of ['cylindrical', 'conic'] as const) {
      expect(
        normalizeProjectionParams({
          family,
          distortion: 'conformal',
          lambda0: 0,
          phiOrigin: 100,
          scaleFactor: 1,
        }).phiOrigin,
      ).toBe(85);
      expect(
        normalizeProjectionParams({
          family,
          distortion: 'conformal',
          lambda0: 0,
          phiOrigin: -100,
          scaleFactor: 1,
        }).phiOrigin,
      ).toBe(-85);
    }
    // … while the poles are valid tangent points for an azimuthal map.
    expect(
      normalizeProjectionParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 0,
        phiOrigin: 100,
        scaleFactor: 1,
      }).phiOrigin,
    ).toBe(90);
    expect(
      normalizeProjectionParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        lambda0: 0,
        phiOrigin: -100,
        scaleFactor: 1,
      }).phiOrigin,
    ).toBe(-90);
  });

  it('uses the family default for a non-finite phiOrigin', () => {
    const base = {
      distortion: 'equidistant' as const,
      lambda0: 0,
      scaleFactor: 1,
    };
    expect(
      normalizeProjectionParams({
        ...base,
        family: 'conic',
        phiOrigin: Number.NaN,
      }).phiOrigin,
    ).toBe(45);
    expect(
      normalizeProjectionParams({
        ...base,
        family: 'cylindrical',
        phiOrigin: Number.POSITIVE_INFINITY,
      }).phiOrigin,
    ).toBe(0);
    expect(
      normalizeProjectionParams({
        ...base,
        family: 'azimuthal',
        phiOrigin: Number.NEGATIVE_INFINITY,
      }).phiOrigin,
    ).toBe(0);
  });

  it('falls back to safe family/distortion values at runtime', () => {
    const params = normalizeProjectionParams({
      family: 'unknown' as never,
      distortion: 'unknown' as never,
      lambda0: 0,
      phiOrigin: 0,
      scaleFactor: 1,
    });
    expect(params.family).toBe('cylindrical');
    expect(params.distortion).toBe('conformal');
  });

  it('merges a partial preset and clamps it', () => {
    const base = defaultParamsForFamily('conic');
    expect(mergeProjectionParams(base, { lambda0: 200 })).toEqual({
      ...base,
      lambda0: 180,
    });
    expect(mergeProjectionParams(base, { scaleFactor: 0.5 })).toEqual({
      ...base,
      scaleFactor: 0.9,
    });
  });

  it('ignores undefined and non-finite patch fields instead of resetting them', () => {
    const base = {
      ...defaultParamsForFamily('conic'),
      lambda0: 45,
      phiOrigin: 30,
      scaleFactor: 1.05,
    };
    expect(
      mergeProjectionParams(base, {
        lambda0: Number.NaN,
        phiOrigin: Number.POSITIVE_INFINITY,
        scaleFactor: undefined,
      }),
    ).toEqual(base);
    expect(
      mergeProjectionParams(base, {
        family: 'unknown' as never,
        distortion: 'unknown' as never,
      }),
    ).toEqual(base);
  });

  it('falls back to a valid family for runtime-invalid defaults', () => {
    expect(defaultParamsForFamily('unknown' as never)).toEqual(
      defaultParamsForFamily('cylindrical'),
    );
  });

  it('recognizes valid families and distortions', () => {
    expect(isProjectionFamily('cylindrical')).toBe(true);
    expect(isProjectionFamily('other')).toBe(false);
    expect(isProjectionFamily(null)).toBe(false);
    expect(isDistortionModel('equalArea')).toBe(true);
    expect(isDistortionModel('other')).toBe(false);
    expect(isDistortionModel(42)).toBe(false);
  });

  it('recognizes numeric parameter keys', () => {
    expect(isNumericParam('lambda0')).toBe(true);
    expect(isNumericParam('phiOrigin')).toBe(true);
    expect(isNumericParam('scaleFactor')).toBe(true);
    expect(isNumericParam('family')).toBe(false);
    expect(isNumericParam(undefined)).toBe(false);
  });
});
