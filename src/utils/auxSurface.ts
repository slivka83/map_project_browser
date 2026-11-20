// Auxiliary developable surface (cylinder / cone / tangent plane), its
// wireframe graticule and the real surface↔globe intersection rings.
// Everything is expressed in world coordinates by sphereGeometry.ts.

import {
  AUX_LENGTH,
  AZIMUTHAL_POINT_DEG,
  RADIUS,
  RING_SEGMENTS,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  DEFAULT_PHI_ORIGIN,
  isProjectionFamily,
  normalizeNumericParam,
} from '../domain/projection';
import type { ProjectionFamily } from '../domain/projection';
import {
  circlePoints,
  computeCone,
  computeCylinder,
  computeTangentBasis,
  coneSphereIntersections,
  type ConeParams,
  type Vec3,
} from './sphereGeometry';

const GRATICULE_CIRCLE_SEGMENTS = 64;
const GRATICULE_MERIDIAN_SEGMENTS = 48;

export type AuxSurfaceParams =
  | {
      kind: 'cylinder';
      radius: number;
      height: number;
      meridianOffset: number;
    }
  | {
      kind: 'cone';
      standardParallelRad: number;
      sign: 1 | -1;
      apexY: number;
      baseY: number;
      height: number;
      baseRadius: number;
      tangentY: number;
      meridianOffset: number;
    }
  | {
      kind: 'plane';
      center: Vec3;
      normal: Vec3;
      east: Vec3;
      north: Vec3;
      size: number;
    };

function cylinderSurface(
  phiOrigin: number,
  scaleFactor: number,
  meridianOffset: number,
  radius: number,
): AuxSurfaceParams {
  const cylinder = computeCylinder(phiOrigin, scaleFactor, radius);
  return {
    kind: 'cylinder',
    radius: cylinder.radius,
    height: cylinder.height,
    meridianOffset,
  };
}

export function computeAuxSurfaceParams(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): AuxSurfaceParams {
  const safeFamily = isProjectionFamily(family) ? family : 'cylindrical';
  const safeLambda0 = normalizeNumericParam('lambda0', lambda0);
  const safePhiOrigin = Number.isFinite(phiOrigin)
    ? normalizeNumericParam('phiOrigin', phiOrigin)
    : DEFAULT_PHI_ORIGIN[safeFamily];
  const safeScaleFactor = normalizeNumericParam('scaleFactor', scaleFactor);
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;
  const meridianOffset = degToRad(safeLambda0);

  if (safeFamily === 'azimuthal') {
    const { center, normal, east, north } = computeTangentBasis(
      safeLambda0,
      safePhiOrigin,
      sphereRadius,
    );
    return {
      kind: 'plane',
      center,
      normal,
      east,
      north,
      size: AUX_LENGTH * sphereRadius * safeScaleFactor,
    };
  }

  if (safeFamily === 'conic') {
    const cone = computeCone(safePhiOrigin, safeScaleFactor, sphereRadius);
    if (cone) {
      return {
        kind: 'cone',
        standardParallelRad: cone.standardParallelRad,
        sign: cone.sign,
        apexY: cone.apexY,
        baseY: cone.baseY,
        height: cone.height,
        baseRadius: cone.baseRadius,
        tangentY: cone.tangentY,
        meridianOffset,
      };
    }
  }

  return cylinderSurface(
    safePhiOrigin,
    safeScaleFactor,
    meridianOffset,
    sphereRadius,
  );
}

// ---------------------------------------------------------------------------
// Wireframe graticule (meridians + parallels)
// ---------------------------------------------------------------------------

export interface AuxGraticule {
  meridians: Vec3[][];
  parallels: Vec3[][];
}

function circleAroundCone(
  cone: AuxSurfaceParams & { kind: 'cone' },
  t: number,
): Vec3[] {
  const y = cone.apexY + t * (cone.baseY - cone.apexY);
  return circlePoints(
    t * cone.baseRadius,
    y,
    GRATICULE_CIRCLE_SEGMENTS,
    cone.meridianOffset,
  );
}

export function computeAuxGraticule(
  surface: AuxSurfaceParams,
  meridianCount = 16,
  parallelLevels = 7,
): AuxGraticule {
  const normalizedCount = (value: number, fallback: number): number =>
    Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback;
  const meridiansCount = normalizedCount(meridianCount, 16);
  const levels = normalizedCount(parallelLevels, 7);

  if (surface.kind === 'cylinder') {
    const parallels: Vec3[][] = [];
    for (let i = 0; i <= levels; i++) {
      const y = -surface.height / 2 + (i * surface.height) / levels;
      parallels.push(
        circlePoints(
          surface.radius,
          y,
          GRATICULE_CIRCLE_SEGMENTS,
          surface.meridianOffset,
        ),
      );
    }

    const meridians: Vec3[][] = [];
    for (let i = 0; i < meridiansCount; i++) {
      const lon =
        surface.meridianOffset + (i / meridiansCount) * Math.PI * 2;
      const points: Vec3[] = [];
      for (let j = 0; j <= GRATICULE_MERIDIAN_SEGMENTS; j++) {
        const y =
          -surface.height / 2 +
          (j * surface.height) / GRATICULE_MERIDIAN_SEGMENTS;
        points.push([
          surface.radius * Math.sin(lon),
          y,
          surface.radius * Math.cos(lon),
        ]);
      }
      meridians.push(points);
    }
    return { meridians, parallels };
  }

  if (surface.kind === 'cone') {
    const parallels: Vec3[][] = [];
    for (let i = 1; i <= levels; i++) {
      parallels.push(circleAroundCone(surface, i / levels));
    }

    const meridians: Vec3[][] = [];
    for (let i = 0; i < meridiansCount; i++) {
      const lon =
        surface.meridianOffset + (i / meridiansCount) * Math.PI * 2;
      meridians.push([
        [0, surface.apexY, 0],
        [
          surface.baseRadius * Math.sin(lon),
          surface.baseY,
          surface.baseRadius * Math.cos(lon),
        ],
      ]);
    }
    return { meridians, parallels };
  }

  // Azimuthal tangent plane: concentric circles + radial spokes, mapped from
  // the plane's local (east, north) frame into world coordinates.
  const planeRadius = surface.size / 2;
  const toWorld = (x: number, y: number): Vec3 => [
    surface.center[0] + surface.east[0] * x + surface.north[0] * y,
    surface.center[1] + surface.east[1] * x + surface.north[1] * y,
    surface.center[2] + surface.east[2] * x + surface.north[2] * y,
  ];

  const parallels: Vec3[][] = [];
  for (let k = 1; k <= levels; k++) {
    const r = (planeRadius * k) / levels;
    const ring: Vec3[] = [];
    for (let i = 0; i <= GRATICULE_CIRCLE_SEGMENTS; i++) {
      const angle = (i / GRATICULE_CIRCLE_SEGMENTS) * Math.PI * 2;
      ring.push(toWorld(r * Math.cos(angle), r * Math.sin(angle)));
    }
    parallels.push(ring);
  }

  const meridians: Vec3[][] = [];
  for (let i = 0; i < meridiansCount; i++) {
    const angle = (i / meridiansCount) * Math.PI * 2;
    meridians.push([
      toWorld(0, 0),
      toWorld(planeRadius * Math.cos(angle), planeRadius * Math.sin(angle)),
    ]);
  }
  return { meridians, parallels };
}

// ---------------------------------------------------------------------------
// Real auxiliary-surface ↔ globe intersections
// ---------------------------------------------------------------------------

// A cone surface descriptor already contains everything the intersection
// solver needs; only the signed degree value is derived.
function coneParamsFromSurface(
  surface: AuxSurfaceParams & { kind: 'cone' },
): ConeParams {
  return {
    standardParallelDeg:
      surface.sign * radToDeg(surface.standardParallelRad),
    standardParallelRad: surface.standardParallelRad,
    sign: surface.sign,
    apexY: surface.apexY,
    baseY: surface.baseY,
    height: surface.height,
    baseRadius: surface.baseRadius,
    tangentY: surface.tangentY,
  };
}

// White rings drawn where the auxiliary figure actually meets the sphere:
// 0, 1 or 2 circles for a cylinder/cone. An azimuthal plane is always tangent,
// so its single tangency point is marked with a small spherical cap ring.
// Uses the same normalized surface description as the rendered wireframe, so
// rings and surface can never disagree.
export function computeAuxSphereIntersections(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): Vec3[][] {
  const surface = computeAuxSurfaceParams(
    family,
    lambda0,
    phiOrigin,
    scaleFactor,
    radius,
  );
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;

  if (surface.kind === 'plane') {
    const alpha = degToRad(AZIMUTHAL_POINT_DEG);
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);
    const points: Vec3[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const angle = (i / RING_SEGMENTS) * Math.PI * 2;
      const c = Math.cos(angle) * sinA;
      const s = Math.sin(angle) * sinA;
      points.push([
        sphereRadius *
          (surface.normal[0] * cosA +
            surface.east[0] * c +
            surface.north[0] * s),
        sphereRadius *
          (surface.normal[1] * cosA +
            surface.east[1] * c +
            surface.north[1] * s),
        sphereRadius *
          (surface.normal[2] * cosA +
            surface.east[2] * c +
            surface.north[2] * s),
      ]);
    }
    return [points];
  }

  if (surface.kind === 'cone') {
    return coneSphereIntersections(
      coneParamsFromSurface(surface),
      sphereRadius,
    ).map((intersection) =>
      circlePoints(intersection.radius, intersection.y, RING_SEGMENTS),
    );
  }

  // Cylindrical family, or the conic cylinder limit.
  const r = surface.radius;
  const gap = sphereRadius - r;
  const tolerance = 1e-9 * sphereRadius;
  if (gap < -tolerance) return []; // cylinder encloses the sphere
  if (Math.abs(gap) <= tolerance) {
    return [circlePoints(r, 0, RING_SEGMENTS)]; // tangent
  }
  const y = Math.sqrt(Math.max(0, sphereRadius * sphereRadius - r * r));
  return [
    circlePoints(r, y, RING_SEGMENTS),
    circlePoints(r, -y, RING_SEGMENTS),
  ];
}
