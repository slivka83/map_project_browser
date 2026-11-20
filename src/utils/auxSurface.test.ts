import { describe, it, expect } from 'vitest';
import {
  AUX_LENGTH,
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  RADIUS,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  computeAuxGraticule,
  computeAuxSphereIntersections,
  computeAuxSurfaceParams,
} from './auxSurface';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';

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

  it('orients the polar tangent plane along the central meridian', () => {
    const atZero = computeAuxSurfaceParams('azimuthal', 0, 90, 1);
    const atNinety = computeAuxSurfaceParams('azimuthal', 90, 90, 1);
    expect(atZero.kind).toBe('plane');
    expect(atNinety.kind).toBe('plane');
    if (atZero.kind !== 'plane' || atNinety.kind !== 'plane') return;
    // At a pole the east/north frame must follow λ₀ instead of an arbitrary
    // fixed direction.
    closeTo(atZero.east[0], 1, 1e-9);
    closeTo(atZero.east[2], 0, 1e-9);
    closeTo(atNinety.east[0], 0, 1e-9);
    closeTo(atNinety.east[2], -1, 1e-9);
    expect(atZero.north).not.toEqual(atNinety.north);
  });

  it('normalizes out-of-range direct inputs', () => {
    const clamped = computeAuxSurfaceParams('azimuthal', 300, -120, 5);
    const expected = computeAuxSurfaceParams('azimuthal', 180, -90, 1.1);
    expect(clamped).toEqual(expected);

    const invalidFamily = computeAuxSurfaceParams(
      'unknown' as never,
      0,
      0,
      1,
    );
    expect(invalidFamily.kind).toBe('cylinder');

    const invalidRadius = computeAuxSurfaceParams(
      'cylindrical',
      0,
      0,
      1,
      0,
    );
    expect(invalidRadius).toEqual(
      computeAuxSurfaceParams('cylindrical', 0, 0, 1),
    );

    // A damaged conic φ₀ must not silently become the cylinder limit.
    const invalidConicPhi = computeAuxSurfaceParams(
      'conic',
      0,
      Number.NaN,
      1,
    );
    expect(invalidConicPhi.kind).toBe('cone');
    if (invalidConicPhi.kind === 'cone') {
      expect(radToDeg(invalidConicPhi.standardParallelRad)).toBeCloseTo(45, 9);
    }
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
        expect(Math.abs(point[1])).toBeLessThanOrEqual(
          surface.height / 2 + 1e-9,
        );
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
        expect(Math.hypot(delta[0], delta[1], delta[2])).toBeLessThanOrEqual(
          half + 1e-6,
        );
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

  it('falls back to defaults for non-finite segment counts', () => {
    const surface = computeAuxSurfaceParams('conic', 0, 30, 1);
    const graticule = computeAuxGraticule(
      surface,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    );
    expect(graticule.meridians).toHaveLength(16);
    expect(graticule.parallels).toHaveLength(7);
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
      for (const [x, y, z] of ring) {
        closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      }
    }
  });

  it('a cylinder enclosing the sphere has no circles', () => {
    expect(
      computeAuxSphereIntersections('cylindrical', 0, 0, 1.1),
    ).toHaveLength(0);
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

  it('never emits a duplicate tangent ring for any clamped parallel', () => {
    for (let parallel = CONE_MIN_PARALLEL; parallel <= CONE_MAX_PARALLEL; parallel++) {
      const rings = computeAuxSphereIntersections('conic', 0, parallel, 1);
      expect(rings.length, `parallel ${parallel}`).toBe(1);
    }
    for (let parallel = -CONE_MIN_PARALLEL; parallel >= -CONE_MAX_PARALLEL; parallel--) {
      const rings = computeAuxSphereIntersections('conic', 0, parallel, 1);
      expect(rings.length, `parallel ${parallel}`).toBe(1);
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
      expect(chord).toBeLessThanOrEqual(
        2 * RADIUS * Math.sin(degToRad(4) / 2) + 1e-6,
      );
    }
  });

  it('rotates the polar tangency marker with the central meridian', () => {
    const rings = computeAuxSphereIntersections('azimuthal', 90, 90, 1);
    expect(rings).toHaveLength(1);
    const center = lonLatToVec3(90, 90, RADIUS);
    for (const [x, y, z] of rings[0]) {
      const chord = Math.hypot(x - center[0], y - center[1], z - center[2]);
      expect(chord).toBeLessThanOrEqual(
        2 * RADIUS * Math.sin(degToRad(4) / 2) + 1e-6,
      );
    }
  });
});
