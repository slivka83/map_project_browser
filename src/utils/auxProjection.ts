// Auxiliary developable surface and the single map→3D mapping shared by the
// wireframe and the ray fan.
//
// A conic projection is a *sector* in the flat plane, but the physical cone is
// a complete surface of revolution: the sector's two radial edges are the same
// antimeridian and are glued together when the map is rolled onto the cone.
// The 3D figure therefore uses the physical longitude around the cone
// (`azimuth = lon`), not the flat sector angle `n·Δλ`. Meridians, parallels and
// intersection rings are full circles on the cone. This is the key geometric
// convention of the whole 3D scene.

import type { GeoProjection } from 'd3-geo';
import {
  AZIMUTHAL_FIT_CAP_DEG,
  MAP_SCALE,
  RADIUS,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  DEFAULT_DISTORTION,
  DEFAULT_PHI_ORIGIN,
  isProjectionFamily,
  normalizeNumericParam,
  normalizeProjectionParams,
} from '../domain/projection';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
import {
  angularDistanceDeg,
  fitLatitudeBand,
  getD3Projection,
} from './projection';
import {
  computeCone,
  computeCylinder,
  computeTangentBasis,
  type Vec3,
} from './sphereGeometry';

export type AuxSurfaceParams =
  | {
      kind: 'cylinder';
      radius: number;
      height: number;
      /** Longitude of the central meridian, radians. */
      meridianOffset: number;
    }
  | {
      kind: 'cone';
      /** Absolute standard parallel, radians. */
      standardParallelRad: number;
      sign: 1 | -1;
      apexY: number;
      baseY: number;
      height: number;
      baseRadius: number;
      tangentY: number;
      /** Longitude of the central meridian; the seam is opposite it. */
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

type Point = [number, number];

/**
 * Radius of the azimuthal map at the edge of its fitted spherical cap, in
 * sphere radii. All azimuthal models are normalized to unit local scale at the
 * tangent point, so at angular distance θ the map radius is:
 * - stereographic: 2·tan(θ/2);
 * - equal-area: 2·sin(θ/2);
 * - equidistant: θ.
 * The tangent plane must contain that radius, otherwise its graticule and rays
 * would be clipped before the edge of the map that is actually fitted on
 * screen.
 */
export function azimuthalPlaneRadiusFactor(
  distortion: DistortionModel,
): number {
  const cap = degToRad(AZIMUTHAL_FIT_CAP_DEG);
  if (distortion === 'conformal') return 2 * Math.tan(cap / 2);
  if (distortion === 'equalArea') return 2 * Math.sin(cap / 2);
  return cap;
}

export function computeAuxSurfaceParams(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
  distortion?: DistortionModel,
): AuxSurfaceParams {
  const safeFamily = isProjectionFamily(family) ? family : 'cylindrical';
  const safeDistortion = distortion ?? DEFAULT_DISTORTION[safeFamily];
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
      // Side length: the fitted cap becomes a disk of radius f, so a square of
      // side 2·R·f contains it with a small margin.
      size:
        2 *
        sphereRadius *
        azimuthalPlaneRadiusFactor(safeDistortion) *
        safeScaleFactor *
        1.02,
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

  const cylinder = computeCylinder(
    safePhiOrigin,
    safeScaleFactor,
    sphereRadius,
  );
  return {
    kind: 'cylinder',
    radius: cylinder.radius,
    height: cylinder.height,
    meridianOffset,
  };
}

export interface SurfaceMapping {
  /** Normalized parameters used to build the projection and the surface. */
  params: ProjectionParams;
  projection: GeoProjection;
  surface: AuxSurfaceParams;
  /** Project a geographic point with the same raw projection as the 2D map. */
  project: (lon: number, lat: number) => Point | null;
  /**
   * Map a geographic point onto the auxiliary surface in world coordinates.
   * Returns null outside the fitted region (the map's visible area), so the
   * wireframe, the rays and the 2D map describe exactly the same region.
   */
  toWorld: (lon: number, lat: number) => Vec3 | null;
}

const INSIDE_EPSILON = 1e-9;

/**
 * Build the projection + surface mapping once per parameter change. The
 * returned closure is used by both `computeAuxGraticule` and the ray fan, so
 * the two can never drift apart.
 */
export function createSurfaceMapping(
  params: ProjectionParams,
  radius = RADIUS,
): SurfaceMapping {
  const normalized = normalizeProjectionParams(params);
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;
  const projection = getD3Projection(normalized);
  const surface = computeAuxSurfaceParams(
    normalized.family,
    normalized.lambda0,
    normalized.phiOrigin,
    normalized.scaleFactor,
    sphereRadius,
    normalized.distortion,
  );
  const worldPerPixel = sphereRadius / MAP_SCALE;

  const project = (lon: number, lat: number): Point | null => {
    const point = projection([lon, lat]) as Point | null;
    return point && Number.isFinite(point[0]) && Number.isFinite(point[1])
      ? point
      : null;
  };

  // Precompute the fitted region once; checking thousands of graticule points
  // must not re-normalize the parameters for every sample.
  const band =
    normalized.family === 'azimuthal'
      ? null
      : fitLatitudeBand(normalized);
  const inside = (lon: number, lat: number): boolean => {
    if (band) {
      return (
        lat >= band.minLat - INSIDE_EPSILON &&
        lat <= band.maxLat + INSIDE_EPSILON
      );
    }
    return (
      angularDistanceDeg(
        lon,
        lat,
        normalized.lambda0,
        normalized.phiOrigin,
      ) <=
      AZIMUTHAL_FIT_CAP_DEG + INSIDE_EPSILON
    );
  };

  let toWorld: (lon: number, lat: number) => Vec3 | null;

  if (surface.kind === 'cylinder') {
    const anchor = project(normalized.lambda0, 0);
    const anchorY = anchor?.[1] ?? 0;
    const halfHeight = surface.height / 2;

    toWorld = (lon, lat) => {
      if (!inside(lon, lat)) return null;
      const projected = project(normalized.lambda0, lat);
      if (!projected) return null;
      const y = clamp(
        -(projected[1] - anchorY) * worldPerPixel,
        -halfHeight,
        halfHeight,
      );
      const lonRad = degToRad(lon);
      return [
        surface.radius * Math.sin(lonRad),
        y,
        surface.radius * Math.cos(lonRad),
      ];
    };
  } else if (surface.kind === 'cone') {
    const standardParallelDeg =
      surface.sign * radToDeg(surface.standardParallelRad);
    const anchor = project(normalized.lambda0, standardParallelDeg);
    const anchorY = anchor?.[1] ?? 0;
    const cosParallel = Math.cos(surface.standardParallelRad);
    const tanParallel = Math.tan(surface.standardParallelRad);
    const yMin = Math.min(surface.apexY, surface.baseY);
    const yMax = Math.max(surface.apexY, surface.baseY);

    toWorld = (lon, lat) => {
      if (!inside(lon, lat)) return null;
      // The axial coordinate depends only on latitude. The central-meridian
      // radial distance is the map's radial coordinate, which is exactly the
      // slant distance along the cone's generator.
      const projected = project(normalized.lambda0, lat);
      if (!projected) return null;
      const y = clamp(
        surface.tangentY -
          (projected[1] - anchorY) * worldPerPixel * cosParallel,
        yMin,
        yMax,
      );
      const radius = Math.abs(surface.apexY - y) * tanParallel;
      // Full physical cone: the flat sector's angle n·Δλ becomes the real
      // longitude Δλ after the sector edges are glued at the antimeridian.
      const azimuth = degToRad(lon);
      return [
        radius * Math.sin(azimuth),
        y,
        radius * Math.cos(azimuth),
      ];
    };
  } else {
    const center = project(normalized.lambda0, normalized.phiOrigin);
    const centerX = center?.[0] ?? VIEW_CENTER_X;
    const centerY = center?.[1] ?? VIEW_CENTER_Y;
    const halfSize = surface.size / 2;

    toWorld = (lon, lat) => {
      if (!inside(lon, lat)) return null;
      const projected = project(lon, lat);
      if (!projected) return null;
      const x = clamp(
        (projected[0] - centerX) * worldPerPixel,
        -halfSize,
        halfSize,
      );
      const y = clamp(
        -(projected[1] - centerY) * worldPerPixel,
        -halfSize,
        halfSize,
      );
      return [
        surface.center[0] +
          surface.east[0] * x +
          surface.north[0] * y,
        surface.center[1] +
          surface.east[1] * x +
          surface.north[1] * y,
        surface.center[2] +
          surface.east[2] * x +
          surface.north[2] * y,
      ];
    };
  }

  return { params: normalized, projection, surface, project, toWorld };
}
