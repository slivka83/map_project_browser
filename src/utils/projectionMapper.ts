import * as d3Geo from 'd3-geo';
import type { GeoConicProjection, GeoProjection } from 'd3-geo';
import type { Polygon } from 'geojson';
import { geoCylindricalEqualArea } from 'd3-geo-projection';
import type { ProjectionParams } from '../store/useAppStore';
import {
  AZIMUTHAL_FIT_CAP_DEG,
  CLIP_LAT,
  CONE_MAX_PARALLEL,
  CONE_MIN_PARALLEL,
  CONIC_FIT_SPAN_DEG,
  CYLINDER_MAX_PARALLEL,
  FIT_MARGIN,
  MAP_SCALE,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
} from '../constants/geometry';

// ---------------------------------------------------------------------------
// Projection selection
// ---------------------------------------------------------------------------

// φ₀ is the standard parallel of a normal cylindrical projection. The sign is
// irrelevant because a normal cylinder is symmetric about the equator.
const cylindricalParallelDeg = (phiOrigin: number): number =>
  Math.min(Math.abs(phiOrigin), CYLINDER_MAX_PARALLEL);

// A normal conic projection keeps the sign of φ₀: negative values produce a
// southern cone. Near the pole the parallel is clamped to keep the map finite.
const conicParallelDeg = (phiOrigin: number): number => {
  const sign = phiOrigin < 0 ? -1 : 1;
  return sign * Math.min(Math.abs(phiOrigin), CONE_MAX_PARALLEL);
};

// Equirectangular raw projection with a secant cylinder: the horizontal scale
// is cos(φ₀) at the standard parallel, the vertical scale stays 1. At φ₀ = 0
// this is exactly d3.geoEquirectangular().
function makeEquirectangular(parallelDeg: number): GeoProjection {
  const cosParallel = Math.cos(degToRad(parallelDeg));
  return d3Geo.geoProjection((lambda: number, phi: number): [number, number] => [
    lambda * cosParallel,
    phi,
  ]);
}

// Cylindrical family, and the cylinder limit of the conic family (|φ₀| < 10°).
function makeCylindricalProjection(
  distortion: ProjectionParams['distortion'],
  phiOrigin: number,
): GeoProjection {
  const parallel = cylindricalParallelDeg(phiOrigin);

  if (distortion === 'conformal') {
    // A secant Mercator is a tangent Mercator scaled uniformly by cos(φ₀);
    // its shape is unchanged, but the pixel scale stays consistent with the
    // secant cylinder used by the 3D scene.
    return d3Geo.geoMercator().scale(MAP_SCALE * Math.cos(degToRad(parallel)));
  }
  if (distortion === 'equalArea') {
    return geoCylindricalEqualArea().parallel(parallel).scale(MAP_SCALE);
  }
  return makeEquirectangular(parallel).scale(MAP_SCALE);
}

// Map (family × distortion) to a D3 projection plus the rotation that centres
// the central meridian. Azimuthal projections additionally rotate latitude so
// the tangent point becomes the projection centre; cylindrical and conic
// projections are normal-aspect, so rotating φ would make them oblique and
// break the 3D surface alignment.
export const getD3Projection = (state: ProjectionParams): GeoProjection => {
  const { family, distortion, lambda0, phiOrigin } = state;

  let projection: GeoProjection;

  if (family === 'azimuthal') {
    if (distortion === 'conformal') projection = d3Geo.geoStereographic();
    else if (distortion === 'equalArea') projection = d3Geo.geoAzimuthalEqualArea();
    else projection = d3Geo.geoAzimuthalEquidistant();
    projection.rotate([-lambda0, -phiOrigin]);
    projection.scale(MAP_SCALE);
  } else if (family === 'conic' && Math.abs(phiOrigin) >= CONE_MIN_PARALLEL) {
    if (distortion === 'conformal') projection = d3Geo.geoConicConformal();
    else if (distortion === 'equalArea') projection = d3Geo.geoConicEqualArea();
    else projection = d3Geo.geoConicEquidistant();
    const parallel = conicParallelDeg(phiOrigin);
    projection = (projection as GeoConicProjection).parallels([parallel, parallel]);
    projection.rotate([-lambda0, 0]);
    projection.scale(MAP_SCALE);
  } else {
    // Cylindrical family, or the exact cylinder limit of a conic projection.
    projection = makeCylindricalProjection(distortion, phiOrigin);
    projection.rotate([-lambda0, 0]);
  }

  return projection.translate([VIEW_CENTER_X, VIEW_CENTER_Y]);
};

// ---------------------------------------------------------------------------
// Fit target
// ---------------------------------------------------------------------------

function makeLatitudeBand(minLat: number, maxLat: number): Polygon {
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let lon = -180; lon <= 180; lon += 5) top.push([lon, maxLat]);
  for (let lon = 180; lon >= -180; lon -= 5) bottom.push([lon, minLat]);
  return {
    type: 'Polygon',
    coordinates: [[...top, ...bottom, [-180, maxLat]]],
  };
}

// The object used to size the 2D map. A full sphere is infinite for Mercator
// (poles), normal conic conformal (far pole) and stereographic (antipode), so
// each family gets a finite, useful fit region instead of collapsing the map.
export function makeFitTarget(params: ProjectionParams): Polygon {
  const { family, distortion, lambda0, phiOrigin } = params;

  if (family === 'azimuthal' && distortion === 'conformal') {
    return d3Geo
      .geoCircle()
      .center([lambda0, phiOrigin])
      .radius(AZIMUTHAL_FIT_CAP_DEG)
      .precision(2)();
  }

  if (family === 'conic' && Math.abs(phiOrigin) >= CONE_MIN_PARALLEL) {
    const parallel = conicParallelDeg(phiOrigin);
    return makeLatitudeBand(
      Math.max(-CLIP_LAT, parallel - CONIC_FIT_SPAN_DEG),
      Math.min(CLIP_LAT, parallel + CONIC_FIT_SPAN_DEG),
    );
  }

  return makeLatitudeBand(-CLIP_LAT, CLIP_LAT);
}

// Fit a configured projection so `target` fills the viewport with a uniform
// margin. The raw projection's fixed scale/translate are only used by the 3D
// ray maths; the 2D map always auto-fits and is therefore resolution
// independent.
export function fitProjectionToView(
  projection: GeoProjection,
  width: number,
  height: number,
  target: Polygon,
  margin = FIT_MARGIN,
): GeoProjection {
  const safeWidth = Math.max(width, 1);
  const safeHeight = Math.max(height, 1);
  const maxMargin = Math.max(0, Math.min(safeWidth, safeHeight) / 2 - 1);
  const safeMargin = clamp(margin, 0, maxMargin);
  projection.fitExtent(
    [
      [safeMargin, safeMargin],
      [safeWidth - safeMargin, safeHeight - safeMargin],
    ],
    target,
  );
  return projection;
}

// ---------------------------------------------------------------------------
// Area distortion
// ---------------------------------------------------------------------------

// Local area scale (projected px² per steradian) of `projection` at (lon, lat),
// measured from a small quad of half-size `d` degrees. Returns null when a
// corner falls outside the projection's clip or the projected quad folds onto
// itself (a discontinuity), so it cannot represent a real local area.
function localAreaScale(
  projection: GeoProjection,
  lon: number,
  lat: number,
  d: number,
): number | null {
  const corners: ([number, number] | null)[] = [
    projection([lon - d, lat - d]) as [number, number] | null,
    projection([lon + d, lat - d]) as [number, number] | null,
    projection([lon + d, lat + d]) as [number, number] | null,
    projection([lon - d, lat + d]) as [number, number] | null,
  ];
  if (corners.some((c) => !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]))) {
    return null;
  }

  const p = corners as [number, number][];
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
  const trueArea = Math.cos(degToRad(lat)) * (2 * dRad) * (2 * dRad);
  if (trueArea <= 0) return null;
  return projectedArea / trueArea;
}

function orient(a: [number, number], b: [number, number], c: [number, number]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
}

function quadSelfIntersects(p: [number, number][]): boolean {
  const segmentsCross = (
    a: [number, number],
    b: [number, number],
    c: [number, number],
    d: [number, number],
  ): boolean =>
    orient(a, b, c) * orient(a, b, d) < 0 &&
    orient(c, d, a) * orient(c, d, b) < 0;
  return (
    segmentsCross(p[0], p[1], p[2], p[3]) ||
    segmentsCross(p[1], p[2], p[3], p[0])
  );
}

// Cells stretched far past the typical scale are discontinuities, not real
// distortion (antipode, far pole, clipping edge).
const ARTIFACT_SCALE_LIMIT = 50;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function angularDistanceDeg(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): number {
  const rad = Math.PI / 180;
  const cos =
    Math.sin(lat1 * rad) * Math.sin(lat2 * rad) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon1 - lon2) * rad);
  return (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
}

// Finite-difference quads across an azimuthal projection's antipode are
// degenerate (the point is a boundary/singularity), so exclude a small cap
// around it from the distortion statistics.
const AZIMUTHAL_ANTIPODE_EXCLUSION_DEG = 15;

// Area-weighted mean area distortion, as a percentage of the least-distorted
// sampled area scale. Equal-area projections give ~0%; conformal/equidistant
// projections give a positive excess.
export function computeAreaDistortion(params: ProjectionParams): number {
  const projection = getD3Projection(params);
  const target = makeFitTarget(params);
  const d = 0.1;
  const antipodeLat = -params.phiOrigin;
  const antipodeLon = params.lambda0 >= 0 ? params.lambda0 - 180 : params.lambda0 + 180;

  const samples: { scale: number; weight: number }[] = [];
  for (let lat = -80; lat <= 80; lat += 10) {
    for (let lon = -180; lon < 180; lon += 10) {
      // Skip quads crossing the antimeridian: the projection wraps them across
      // the whole map and produces a phantom huge area.
      if (lon - d <= -180 || lon + d >= 180) continue;
      // Measure the same region the viewport is fitted to (a conic band or an
      // azimuthal cap), so off-screen singular regions do not dominate.
      if (!d3Geo.geoContains(target, [lon, lat])) continue;
      // The antipode of an azimuthal projection is a boundary/singularity.
      if (
        params.family === 'azimuthal' &&
        angularDistanceDeg(lon, lat, antipodeLon, antipodeLat) <
          AZIMUTHAL_ANTIPODE_EXCLUSION_DEG
      ) {
        continue;
      }
      const scale = localAreaScale(projection, lon, lat, d);
      if (scale == null || scale <= 0) continue;
      samples.push({ scale, weight: Math.cos(degToRad(lat)) });
    }
  }
  if (samples.length === 0) return 0;

  const typical = median(samples.map((s) => s.scale));
  if (!Number.isFinite(typical) || typical <= 0) return 0;
  // Drop both discontinuity spikes (far pole/antipode) and near-zero clipped
  // quads so neither can masquerade as the least-distorted reference.
  const valid = samples.filter(
    (s) =>
      s.scale >= typical / ARTIFACT_SCALE_LIMIT &&
      s.scale <= typical * ARTIFACT_SCALE_LIMIT,
  );
  if (valid.length === 0) return 0;

  const reference = Math.min(...valid.map((s) => s.scale));
  if (!Number.isFinite(reference) || reference <= 0) return 0;

  let numerator = 0;
  let denominator = 0;
  for (const { scale, weight } of valid) {
    numerator += weight * Math.max(0, scale / reference - 1);
    denominator += weight;
  }
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}
