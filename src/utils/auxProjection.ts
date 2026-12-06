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
//
// The second invariant: the auxiliary surface always *contains* the region the
// 2D map is fitted to. Its height (cylinder), axial extent (cone) and the
// plane's offset are derived from the same projection and the same fitted band
// the 2D map uses, so no map point ever has to be pressed onto a rim.
//
// A third invariant, proved by the test suite: at the standard parallel the
// map is isometric to the surface — the map's width there equals the
// surface's circumference and the map's radial distance from the sector's
// apex equals the slant distance along the cone's generator.

import type { GeoProjection } from 'd3-geo';
import {
  AZIMUTHAL_FIT_CAP_DEG,
  AUX_SIZE_MARGIN,
  DEG_EPSILON,
  MAP_SCALE,
  RADIUS,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  safeWorldRadius,
} from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { conicStandardParallel, isConicCylinderLimit } from '../domain/parallels';
import {
  angularDistanceDeg,
  createProjectionModel,
  type LatitudeBand,
  type ProjectionModel,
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
    }
  | {
      kind: 'plane';
      /** Tangency point of the plane with the sphere (world units). */
      center: Vec3;
      normal: Vec3;
      east: Vec3;
      north: Vec3;
      size: number;
      /**
       * Signed displacement of the plane along -normal, in world units:
       * positive when scaleFactor < 1 the plane is pushed into the globe
       * (and really cuts it), negative when it is pulled away from it.
       * The plane itself is `center - normal·offset`.
       */
      offset: number;
    };

type Point = [number, number];

/** Latitude step used to measure how far the fitted map reaches. */
const EXTENT_SAMPLE_STEP_DEG = 1;
const EXTENT_EPSILON = 1e-9;

/**
 * Radius of the azimuthal map at the edge of its fitted spherical cap, in
 * sphere radii. All azimuthal models are normalized to unit local scale at the
 * tangent point, so at angular distance θ the map radius is:
 * - stereographic: 2·tan(θ/2);
 * - equal-area: 2·sin(θ/2);
 * - equidistant: θ.
 * The tangent plane must contain that radius, otherwise its graticule and rays
 * would be clipped before the edge of the map that is actually fitted on
 * screen. `scaleFactor` never enters this: immersion moves the plane, it must
 * not shrink the map it carries.
 */
export function azimuthalPlaneRadiusFactor(
  distortion: ProjectionParams['distortion'],
): number {
  const cap = degToRad(AZIMUTHAL_FIT_CAP_DEG);
  if (distortion === 'conformal') return 2 * Math.tan(cap / 2);
  if (distortion === 'equalArea') return 2 * Math.sin(cap / 2);
  return cap;
}

/**
 * Vertical reach of the fitted map along the central meridian, measured in
 * world units relative to the surface's anchor (the equator for a cylinder,
 * the signed standard parallel for a cone).
 *
 * Only the central meridian matters: a cylinder's axial coordinate and a
 * cone's axial coordinate both depend on latitude alone — the longitude only
 * selects the azimuth around the surface of revolution.
 */
function measureMapExtent(
  projection: GeoProjection,
  model: ProjectionModel,
  sphereRadius: number,
): { min: number; max: number } {
  const band = model.band as LatitudeBand;
  const anchor = projection([model.params.lambda0, model.anchorLatitude]);
  if (
    !anchor ||
    !Number.isFinite(anchor[0]) ||
    !Number.isFinite(anchor[1])
  ) {
    return { min: 0, max: 0 };
  }

  const worldPerPixel = sphereRadius / MAP_SCALE;
  let min = 0;
  let max = 0;

  const sample = (lat: number): void => {
    const point = projection([model.params.lambda0, lat]);
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      return;
    }
    // Screen y grows downwards, so a point north of the anchor maps to a
    // positive (upwards) offset on the surface.
    const offset = -((point[1] - anchor[1]) * worldPerPixel);
    min = Math.min(min, offset);
    max = Math.max(max, offset);
  };

  // The band edges carry the extremes (the projections are monotonic in
  // latitude); the interior grid guards against a future non-monotonic model.
  sample(band.minLat);
  sample(band.maxLat);
  const first = Math.ceil(band.minLat / EXTENT_SAMPLE_STEP_DEG) *
    EXTENT_SAMPLE_STEP_DEG;
  for (
    let lat = first;
    lat <= band.maxLat + EXTENT_EPSILON;
    lat += EXTENT_SAMPLE_STEP_DEG
  ) {
    sample(lat);
  }

  return { min, max };
}

/**
 * Build the auxiliary surface for the model. The projection is passed in so
 * the surface and the map are derived from exactly the same object (and built
 * only once per parameter change).
 */
function buildSurface(
  model: ProjectionModel,
  sphereRadius: number,
  projection: GeoProjection,
): AuxSurfaceParams {
  const params = model.params;

  if (params.family === 'azimuthal') {
    const { center, normal, east, north } = computeTangentBasis(
      params.lambda0,
      params.phiOrigin,
      sphereRadius,
    );
    return {
      kind: 'plane',
      center,
      normal,
      east,
      north,
      // Side length: the fitted cap becomes a disk of radius f, so a square of
      // side 2·R·f·AUX_SIZE_MARGIN contains it with a small margin.
      size:
        2 *
        sphereRadius *
        azimuthalPlaneRadiusFactor(params.distortion) *
        AUX_SIZE_MARGIN,
      offset: (1 - params.scaleFactor) * sphereRadius,
    };
  }

  // Signed standard parallel of a real cone; null in the cylinder limit, where
  // the surface (and its anchor) is a cylinder around the equator.
  const coneParallel =
    params.family === 'conic' && !isConicCylinderLimit(params.phiOrigin)
      ? conicStandardParallel(params.phiOrigin)
      : null;
  const extent = measureMapExtent(projection, model, sphereRadius);

  if (coneParallel !== null) {
    const sign: 1 | -1 = coneParallel < 0 ? -1 : 1;
    // Axial distance from the tangent circle to the far edge of the map:
    // south of the tangent circle for a northern cone, north of it for a
    // southern one.
    const drop = Math.max(0, sign === 1 ? -extent.min : extent.max);
    const cone = computeCone(
      params.phiOrigin,
      params.scaleFactor,
      sphereRadius,
      drop,
    );
    // `computeCone` only returns null in the cylinder limit, which
    // `coneParallel !== null` already excludes; the branch narrows its type.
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
      };
    }
  }

  const cylinder = computeCylinder(
    params.phiOrigin,
    params.scaleFactor,
    sphereRadius,
    // The cylinder is a tube symmetric about the equatorial plane and the
    // map's equator row is anchored at y = 0, so the required height is twice
    // the larger reach (north or south), not the total span between edges.
    2 * Math.max(Math.abs(extent.min), Math.abs(extent.max)),
  );
  return {
    kind: 'cylinder',
    radius: cylinder.radius,
    height: cylinder.height,
  };
}

/**
 * Auxiliary surface for projection parameters. Takes the whole parameter
 * object (not a bag of positional numbers) so the surface can never be built
 * from a half-forgotten set of arguments — every field, `distortion` included,
 * participates in the geometry.
 */
export function computeAuxSurfaceParams(
  params: ProjectionParams,
  radius = RADIUS,
): AuxSurfaceParams {
  const model = createProjectionModel(params);
  const sphereRadius = safeWorldRadius(radius);
  return buildSurface(model, sphereRadius, model.projection);
}

export interface SurfaceMapping {
  /** The normalized model used to build the projection and the surface. */
  model: ProjectionModel;
  /** Normalized parameters used to build the projection and the surface. */
  params: ProjectionParams;
  /** Sphere radius (world units) every point of this mapping lives on. */
  radius: number;
  projection: GeoProjection;
  surface: AuxSurfaceParams;
  /** Project a geographic point with the same raw projection as the 2D map. */
  project: (lon: number, lat: number) => Point | null;
  /**
   * Map a geographic point onto the auxiliary surface in world coordinates.
   * Returns null outside the fitted region. The 2D map is clipped to that same
   * region, so the wireframe, the rays and the 2D map describe exactly the same
   * area.
   */
  toWorld: (lon: number, lat: number) => Vec3 | null;
}

/**
 * Build the projection + surface mapping once per parameter change. The
 * returned closure is used by both `computeAuxGraticule` and the ray fan, so
 * the two can never drift apart.
 */
export function createSurfaceMapping(
  params: ProjectionParams,
  radius = RADIUS,
): SurfaceMapping {
  const model = createProjectionModel(params);
  const sphereRadius = safeWorldRadius(radius);
  const projection = model.projection;
  const surface = buildSurface(model, sphereRadius, projection);
  const worldPerPixel = sphereRadius / MAP_SCALE;

  const project = (lon: number, lat: number): Point | null => {
    const point = projection([lon, lat]) as Point | null;
    return point && Number.isFinite(point[0]) && Number.isFinite(point[1])
      ? point
      : null;
  };

  // Precompute the fitted region once; checking thousands of graticule points
  // must not re-normalize the parameters for every sample.
  const band = model.band;
  const inside = (lon: number, lat: number): boolean => {
    if (band) {
      return (
        lat >= band.minLat - DEG_EPSILON &&
        lat <= band.maxLat + DEG_EPSILON
      );
    }
    return (
      angularDistanceDeg(
        lon,
        lat,
        model.params.lambda0,
        model.params.phiOrigin,
      ) <=
      AZIMUTHAL_FIT_CAP_DEG + DEG_EPSILON
    );
  };

  let toWorld: (lon: number, lat: number) => Vec3 | null;

  if (surface.kind === 'cylinder') {
    const anchor = project(model.params.lambda0, model.anchorLatitude);
    const anchorY = anchor?.[1] ?? 0;
    const halfHeight = surface.height / 2;

    toWorld = (lon, lat) => {
      if (!inside(lon, lat)) return null;
      const projected = project(model.params.lambda0, lat);
      if (!projected) return null;
      // The clamp is a safety net only: the cylinder is measured to hold the
      // whole fitted band, so no map point can reach the rim.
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
    // The cone's map is anchored at its tangent circle — the signed standard
    // parallel — which is where the flat map keeps its true scale.
    const anchor = project(model.params.lambda0, model.anchorLatitude);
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
      const projected = project(model.params.lambda0, lat);
      if (!projected) return null;
      // Clamp only at the apex: the map never reaches the base rim (the cone
      // is measured to hold the whole fitted band), but it can never run past
      // the apex either — that would fold the cone onto itself.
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
    const center = project(model.params.lambda0, model.params.phiOrigin);
    const centerX = center?.[0] ?? VIEW_CENTER_X;
    const centerY = center?.[1] ?? VIEW_CENTER_Y;
    const halfSize = surface.size / 2;
    // The plane's centre: where the map's tangent point lands on the plane.
    const origin: Vec3 = [
      surface.center[0] - surface.normal[0] * surface.offset,
      surface.center[1] - surface.normal[1] * surface.offset,
      surface.center[2] - surface.normal[2] * surface.offset,
    ];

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
        origin[0] + surface.east[0] * x + surface.north[0] * y,
        origin[1] + surface.east[1] * x + surface.north[1] * y,
        origin[2] + surface.east[2] * x + surface.north[2] * y,
      ];
    };
  }

  return {
    model,
    params: model.params,
    radius: sphereRadius,
    projection,
    surface,
    project,
    toWorld,
  };
}
