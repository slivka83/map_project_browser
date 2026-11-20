import { describe, it, expect } from 'vitest';
import {
  AUX_LENGTH,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  degToRad,
} from '../constants/geometry';
import {
  computeAuxGraticule,
  computeAuxSphereIntersections,
  computeAuxSurfaceParams,
  computeCentralMeridianRays,
} from './auxSurfaceGeometry';
import {
  lonLatToVec3,
  type Vec3,
} from './sphereGeometry';

const base = {
  family: 'cylindrical' as const,
  distortion: 'equalArea' as const,
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
};

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

describe('computeAuxSurfaceParams', () => {
  it('builds a cylinder with radius R·cos(φ₀)·s', () => {
    const surface = computeAuxSurfaceParams('cylindrical', 30, 45, 1.05);
    expect(surface.kind).toBe('cylinder');
    if (surface.kind !== 'cylinder') return;
    closeTo(surface.radius, RADIUS * Math.cos(degToRad(45)) * 1.05, 1e-9);
    closeTo(surface.height, AUX_LENGTH * RADIUS, 1e-9);
    closeTo(surface.meridianOffset, degToRad(30), 1e-9);
  });

  it('uses the cylinder limit for conic |φ₀| < 10°', () => {
    const surface = computeAuxSurfaceParams('conic', 0, 5, 1);
    expect(surface.kind).toBe('cylinder');
    if (surface.kind !== 'cylinder') return;
    closeTo(surface.radius, RADIUS * Math.cos(degToRad(5)), 1e-9);
  });

  it('builds a northern cone with a positive apex', () => {
    const surface = computeAuxSurfaceParams('conic', 0, 30, 1);
    expect(surface.kind).toBe('cone');
    if (surface.kind !== 'cone') return;
    expect(surface.sign).toBe(1);
    expect(surface.apexY).toBeGreaterThan(0);
    expect(surface.baseY).toBeLessThan(0);
    closeTo(surface.baseRadius, surface.height * Math.tan(degToRad(30)), 1e-9);
  });

  it('builds a southern cone with a negative apex', () => {
    const surface = computeAuxSurfaceParams('conic', 0, -30, 1);
    expect(surface.kind).toBe('cone');
    if (surface.kind !== 'cone') return;
    expect(surface.sign).toBe(-1);
    expect(surface.apexY).toBeLessThan(0);
    expect(surface.baseY).toBeGreaterThan(0);
  });

  it('builds a tangent plane at the requested point', () => {
    const surface = computeAuxSurfaceParams('azimuthal', 15, 25, 1.05);
    expect(surface.kind).toBe('plane');
    if (surface.kind !== 'plane') return;
    const point = lonLatToVec3(15, 25, RADIUS);
    for (let i = 0; i < 3; i++) {
      closeTo(surface.center[i], point[i], 1e-9);
      closeTo(surface.normal[i], point[i] / RADIUS, 1e-9);
    }
    closeTo(surface.size, AUX_LENGTH * RADIUS * 1.05, 1e-9);
    closeTo(dot(surface.east, surface.north), 0, 1e-9);
  });
});

describe('computeAuxGraticule', () => {
  it('keeps a cylinder graticule on its radius', () => {
    const surface = computeAuxSurfaceParams('cylindrical', 30, 0, 1.05);
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const { meridians, parallels } = computeAuxGraticule(surface);
    expect(meridians).toHaveLength(16);
    expect(parallels).toHaveLength(8);
    for (const loop of [...meridians, ...parallels]) {
      for (const point of loop) {
        closeTo(radiusFromY(point), surface.radius, 1e-9);
        expect(Math.abs(point[1])).toBeLessThanOrEqual(surface.height / 2 + 1e-9);
      }
    }
  });

  it('keeps a cone graticule on the cone and starts meridians at the apex', () => {
    const surface = computeAuxSurfaceParams('conic', 0, 30, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const { meridians, parallels } = computeAuxGraticule(surface);
    for (const loop of parallels) {
      for (const point of loop) {
        closeTo(
          radiusFromY(point),
          Math.abs(surface.apexY - point[1]) * Math.tan(degToRad(30)),
          1e-6,
        );
      }
    }
    for (const meridian of meridians) {
      closeTo(meridian[0][0], 0, 1e-9);
      closeTo(meridian[0][1], surface.apexY, 1e-9);
      closeTo(meridian[0][2], 0, 1e-9);
      closeTo(meridian[1][1], surface.baseY, 1e-9);
      closeTo(radiusFromY(meridian[1]), surface.baseRadius, 1e-9);
    }
  });

  it('keeps an azimuthal graticule in the tangent plane', () => {
    const surface = computeAuxSurfaceParams('azimuthal', 10, 20, 1);
    if (surface.kind !== 'plane') throw new Error('expected plane');
    const { meridians, parallels } = computeAuxGraticule(surface);
    const half = surface.size / 2;
    for (const loop of [...meridians, ...parallels]) {
      for (const point of loop) {
        closeTo(dot(point, surface.normal), RADIUS, 1e-6);
        const delta: Vec3 = [
          point[0] - surface.center[0],
          point[1] - surface.center[1],
          point[2] - surface.center[2],
        ];
        expect(Math.hypot(delta[0], delta[1], delta[2])).toBeLessThanOrEqual(half + 1e-6);
      }
    }
    for (const meridian of meridians) {
      closeTo(meridian[0][0], surface.center[0], 1e-9);
      closeTo(meridian[0][1], surface.center[1], 1e-9);
      closeTo(meridian[0][2], surface.center[2], 1e-9);
    }
  });

  it('respects custom segment counts', () => {
    const surface = computeAuxSurfaceParams('cylindrical', 0, 0, 1);
    const graticule = computeAuxGraticule(surface, 4, 2);
    expect(graticule.meridians).toHaveLength(4);
    expect(graticule.parallels).toHaveLength(3);
  });
});

describe('computeAuxSphereIntersections', () => {
  it('a tangent cylinder at the equator has one circle', () => {
    const rings = computeAuxSphereIntersections('cylindrical', 0, 0, 1);
    expect(rings).toHaveLength(1);
    for (const [x, y, z] of rings[0]) {
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      closeTo(y, 0, 1e-9);
    }
  });

  it('an immersed cylinder has two circles on the sphere', () => {
    const rings = computeAuxSphereIntersections('cylindrical', 0, 0, 0.9);
    expect(rings).toHaveLength(2);
    for (const ring of rings) {
      for (const [x, y, z] of ring) closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
    }
  });

  it('a cylinder enclosing the sphere has no circles', () => {
    expect(computeAuxSphereIntersections('cylindrical', 0, 0, 1.1)).toHaveLength(0);
  });

  it('a secant cylinder at φ₀ intersects at ±φ₀', () => {
    const rings = computeAuxSphereIntersections('cylindrical', 0, 45, 1);
    expect(rings).toHaveLength(2);
    const heights = rings.map((ring) => ring[0][1]).sort((a, b) => a - b);
    closeTo(heights[0], -RADIUS * Math.sin(degToRad(45)), 1e-6);
    closeTo(heights[1], RADIUS * Math.sin(degToRad(45)), 1e-6);
  });

  it('a tangent cone at its standard parallel has one circle', () => {
    const rings = computeAuxSphereIntersections('conic', 0, 30, 1);
    expect(rings).toHaveLength(1);
    for (const [x, y, z] of rings[0]) {
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      closeTo(y, RADIUS * Math.sin(degToRad(30)), 1e-6);
    }
  });

  it('an immersed cone has two circles, a detached cone none', () => {
    expect(computeAuxSphereIntersections('conic', 0, 30, 0.9)).toHaveLength(2);
    expect(computeAuxSphereIntersections('conic', 0, 30, 1.1)).toHaveLength(0);
  });

  it('a southern cone intersects at the negative standard parallel', () => {
    const rings = computeAuxSphereIntersections('conic', 0, -40, 1);
    expect(rings).toHaveLength(1);
    closeTo(rings[0][0][1], -RADIUS * Math.sin(degToRad(40)), 1e-6);
  });

  it('the conic cylinder limit uses cylinder intersections', () => {
    expect(computeAuxSphereIntersections('conic', 0, 5, 1)).toHaveLength(2);
    expect(computeAuxSphereIntersections('conic', 0, 5, 1.1)).toHaveLength(0);
  });

  it('an azimuthal plane has a small marker ring on the sphere', () => {
    const rings = computeAuxSphereIntersections('azimuthal', 15, 25, 1);
    expect(rings).toHaveLength(1);
    const center = lonLatToVec3(15, 25, RADIUS);
    for (const [x, y, z] of rings[0]) {
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      const chord = Math.hypot(x - center[0], y - center[1], z - center[2]);
      expect(chord).toBeLessThanOrEqual(2 * RADIUS * Math.sin(degToRad(4) / 2) + 1e-6);
    }
  });
});

describe('computeCentralMeridianRays', () => {
  it('returns RAY_COUNT segments, each starting on the globe surface', () => {
    const rays = computeCentralMeridianRays(base);
    expect(rays).toHaveLength(RAY_COUNT);
    for (const [start] of rays) {
      closeTo(Math.hypot(start[0], start[1], start[2]), RADIUS, 1e-9);
    }
    const firstLat = (Math.asin(rays[0][0][1] / RADIUS) * 180) / Math.PI;
    const lastLat =
      (Math.asin(rays[rays.length - 1][0][1] / RADIUS) * 180) / Math.PI;
    closeTo(firstLat, -RAY_LAT_MAX, 1e-9);
    closeTo(lastLat, RAY_LAT_MAX, 1e-9);
  });

  it('keeps cylindrical ray endpoints on the cylinder', () => {
    const scaleFactor = 0.9;
    const surface = computeAuxSurfaceParams('cylindrical', 0, 0, scaleFactor);
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const rays = computeCentralMeridianRays({ ...base, scaleFactor });
    for (const [, end] of rays) {
      closeTo(radiusFromY(end), surface.radius, 1e-9);
      expect(Math.abs(end[1])).toBeLessThanOrEqual(surface.height / 2 + 1e-9);
    }
  });

  it('keeps azimuthal ray endpoints in the tangent plane and inside its size', () => {
    const lambda0 = 15;
    const phiOrigin = 25;
    const surface = computeAuxSurfaceParams('azimuthal', lambda0, phiOrigin, 1);
    if (surface.kind !== 'plane') throw new Error('expected plane');
    const rays = computeCentralMeridianRays({
      ...base,
      family: 'azimuthal',
      lambda0,
      phiOrigin,
    });
    for (const [, end] of rays) {
      closeTo(dot(end, surface.normal), RADIUS, 1e-6);
      const delta: Vec3 = [
        end[0] - surface.center[0],
        end[1] - surface.center[1],
        end[2] - surface.center[2],
      ];
      expect(Math.hypot(delta[0], delta[1], delta[2])).toBeLessThanOrEqual(
        surface.size / 2 + 1e-6,
      );
    }
  });

  it('keeps conic ray endpoints on the cone', () => {
    const phiOrigin = 40;
    const surface = computeAuxSurfaceParams('conic', 0, phiOrigin, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const rays = computeCentralMeridianRays({ ...base, family: 'conic', phiOrigin });
    for (const [, end] of rays) {
      const expectedRadius =
        Math.abs(surface.apexY - end[1]) * Math.tan(degToRad(phiOrigin));
      closeTo(radiusFromY(end), expectedRadius, 1e-6);
      expect(end[1]).toBeGreaterThanOrEqual(Math.min(surface.apexY, surface.baseY) - 1e-9);
      expect(end[1]).toBeLessThanOrEqual(Math.max(surface.apexY, surface.baseY) + 1e-9);
    }
  });

  it('keeps southern conic ray endpoints on the southern cone', () => {
    const phiOrigin = -40;
    const surface = computeAuxSurfaceParams('conic', 0, phiOrigin, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    expect(surface.sign).toBe(-1);
    const rays = computeCentralMeridianRays({ ...base, family: 'conic', phiOrigin });
    for (const [, end] of rays) {
      closeTo(
        radiusFromY(end),
        Math.abs(surface.apexY - end[1]) * Math.tan(degToRad(40)),
        1e-6,
      );
    }
  });

  it('handles a single requested ray and a custom count', () => {
    const single = computeCentralMeridianRays({ ...base, rayCount: 1 });
    expect(single).toHaveLength(1);
    closeTo(single[0][0][1], 0, 1e-9);

    const seven = computeCentralMeridianRays({ ...base, rayCount: 7 });
    expect(seven).toHaveLength(7);
  });

  it('clamps Mercator ray heights to the finite cylinder', () => {
    const surface = computeAuxSurfaceParams('cylindrical', 0, 0, 1);
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const rays = computeCentralMeridianRays({
      ...base,
      distortion: 'conformal',
      phiOrigin: 0,
    });
    for (const [, end] of rays) {
      expect(Math.abs(end[1])).toBeLessThanOrEqual(surface.height / 2 + 1e-9);
    }
  });

  it('follows lambda0 and the new world convention', () => {
    const rays = computeCentralMeridianRays({ ...base, lambda0: 90 });
    for (const [start, end] of rays) {
      closeTo(Math.atan2(start[0], start[2]), Math.PI / 2, 1e-9);
      closeTo(Math.atan2(end[0], end[2]), Math.PI / 2, 1e-9);
      expect(start[0]).toBeGreaterThan(0);
    }
  });
});
