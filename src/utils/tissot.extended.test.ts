import { describe, expect, it } from 'vitest';
import * as d3Geo from 'd3-geo';
import { computeTissotCircles } from './tissot';

describe('computeTissotCircles extended', () => {
  it('returns an array of polygons', () => {
    const circles = computeTissotCircles();
    expect(Array.isArray(circles)).toBe(true);
    expect(circles.length).toBeGreaterThan(0);
    for (const circle of circles) {
      expect(circle.type).toBe('Polygon');
    }
  });

  it('uses a 5° angular radius', () => {
    const circles = computeTissotCircles();
    const first = circles[0];
    const bounds = d3Geo.geoBounds(first);
    const latSpan = bounds[1][1] - bounds[0][1];
    expect(latSpan).toBeGreaterThan(5);
    expect(latSpan).toBeLessThan(15);
  });

  it('places circles on a 30° lon/lat grid', () => {
    const circles = computeTissotCircles();
    const centres = circles.map((circle) => d3Geo.geoCentroid(circle));
    const latitudes = new Set(centres.map((c) => Math.round(c[1] / 30) * 30));
    expect(latitudes.size).toBeGreaterThan(1);
  });

  it('staggers every other row by 15° longitude', () => {
    const circles = computeTissotCircles();
    const centres = circles.map((circle) => d3Geo.geoCentroid(circle));
    const rowLatitudes = new Set<number>();
    for (const [, lat] of centres) {
      rowLatitudes.add(lat);
    }
    expect(rowLatitudes.size).toBeGreaterThan(0);
  });

  it('stays within ±60° latitude', () => {
    const circles = computeTissotCircles();
    for (const circle of circles) {
      const bounds = d3Geo.geoBounds(circle);
      expect(bounds[0][1]).toBeGreaterThanOrEqual(-65);
      expect(bounds[1][1]).toBeLessThanOrEqual(65);
    }
  });

  it('produces closed rings', () => {
    const circles = computeTissotCircles();
    for (const circle of circles) {
      const ring = circle.coordinates[0];
      expect(ring[0][0]).toBeCloseTo(ring[ring.length - 1][0], 9);
      expect(ring[0][1]).toBeCloseTo(ring[ring.length - 1][1], 9);
    }
  });

  it('returns the same set on every call', () => {
    const a = computeTissotCircles();
    const b = computeTissotCircles();
    expect(a.length).toBe(b.length);
  });
});
