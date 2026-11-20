import { describe, it, expect } from 'vitest';
import {
  AUX_LENGTH,
  AZIMUTHAL_FIT_CAP_DEG,
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  MAP_SCALE,
  RADIUS,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  azimuthalPlaneRadiusFactor,
  computeAuxGraticule,
  computeAuxSphereIntersections,
  computeAuxSurfaceParams,
} from './auxSurface';
import { getD3Projection } from './projection';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';
import type { ProjectionParams } from '../domain/projection';

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

const makeParams = (
  over: Partial<ProjectionParams> = {},
): ProjectionParams => ({
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
  ...over,
});

function azimuth(point: Vec3): number {
  return Math.atan2(point[0], point[2]);
}

function unwrappedSpan(angles: number[]): number {
  // Sum the shortest angular steps instead of subtracting the endpoints: an
  // arc that crosses the atan2 branch cut has first/last angles that look
  // adjacent even though the arc goes the long way around.
  let span = 0;
  for (let index = 1; index < angles.length; index++) {
    let step = angles[index] - angles[index - 1];
    while (step > Math.PI) step -= Math.PI * 2;
    while (step < -Math.PI) step += Math.PI * 2;
    span += step;
  }
  return Math.abs(span);
}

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
    closeTo(
      surface.size,
      2 * RADIUS * azimuthalPlaneRadiusFactor('equalArea') * 1.05 * 1.02,
      1e-9,
    );
    closeTo(dot(surface.east, surface.north), 0, 1e-9);
  });

  it('sizes the tangent plane from the 100° cap and the distortion model', () => {
    const cap = degToRad(AZIMUTHAL_FIT_CAP_DEG);
    expect(azimuthalPlaneRadiusFactor('conformal')).toBeCloseTo(
      2 * Math.tan(cap / 2),
      12,
    );
    expect(azimuthalPlaneRadiusFactor('equalArea')).toBeCloseTo(
      2 * Math.sin(cap / 2),
      12,
    );
    expect(azimuthalPlaneRadiusFactor('equidistant')).toBeCloseTo(cap, 12);

    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      const surface = computeAuxSurfaceParams(
        'azimuthal',
        10,
        20,
        1,
        RADIUS,
        distortion,
      );
      expect(surface.kind).toBe('plane');
      if (surface.kind !== 'plane') continue;
      closeTo(
        surface.size,
        2 * RADIUS * azimuthalPlaneRadiusFactor(distortion) * 1.02,
        1e-9,
      );
    }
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
  it('projects the cylinder graticule with the same y as the 2D map', () => {
    const params = makeParams({
      family: 'cylindrical',
      distortion: 'equalArea',
      lambda0: 30,
      phiOrigin: 45,
    });
    const surface = computeAuxSurfaceParams('cylindrical', 30, 45, 1);
    if (surface.kind !== 'cylinder') throw new Error('expected cylinder');
    const { meridians, parallels } = computeAuxGraticule(params);

    expect(meridians.length).toBeGreaterThan(8);
    expect(parallels.length).toBeGreaterThan(5);
    for (const line of [...meridians, ...parallels]) {
      for (const point of line) {
        closeTo(radiusFromY(point), surface.radius, 1e-9);
        expect(Math.abs(point[1])).toBeLessThanOrEqual(
          surface.height / 2 + 1e-9,
        );
      }
    }

    const projection = getD3Projection(params);
    const equator = projection([30, 0]) as [number, number];
    const at30 = projection([30, 30]) as [number, number];
    const expectedY = -((at30[1] - equator[1]) * RADIUS) / MAP_SCALE;
    const parallel = parallels.find(
      (line) => Math.abs(line[0][1] - expectedY) < 1e-6,
    );
    expect(parallel, 'a 30° parallel').toBeTruthy();

    // A cylinder keeps geographic longitude as its physical azimuth.
    const angles = meridians.map((line) => azimuth(line[0]));
    expect(
      angles.some(
        (angle) => Math.abs(angle - degToRad(60)) < 1e-6,
      ),
    ).toBe(true);
  });

  it('keeps the full cone graticule on the cone and uses physical longitude for azimuth', () => {
    const params = makeParams({
      family: 'conic',
      distortion: 'equidistant',
      lambda0: 30,
      phiOrigin: 45,
    });
    const surface = computeAuxSurfaceParams('conic', 30, 45, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const { meridians, parallels } = computeAuxGraticule(params);
    const tanParallel = Math.tan(degToRad(45));

    expect(meridians.length).toBeGreaterThan(8);
    expect(parallels.length).toBeGreaterThan(5);
    for (const line of [...meridians, ...parallels]) {
      for (const point of line) {
        closeTo(
          radiusFromY(point),
          Math.abs(surface.apexY - point[1]) * tanParallel,
          1e-6,
        );
        expect(point[1]).toBeGreaterThanOrEqual(
          Math.min(surface.apexY, surface.baseY) - 1e-9,
        );
        expect(point[1]).toBeLessThanOrEqual(
          Math.max(surface.apexY, surface.baseY) + 1e-9,
        );
      }
    }

    // A parallel is horizontal on the cone, even though its 2D y varies with
    // longitude. This is the key difference between a cone and a flat map.
    for (const line of parallels) {
      const y = line[0][1];
      for (const point of line) closeTo(point[1], y, 1e-6);
    }

    // The flat map is a sector, but the rolled cone is complete: when the
    // sector edges are glued at the antimeridian, a parallel is a full circle.
    const span = unwrappedSpan(parallels[0].map(azimuth));
    closeTo(span, 2 * Math.PI, 1e-6);

    // Meridian azimuths are physical longitudes; the cone constant only
    // compresses the flat sector, it does not compress the cone itself.
    const meridianAngles = meridians.map((line) => azimuth(line[0]));
    const expected = [-180, -150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180]
      .map((offset) => degToRad(30) + degToRad(offset));
    for (const angle of expected) {
      expect(
        meridianAngles.some(
          (actual) => Math.abs(Math.atan2(Math.sin(actual - angle), Math.cos(actual - angle))) < 1e-6,
        ),
        `${radToDeg(angle)}°`,
      ).toBe(true);
    }

    // The tangent parallel's axial position comes from the projection's
    // central-meridian radial distance, not from a fixed grid.
    const projection = getD3Projection(params);
    const center = projection([30, 45]) as [number, number];
    const at0 = projection([30, 0]) as [number, number];
    const expectedY =
      surface.tangentY -
      ((at0[1] - center[1]) * RADIUS * Math.cos(degToRad(45))) / MAP_SCALE;
    expect(
      parallels.some((line) => Math.abs(line[0][1] - expectedY) < 1e-6),
    ).toBe(true);
  });

  it('keeps the azimuthal graticule in the tangent plane and inside its size', () => {
    const params = makeParams({
      family: 'azimuthal',
      distortion: 'equalArea',
      lambda0: 15,
      phiOrigin: 25,
    });
    const surface = computeAuxSurfaceParams('azimuthal', 15, 25, 1);
    if (surface.kind !== 'plane') throw new Error('expected plane');
    const { meridians, parallels } = computeAuxGraticule(params);
    const half = surface.size / 2;

    expect(meridians.length).toBeGreaterThan(4);
    expect(parallels.length).toBeGreaterThan(3);
    for (const loop of [...meridians, ...parallels]) {
      for (const point of loop) {
        closeTo(dot(point, surface.normal), RADIUS, 1e-6);
        const delta: Vec3 = [
          point[0] - surface.center[0],
          point[1] - surface.center[1],
          point[2] - surface.center[2],
        ];
        // The plane is a square: clamping the two local coordinates is the
        // correct bound (a corner is half·√2 from the centre).
        closeTo(dot(delta, surface.normal), 0, 1e-6);
        expect(Math.abs(dot(delta, surface.east))).toBeLessThanOrEqual(
          half + 1e-6,
        );
        expect(Math.abs(dot(delta, surface.north))).toBeLessThanOrEqual(
          half + 1e-6,
        );
      }
    }

    // The central meridian passes through the tangent point.
    const central = meridians.some((line) =>
      line.some(
        (point) =>
          Math.hypot(
            point[0] - surface.center[0],
            point[1] - surface.center[1],
            point[2] - surface.center[2],
          ) < 1e-6,
      ),
    );
    expect(central).toBe(true);
  });

  it('supports custom step sizes and falls back for invalid ones', () => {
    const params = makeParams({
      family: 'cylindrical',
      distortion: 'equidistant',
      phiOrigin: 30,
    });
    const dense = computeAuxGraticule(params);
    const sparse = computeAuxGraticule(params, {
      meridianStepDeg: 90,
      parallelStepDeg: 30,
      sampleStepDeg: 10,
    });
    expect(sparse.meridians.length).toBeLessThan(dense.meridians.length);
    expect(sparse.parallels.length).toBeLessThan(dense.parallels.length);

    const fallback = computeAuxGraticule(params, {
      meridianStepDeg: Number.NaN,
      parallelStepDeg: Number.POSITIVE_INFINITY,
      sampleStepDeg: 0,
    });
    expect(fallback.meridians.length).toBe(dense.meridians.length);
    expect(fallback.parallels.length).toBe(dense.parallels.length);
  });

  it('keeps a southern cone on the full physical cone', () => {
    const params = makeParams({
      family: 'conic',
      distortion: 'conformal',
      lambda0: 0,
      phiOrigin: -45,
    });
    const surface = computeAuxSurfaceParams('conic', 0, -45, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const { parallels } = computeAuxGraticule(params);
    const span = unwrappedSpan(parallels[0].map(azimuth));
    closeTo(span, 2 * Math.PI, 1e-6);
    for (const point of parallels[0]) {
      expect(point[1]).toBeLessThan(Math.abs(surface.apexY));
    }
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

  it('draws full intersection circles on the physical cone', () => {
    for (const parallel of [10, 30, 45, 85, -10, -45, -85]) {
      const rings = computeAuxSphereIntersections('conic', 30, parallel, 1);
      expect(rings, `parallel ${parallel}`).toHaveLength(1);
      const span = unwrappedSpan(rings[0].map(azimuth));
      closeTo(span, 2 * Math.PI, 1e-6);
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
