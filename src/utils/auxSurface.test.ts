import { describe, it, expect } from 'vitest';
import {
  AUX_SIZE_MARGIN,
  AZIMUTHAL_FIT_CAP_DEG,
  CONE_MAX_PARALLEL,
  CONE_MAX_RADIUS_FACTOR,
  CONE_MIN_PARALLEL,
  CYLINDER_MIN_HEIGHT_FACTOR,
  MAP_SCALE,
  RADIUS,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import { DEFAULT_DISTORTION } from '../domain/projection';
import type { DistortionModel } from '../domain/projection';
import {
  computeAuxGraticule,
  computeAuxSphereIntersections,
} from './auxSurface';
import {
  azimuthalPlaneRadiusFactor,
  computeAuxSurfaceParams,
  createSurfaceMapping,
} from './auxProjection';
import type { AuxSurfaceParams } from './auxProjection';
import { fitLatitudeBand, getD3Projection } from './projection';
import type { LatitudeBand } from './projection';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';
import type { ProjectionParams } from '../domain/projection';

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

// Short wrappers around the real functions: the surface API takes the whole
// parameter object, which is exactly what keeps the rings, the wireframe and
// the rays from drifting apart. The distortion defaults to the family default,
// matching what a bare positional call meant before.
const surfaceOf = (
  family: ProjectionParams['family'],
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius?: number,
  distortion?: DistortionModel,
): AuxSurfaceParams =>
  computeAuxSurfaceParams(
    {
      family,
      distortion: distortion ?? DEFAULT_DISTORTION[family],
      lambda0,
      phiOrigin,
      scaleFactor,
    },
    radius,
  );

const ringsOf = (
  family: ProjectionParams['family'],
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius?: number,
  distortion?: DistortionModel,
): Vec3[][] =>
  computeAuxSphereIntersections(
    {
      family,
      distortion: distortion ?? DEFAULT_DISTORTION[family],
      lambda0,
      phiOrigin,
      scaleFactor,
    },
    radius,
  );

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

// The band families always have a fitted latitude band; the azimuthal family
// is fitted to a spherical cap instead and has none.
const bandOf = (params: ProjectionParams): LatitudeBand => {
  const band = fitLatitudeBand(params);
  if (!band) throw new Error(`expected a latitude band for ${params.family}`);
  return band;
};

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
    const surface = surfaceOf('cylindrical', 30, 45, 1.05);
    expect(surface.kind).toBe('cylinder');
    if (surface.kind !== 'cylinder') return;
    closeTo(surface.radius, RADIUS * Math.cos(degToRad(45)) * 1.05, 1e-9);
    // The cylinder is never shorter than its minimum size; it grows when the
    // fitted map is taller (see the map-extent tests below).
    expect(surface.height).toBeGreaterThanOrEqual(
      CYLINDER_MIN_HEIGHT_FACTOR * RADIUS - 1e-9,
    );
  });

  it('uses the cylinder limit for conic |φ₀| < 10°', () => {
    const surface = surfaceOf('conic', 0, 5, 1);
    expect(surface.kind).toBe('cylinder');
    if (surface.kind !== 'cylinder') return;
    closeTo(surface.radius, RADIUS * Math.cos(degToRad(5)), 1e-9);
  });

  it('builds a northern cone with a positive apex', () => {
    const surface = surfaceOf('conic', 0, 30, 1);
    expect(surface.kind).toBe('cone');
    if (surface.kind !== 'cone') return;
    expect(surface.sign).toBe(1);
    expect(surface.apexY).toBeGreaterThan(0);
    expect(surface.baseY).toBeLessThan(0);
    closeTo(surface.baseRadius, surface.height * Math.tan(degToRad(30)), 1e-9);
  });

  it('builds a southern cone with a negative apex', () => {
    const surface = surfaceOf('conic', 0, -30, 1);
    expect(surface.kind).toBe('cone');
    if (surface.kind !== 'cone') return;
    expect(surface.sign).toBe(-1);
    expect(surface.apexY).toBeLessThan(0);
    expect(surface.baseY).toBeGreaterThan(0);
  });

  it('builds a tangent plane at the requested point', () => {
    const surface = surfaceOf('azimuthal', 15, 25, 1.05);
    expect(surface.kind).toBe('plane');
    if (surface.kind !== 'plane') return;
    const point = lonLatToVec3(15, 25, RADIUS);
    for (let i = 0; i < 3; i++) {
      closeTo(surface.center[i], point[i], 1e-9);
      closeTo(surface.normal[i], point[i] / RADIUS, 1e-9);
    }
    // scaleFactor moves the plane along its normal instead of shrinking the
    // map it carries, so the side length is independent of it.
    closeTo(surface.offset, -0.05 * RADIUS, 1e-9);
    closeTo(
      surface.size,
      2 * RADIUS * azimuthalPlaneRadiusFactor('equalArea') * AUX_SIZE_MARGIN,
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
      const surface = surfaceOf('azimuthal', 10, 20, 1, RADIUS, distortion);
      expect(surface.kind).toBe('plane');
      if (surface.kind !== 'plane') continue;
      closeTo(
        surface.size,
        2 * RADIUS * azimuthalPlaneRadiusFactor(distortion) * AUX_SIZE_MARGIN,
        1e-9,
      );
    }
  });

  it('orients the polar tangent plane along the central meridian', () => {
    const atZero = surfaceOf('azimuthal', 0, 90, 1);
    const atNinety = surfaceOf('azimuthal', 90, 90, 1);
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
    const clamped = surfaceOf('azimuthal', 300, -120, 5);
    const expected = surfaceOf('azimuthal', 180, -90, 1.1);
    expect(clamped).toEqual(expected);

    const invalidFamily = surfaceOf('unknown' as never, 0, 0, 1);
    expect(invalidFamily.kind).toBe('cylinder');

    const invalidRadius = surfaceOf('cylindrical', 0, 0, 1, 0);
    expect(invalidRadius).toEqual(surfaceOf('cylindrical', 0, 0, 1));

    // A damaged conic φ₀ must not silently become the cylinder limit.
    const invalidConicPhi = surfaceOf('conic', 0, Number.NaN, 1);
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
    const surface = surfaceOf('cylindrical', 30, 45, 1);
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
    const surface = surfaceOf('conic', 30, 45, 1);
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
    const surface = surfaceOf('azimuthal', 15, 25, 1);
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
    const surface = surfaceOf('conic', 0, -45, 1);
    if (surface.kind !== 'cone') throw new Error('expected cone');
    const { parallels } = computeAuxGraticule(params);
    const span = unwrappedSpan(parallels[0].map(azimuth));
    closeTo(span, 2 * Math.PI, 1e-6);
    for (const point of parallels[0]) {
      expect(point[1]).toBeLessThan(Math.abs(surface.apexY));
    }
  });
});

// The core geometric invariant: the auxiliary surface is measured from the
// projection, so the region the 2D map shows is always fully contained in the
// 3D figure — no map point may ever be pressed onto a rim.
describe('the auxiliary surface contains the fitted map', () => {
  const distortions: DistortionModel[] = [
    'conformal',
    'equalArea',
    'equidistant',
  ];
  const cases: ProjectionParams[] = [];
  for (const family of ['cylindrical', 'conic'] as const) {
    for (const distortion of distortions) {
      for (const phiOrigin of [10, 15, 30, 45, 60, 75, 85, -15, -45, -85]) {
        for (const scaleFactor of [0.9, 1, 1.1]) {
          cases.push({
            family,
            distortion,
            lambda0: 20,
            phiOrigin,
            scaleFactor,
          });
        }
      }
    }
  }

  it('never presses a map point onto the cylinder or cone', () => {
    for (const params of cases) {
      const label = `${params.family}/${params.distortion}/${params.phiOrigin}/${params.scaleFactor}`;
      const surface = computeAuxSurfaceParams(params);
      const mapping = createSurfaceMapping(params);
      const band = bandOf(params);

      for (let i = 0; i <= 30; i++) {
        const lat =
          band.minLat + (i / 30) * (band.maxLat - band.minLat);
        const point = mapping.toWorld(params.lambda0, lat);
        expect(point, label).not.toBeNull();
        if (!point) continue;

        if (surface.kind === 'cylinder') {
          // Strictly inside: a clamped point would sit exactly on the rim.
          expect(Math.abs(point[1]), label).toBeLessThan(
            surface.height / 2,
          );
        } else if (surface.kind === 'cone') {
          const low = Math.min(surface.baseY, surface.apexY);
          const high = Math.max(surface.baseY, surface.apexY);
          expect(point[1], label).toBeGreaterThan(low);
          expect(point[1], label).toBeLessThan(high);
        }
      }
    }
  });

  it('grows the cylinder with the map and keeps its minimum size', () => {
    const defaultCylinder = surfaceOf('cylindrical', 0, 0, 1);
    if (defaultCylinder.kind !== 'cylinder') {
      throw new Error('expected cylinder');
    }
    // A full Mercator band ±85° is about 2πR tall — as tall as the cylinder
    // is wide — so the old fixed height could never hold it.
    expect(defaultCylinder.height).toBeGreaterThan(
      CYLINDER_MIN_HEIGHT_FACTOR * RADIUS,
    );
    expect(defaultCylinder.height).toBeCloseTo(
      2 *
        (RADIUS * Math.log(Math.tan(Math.PI / 4 + (degToRad(85) / 2)))) *
        AUX_SIZE_MARGIN,
      6,
    );

    const equalArea = surfaceOf(
      'cylindrical',
      0,
      0,
      1,
      undefined,
      'equalArea',
    );
    if (equalArea.kind !== 'cylinder') throw new Error('expected cylinder');
    // ±85° of equal-area cylinder is 2R tall, below the minimum.
    expect(equalArea.height).toBeCloseTo(
      CYLINDER_MIN_HEIGHT_FACTOR * RADIUS,
      9,
    );
  });

  it('grows the cone until it reaches the map', () => {
    for (const phiOrigin of [10, 15, 45, 85, -15, -45]) {
      for (const distortion of distortions) {
        const label = `${phiOrigin}/${distortion}`;
        const params = makeParams({
          family: 'conic',
          distortion,
          phiOrigin,
          scaleFactor: 1,
        });
        const surface = computeAuxSurfaceParams(params);
        if (surface.kind !== 'cone') throw new Error(`expected cone ${label}`);
        const mapping = createSurfaceMapping(params);
        const band = bandOf(params);
        const farLat = phiOrigin >= 0 ? band.minLat : band.maxLat;
        const point = mapping.toWorld(0, farLat);
        expect(point, label).not.toBeNull();
        if (!point) continue;
        // The far edge of the map is inside the cone, with room to spare.
        expect(Math.abs(surface.apexY - point[1]), label).toBeLessThan(
          surface.height,
        );
        // ...and the base radius stays under the hard cap.
        expect(surface.baseRadius).toBeLessThanOrEqual(
          CONE_MAX_RADIUS_FACTOR * RADIUS + 1e-9,
        );
      }
    }
  });

  it('sizes the cone from the map’s axial reach, not its slant reach', () => {
    // The map’s drop past the tangent circle is a distance along the cone’s
    // generator (the flat map’s radial coordinate). It must be converted to
    // an axial extent through cos(φ₀); using it directly inflated the cone by
    // up to 1/cos(φ₀) (11× near the pole) and tripped the radius cap early.
    const cases: Array<[number, DistortionModel, boolean]> = [
      // [φ₀, distortion, map term dominates the fixed base offset?]
      [45, 'conformal', true],
      [-45, 'conformal', true],
      [45, 'equidistant', false],
      [60, 'equalArea', false],
      [85, 'equidistant', false],
    ];

    for (const [phiOrigin, distortion, exact] of cases) {
      const label = `${phiOrigin}/${distortion}`;
      const params = makeParams({
        family: 'conic',
        distortion,
        phiOrigin,
        scaleFactor: 1,
      });
      const surface = computeAuxSurfaceParams(params);
      if (surface.kind !== 'cone') throw new Error(`expected cone ${label}`);

      // Independent measurement: how far the fitted band’s far edge reaches
      // along the map plane, from the projection itself. The anchor row is
      // the cone’s own standard parallel (signed: a southern cone anchors at
      // −|φ₀|), exactly like buildSurface does.
      const projection = getD3Projection(params);
      const anchor = projection([0, phiOrigin]) as [number, number];
      const band = bandOf(params);
      const farLat = phiOrigin >= 0 ? band.minLat : band.maxLat;
      const far = projection([0, farLat]) as [number, number];
      const slant = Math.abs(far[1] - anchor[1]) * (RADIUS / MAP_SCALE);
      const axial = slant * Math.cos(surface.standardParallelRad);

      // Base position measured from the tangent circle, away from the apex.
      const apexToTangent = Math.abs(surface.apexY - surface.tangentY);
      const baseBeyondTangent = surface.height - apexToTangent;
      // The base is always past the map’s far edge with the 2% slack …
      expect(baseBeyondTangent, label).toBeGreaterThanOrEqual(
        axial * AUX_SIZE_MARGIN - 1e-9,
      );
      // … and when the map term is the sizing one, it is exactly there:
      // no unconverted slant inflation (which would overshoot by
      // axial·(1/cos φ₀ − 1), far beyond the slack).
      if (exact) {
        closeTo(baseBeyondTangent, axial * AUX_SIZE_MARGIN, 1e-6);
      }
    }
  });

  it('keeps an immersed plane from clipping the map it carries', () => {
    // Stereographic has the widest fitted cap, so it is the strictest case.
    const tangent = surfaceOf('azimuthal', 0, 0, 1, undefined, 'conformal');
    const immersed = surfaceOf('azimuthal', 0, 0, 0.9, undefined, 'conformal');
    const detached = surfaceOf('azimuthal', 0, 0, 1.1, undefined, 'conformal');
    for (const surface of [tangent, immersed, detached]) {
      if (surface.kind !== 'plane') throw new Error('expected plane');
    }
    if (
      tangent.kind !== 'plane' ||
      immersed.kind !== 'plane' ||
      detached.kind !== 'plane'
    ) {
      return;
    }
    // Immersion moves the plane; it never shrinks the map's square, which
    // would clip the outer ring of the fitted cap at scaleFactor < 0.98.
    closeTo(immersed.size, tangent.size, 1e-9);
    closeTo(detached.size, tangent.size, 1e-9);
    closeTo(tangent.offset, 0, 1e-9);
    closeTo(immersed.offset, 0.1 * RADIUS, 1e-9);
    closeTo(detached.offset, -0.1 * RADIUS, 1e-9);
    // Every map point stays strictly inside the square: the old sizing shrank
    // the square with scaleFactor, so at s < 0.98 the outer ring of the fitted
    // cap was pressed onto its edge.
    const mapping = createSurfaceMapping(
      makeParams({
        family: 'azimuthal',
        distortion: 'conformal',
        phiOrigin: 0,
        scaleFactor: 0.9,
      }),
    );
    const half = immersed.size / 2;
    const samples: Array<[number, number]> = [];
    for (let lon = -99; lon <= 99; lon += 3) samples.push([lon, 0]);
    for (let lat = -89; lat <= 89; lat += 3) samples.push([0, lat]);
    for (let lat = -60; lat <= 60; lat += 15) samples.push([lat, lat]);

    let measured = 0;
    for (const [lon, lat] of samples) {
      const point = mapping.toWorld(lon, lat);
      expect(point, `${lon}/${lat}`).not.toBeNull();
      if (!point) continue;
      const east =
        point[0] * immersed.east[0] + point[2] * immersed.east[2];
      const north =
        point[0] * immersed.north[0] + point[1] * immersed.north[1];
      expect(Math.abs(east), `${lon}/${lat}`).toBeLessThan(half);
      expect(Math.abs(north), `${lon}/${lat}`).toBeLessThan(half);
      measured = Math.max(measured, Math.abs(east), Math.abs(north));
    }
    expect(measured).toBeGreaterThan(half / 1.05);
  });
});

describe('computeAuxSphereIntersections', () => {
  it('a tangent cylinder at the equator has one circle', () => {
    const rings = ringsOf('cylindrical', 0, 0, 1);
    expect(rings).toHaveLength(1);
    for (const [x, y, z] of rings[0]) {
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      closeTo(y, 0, 1e-9);
    }
  });

  it('an immersed cylinder has two circles on the sphere', () => {
    const rings = ringsOf('cylindrical', 0, 0, 0.9);
    expect(rings).toHaveLength(2);
    for (const ring of rings) {
      for (const [x, y, z] of ring) {
        closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      }
    }
  });

  it('a cylinder enclosing the sphere has no circles', () => {
    expect(
      ringsOf('cylindrical', 0, 0, 1.1),
    ).toHaveLength(0);
  });

  it('a secant cylinder at φ₀ intersects at ±φ₀', () => {
    const rings = ringsOf('cylindrical', 0, 45, 1);
    expect(rings).toHaveLength(2);
    const heights = rings.map((ring) => ring[0][1]).sort((a, b) => a - b);
    closeTo(heights[0], -RADIUS * Math.sin(degToRad(45)), 1e-6);
    closeTo(heights[1], RADIUS * Math.sin(degToRad(45)), 1e-6);
  });

  it('a tangent cone at its standard parallel has one circle', () => {
    const rings = ringsOf('conic', 0, 30, 1);
    expect(rings).toHaveLength(1);
    for (const [x, y, z] of rings[0]) {
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      closeTo(y, RADIUS * Math.sin(degToRad(30)), 1e-6);
    }
  });

  it('draws full intersection circles on the physical cone', () => {
    for (const parallel of [10, 30, 45, 85, -10, -45, -85]) {
      const rings = ringsOf('conic', 30, parallel, 1);
      expect(rings, `parallel ${parallel}`).toHaveLength(1);
      const span = unwrappedSpan(rings[0].map(azimuth));
      closeTo(span, 2 * Math.PI, 1e-6);
    }
  });

  it('never emits a duplicate tangent ring for any clamped parallel', () => {
    for (let parallel = CONE_MIN_PARALLEL; parallel <= CONE_MAX_PARALLEL; parallel++) {
      const rings = ringsOf('conic', 0, parallel, 1);
      expect(rings.length, `parallel ${parallel}`).toBe(1);
    }
    for (let parallel = -CONE_MIN_PARALLEL; parallel >= -CONE_MAX_PARALLEL; parallel--) {
      const rings = ringsOf('conic', 0, parallel, 1);
      expect(rings.length, `parallel ${parallel}`).toBe(1);
    }
  });

  it('an immersed cone has two circles, a detached cone none', () => {
    expect(ringsOf('conic', 0, 30, 0.9)).toHaveLength(2);
    expect(ringsOf('conic', 0, 30, 1.1)).toHaveLength(0);
  });

  it('a southern cone intersects at the negative standard parallel', () => {
    const rings = ringsOf('conic', 0, -40, 1);
    expect(rings).toHaveLength(1);
    closeTo(rings[0][0][1], -RADIUS * Math.sin(degToRad(40)), 1e-6);
  });

  it('the conic cylinder limit uses cylinder intersections', () => {
    expect(ringsOf('conic', 0, 5, 1)).toHaveLength(2);
    expect(ringsOf('conic', 0, 5, 1.1)).toHaveLength(0);
  });

  it('an azimuthal plane has a small marker ring on the sphere', () => {
    const rings = ringsOf('azimuthal', 15, 25, 1);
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
    const rings = ringsOf('azimuthal', 90, 90, 1);
    expect(rings).toHaveLength(1);
    const center = lonLatToVec3(90, 90, RADIUS);
    for (const [x, y, z] of rings[0]) {
      const chord = Math.hypot(x - center[0], y - center[1], z - center[2]);
      expect(chord).toBeLessThanOrEqual(
        2 * RADIUS * Math.sin(degToRad(4) / 2) + 1e-6,
      );
    }
  });

  it('cuts a real circle where an immersed plane meets the globe', () => {
    const rings = ringsOf('azimuthal', 0, 0, 0.9);
    expect(rings).toHaveLength(1);
    const planeHeight = 0.9 * RADIUS;
    const expectedRadius = Math.sqrt(
      RADIUS * RADIUS - planeHeight * planeHeight,
    );
    for (const [x, y, z] of rings[0]) {
      // At (λ₀, φ₀) = (0, 0) the plane is z = 0.9·R.
      closeTo(z, planeHeight, 1e-9);
      closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
      closeTo(Math.hypot(x, y), expectedRadius, 1e-6);
    }
  });

  it('a detached plane misses the globe entirely', () => {
    expect(ringsOf('azimuthal', 0, 0, 1.1)).toHaveLength(0);
    expect(ringsOf('azimuthal', 45, -30, 1.1)).toHaveLength(0);
  });

  it('replaces the tangency marker with the real cut once the plane moves', () => {
    const marker = ringsOf('azimuthal', 0, 0, 1);
    expect(marker).toHaveLength(1);
    for (const [, , z] of marker[0]) {
      // A ring on the sphere at 4° around the single contact point.
      closeTo(z, RADIUS * Math.cos(degToRad(4)), 1e-9);
    }

    const cut = ringsOf('azimuthal', 0, 0, 0.9999);
    expect(cut).toHaveLength(1);
    const height = 0.9999 * RADIUS;
    for (const [x, y, z] of cut[0]) {
      closeTo(z, height, 1e-9);
      closeTo(Math.hypot(x, y), Math.sqrt(RADIUS * RADIUS - height * height), 1e-6);
    }
  });
});
