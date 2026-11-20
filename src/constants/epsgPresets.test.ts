import { describe, it, expect } from 'vitest';
import { EPSG_PRESETS } from './epsgPresets';
import { NUMERIC_PARAM_RANGES } from '../domain/projection';
import { getD3Projection } from '../utils/projection';

describe('EPSG_PRESETS', () => {
  it('is a non-empty, unique-coded list of real authority codes', () => {
    expect(EPSG_PRESETS.length).toBeGreaterThan(0);
    const codes = new Set(EPSG_PRESETS.map((entry) => entry.code));
    expect(codes.size).toBe(EPSG_PRESETS.length);
    for (const entry of EPSG_PRESETS) {
      expect(entry.code).toMatch(/^EPSG:\d+$/);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.method.length).toBeGreaterThan(0);
      expect(entry.units.length).toBeGreaterThan(0);
    }
  });

  it('includes the main CRS families', () => {
    const codes = new Set(EPSG_PRESETS.map((entry) => entry.code));
    for (const code of ['EPSG:3857', 'EPSG:3031', 'EPSG:3035', 'EPSG:5070']) {
      expect(codes.has(code)).toBe(true);
    }
  });

  it('every preset has valid, in-range params', () => {
    for (const entry of EPSG_PRESETS) {
      const { family, distortion, lambda0, phiOrigin, scaleFactor } = entry.params;
      expect(['cylindrical', 'conic', 'azimuthal']).toContain(family);
      expect(['conformal', 'equalArea', 'equidistant']).toContain(distortion);
      expect(lambda0).toBeGreaterThanOrEqual(-180);
      expect(lambda0).toBeLessThanOrEqual(180);
      expect(phiOrigin).toBeGreaterThanOrEqual(-90);
      expect(phiOrigin).toBeLessThanOrEqual(90);
      expect(scaleFactor).toBeGreaterThanOrEqual(0.9);
      expect(scaleFactor).toBeLessThanOrEqual(1.1);
    }
  });

  it('every preset lies on the UI slider steps', () => {
    for (const entry of EPSG_PRESETS) {
      for (const key of ['lambda0', 'phiOrigin', 'scaleFactor'] as const) {
        const { min, step } = NUMERIC_PARAM_RANGES[key];
        const steps = (entry.params[key] - min) / step;
        expect(
          Math.abs(steps - Math.round(steps)),
          `${entry.code} ${key}=${entry.params[key]}`,
        ).toBeLessThan(1e-9);
      }
    }
  });

  it('every preset resolves to a finite projection at its own centre', () => {
    for (const entry of EPSG_PRESETS) {
      const projection = getD3Projection(entry.params);
      const point = projection([entry.params.lambda0, entry.params.phiOrigin]);
      expect(Array.isArray(point)).toBe(true);
      expect(Number.isFinite((point as number[])[0])).toBe(true);
      expect(Number.isFinite((point as number[])[1])).toBe(true);
    }
  });

  it('uses the equivalent tangent parallel for two-parallel conics', () => {
    // φ₀ = asin(n), where n is the cone constant of the original secant cone.
    // Rounding to the 0.5° slider step must stay within a quarter degree.
    const expected: Record<string, number> = {
      'EPSG:3034': 50.831243324390606,
      'EPSG:2154': 46.519186474948405,
      'EPSG:5070': 37.07335449035207,
      'EPSG:3577': -26.64114787099082,
      'EPSG:3338': 59.62449347470684,
    };

    for (const [code, tangentParallel] of Object.entries(expected)) {
      const entry = EPSG_PRESETS.find((item) => item.code === code);
      expect(entry, code).toBeTruthy();
      expect(
        Math.abs((entry?.params.phiOrigin ?? Number.NaN) - tangentParallel),
        code,
      ).toBeLessThanOrEqual(0.25);
    }
  });

  it('flags two-parallel and polar-standard-parallel approximations', () => {
    const approximate = EPSG_PRESETS.filter((entry) => entry.approx);
    expect(approximate.length).toBeGreaterThan(0);

    // The three polar stereographic CRS use a standard parallel away from the
    // pole and are therefore approximations in this tangent-plane simulator.
    for (const code of ['EPSG:3031', 'EPSG:3995', 'EPSG:3413']) {
      expect(EPSG_PRESETS.find((entry) => entry.code === code)?.approx).toBe(true);
    }
    expect(
      approximate.every(
        (entry) =>
          entry.params.family === 'conic' ||
          entry.params.family === 'azimuthal',
      ),
    ).toBe(true);
  });
});
