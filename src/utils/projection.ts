// The single place where (family × distortion) becomes a D3 projection, plus
// the finite region the 2D map is fitted to.
//
// Everything downstream — the 2D map, the auxiliary surface, the wireframe,
// the ray fan and the area-distortion metric — derives from one
// `ProjectionModel`, so the map and the 3D figure can never disagree about
// the standard parallel, the reference point or the fitted region.
//
// The cheap geographic predicates (`fitLatitudeBand`, `isInsideFitTarget`,
// `rayLatitudeRange`) deliberately do **not** build a projection: the
// distortion metric calls them thousands of times.

import * as d3Geo from 'd3-geo';
import type { GeoConicProjection, GeoProjection } from 'd3-geo';
import type { Polygon } from 'geojson';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import {
  conicStandardParallel,
  cylindricalStandardParallel,
  familyStandardParallel,
  isConicCylinderLimit,
  mapAnchorLatitude,
  referenceLatitude,
} from '../domain/parallels';
import {
  AZIMUTHAL_FIT_CAP_DEG,
  CLIP_LAT,
  CONIC_FIT_SPAN_DEG,
  DEG_EPSILON,
  FIT_MARGIN,
  MAP_SCALE,
  RAY_LAT_MAX,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';

// d3's raw stereographic formula is half-scale at the tangent point
// (x ≈ λ/2 for small λ). All other models used here have unit local scale at
// their reference point, so stereographic needs a factor of 2 to make
// MAP_SCALE mean the same thing everywhere. The 3D rays and the area-distortion
// metric both rely on that convention.
const STEREOGRAPHIC_SCALE_FACTOR = 2;

// Cylindrical family, and the secant-cylinder approximation used by the conic
// family near the cylinder limit. Every model below has true scale at |φ₀|:
// the horizontal scale is cos(φ₀) and the vertical scale is 1 / cos(φ₀) or 1.
function makeCylindricalProjection(
  distortion: ProjectionParams['distortion'],
  phiOrigin: number,
): GeoProjection {
  const parallel = cylindricalStandardParallel(phiOrigin);
  const cosParallel = Math.cos(degToRad(parallel));

  if (distortion === 'conformal') {
    // A secant Mercator is a tangent Mercator scaled uniformly by cos(φ₀);
    // its shape is unchanged, but the pixel scale stays consistent with the
    // secant cylinder used by the 3D scene.
    return d3Geo.geoMercator().scale(MAP_SCALE * cosParallel);
  }

  if (distortion === 'equalArea') {
    // Lambert cylindrical equal-area: x = λ·cos φ₀, y = sin φ / cos φ₀.
    return d3Geo
      .geoProjection(
        (lambda: number, phi: number): [number, number] => [
          lambda * cosParallel,
          Math.sin(phi) / cosParallel,
        ],
      )
      .scale(MAP_SCALE);
  }

  // Equirectangular (plate carrée) with a secant cylinder: x = λ·cos φ₀,
  // y = φ. At φ₀ = 0 this is exactly d3.geoEquirectangular().
  return d3Geo
    .geoProjection(
      (lambda: number, phi: number): [number, number] => [
        lambda * cosParallel,
        phi,
      ],
    )
    .scale(MAP_SCALE);
}

export interface LatitudeBand {
  minLat: number;
  maxLat: number;
}

const FIT_TARGET_LON_STEP = 5;
const GEO_CIRCLE_PRECISION = 1;

/**
 * Latitude band of the band families. The cylindrical family uses the full
 * clipped `±85°` band; the conic family uses a band centred on its signed
 * standard parallel; the conic cylinder limit falls back to the cylindrical
 * band.
 */
function latitudeBandFor(
  family: ProjectionParams['family'],
  phiOrigin: number,
): LatitudeBand {
  if (family === 'conic' && !isConicCylinderLimit(phiOrigin)) {
    const parallel = conicStandardParallel(phiOrigin);
    return {
      minLat: Math.max(-CLIP_LAT, parallel - CONIC_FIT_SPAN_DEG),
      maxLat: Math.min(CLIP_LAT, parallel + CONIC_FIT_SPAN_DEG),
    };
  }
  return { minLat: -CLIP_LAT, maxLat: CLIP_LAT };
}

/**
 * Everything the rest of the application needs to know about one projection:
 * the normalized parameters, the raw d3 projection and the geographic
 * landmarks the 3D figure is built from.
 */
export interface ProjectionModel {
  /** Normalized parameters (clamped, finite, family/distortion validated). */
  readonly params: ProjectionParams;
  /** Raw D3 projection: `scale(MAP_SCALE)`, rotated, centred, translated. */
  readonly projection: GeoProjection;
  /**
   * Latitude where the local linear scale equals `MAP_SCALE`: the standard
   * parallel for a cylinder/cone, the tangent point for an azimuthal map.
   */
  readonly referenceLatitude: number;
  /**
   * Signed standard parallel of the family (the magnitude for a cylinder, the
   * signed value for a cone). `null` for the azimuthal family, which has a
   * tangent point instead of a standard parallel.
   */
  readonly standardParallelDeg: number | null;
  /**
   * Latitude band the map is fitted to. `null` for the azimuthal family,
   * which is fitted to a spherical cap instead.
   */
  readonly band: LatitudeBand | null;
  /**
   * Angular radius of the fitted spherical cap. `null` for the band families.
   */
  readonly capRadiusDeg: number | null;
  /**
   * Latitude of the flat-map row pinned to a fixed height on the auxiliary
   * surface (the equator for a cylinder, the tangent circle for a cone).
   */
  readonly anchorLatitude: number;
}

/** The part of a model that defines the fitted region. */
export type FitRegionModel = Pick<
  ProjectionModel,
  'params' | 'band' | 'capRadiusDeg'
>;

/**
 * Build the membership predicate for the fitted region (a latitude band or a
 * spherical cap). The band/cap and the tangent point are resolved once, so
 * hot loops (the distortion metric, the 3D wireframe) can test thousands of
 * points without re-normalizing the parameters or rebuilding the band.
 */
export function createFitPredicate(
  model: FitRegionModel,
): (lon: number, lat: number) => boolean {
  const { band, params } = model;
  if (band) {
    const minLat = band.minLat - DEG_EPSILON;
    const maxLat = band.maxLat + DEG_EPSILON;
    return (_lon, lat) => lat >= minLat && lat <= maxLat;
  }

  const capRadius = (model.capRadiusDeg ?? AZIMUTHAL_FIT_CAP_DEG) + DEG_EPSILON;
  const { lambda0, phiOrigin } = params;
  return (lon, lat) =>
    angularDistanceDeg(lon, lat, lambda0, phiOrigin) <= capRadius;
}

/**
 * Build the model for the given parameters. Inputs are normalized first:
 * direct callers cannot inject NaN or an out-of-range angle and get a broken
 * projection.
 *
 * The raw projection is normalized so its local linear scale at the natural
 * reference point (equator / standard parallel / tangent point) is MAP_SCALE.
 * The 2D map later fits it to the viewport; the rays and the distortion metric
 * use the raw scale directly.
 */
export function createProjectionModel(
  state: ProjectionParams,
): ProjectionModel {
  const params = normalizeProjectionParams(state);
  const { family, distortion, lambda0, phiOrigin } = params;

  let projection: GeoProjection;

  if (family === 'azimuthal') {
    if (distortion === 'conformal') projection = d3Geo.geoStereographic();
    else if (distortion === 'equalArea') projection = d3Geo.geoAzimuthalEqualArea();
    else projection = d3Geo.geoAzimuthalEquidistant();

    projection
      .rotate([-lambda0, -phiOrigin])
      .scale(
        distortion === 'conformal'
          ? MAP_SCALE * STEREOGRAPHIC_SCALE_FACTOR
          : MAP_SCALE,
      )
      // d3's azimuthal projections carry their own default clip angle (142° for
      // the stereographic, ~180° for the other two), so the drawn 2D paths would
      // cover a different region than the cap the map is fitted to. Pin the clip
      // to that cap: the 2D paths, the fitted region, the 3D figure and the
      // distortion metric then all describe the same 100° cap. Direct
      // `projection([lon, lat])` calls are never clipped, so the metric's samples
      // and the 3D mapping are unaffected.
      .clipAngle(AZIMUTHAL_FIT_CAP_DEG);
  } else if (family === 'conic' && !isConicCylinderLimit(phiOrigin)) {
    if (distortion === 'conformal') projection = d3Geo.geoConicConformal();
    else if (distortion === 'equalArea') projection = d3Geo.geoConicEqualArea();
    else projection = d3Geo.geoConicEquidistant();

    const parallel = conicStandardParallel(phiOrigin);
    projection = (projection as GeoConicProjection).parallels([
      parallel,
      parallel,
    ]);
    projection.rotate([-lambda0, 0]).scale(MAP_SCALE);
  } else {
    // Cylindrical family, or the secant-cylinder approximation used when a
    // conic projection is too close to its infinite-apex limit.
    projection = makeCylindricalProjection(distortion, phiOrigin);
    projection.rotate([-lambda0, 0]);
  }

  if (family !== 'azimuthal') {
    // Normal-aspect families are cut at the rotated antimeridian (λ₀ + 180°).
    // That is d3's default; stating it keeps the seam the metric skips explicit.
    projection.preclip(d3Geo.geoClipAntimeridian);
  }

  projection.center([0, 0]).translate([VIEW_CENTER_X, VIEW_CENTER_Y]);

  const isAzimuthal = family === 'azimuthal';

  return {
    params,
    projection,
    referenceLatitude: referenceLatitude(family, phiOrigin),
    standardParallelDeg: familyStandardParallel(family, phiOrigin),
    band: isAzimuthal ? null : latitudeBandFor(family, phiOrigin),
    capRadiusDeg: isAzimuthal ? AZIMUTHAL_FIT_CAP_DEG : null,
    anchorLatitude: mapAnchorLatitude(family, phiOrigin),
  };
}

/**
 * Map (family × distortion) to a D3 projection. Cylindrical and conic
 * projections are normal-aspect (longitude rotation only); azimuthal
 * projections rotate latitude as well so the tangent point becomes the centre.
 */
export function getD3Projection(state: ProjectionParams): GeoProjection {
  return createProjectionModel(state).projection;
}

/**
 * Latitude band the 2D map is fitted to, or `null` for the azimuthal family,
 * which is fitted to a spherical cap instead of a band.
 */
export function fitLatitudeBand(
  params: ProjectionParams,
): LatitudeBand | null {
  const { family, phiOrigin } = normalizeProjectionParams(params);
  if (family === 'azimuthal') return null;
  return latitudeBandFor(family, phiOrigin);
}

/**
 * Latitude interval touched by the fitted region: the fitted band for the
 * band families, or the latitudinal extent `φ₀ ± cap` (clamped to the poles)
 * of the spherical cap for the azimuthal family. Used to drop geometry that
 * cannot reach the visible map before it is projected.
 */
export function fitLatitudeSpan(params: ProjectionParams): LatitudeBand {
  const { family, phiOrigin } = normalizeProjectionParams(params);
  if (family !== 'azimuthal') return latitudeBandFor(family, phiOrigin);
  return {
    minLat: Math.max(-90, phiOrigin - AZIMUTHAL_FIT_CAP_DEG),
    maxLat: Math.min(90, phiOrigin + AZIMUTHAL_FIT_CAP_DEG),
  };
}

function makeLatitudeBand({ minLat, maxLat }: LatitudeBand): Polygon {
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];

  for (let lon = -180; lon <= 180; lon += FIT_TARGET_LON_STEP) {
    top.push([lon, maxLat]);
  }
  for (let lon = 180; lon >= -180; lon -= FIT_TARGET_LON_STEP) {
    bottom.push([lon, minLat]);
  }

  return {
    type: 'Polygon',
    coordinates: [[...top, ...bottom, [-180, maxLat]]],
  };
}

/**
 * The object used to size the 2D map. A full sphere is infinite for Mercator
 * (poles), normal conic conformal (far pole) and stereographic (antipode), so
 * every family gets a finite, useful fit region:
 * - cylindrical: the ±85° latitude band;
 * - conic: a band centred on the signed standard parallel;
 * - azimuthal: a 100° spherical cap around the tangent point.
 */
export function makeFitTarget(params: ProjectionParams): Polygon {
  const normalized = normalizeProjectionParams(params);
  if (normalized.family === 'azimuthal') {
    return d3Geo
      .geoCircle()
      .center([normalized.lambda0, normalized.phiOrigin])
      .radius(AZIMUTHAL_FIT_CAP_DEG)
      .precision(GEO_CIRCLE_PRECISION)();
  }

  return makeLatitudeBand(latitudeBandFor(normalized.family, normalized.phiOrigin));
}

/** Great-circle angular distance between two geographic points, in degrees. */
export function angularDistanceDeg(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): number {
  const rad1 = degToRad(lat1);
  const rad2 = degToRad(lat2);
  const cos =
    Math.sin(rad1) * Math.sin(rad2) +
    Math.cos(rad1) * Math.cos(rad2) * Math.cos(degToRad(lon1 - lon2));
  return radToDeg(Math.acos(clamp(cos, -1, 1)));
}

/**
 * Whether a sample belongs to the region the map is fitted to, for parameters
 * that are **already normalized**. Uses the exact band/cap formulas rather than
 * the polygonal approximation, so boundary rows (where distortion is largest)
 * are included in the metric.
 *
 * The distortion metric calls this tens of thousands of times per
 * recomputation, so it must not re-normalize on every sample; every other
 * caller should use `isInsideFitTarget`.
 */
export function isInsideNormalizedFitTarget(
  normalized: ProjectionParams,
  lon: number,
  lat: number,
): boolean {
  const { family, lambda0, phiOrigin } = normalized;
  if (family === 'azimuthal') {
    return (
      angularDistanceDeg(lon, lat, lambda0, phiOrigin) <=
      AZIMUTHAL_FIT_CAP_DEG + DEG_EPSILON
    );
  }

  const band = latitudeBandFor(family, phiOrigin);
  return (
    lat >= band.minLat - DEG_EPSILON && lat <= band.maxLat + DEG_EPSILON
  );
}

/**
 * Whether a sample belongs to the region the map is fitted to. Inputs are
 * normalized first, so a direct caller cannot inject NaN or an out-of-range
 * angle and get a wrong answer.
 */
export function isInsideFitTarget(
  params: ProjectionParams,
  lon: number,
  lat: number,
): boolean {
  return isInsideNormalizedFitTarget(normalizeProjectionParams(params), lon, lat);
}

/**
 * Latitude range of the central-meridian ray fan: the intersection of the
 * region the map is fitted to (a latitude band or a spherical cap) with the
 * pole-free ray range. Rays outside the fitted region would point at a part
 * of the surface the 2D map does not show, so the fan would no longer explain
 * the visible map.
 *
 * Returns `null` when the intersection is empty: no ray can honestly be
 * drawn then, and the caller must draw none rather than fall back to some
 * arbitrary range. With the current fit spans (75°/100° against a ±85°
 * pole-free band) the intersection is never empty, but the contract stays
 * explicit instead of relying on that.
 */
export function rayLatitudeRange(
  params: ProjectionParams,
): LatitudeBand | null {
  const range = fitLatitudeSpan(params);
  const minLat = Math.max(-RAY_LAT_MAX, range.minLat);
  const maxLat = Math.min(RAY_LAT_MAX, range.maxLat);
  if (!(minLat < maxLat)) return null;
  return { minLat, maxLat };
}

/**
 * Fit a configured projection so `target` fills the viewport with a uniform
 * margin. `fitExtent` mutates the projection's scale and translate and returns
 * it, which is why the 2D map never uses the raw MAP_SCALE/VIEW_CENTER values.
 */
export function fitProjectionToView(
  projection: GeoProjection,
  width: number,
  height: number,
  target: Polygon,
  margin = FIT_MARGIN,
): GeoProjection {
  const safeWidth = Number.isFinite(width) ? Math.max(width, 1) : 1;
  const safeHeight = Number.isFinite(height) ? Math.max(height, 1) : 1;
  const maxMargin = Math.max(0, Math.min(safeWidth, safeHeight) / 2 - 1);
  const safeMargin = Number.isFinite(margin)
    ? clamp(margin, 0, maxMargin)
    : 0;

  projection.fitExtent(
    [
      [safeMargin, safeMargin],
      [safeWidth - safeMargin, safeHeight - safeMargin],
    ],
    target,
  );
  return projection;
}
