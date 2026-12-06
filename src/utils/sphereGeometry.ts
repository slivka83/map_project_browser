// Pure spherical / developable-surface geometry shared by the projection
// maths and the 3D scene. No Three.js and no React here, so every formula is
// unit-testable in jsdom.

import {
  AUX_SIZE_MARGIN,
  CONE_MAX_RADIUS_FACTOR,
  CONE_SHIFT_PER_SCALE,
  CONE_Y_BASE,
  CYLINDER_MIN_HEIGHT_FACTOR,
  GLOBE_ARC_STEP_DEG,
  RADIUS,
  RING_SEGMENTS,
  clamp,
  degToRad,
  radToDeg,
  safeWorldRadius,
} from '../constants/geometry';
import {
  conicStandardParallel,
  cylindricalStandardParallel,
  isConicCylinderLimit,
} from '../domain/parallels';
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

function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Subdivide a straight 3D segment between two points on a sphere into a
 * great-circle arc. A long GeoJSON coastline edge (e.g. Antarctica at 1:110m)
 * is otherwise drawn as a chord through the globe instead of along its
 * surface, which visibly disagrees with d3's geodesic interpolation on the 2D
 * map. The radius of each endpoint is preserved (interpolated linearly for a
 * small inflation difference).
 */
export function greatCircleArc(
  start: Vec3,
  end: Vec3,
  maxStepRad = degToRad(GLOBE_ARC_STEP_DEG),
): Vec3[] {
  const lengthA = Math.hypot(start[0], start[1], start[2]);
  const lengthB = Math.hypot(end[0], end[1], end[2]);
  const step =
    Number.isFinite(maxStepRad) && maxStepRad > 0
      ? maxStepRad
      : degToRad(GLOBE_ARC_STEP_DEG);

  if (!(lengthA > 0) || !(lengthB > 0)) return [start, end];

  const a: Vec3 = [
    start[0] / lengthA,
    start[1] / lengthA,
    start[2] / lengthA,
  ];
  const b: Vec3 = [end[0] / lengthB, end[1] / lengthB, end[2] / lengthB];
  const angle = Math.acos(clamp(dotVec3(a, b), -1, 1));
  if (!Number.isFinite(angle) || angle <= step) {
    return [start, end];
  }
  // Exactly antipodal endpoints (within 1e-9 rad) have no unique plane, and
  // the slerp weights would divide by sin(angle) ≈ 0. A straight chord is
  // wrong but finite; real GeoJSON edges never reach that precision (a
  // near-antipodal edge still takes the general path above).
  if (angle >= Math.PI - 1e-9) {
    return [start, end];
  }

  const count = Math.ceil(angle / step);
  const sinAngle = Math.sin(angle);
  if (!(sinAngle > 0)) return [start, end];

  const points: Vec3[] = [];
  for (let index = 0; index <= count; index++) {
    const t = index / count;
    const wa = Math.sin((1 - t) * angle) / sinAngle;
    const wb = Math.sin(t * angle) / sinAngle;
    const radius = lengthA + (lengthB - lengthA) * t;
    points.push([
      (a[0] * wa + b[0] * wb) * radius,
      (a[1] * wa + b[1] * wb) * radius,
      (a[2] * wa + b[2] * wb) * radius,
    ]);
  }
  return points;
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
  const sphereRadius = safeWorldRadius(radius);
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

// A full circle of constant latitude on a surface of revolution. `radOffset`
// rotates the seam (in radians) without changing the circle itself.
export function circlePoints(
  radius: number,
  y: number,
  segments = RING_SEGMENTS,
  radOffset = 0,
): Vec3[] {
  const count = Number.isFinite(segments)
    ? Math.max(1, Math.floor(segments))
    : RING_SEGMENTS;
  const points: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    const lon = radOffset + (i / count) * Math.PI * 2;
    points.push([radius * Math.sin(lon), y, radius * Math.cos(lon)]);
  }
  return points;
}

/**
 * Flatten polylines into the `[start, end, start, end, …]` pairs a segmented
 * line (`LineSegments2`) expects. A whole wireframe drawn that way is one
 * object and one draw call instead of one per polyline; polylines with fewer
 * than two points contribute nothing.
 */
export function polylineSegments(polylines: Vec3[][]): Vec3[] {
  const segments: Vec3[] = [];
  for (const line of polylines) {
    for (let index = 1; index < line.length; index++) {
      segments.push(line[index - 1], line[index]);
    }
  }
  return segments;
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

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

// A normal cylinder of radius R·cos(φ₀)·s is tangent to the sphere at the
// equator when φ₀ = 0 and secant at ±φ₀ when φ₀ > 0 and s = 1.
//
// `mapHeight` is the world height of the region the 2D map occupies on the
// cylinder (measured by auxProjection from the fitted latitude band). The
// cylinder is a tube symmetric about the equatorial plane and the map's
// equator row is anchored at y = 0, so the required height is twice the
// larger of the two reaches (north of and south of the equator), not the
// (smaller) total span between the band edges.
export function computeCylinder(
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
  mapHeight = 0,
): CylinderParams {
  const standardParallelDeg = cylindricalStandardParallel(phiOrigin);
  const immersion = normalizeNumericParam('scaleFactor', scaleFactor);
  const sphereRadius = safeWorldRadius(radius);

  return {
    standardParallelDeg,
    radius:
      sphereRadius * Math.cos(degToRad(standardParallelDeg)) * immersion,
    height: Math.max(
      CYLINDER_MIN_HEIGHT_FACTOR * sphereRadius,
      nonNegative(mapHeight) * AUX_SIZE_MARGIN,
    ),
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
//
// Geometry: the apex sits at sign·R/sin φ₀, the tangent circle at
// sign·R·sin φ₀ with radius R·cos φ₀, so the generator makes the angle φ₀ with
// the axis and the apex→tangent axial distance is R·cos²φ₀/sin φ₀.
//
// `mapDrop` is how far the fitted map region reaches **along the map plane**
// past the tangent circle, away from the apex, in world units. It is a
// distance along the cone's generator (the flat map's radial coordinate), so
// it must be converted to an axial extent through the generator angle:
// axial = slant·cos φ₀. Adding it unconverted would inflate the cone by up to
// 1/cos φ₀ (11× near the pole); converting it keeps the base only the
// AUX_SIZE_MARGIN slack beyond the map's far edge. It is measured on the
// tangent circle, so it does not depend on the immersion shift.
export function computeCone(
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
  mapDrop = 0,
): ConeParams | null {
  if (isConicCylinderLimit(phiOrigin)) return null;

  const sphereRadius = safeWorldRadius(radius);
  const immersion = normalizeNumericParam('scaleFactor', scaleFactor);
  const standardParallelDeg = conicStandardParallel(phiOrigin);
  const sign: 1 | -1 = standardParallelDeg < 0 ? -1 : 1;
  const standardParallelRad = degToRad(Math.abs(standardParallelDeg));
  const tan = Math.tan(standardParallelRad);

  const shift =
    (immersion - 1) * CONE_SHIFT_PER_SCALE * sphereRadius * sign;
  const apexY = (sign * sphereRadius) / Math.sin(standardParallelRad) + shift;
  const tangentY =
    sign * sphereRadius * Math.sin(standardParallelRad) + shift;
  // The shift moves apex and tangent circle together, so this distance is the
  // shift-free axial reach of the tangent geometry itself.
  const apexToTangent = Math.abs(apexY - tangentY);

  const baseYBeforeTruncation =
    -sign * CONE_Y_BASE * sphereRadius + shift;
  const heightFromBase = Math.abs(apexY - baseYBeforeTruncation);
  // The map's slant reach past the tangent circle, converted to the cone's
  // axial direction (generator angle φ₀) and given its safety slack.
  const heightFromMap =
    apexToTangent +
    nonNegative(mapDrop) *
      Math.cos(standardParallelRad) *
      AUX_SIZE_MARGIN;
  // `heightFromMap` never reaches this cap for real parameters (`mapDrop` comes
  // from a finite fitted band — see the "never presses a map point onto the
  // rim" grid test), so the map is never truncated. The fixed base
  // `heightFromBase` does exceed it from |φ₀| ≈ 60° upwards: there the cone ends
  // at the 2.6·R radius cap instead of at −0.35·R, which is still well beyond
  // the map's far edge (at φ₀ = 85° the map needs 1.66·R, the cap gives 2.6·R).
  const maxHeight = (CONE_MAX_RADIUS_FACTOR * sphereRadius) / tan;
  const height = Math.min(
    Math.max(heightFromBase, heightFromMap),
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
    tangentY,
  };
}

// Cone radius at a signed axial height. The generator slope is tan φ₀.
export function coneRadiusAtHeight(
  apexY: number,
  y: number,
  standardParallelRad: number,
): number {
  return Math.abs(apexY - y) * Math.tan(standardParallelRad);
}

export function coneRadiusAt(cone: ConeParams, y: number): number {
  return coneRadiusAtHeight(cone.apexY, y, cone.standardParallelRad);
}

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
