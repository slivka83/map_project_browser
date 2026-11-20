// Central-meridian ray fan: every segment connects a point on the globe's
// surface to the corresponding point on the auxiliary surface. This visualises
// the projection's stretch between the sphere and the developable figure.

import {
  MAP_SCALE,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import { computeAuxSurfaceParams } from './auxSurface';
import { getD3Projection } from './projection';
import {
  coneRadiusAtHeight,
  lonLatToVec3,
  type Vec3,
} from './sphereGeometry';

export interface RayParams extends ProjectionParams {
  radius?: number;
  rayCount?: number;
}

type Point = [number, number];

export function computeCentralMeridianRays(params: RayParams): [Vec3, Vec3][] {
  const {
    family,
    distortion,
    lambda0,
    phiOrigin,
    scaleFactor,
  } = normalizeProjectionParams(params);
  const worldRadius =
    Number.isFinite(params.radius) && (params.radius ?? 0) > 0
      ? (params.radius as number)
      : RADIUS;

  const projection = getD3Projection({
    family,
    distortion,
    lambda0,
    phiOrigin,
    scaleFactor,
  });
  const surface = computeAuxSurfaceParams(
    family,
    lambda0,
    phiOrigin,
    scaleFactor,
    worldRadius,
    distortion,
  );

  const project = (lat: number): Point | null => {
    const point = projection([lambda0, lat]) as Point | null;
    return point && Number.isFinite(point[0]) && Number.isFinite(point[1])
      ? point
      : null;
  };

  const wpp = worldRadius / MAP_SCALE;
  const lonRad = degToRad(lambda0);
  const requestedCount = params.rayCount;
  const count = Math.max(
    1,
    Number.isFinite(requestedCount)
      ? Math.floor(requestedCount as number)
      : RAY_COUNT,
  );

  const centerProjection = project(
    surface.kind === 'cone'
      ? surface.sign * radToDeg(surface.standardParallelRad)
      : phiOrigin,
  );
  const cx = centerProjection?.[0] ?? VIEW_CENTER_X;
  const cy = centerProjection?.[1] ?? VIEW_CENTER_Y;

  // A normal cylinder's axial origin is the equator, independent of the
  // standard parallel; use it to anchor the cylindrical ray fan.
  const equatorY = surface.kind === 'cylinder' ? (project(0)?.[1] ?? cy) : cy;

  // A cone's generator makes an angle φ₀ with its axis: a map distance along
  // the generator changes the axial height by that distance × cos φ₀.
  const coneAxialFactor =
    surface.kind === 'cone' ? Math.cos(surface.standardParallelRad) : 1;

  const rays: [Vec3, Vec3][] = [];

  for (let i = 0; i < count; i++) {
    const lat =
      count === 1 ? 0 : -RAY_LAT_MAX + (i * 2 * RAY_LAT_MAX) / (count - 1);
    const start = lonLatToVec3(lambda0, lat, worldRadius);
    const projected = project(lat);

    let end: Vec3;

    if (surface.kind === 'cylinder') {
      const py = projected?.[1] ?? equatorY;
      const y = clamp(
        -(py - equatorY) * wpp,
        -surface.height / 2,
        surface.height / 2,
      );
      end = [
        surface.radius * Math.sin(lonRad),
        y,
        surface.radius * Math.cos(lonRad),
      ];
    } else if (surface.kind === 'plane') {
      const half = surface.size / 2;
      const dx = ((projected?.[0] ?? cx) - cx) * wpp;
      const dy = ((projected?.[1] ?? cy) - cy) * wpp;
      const localX = clamp(dx, -half, half);
      const localY = clamp(-dy, -half, half);
      end = [
        surface.center[0] + surface.east[0] * localX + surface.north[0] * localY,
        surface.center[1] + surface.east[1] * localX + surface.north[1] * localY,
        surface.center[2] + surface.east[2] * localX + surface.north[2] * localY,
      ];
    } else {
      // Cone: map the projected distance from the tangent circle to a slant
      // distance along the generator, then to a signed axial height. Clamp to
      // the (possibly truncated) cone so every beam lands on the surface.
      const py = projected?.[1] ?? cy;
      const yMin = Math.min(surface.apexY, surface.baseY);
      const yMax = Math.max(surface.apexY, surface.baseY);
      const y = clamp(
        surface.tangentY - (py - cy) * wpp * coneAxialFactor,
        yMin,
        yMax,
      );
      const r = coneRadiusAtHeight(
        surface.apexY,
        y,
        surface.standardParallelRad,
      );
      end = [r * Math.sin(lonRad), y, r * Math.cos(lonRad)];
    }

    rays.push([start, end]);
  }

  return rays;
}
