import { describe, expect, it } from 'vitest';
import { buildGraticule } from './graticule';

describe('buildGraticule extended', () => {
  it('returns a MultiLineString', () => {
    const graticule = buildGraticule(0);
    expect(graticule.type).toBe('MultiLineString');
  });

  it('has meridians at lambda0 + 10° offsets', () => {
    const lambda0 = 15;
    const graticule = buildGraticule(lambda0);
    const firstLine = graticule.coordinates[0];
    expect(firstLine[0][0]).toBe(-180 + lambda0);
  });

  it('includes the antimeridian meridian at lambda0 + 180', () => {
    const lambda0 = 0;
    const graticule = buildGraticule(lambda0);
    const longitudes = new Set(graticule.coordinates.map((line) => line[0][0]));
    expect(longitudes.has(180)).toBe(true);
  });

  it('includes the central meridian', () => {
    const lambda0 = 30;
    const graticule = buildGraticule(lambda0);
    const longitudes = new Set(graticule.coordinates.map((line) => line[0][0]));
    expect(longitudes.has(lambda0)).toBe(true);
  });

  it('limits meridian latitudes to ±85°', () => {
    const graticule = buildGraticule(0);
    for (const line of graticule.coordinates) {
      const lon = line[0][0];
      if (lon === undefined) continue;
      // Meridians have constant longitude; parallels vary.
      if (line.every((point) => point[0] === lon)) {
        const lats = line.map((point) => point[1]);
        expect(Math.min(...lats)).toBeGreaterThanOrEqual(-85);
        expect(Math.max(...lats)).toBeLessThanOrEqual(85);
      }
    }
  });

  it('limits parallels to ±80°', () => {
    const graticule = buildGraticule(0);
    for (const line of graticule.coordinates) {
      const lat = line[0][1];
      if (lat === undefined) continue;
      if (line.every((point) => point[1] === lat)) {
        expect(Math.abs(lat)).toBeLessThanOrEqual(80);
      }
    }
  });

  it('uses the default 10° step', () => {
    const graticule = buildGraticule(0);
    const latitudes = new Set<number>();
    for (const line of graticule.coordinates) {
      const lat = line[0][1];
      if (line.every((point) => point[1] === lat)) {
        latitudes.add(lat);
      }
    }
    expect(latitudes.size).toBeGreaterThan(10);
  });

  it('uses a custom step', () => {
    const graticule = buildGraticule(0, 30);
    const latitudes = new Set<number>();
    for (const line of graticule.coordinates) {
      const lat = line[0][1];
      if (line.every((point) => point[1] === lat)) {
        latitudes.add(lat);
      }
    }
    expect(latitudes.size).toBeLessThanOrEqual(7);
  });

  it('falls back to 1° for invalid step', () => {
    const graticule = buildGraticule(0, 0);
    expect(graticule.coordinates.length).toBeGreaterThan(0);
  });

  it('falls back to lambda0 = 0 for non-finite input', () => {
    const graticule = buildGraticule(Number.NaN);
    const firstLine = graticule.coordinates[0];
    expect(firstLine[0][0]).toBe(-180);
  });

  it('produces closed parallel rings', () => {
    const graticule = buildGraticule(0);
    for (const line of graticule.coordinates) {
      const lat = line[0][1];
      if (line.every((point) => point[1] === lat)) {
        expect(line[0][0]).toBe(-180);
        expect(line[line.length - 1][0]).toBe(180);
      }
    }
  });

  it('produces meridians from south to north', () => {
    const graticule = buildGraticule(0);
    for (const line of graticule.coordinates) {
      const lon = line[0][0];
      if (line.every((point) => point[0] === lon)) {
        expect(line[0][1]).toBe(-85);
        expect(line[line.length - 1][1]).toBe(85);
      }
    }
  });
});
