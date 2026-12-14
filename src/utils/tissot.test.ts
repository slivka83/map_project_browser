import { describe, expect, it } from 'vitest';
import { computeTissotCircles } from './tissot';
import { lonLatToVec3 } from './sphereGeometry';
import { radToDeg } from '../constants/geometry';

function circleCenter(ring: [number, number][]): [number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [lon, lat] of ring) {
    const [vx, vy, vz] = lonLatToVec3(lon, lat, 1);
    x += vx;
    y += vy;
    z += vz;
  }
  const lon = radToDeg(Math.atan2(x, z));
  const lat = radToDeg(Math.asin(y / Math.hypot(x, y, z)));
  return [lon, lat];
}

describe('computeTissotCircles', () => {
  it('returns a full staggered 30° grid: 5 rows × 12 circles', () => {
    expect(computeTissotCircles()).toHaveLength(60);
  });

  it('reuses the cached geographic set between calls', () => {
    expect(computeTissotCircles()).toBe(computeTissotCircles());
  });

  it('returns real Polygon geometries with finite, non-degenerate rings', () => {
    for (const circle of computeTissotCircles()) {
      expect(circle.type).toBe('Polygon');
      const ring = circle.coordinates[0];
      expect(ring.length).toBeGreaterThan(3);
      for (const [lon, lat] of ring) {
        expect(Number.isFinite(lon)).toBe(true);
        expect(Number.isFinite(lat)).toBe(true);
        expect(Math.abs(lon)).toBeLessThanOrEqual(180.000001);
        expect(Math.abs(lat)).toBeLessThanOrEqual(90.000001);
      }
    }
  });

  it('places every circle centre on the expected staggered grid', () => {
    const circles = computeTissotCircles();
    expect(circles).toHaveLength(60);

    for (const circle of circles) {
      const [lon, lat] = circleCenter(
        circle.coordinates[0] as [number, number][],
      );

      const gridLat = Math.round(lat / 30) * 30;
      expect(Math.abs(lat - gridLat)).toBeLessThan(0.2);

      const row = Math.round((gridLat + 60) / 30);
      const offset = row % 2 === 0 ? 0 : 15;
      const nearestLon = Math.round((lon - offset) / 30) * 30 + offset;
      const lonDelta = Math.abs(((lon - nearestLon + 540) % 360) - 180);
      expect(lonDelta).toBeLessThan(0.2);
    }
  });
});
