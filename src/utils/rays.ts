// Central-meridian ray fan: every segment connects a point on the globe's
// surface to the corresponding point on the auxiliary surface. The endpoints
// come from the same mapping as the 3D wireframe, so the beams and the visible
// map describe exactly the same region.

import { RAY_COUNT, safeWorldRadius } from '../constants/geometry';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import {
  createSurfaceMapping,
  type SurfaceMapping,
} from './auxProjection';
import { rayLatitudeRange } from './projection';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';

export interface RayOptions {
  radius?: number;
  rayCount?: number;
}

function rayCountOf(requested: number | undefined): number {
  return Math.max(
    1,
    typeof requested === 'number' && Number.isFinite(requested)
      ? Math.floor(requested)
      : RAY_COUNT,
  );
}

/**
 * Build the fan from a mapping that was already created.
 *
 * Taking the mapping (instead of the raw parameters) is what makes the rays
 * inseparable from the wireframe: both come from one `createSurfaceMapping`,
 * so a beam can never end on a surface the graticule was not drawn on, and the
 * sphere radius is the very one the mapping was built with.
 */
export function computeCentralMeridianRaysFromMapping(
  mapping: SurfaceMapping,
  rayCount?: number,
): [Vec3, Vec3][] {
  const { params, radius, toWorld } = mapping;

  // An empty intersection with the pole-free band means no ray can honestly
  // be drawn: the fan must not invent a region the 2D map does not show.
  const range = rayLatitudeRange(params);
  if (!range) return [];

  const lon = params.lambda0;
  const count = rayCountOf(rayCount);

  const rays: [Vec3, Vec3][] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const lat = range.minLat + t * (range.maxLat - range.minLat);
    const start = lonLatToVec3(lon, lat, radius);
    const end = toWorld(lon, lat);
    if (end) rays.push([start, end]);
  }

  return rays;
}

export function computeCentralMeridianRays(
  params: ProjectionParams,
  options: RayOptions = {},
): [Vec3, Vec3][] {
  const normalized = normalizeProjectionParams(params);
  const mapping = createSurfaceMapping(
    normalized,
    safeWorldRadius(options.radius),
  );
  return computeCentralMeridianRaysFromMapping(mapping, options.rayCount);
}