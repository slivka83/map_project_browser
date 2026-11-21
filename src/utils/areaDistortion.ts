// Area-distortion metric for the visible map region.
//
// Every projection in projection.ts is normalized so its local linear scale at
// the natural reference point (equator / standard parallel / tangent point) is
// MAP_SCALE. The nominal local area scale is therefore MAP_SCALE². For each
// sample we compare the projected area with the true spherical area and
// average the absolute relative deviation, weighted by the exact spherical
// area (sin φ_north − sin φ_south) of the strip the sample stands for.
//
// The samples **tile** the fitted region: the latitude rows are strips of at
// most half a degree covering the band/cap from edge to edge. A weighted mean
// over a tiling is a midpoint quadrature of the exact area-weighted mean over
// the region, so the metric converges to the documented quantity instead of
// overshooting it wherever the distortion piles up at the edges — the old 5°
// row grid reported ≈270% for Mercator over ±85° where the exact mean is
// ≈214%. The outermost rows carry the largest distortion and are included.
//
// Equal-area projections report ~0%. Conformal/equidistant projections report a
// positive percentage. Unlike the old "excess over the least-distorted cell"
// metric, compression and stretching are both counted, so a secant projection
// is at its true scale (0%) on its standard parallel.

import { MAP_SCALE, degToRad } from '../constants/geometry';
import {
  normalizeProjectionParams,
  type ProjectionParams,
} from '../domain/projection';
import {
  createProjectionModel,
  fitLatitudeBand,
  isInsideFitTarget,
  type LatitudeBand,
  type ProjectionModel,
} from './projection';

const SAMPLE_STEP_DEG = 5;
const SAMPLE_HALF_SIZE_DEG = 0.1;
/**
 * Latitude rows tile the fitted range in strips of at most this many degrees.
 * Fine enough that the weighted mean over the samples is an accurate
 * quadrature of the area-weighted mean over the region: the integrand
 * |ratio − 1|·cos φ grows sharply towards the edges of a band like ±85°, and a
 * coarse row grid overstates it (5° rows overshot Mercator by ~26%).
 */
const SAMPLE_ROW_STEP_DEG = 0.5;
const NOMINAL_AREA_SCALE = MAP_SCALE * MAP_SCALE;

type Point = [number, number];
type Projection = ReturnType<typeof createProjectionModel>['projection'];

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

function normalizeLongitude(deg: number): number {
  return (((deg + 180) % 360) + 360) % 360 - 180;
}

// Cylindrical and conic projections cut at the antimeridian of the rotated
// sphere (λ₀ + 180), not at the geographic ±180. A quad crossing that cut has
// corners on opposite sides of the map and would produce a phantom area.
function isNearProjectionSeam(
  lon: number,
  lambda0: number,
  halfSize: number,
): boolean {
  return Math.abs(normalizeLongitude(lon - lambda0)) > 180 - halfSize;
}

/**
 * A sample cell must lie completely inside the fitted region. Checking only
 * its centre would include a 0.1° strip beyond the ±85° band or beyond the
 * azimuthal cap, contradicting the “same region as the map” definition.
 *
 * `band` is `null` for the azimuthal family, which is fitted to a spherical
 * cap: there the four corners of the cell are checked instead.
 */
function cellFits(
  normalized: ProjectionParams,
  band: LatitudeBand | null,
  lon: number,
  lat: number,
  halfSize: number,
): boolean {
  if (!band) {
    for (const dLon of [-halfSize, halfSize]) {
      for (const dLat of [-halfSize, halfSize]) {
        if (!isInsideFitTarget(normalized, lon + dLon, lat + dLat)) {
          return false;
        }
      }
    }
    return true;
  }

  const tolerance = 1e-9;
  return (
    // Keep calling isInsideFitTarget for the band families too: it is the
    // documented predicate, and tests replace it to simulate an empty sample.
    isInsideFitTarget(normalized, lon, lat) &&
    lat - halfSize >= band.minLat - tolerance &&
    lat + halfSize <= band.maxLat + tolerance
  );
}

export function isCellInsideFitTarget(
  params: ProjectionParams,
  lon: number,
  lat: number,
  halfSize: number,
): boolean {
  const normalized = normalizeProjectionParams(params);
  return cellFits(
    normalized,
    fitLatitudeBand(normalized),
    lon,
    lat,
    halfSize,
  );
}

/**
 * Latitude rows sampled by the metric.
 *
 * The rows are strip centres that tile the fitted latitude range (the band, or
 * the cap's latitude span) with strips of at most `SAMPLE_ROW_STEP_DEG`. The
 * tiling reaches both edges, so the outermost rows — which carry the largest
 * distortion — are measured too, and the weighted mean over the samples
 * converges to the exact area-weighted mean over the region instead of
 * depending on where the sample grid happens to fall.
 */
export function areaDistortionSampleLatitudes(
  model: ProjectionModel,
): number[] {
  return sampleRowsFor(model)?.centres ?? [];
}

interface SampleRows {
  /** Height (degrees) of the latitude strip each row represents. */
  stripHeight: number;
  /** Strip centres, spread evenly over the fitted latitude range. */
  centres: number[];
}

function sampleRowsFor(model: ProjectionModel): SampleRows | null {
  let minLat: number;
  let maxLat: number;

  if (model.band) {
    minLat = model.band.minLat;
    maxLat = model.band.maxLat;
  } else {
    const centre = model.params.phiOrigin;
    const cap = model.capRadiusDeg ?? 0;
    minLat = Math.max(-90, centre - cap);
    maxLat = Math.min(90, centre + cap);
  }

  const range = maxLat - minLat;
  if (!(range > 0)) return null;

  const count = Math.max(1, Math.ceil(range / SAMPLE_ROW_STEP_DEG));
  const stripHeight = range / count;
  const centres: number[] = [];
  for (let index = 0; index < count; index++) {
    centres.push(minLat + (index + 0.5) * stripHeight);
  }
  return { stripHeight, centres };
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
 * Each sample carries the exact spherical area of the latitude strip it tiles
 * (the Δλ factor is common to every sample and cancels), so the weighted mean
 * over the samples converges to the exact area-weighted mean of `|ratio − 1|`
 * over the fitted region.
 */
export function computeAreaDistortion(
  params: ProjectionParams,
): number | null {
  const normalized = normalizeProjectionParams(params);
  const model = createProjectionModel(normalized);
  const projection = model.projection;
  const skipSeam = normalized.family !== 'azimuthal';

  // The same predicate the exported helper uses, but with the model's band
  // resolved once instead of per sample.
  const half = SAMPLE_HALF_SIZE_DEG;
  const band = model.band;
  const cellInside = (lon: number, lat: number): boolean =>
    cellFits(normalized, band, lon, lat, half);

  const rows = sampleRowsFor(model);
  if (!rows) return null;

  let numerator = 0;
  let denominator = 0;

  for (const lat of rows.centres) {
    const south = lat - rows.stripHeight / 2;
    const north = lat + rows.stripHeight / 2;
    // A cell entirely inside the sphere is required for the exact spherical
    // area formula.
    if (south < -90 || north > 90) continue;

    for (let lon = -180; lon < 180; lon += SAMPLE_STEP_DEG) {
      if (
        skipSeam &&
        isNearProjectionSeam(
          lon,
          normalized.lambda0,
          SAMPLE_HALF_SIZE_DEG,
        )
      ) {
        continue;
      }
      if (!cellInside(lon, lat)) {
        continue;
      }

      const scale = measureLocalAreaScale(
        projection,
        lon,
        lat,
        SAMPLE_HALF_SIZE_DEG,
      );
      if (scale == null) continue;

      const ratio = scale / NOMINAL_AREA_SCALE;
      if (!Number.isFinite(ratio)) continue;

      // Exact spherical area of the strip the sample stands for, up to the
      // common Δλ factor: ∫ sin φ dφ = sin φ_north - sin φ_south. Using cos φ
      // here would only be a first-order approximation of the same weight.
      const weight =
        Math.sin(degToRad(north)) - Math.sin(degToRad(south));
      if (!(weight > 0)) continue;

      numerator += weight * Math.abs(ratio - 1);
      denominator += weight;
    }
  }

  return denominator > 0 ? (numerator / denominator) * 100 : null;
}
