// Pure spherical / developable-surface geometry shared by the projection
// maths and the 3D scene. No Three.js and no React here, so every formula is
// unit-testable in jsdom.

import {
  AUX_LENGTH,
  CONE_MAX_PARALLEL,
  CONE_MAX_RADIUS_FACTOR,
  CONE_MIN_PARALLEL,
  CONE_SHIFT_PER_SCALE,
  CONE_Y_BASE,
  CYLINDER_MAX_PARALLEL,
  RADIUS,
  RING_SEGMENTS,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import { normalizeNumericParam } from '../domain/projection';

export type Vec3 = [number, number, number];

// World-space convention:
//   +Z  -> prime meridian (lon = 0), facing the default camera
//   +X  -> east (lon = +90)
//   +Y  -> north pole
// so increasing longitude runs to the right when the globe is viewed from +Z.
export function lonLatToVec3(lon: number, lat: number, radius = RADIUS): Vec3 {
  const lonRad = degToRad(lon);
  const latRad = degToRad(lat);
  const cosLat = Math.cos(latRad);
  return [
    radius * cosLat * Math.sin(lonRad),
    radius * Math.sin(latRad),
    radius * cosLat * Math.cos(lonRad),
  ];
}

export interface TangentBasis {
  center: Vec3;
  normal: Vec3;
  east: Vec3;
  north: Vec3;
}

/**
 * Orthonormal east/north/up tangent basis at a sphere point.
 *
 * Uses the analytic derivatives instead of a special case at the poles: at a
 * pole the basis then depends on the chosen longitude, which is exactly what
 * the azimuthal tangent plane and its ray fan need (the plane is oriented
 * along the central meridian).
 */
export function computeTangentBasis(
  lon: number,
  lat: number,
  radius = RADIUS,
): TangentBasis {
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;
  const lonRad = degToRad(lon);
  const latRad = degToRad(lat);
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);

  const normal: Vec3 = [cosLat * sinLon, sinLat, cosLat * cosLon];
  return {
    center: [
      normal[0] * sphereRadius,
      normal[1] * sphereRadius,
      normal[2] * sphereRadius,
    ],
    normal,
    east: [cosLon, 0, -sinLon],
    north: [-sinLat * sinLon, cosLat, -sinLat * cosLon],
  };
}

// A full circle of constant latitude on a surface of revolution. `lonOffset`
// rotates the seam without changing the circle itself.
export function circlePoints(
  radius: number,
  y: number,
  segments = RING_SEGMENTS,
  lonOffset = 0,
): Vec3[] {
  const count = Number.isFinite(segments)
    ? Math.max(1, Math.floor(segments))
    : RING_SEGMENTS;
  const points: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    const lon = lonOffset + (i / count) * Math.PI * 2;
    points.push([radius * Math.sin(lon), y, radius * Math.cos(lon)]);
  }
  return points;
}

// ---------------------------------------------------------------------------
// Cylinder
// ---------------------------------------------------------------------------

export interface CylinderParams {
  /** Standard parallel magnitude in degrees (0 = tangent at the equator). */
  standardParallelDeg: number;
  /** Auxiliary cylinder radius in world units. */
  radius: number;
  /** Visible cylinder height in world units. */
  height: number;
}

// A normal cylinder of radius R·cos(φ₀)·s is tangent to the sphere at the
// equator when φ₀ = 0 and secant at ±φ₀ when φ₀ > 0 and s = 1.
export function computeCylinder(
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): CylinderParams {
  const standardParallelDeg = Math.min(
    Math.abs(normalizeNumericParam('phiOrigin', phiOrigin)),
    CYLINDER_MAX_PARALLEL,
  );
  const immersion = normalizeNumericParam('scaleFactor', scaleFactor);
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;

  return {
    standardParallelDeg,
    radius:
      sphereRadius * Math.cos(degToRad(standardParallelDeg)) * immersion,
    height: AUX_LENGTH * sphereRadius,
  };
}

// ---------------------------------------------------------------------------
// Cone
// ---------------------------------------------------------------------------

export interface ConeParams {
  /** Signed standard parallel in degrees (negative = southern cone). */
  standardParallelDeg: number;
  /** Standard parallel magnitude in radians. */
  standardParallelRad: number;
  sign: 1 | -1;
  /** Signed axial height of the geometric apex. */
  apexY: number;
  /** Signed axial height of the (possibly truncated) base. */
  baseY: number;
  /** Positive axial extent from apex to base. */
  height: number;
  /** Radius of the base circle. */
  baseRadius: number;
  /** Axial height at which the cone has the sphere's radius at φ₀. */
  tangentY: number;
}

// Tangent (and, for scaleFactor ≠ 1, axially shifted) cone through the
// standard parallel φ₀. Returns null in the cylinder limit |φ₀| < 10°, where
// the apex is at infinity and the cone would be useless as a 3D object.
export function computeCone(
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): ConeParams | null {
  const safePhi = normalizeNumericParam('phiOrigin', phiOrigin);
  const absPhi = Math.abs(safePhi);
  if (absPhi < CONE_MIN_PARALLEL) return null;

  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;
  const immersion = normalizeNumericParam('scaleFactor', scaleFactor);
  const sign: 1 | -1 = safePhi < 0 ? -1 : 1;
  const standardParallelDeg = sign * Math.min(absPhi, CONE_MAX_PARALLEL);
  const standardParallelRad = degToRad(Math.abs(standardParallelDeg));
  const tan = Math.tan(standardParallelRad);

  const shift =
    (immersion - 1) * CONE_SHIFT_PER_SCALE * sphereRadius * sign;
  const apexY = (sign * sphereRadius) / Math.sin(standardParallelRad) + shift;
  const baseYBeforeTruncation =
    -sign * CONE_Y_BASE * sphereRadius + shift;
  const maxHeight = (CONE_MAX_RADIUS_FACTOR * sphereRadius) / tan;
  const height = Math.min(
    Math.abs(apexY - baseYBeforeTruncation),
    maxHeight,
  );
  const baseY = apexY - sign * height;

  return {
    standardParallelDeg,
    standardParallelRad,
    sign,
    apexY,
    baseY,
    height,
    baseRadius: height * tan,
    tangentY: sign * sphereRadius * Math.sin(standardParallelRad) + shift,
  };
}

// Cone radius at a signed axial height.
export function coneRadiusAt(cone: ConeParams, y: number): number {
  return Math.abs(cone.apexY - y) * Math.tan(cone.standardParallelRad);
}

// True when a conic projection is represented by its cylinder limit.
export const isConicCylinderLimit = (phiOrigin: number): boolean =>
  Math.abs(normalizeNumericParam('phiOrigin', phiOrigin)) < CONE_MIN_PARALLEL;

export interface ConeSphereIntersection {
  /** Signed axial height of the intersection circle. */
  y: number;
  /** Latitude (deg) of the intersection circle on the sphere. */
  latitudeDeg: number;
  radius: number;
}

// Scale-aware tolerances: the quadratic is expressed in world units, so a
// fixed absolute epsilon would classify some tangent cones as two roots (and
// draw a duplicated ring) while missing genuine intersections at other sizes.
const DISCRIMINANT_EPSILON_FACTOR = 1e-12;
const ROOT_HEIGHT_EPSILON_FACTOR = 1e-9;
const RADIUS_EPSILON_FACTOR = 1e-9;

function discriminantTolerance(a: number, b: number, c: number): number {
  return (
    DISCRIMINANT_EPSILON_FACTOR *
    (Math.abs(b * b) + Math.abs(4 * a * c) + 1)
  );
}

// Real circles where the (possibly shifted, truncated) cone meets the sphere.
// 0, 1 or 2 roots of (coneRadius(y))² + y² = R² inside the cone's extent.
export function coneSphereIntersections(
  cone: ConeParams,
  radius = RADIUS,
): ConeSphereIntersection[] {
  if (
    !Number.isFinite(radius) ||
    radius <= 0 ||
    !Number.isFinite(cone.standardParallelRad) ||
    !Number.isFinite(cone.apexY) ||
    !Number.isFinite(cone.height) ||
    !Number.isFinite(cone.sign) ||
    cone.height < 0
  ) {
    return [];
  }

  const t = Math.tan(cone.standardParallelRad);
  const a = cone.apexY;
  const A = 1 + t * t;
  const B = -2 * a * t * t;
  const C = a * a * t * t - radius * radius;
  const discriminant = B * B - 4 * A * C;
  const tolerance = discriminantTolerance(A, B, C);
  if (discriminant < -tolerance) return [];

  // Treat a numerically-zero discriminant as the tangent double root. This
  // keeps a tangent cone at exactly one circle instead of two rings that
  // differ only by floating-point noise.
  const tangent = discriminant <= tolerance;
  const sqrtD = tangent ? 0 : Math.sqrt(discriminant);
  const roots = tangent
    ? [-B / (2 * A)]
    : [(-B + sqrtD) / (2 * A), (-B - sqrtD) / (2 * A)];

  const heightEpsilon = ROOT_HEIGHT_EPSILON_FACTOR * Math.max(1, cone.height);
  const radiusEpsilon = RADIUS_EPSILON_FACTOR * radius;
  const intersections: ConeSphereIntersection[] = [];

  for (const y of roots) {
    const heightFromApex = (cone.apexY - y) * cone.sign;
    if (
      heightFromApex < -heightEpsilon ||
      heightFromApex > cone.height + heightEpsilon
    ) {
      continue;
    }
    const r = coneRadiusAt(cone, y);
    if (r <= radiusEpsilon) continue;
    const latitudeDeg = radToDeg(Math.asin(clamp(y / radius, -1, 1)));
    intersections.push({ y, latitudeDeg, radius: r });
  }
  return intersections;
}
