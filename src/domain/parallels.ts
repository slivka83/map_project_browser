// Standard-parallel rules shared by the 2D projection and the 3D auxiliary
// surface. Keeping them in one place prevents the map and the globe from
// silently using different clamps or signs.
//
// Three latitudes matter for the whole application and must never drift apart:
//
//   * the *standard parallel* — the parallel at which the projection keeps its
//     nominal local scale (the secant cylinder's parallel, the cone's tangent
//     circle, or nothing at all for an azimuthal map);
//   * the *reference latitude* — where the local linear scale equals
//     `MAP_SCALE`; for the cylindrical family it is the magnitude of the
//     standard parallel, not the equator;
//   * the *map anchor latitude* — the row of the flat map that is pinned to a
//     fixed height on the auxiliary surface (the equator for a cylinder, the
//     tangent circle for a cone).

import {
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  CYLINDER_MAX_PARALLEL,
} from '../constants/geometry';
import {
  normalizePhiOrigin,
  type ProjectionFamily,
} from './projection';

// A non-finite request must never poison the geometry. The equator is the
// neutral fallback here; the *stored* parameter is normalized per family by
// `normalizePhiOrigin` before it ever reaches these helpers.
function finiteLatitude(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Magnitude of the standard parallel of a normal cylindrical projection.
 * A normal cylinder is symmetric about the equator, so the sign is ignored.
 */
export function cylindricalStandardParallel(phiOrigin: number): number {
  return Math.min(Math.abs(finiteLatitude(phiOrigin)), CYLINDER_MAX_PARALLEL);
}

/**
 * Signed standard parallel of a normal conic projection. A negative value is a
 * southern cone, not an absolute value with a flipped group.
 */
export function conicStandardParallel(phiOrigin: number): number {
  const normalized = finiteLatitude(phiOrigin);
  const sign = normalized < 0 ? -1 : 1;
  return sign * Math.min(Math.abs(normalized), CONE_MAX_PARALLEL);
}

/**
 * A conic projection whose standard parallel is close to the equator has its
 * apex at (or near) infinity. Both the 2D projection and the 3D surface switch
 * to the matching secant cylinder below this threshold.
 */
export function isConicCylinderLimit(phiOrigin: number): boolean {
  return Math.abs(finiteLatitude(phiOrigin)) < CONE_MIN_PARALLEL;
}

/**
 * True when the family is drawn on a cylinder rather than on a real cone:
 * either the cylindrical family itself, or the conic family in its
 * cylinder-limit regime.
 */
export function usesCylinderSurface(
  family: ProjectionFamily,
  phiOrigin: number,
): boolean {
  return family === 'cylindrical' || isConicCylinderLimit(phiOrigin);
}

/**
 * The signed standard parallel of the family, or `null` for the azimuthal
 * family (which has a tangent point instead of a standard parallel).
 */
export function familyStandardParallel(
  family: ProjectionFamily,
  phiOrigin: number,
): number | null {
  if (family === 'azimuthal') return null;
  if (family === 'conic' && !isConicCylinderLimit(phiOrigin)) {
    return conicStandardParallel(phiOrigin);
  }
  return cylindricalStandardParallel(phiOrigin);
}

/**
 * Latitude at which the projection's local linear scale equals the nominal
 * `MAP_SCALE`.
 *
 * - cylindrical: the magnitude of the standard parallel (the secant cylinder's
 *   parallel) — *not* the equator, which only coincides with it for φ₀ = 0;
 * - conic: the signed standard parallel, i.e. the tangent circle; in the
 *   cylinder-limit regime the family behaves like a secant cylinder, so the
 *   magnitude of φ₀ is the reference again;
 * - azimuthal: the tangent point.
 */
export function referenceLatitude(
  family: ProjectionFamily,
  phiOrigin: number,
): number {
  if (family === 'azimuthal') {
    return normalizePhiOrigin('azimuthal', phiOrigin);
  }
  if (family === 'conic' && !isConicCylinderLimit(phiOrigin)) {
    return conicStandardParallel(phiOrigin);
  }
  return cylindricalStandardParallel(phiOrigin);
}

/**
 * Latitude of the flat-map row that is pinned to a fixed height on the
 * auxiliary surface.
 *
 * A cylinder is a tube symmetric about the equatorial plane and the cylindrical
 * map is symmetric about the equator, so the equator row is the anchor. A cone
 * is not symmetric: its map is the development of the cone, so the sector's
 * apex is the cone's apex and the tangent circle is the anchor.
 */
export function mapAnchorLatitude(
  family: ProjectionFamily,
  phiOrigin: number,
): number {
  if (family === 'conic' && !isConicCylinderLimit(phiOrigin)) {
    return conicStandardParallel(phiOrigin);
  }
  return 0;
}
