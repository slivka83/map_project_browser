// Area-distortion metric for the visible map region.
//
// Every projection in projection.ts is normalized so its local linear scale at
// the natural reference point (equator / standard parallel / tangent point) is
// MAP_SCALE. The nominal local area scale is therefore MAP_SCALE². For each
// sample we compare the projected area with the true spherical area and
// average the absolute relative deviation, weighted by the exact spherical
// area the sample stands for.
//
// The samples **tile** the fitted region:
//
//   * band families (cylinder, cone) — latitude strips of at most half a degree
//     from edge to edge of the fitted band. A normal-aspect projection's area
//     scale depends on latitude alone, so a single cell on the central meridian
//     represents the whole strip; its weight is the strip's exact area
//     `360°·(sin φ_north − sin φ_south)`. (If a caller overrides the region with
//     a latitude band for an azimuthal projection, the projection itself still
//     depends on longitude, so that rare case falls back to a 5° longitude
//     grid.)
//   * azimuthal family — rings of constant angular distance θ from the tangent
//     point, in strips of at most half a degree out to the cap's edge. The area
//     scale of an azimuthal projection depends on θ alone, so one cell per ring
//     is exact around the ring and the weight is the ring's exact area
//     `360°·(cos θ_inner − cos θ_outer)`.
//
// A weighted mean over such a tiling is a midpoint quadrature of the exact
// area-weighted mean over the region, so the metric converges to the documented
// quantity instead of overshooting it wherever the distortion piles up at the
// edges — the old 5° row grid reported ≈270% for Mercator over ±85° where the
// exact mean is ≈214%.
//
// Equal-area projections report ~0%. Conformal/equidistant projections report a
// positive percentage. Unlike the old "excess over the least-distorted cell"
// metric, compression and stretching are both counted, so a secant projection
// is at its true scale (0%) on its standard parallel.

import type { GeoProjection } from 'd3-geo';
import {
  MAP_SCALE,
  clamp,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import {
  createFitPredicate,
  createProjectionModel,
  type LatitudeBand,
  type ProjectionModel,
} from './projection';

const LONGITUDE_SAMPLE_STEP_DEG = 5;
const SAMPLE_HALF_SIZE_DEG = 0.1;
/**
 * Latitude strips (band) and angular strips (cap) tile the fitted region in
 * steps of at most this many degrees. Fine enough that the weighted mean over
 * the samples is an accurate quadrature of the area-weighted mean over the
 * region: the integrand |ratio − 1|·cos φ grows sharply towards the edges of a
 * band like ±85°, and a coarse row grid overstates it (5° rows overshot
 * Mercator by ~26%).
 */
const SAMPLE_ROW_STEP_DEG = 0.5;
const NOMINAL_AREA_SCALE = MAP_SCALE * MAP_SCALE;

type Point = [number, number];
type Projection = GeoProjection;

function orient(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  return (
    orient(a, b, c) * orient(a, b, d) < 0 &&
    orient(c, d, a) * orient(c, d, b) < 0
  );
}

function quadSelfIntersects(p: Point[]): boolean {
  return (
    segmentsCross(p[0], p[1], p[2], p[3]) ||
    segmentsCross(p[1], p[2], p[3], p[0])
  );
}

// Local area scale (projected px² per steradian) at (lon, lat), measured from a
// small lon/lat quad. Returns null when a corner is non-finite or the quad folds
// onto itself (a projection seam or a singularity).
export function measureLocalAreaScale(
  projection: Projection,
  lon: number,
  lat: number,
  d: number,
): number | null {
  if (!Number.isFinite(d) || d <= 0) return null;

  const corners: (Point | null)[] = [
    projection([lon - d, lat - d]) as Point | null,
    projection([lon + d, lat - d]) as Point | null,
    projection([lon + d, lat + d]) as Point | null,
    projection([lon - d, lat + d]) as Point | null,
  ];
  if (
    corners.some(
      (c) => !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]),
    )
  ) {
    return null;
  }

  const p = corners as Point[];
  if (quadSelfIntersects(p)) return null;

  let projectedArea = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    projectedArea += x1 * y2 - x2 * y1;
  }
  projectedArea = Math.abs(projectedArea) / 2;
  if (projectedArea <= 0) return null;

  const dRad = degToRad(d);
  // Exact spherical area of the lon/lat cell: Δλ · (sin φ₂ − sin φ₁). Using
  // the finite-difference approximation cos φ · Δλ · Δφ would add an O(d²)
  // bias at high latitudes.
  const trueArea =
    2 * dRad * (Math.sin(degToRad(lat + d)) - Math.sin(degToRad(lat - d)));
  if (!Number.isFinite(trueArea) || trueArea <= 0) return null;

  return projectedArea / trueArea;
}

/**
 * A sample cell must lie completely inside the fitted region. Checking only
 * its centre would include a 0.1° strip beyond the ±85° band or beyond the
 * azimuthal cap, contradicting the “same region as the map” definition.
 */
function cellFits(
  model: Pick<ProjectionModel, 'params' | 'band' | 'capRadiusDeg'>,
  lon: number,
  lat: number,
  halfSize: number,
): boolean {
  const band = model.band;
  if (band) {
    const tolerance = 1e-9;
    return (
      lat - halfSize >= band.minLat - tolerance &&
      lat + halfSize <= band.maxLat + tolerance
    );
  }

  const inside = createFitPredicate(model);
  for (const dLon of [-halfSize, halfSize]) {
    for (const dLat of [-halfSize, halfSize]) {
      if (!inside(lon + dLon, lat + dLat)) return false;
    }
  }
  return true;
}

export function isCellInsideFitTarget(
  params: ProjectionParams,
  lon: number,
  lat: number,
  halfSize: number,
): boolean {
  return cellFits(createProjectionModel(params), lon, lat, halfSize);
}

interface SampleStrips {
  /** Height (degrees) of the strip each sample represents. */
  stripHeight: number;
  /** Strip centres, spread evenly over the fitted range. */
  centres: number[];
}

/**
 * Latitude rows sampled by the metric for the band families.
 *
 * The rows are strip centres that tile the fitted band with strips of at most
 * `SAMPLE_ROW_STEP_DEG`. The tiling reaches both edges, so the outermost rows —
 * which carry the largest distortion — are measured too, and the weighted mean
 * over the samples converges to the exact area-weighted mean over the band
 * instead of depending on where the sample grid happens to fall.
 *
 * Empty for the azimuthal family: a cap is tiled by rings of constant angular
 * distance (see `areaDistortionSampleRings`).
 */
export function areaDistortionSampleLatitudes(
  model: ProjectionModel,
): number[] {
  return sampleRowsFor(model)?.centres ?? [];
}

/**
 * Rings (angular distance from the tangent point, degrees) sampled by the
 * metric for the azimuthal family. The rings tile the cap from the tangent
 * point out to its edge in steps of at most `SAMPLE_ROW_STEP_DEG`.
 *
 * Empty for the band families, which are tiled by latitude rows instead.
 */
export function areaDistortionSampleRings(model: ProjectionModel): number[] {
  return sampleRingsFor(model)?.centres ?? [];
}

function tileRange(min: number, max: number): SampleStrips | null {
  const range = max - min;
  if (!(range > 0)) return null;

  const count = Math.max(1, Math.ceil(range / SAMPLE_ROW_STEP_DEG));
  const stripHeight = range / count;
  const centres: number[] = [];
  for (let index = 0; index < count; index++) {
    centres.push(min + (index + 0.5) * stripHeight);
  }
  return { stripHeight, centres };
}

function sampleRowsFor(model: ProjectionModel): SampleStrips | null {
  const band = model.band;
  if (!band) return null;
  return tileRange(band.minLat, band.maxLat);
}

function sampleRingsFor(model: ProjectionModel): SampleStrips | null {
  if (model.band) return null;
  const cap = model.capRadiusDeg ?? 0;
  return tileRange(0, cap);
}

/**
 * A point on the ring of angular distance `theta` from the tangent point, at
 * bearing 90° (due east of the tangent point):
 *
 *   sin φ = sin φ₀·cos θ,   Δλ = atan2(sin θ, cos φ₀·cos θ).
 *
 * That bearing keeps the sample away from both poles, where a lon/lat cell
 * degenerates, and its angular distance from the tangent point is exactly
 * `theta`, so the measured area scale is the ring's.
 */
export function ringSamplePoint(
  lambda0: number,
  phiOrigin: number,
  theta: number,
): Point {
  const phi0 = degToRad(phiOrigin);
  const t = degToRad(theta);
  const lat = radToDeg(Math.asin(clamp(Math.sin(phi0) * Math.cos(t), -1, 1)));
  const lon =
    lambda0 + radToDeg(Math.atan2(Math.sin(t), Math.cos(phi0) * Math.cos(t)));
  return [lon, lat];
}

/** Region the metric measures; defaults to the region the map is fitted to. */
export interface AreaDistortionRegion {
  /** Latitude band to measure. `null` measures the spherical cap instead. */
  band?: LatitudeBand | null;
  /** Angular radius (degrees) of the cap when `band` is `null`. */
  capRadiusDeg?: number;
}

function withRegion(
  base: ProjectionModel,
  region: AreaDistortionRegion | undefined,
): ProjectionModel {
  if (!region) return base;
  return {
    ...base,
    band: 'band' in region ? (region.band ?? null) : base.band,
    capRadiusDeg:
      'capRadiusDeg' in region
        ? (region.capRadiusDeg ?? null)
        : base.capRadiusDeg,
  };
}

/**
 * Area-weighted mean absolute areal distortion (in percent) over the region the
 * map is fitted to.
 *
 * Returns `null` when no valid sample exists. Returning 0 in that case would
 * display a misleading “0% distortion” even though nothing was measured.
 *
 * The metric is always measured on the raw `MAP_SCALE` projection, not on the
 * fitted one: the nominal area `MAP_SCALE²` would otherwise no longer match
 * the projection's actual reference scale.
 *
 * Each sample carries the exact spherical area it stands for (a latitude strip
 * for the band families, a ring for the azimuthal family), so the weighted mean
 * over the samples converges to the exact area-weighted mean of `|ratio − 1|`
 * over the fitted region.
 *
 * `region` overrides the measured region (band and/or cap radius). It exists so
 * the “nothing measurable” contract can be exercised on a degenerate region
 * without reaching into the module's internals.
 */
export function computeAreaDistortion(
  params: ProjectionParams,
  region?: AreaDistortionRegion,
): number | null {
  const normalized = normalizeProjectionParams(params);
  const base = createProjectionModel(normalized);
  const model = withRegion(base, region);
  const projection = model.projection;
  const half = SAMPLE_HALF_SIZE_DEG;
  const band = model.band;

  let numerator = 0;
  let denominator = 0;

  const accumulate = (lon: number, lat: number, weight: number): void => {
    const scale = measureLocalAreaScale(projection, lon, lat, half);
    if (scale == null) return;
    const ratio = scale / NOMINAL_AREA_SCALE;
    if (!Number.isFinite(ratio)) return;
    numerator += weight * Math.abs(ratio - 1);
    denominator += weight;
  };

  if (band) {
    const rows = sampleRowsFor(model);
    if (!rows) return null;

    // A normal-aspect projection's area scale is independent of longitude, so
    // one cell on the central meridian is exact for the whole strip. A region
    // override may ask to measure a latitude band on an azimuthal projection,
    // whose scale does vary with longitude; keep the 5° longitude grid then.
    const longitudeInvariant = normalized.family !== 'azimuthal';

    for (const lat of rows.centres) {
      const south = lat - rows.stripHeight / 2;
      const north = lat + rows.stripHeight / 2;
      // A cell entirely inside the sphere is required for the exact spherical
      // area formula.
      if (south < -90 || north > 90) continue;

      // Exact spherical area of the strip the row tiles, up to the common
      // longitude factor: ∫ sin φ dφ = sin φ_north − sin φ_south (times 360°
      // for the full parallel). Using cos φ would only be first order.
      const stripWeight =
        360 * (Math.sin(degToRad(north)) - Math.sin(degToRad(south)));
      if (!(stripWeight > 0)) continue;

      if (longitudeInvariant) {
        const lon = normalized.lambda0;
        if (cellFits(model, lon, lat, half)) accumulate(lon, lat, stripWeight);
        continue;
      }

      // Azimuthal projections are continuous at the geographic antimeridian
      // (their cut is the cap edge, not λ₀ + 180°), so every column is valid.
      for (let lon = -180; lon < 180; lon += LONGITUDE_SAMPLE_STEP_DEG) {
        if (!cellFits(model, lon, lat, half)) continue;
        accumulate(
          lon,
          lat,
          (stripWeight * LONGITUDE_SAMPLE_STEP_DEG) / 360,
        );
      }
    }
  } else {
    const rings = sampleRingsFor(model);
    if (!rings) return null;

    for (const theta of rings.centres) {
      const inner = Math.max(0, theta - rings.stripHeight / 2);
      const outer = theta + rings.stripHeight / 2;
      // Exact area of the ring, in the same “degrees × sin” units the band rows
      // use: 2π·(cos θ_inner − cos θ_outer) = 360°·(cos θ_inner − cos θ_outer).
      // (cos θ_inner − cos θ_outer stays positive beyond θ = 90°, where
      // sin θ_outer − sin θ_inner would flip sign.)
      const ringWeight =
        360 * (Math.cos(degToRad(inner)) - Math.cos(degToRad(outer)));
      if (!(ringWeight > 0)) continue;

      const [lon, lat] = ringSamplePoint(
        normalized.lambda0,
        normalized.phiOrigin,
        theta,
      );
      if (!cellFits(model, lon, lat, half)) continue;
      accumulate(lon, lat, ringWeight);
    }
  }

  return denominator > 0 ? (numerator / denominator) * 100 : null;
}
