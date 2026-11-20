import { describe, it, expect } from 'vitest';
import { EPSG_PRESETS } from './epsgPresets';
import { getD3Projection } from '../utils/projectionMapper';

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

  it('every preset resolves to a finite projection at its own centre', () => {
    for (const entry of EPSG_PRESETS) {
      const projection = getD3Projection(entry.params);
      const point = projection([entry.params.lambda0, entry.params.phiOrigin]);
      expect(Array.isArray(point)).toBe(true);
      expect(Number.isFinite((point as number[])[0])).toBe(true);
      expect(Number.isFinite((point as number[])[1])).toBe(true);
    }
  });

  it('flags the two-parallel approximations explicitly', () => {
    const approximate = EPSG_PRESETS.filter((entry) => entry.approx);
    expect(approximate.length).toBeGreaterThan(0);
    expect(approximate.every((entry) => entry.params.family === 'conic' || entry.code === 'EPSG:3413')).toBe(true);
  });
});
