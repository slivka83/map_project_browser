import { describe, expect, it } from 'vitest';
import { buildGraticule } from './graticule';

describe('buildGraticule', () => {
  it('builds 37 meridians and 17 parallels on a 10° grid', () => {
    const graticule = buildGraticule(0);
    expect(graticule.type).toBe('MultiLineString');
    expect(graticule.coordinates).toHaveLength(37 + 17);

    const meridians = graticule.coordinates.slice(0, 37);
    const parallels = graticule.coordinates.slice(37);

    for (const meridian of meridians) {
      expect(meridian[0][1]).toBe(-85);
      expect(meridian[meridian.length - 1][1]).toBe(85);
      const lon = meridian[0][0];
      expect(meridian.every((point) => point[0] === lon)).toBe(true);
    }

    for (const parallel of parallels) {
      const lat = parallel[0][1];
      expect(parallel.every((point) => point[1] === lat)).toBe(true);
      expect(parallel[0][0]).toBe(-180);
      expect(parallel[parallel.length - 1][0]).toBe(180);
    }
  });

  it('aligns the meridians with the central meridian', () => {
    const graticule = buildGraticule(3);
    const meridians = graticule.coordinates.slice(0, 37);
    expect(meridians.some((line) => line[0][0] === 3)).toBe(true);
    expect(meridians.some((line) => line[0][0] === 33)).toBe(true);
    // Both antimeridian edges of a conic sector are present.
    expect(meridians.some((line) => line[0][0] === -177)).toBe(true);
    expect(meridians.some((line) => line[0][0] === 183)).toBe(true);
  });

  it('returns finite coordinates and falls back for invalid inputs', () => {
    for (const graticule of [
      buildGraticule(Number.NaN),
      buildGraticule(0, Number.NaN),
      buildGraticule(0, 0),
      buildGraticule(0, -10),
    ]) {
      expect(graticule.coordinates.length).toBeGreaterThan(0);
      for (const line of graticule.coordinates) {
        for (const [lon, lat] of line) {
          expect(Number.isFinite(lon)).toBe(true);
          expect(Number.isFinite(lat)).toBe(true);
        }
      }
    }
  });
});
