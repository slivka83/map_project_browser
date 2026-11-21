// Central-meridian ray fan: every segment connects a point on the globe's
// surface to the corresponding point on the auxiliary surface. The endpoints
// come from the same mapping as the 3D wireframe, so the beams and the visible
// map describe exactly the same region.

import { RAY_COUNT, safeWorldRadius } from '../constants/geometry';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import { createSurfaceMapping } from './auxProjection';
import { rayLatitudeRange } from './projection';
import { lonLatToVec3, type Vec3 } from './sphereGeometry';

export interface RayParams extends ProjectionParams {
  radius?: number;
  rayCount?: number;
}

export function computeCentralMeridianRays(params: RayParams): [Vec3, Vec3][] {
  const normalized = normalizeProjectionParams(params);
  const worldRadius = safeWorldRadius(params.radius);

  // An empty intersection with the pole-free band means no ray can honestly
  // be drawn: the fan must not invent a region the 2D map does not show.
  const range = rayLatitudeRange(normalized);
  if (!range) return [];

  const { toWorld } = createSurfaceMapping(normalized, worldRadius);
  const lon = normalized.lambda0;

  const requestedCount = params.rayCount;
  const count = Math.max(
    1,
    Number.isFinite(requestedCount)
      ? Math.floor(requestedCount as number)
      : RAY_COUNT,
  );

  const rays: [Vec3, Vec3][] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const lat = range.minLat + t * (range.maxLat - range.minLat);
    const start = lonLatToVec3(lon, lat, worldRadius);
    const end = toWorld(lon, lat);
    if (end) rays.push([start, end]);
  }

  return rays;
}
