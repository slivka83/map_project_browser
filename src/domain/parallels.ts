// Standard-parallel rules shared by the 2D projection and the 3D auxiliary
// surface. Keeping them in one place prevents the map and the globe from
// silently using different clamps or signs.

import {
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  CYLINDER_MAX_PARALLEL,
} from '../constants/geometry';
import { normalizeNumericParam } from './projection';

/**
 * Magnitude of the standard parallel of a normal cylindrical projection.
 * A normal cylinder is symmetric about the equator, so the sign is ignored.
 */
export function cylindricalStandardParallel(phiOrigin: number): number {
  return Math.min(
    Math.abs(normalizeNumericParam('phiOrigin', phiOrigin)),
    CYLINDER_MAX_PARALLEL,
  );
}

/**
 * Signed standard parallel of a normal conic projection. A negative value is a
 * southern cone, not an absolute value with a flipped group.
 */
export function conicStandardParallel(phiOrigin: number): number {
  const normalized = normalizeNumericParam('phiOrigin', phiOrigin);
  const sign = normalized < 0 ? -1 : 1;
  return sign * Math.min(Math.abs(normalized), CONE_MAX_PARALLEL);
}

/**
 * A conic projection whose standard parallel is close to the equator has its
 * apex at (or near) infinity. Both the 2D projection and the 3D surface switch
 * to the matching secant cylinder below this threshold.
 */
export function isConicCylinderLimit(phiOrigin: number): boolean {
  return (
    Math.abs(normalizeNumericParam('phiOrigin', phiOrigin)) < CONE_MIN_PARALLEL
  );
}
