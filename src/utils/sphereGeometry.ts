// Pure spherical / developable-surface geometry shared by the projection
// mapper and the 3D scene. No Three.js and no React here, so every formula is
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

export function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-12) return [0, 0, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export interface TangentBasis {
  center: Vec3;
  normal: Vec3;
  east: Vec3;
  north: Vec3;
}

// Orthonormal east/north tangent basis at a sphere point. Shared by the
// azimuthal tangent plane, its grid and its tangency marker.
export function computeTangentBasis(
  lon: number,
  lat: number,
  radius = RADIUS,
): TangentBasis {
  const center = lonLatToVec3(lon, lat, radius);
  const normal = normalize(center);
  // At the poles "east" is undefined; any unit vector perpendicular to the
  // normal works because the plane grid is rotationally symmetric.
  const east =
    Math.abs(normal[1]) > 0.9999
      ? ([1, 0, 0] as Vec3)
      : normalize(cross([0, 1, 0], normal));
  const north = normalize(cross(normal, east));
  return { center, normal, east, north };
}

// A full circle of constant latitude on a surface of revolution. `lonOffset`
// rotates the seam without changing the circle itself.
export function circlePoints(
  radius: number,
  y: number,
  segments = RING_SEGMENTS,
  lonOffset = 0,
): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const lon = lonOffset + (i / segments) * Math.PI * 2;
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
    Math.abs(phiOrigin),
    CYLINDER_MAX_PARALLEL,
  );
  return {
    standardParallelDeg,
    radius: radius * Math.cos(degToRad(standardParallelDeg)) * scaleFactor,
    height: AUX_LENGTH * radius,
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
  const absPhi = Math.abs(phiOrigin);
  if (absPhi < CONE_MIN_PARALLEL) return null;

  const standardParallelDeg = Math.sign(phiOrigin) * Math.min(absPhi, CONE_MAX_PARALLEL);
  const standardParallelRad = degToRad(Math.abs(standardParallelDeg));
  const sign: 1 | -1 = standardParallelDeg < 0 ? -1 : 1;
  const tan = Math.tan(standardParallelRad);

  const shift = (scaleFactor - 1) * CONE_SHIFT_PER_SCALE * radius * sign;
  const apexY = (sign * radius) / Math.sin(standardParallelRad) + shift;
  const baseYBeforeTruncation = -sign * CONE_Y_BASE * radius + shift;
  const maxHeight = (CONE_MAX_RADIUS_FACTOR * radius) / tan;
  const height = Math.min(Math.abs(apexY - baseYBeforeTruncation), maxHeight);
  const baseY = apexY - sign * height;

  return {
    standardParallelDeg,
    standardParallelRad,
    sign,
    apexY,
    baseY,
    height,
    baseRadius: height * tan,
    tangentY: sign * radius * Math.sin(standardParallelRad) + shift,
  };
}

// Cone radius at a signed axial height.
export function coneRadiusAt(cone: ConeParams, y: number): number {
  return Math.abs(cone.apexY - y) * Math.tan(cone.standardParallelRad);
}

// True when a conic projection is represented by its cylinder limit.
export const isConicCylinderLimit = (phiOrigin: number): boolean =>
  Math.abs(phiOrigin) < CONE_MIN_PARALLEL;

export interface ConeSphereIntersection {
  /** Signed axial height of the intersection circle. */
  y: number;
  /** Latitude (deg) of the intersection circle on the sphere. */
  latitudeDeg: number;
  radius: number;
}

// Real circles where the (possibly shifted, truncated) cone meets the sphere.
// 0, 1 or 2 roots of (coneRadius(y))² + y² = R² inside the cone's extent.
export function coneSphereIntersections(
  cone: ConeParams,
  radius = RADIUS,
): ConeSphereIntersection[] {
  const t = Math.tan(cone.standardParallelRad);
  const a = cone.apexY;
  const A = 1 + t * t;
  const B = -2 * a * t * t;
  const C = a * a * t * t - radius * radius;
  const discriminant = B * B - 4 * A * C;
  if (discriminant < -1e-9) return [];

  const sqrtD = Math.sqrt(Math.max(0, discriminant));
  const roots =
    sqrtD < 1e-9
      ? [-B / (2 * A)]
      : [(-B + sqrtD) / (2 * A), (-B - sqrtD) / (2 * A)];

  const intersections: ConeSphereIntersection[] = [];
  for (const y of roots) {
    const heightFromApex = (cone.apexY - y) * cone.sign;
    if (heightFromApex < -1e-9 || heightFromApex > cone.height + 1e-9) continue;
    const r = coneRadiusAt(cone, y);
    if (r <= 1e-9) continue;
    const latitudeDeg = radToDeg(Math.asin(clamp(y / radius, -1, 1)));
    intersections.push({ y, latitudeDeg, radius: r });
  }
  return intersections;
}
