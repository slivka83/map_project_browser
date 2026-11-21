// Auxiliary developable surface wireframe and the real surface↔globe
// intersection rings.
//
// The wireframe is the projection's own graticule mapped onto the surface:
// cylinder and cone are rolled up into complete surfaces of revolution, while
// the azimuthal map lies in a tangent plane. In particular, a conic *map* is a
// sector of a disk, but the physical cone is full: its two sector edges are the
// same antimeridian, glued together. Meridians, parallels and intersection
// rings on a cone are therefore full circles, not sector arcs.

import {
  AZIMUTHAL_POINT_DEG,
  RADIUS,
  RING_SEGMENTS,
  degToRad,
  radToDeg,
  safeWorldRadius,
} from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { type LatitudeBand } from './projection';
import {
  computeAuxSurfaceParams,
  createSurfaceMapping,
  type AuxSurfaceParams,
  type SurfaceMapping,
} from './auxProjection';
import {
  circlePoints,
  coneSphereIntersections,
  type ConeParams,
  type Vec3,
} from './sphereGeometry';

export { azimuthalPlaneRadiusFactor, computeAuxSurfaceParams } from './auxProjection';
export type { AuxSurfaceParams } from './auxProjection';

const GRATICULE_MERIDIAN_STEP_DEG = 30;
// Match the 2D graticule's 10° parallel spacing (`utils/graticule.ts`), so the
// regular 3D parallels are a subset of the map's grid; only the fitted-band
// edges and the reference parallel are extra.
const GRATICULE_PARALLEL_STEP_DEG = 10;
const GRATICULE_SAMPLE_STEP_DEG = 4;
const GRATICULE_EPSILON = 1e-9;

export interface AuxGraticule {
  meridians: Vec3[][];
  parallels: Vec3[][];
}

export interface AuxGraticuleOptions {
  /** Longitude spacing of the drawn meridians, in degrees. */
  meridianStepDeg?: number;
  /** Latitude spacing of the drawn parallels, in degrees. */
  parallelStepDeg?: number;
  /** Sampling step along each meridian/parallel, in degrees. */
  sampleStepDeg?: number;
}

function positiveStep(
  value: number | undefined,
  fallback: number,
  minimum = 1,
): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.max(minimum, value)
    : fallback;
}

function buildLatitudeSamples(
  minLat: number,
  maxLat: number,
  step: number,
  extra: number[],
): number[] {
  const values = new Set<number>([minLat, maxLat, ...extra]);
  const first = Math.ceil(minLat / step) * step;
  for (let lat = first; lat <= maxLat + GRATICULE_EPSILON; lat += step) {
    values.add(Math.round(lat * 1e9) / 1e9);
  }
  return Array.from(values)
    .filter(
      (lat) =>
        lat >= minLat - GRATICULE_EPSILON &&
        lat <= maxLat + GRATICULE_EPSILON,
    )
    .sort((a, b) => a - b);
}

function buildMeridianOffsets(step: number): number[] {
  const offsets: number[] = [];
  for (let offset = -180; offset < 180 - GRATICULE_EPSILON; offset += step) {
    offsets.push(Math.round(offset * 1e9) / 1e9);
  }
  if (!offsets.some((offset) => Math.abs(offset) < GRATICULE_EPSILON)) {
    offsets.push(0);
  }
  return offsets.sort((a, b) => a - b);
}

function pushPolyline(target: Vec3[][], points: Vec3[]): void {
  if (points.length >= 2) target.push(points);
}

/**
 * Project the same meridian/parallel graticule that the 2D map shows onto the
 * auxiliary surface. The mapping is shared with the ray fan, so the two cannot
 * disagree about the cone/cylinder/plane geometry.
 */
export function computeAuxGraticule(
  params: ProjectionParams,
  options: AuxGraticuleOptions = {},
): AuxGraticule {
  return computeAuxGraticuleFromMapping(createSurfaceMapping(params), options);
}

/**
 * Project the same meridian/parallel graticule that the 2D map shows onto the
 * auxiliary surface, using a mapping that was already built.
 *
 * Taking the mapping (instead of raw parameters) is what lets the whole 3D
 * scene share one model: the graticule, the rings and the ray fan are then
 * derived from literally the same projection, the same surface and the same
 * fitted region, so they cannot drift apart.
 */
export function computeAuxGraticuleFromMapping(
  { surface, toWorld, model, params: normalized }: SurfaceMapping,
  options: AuxGraticuleOptions = {},
): AuxGraticule {
  const band = model.band as LatitudeBand | null;

  const meridianStep = positiveStep(
    options.meridianStepDeg,
    GRATICULE_MERIDIAN_STEP_DEG,
  );
  const parallelStep = positiveStep(
    options.parallelStepDeg,
    GRATICULE_PARALLEL_STEP_DEG,
  );
  const sampleStep = positiveStep(
    options.sampleStepDeg,
    GRATICULE_SAMPLE_STEP_DEG,
  );

  // Add the projection's natural reference parallel so the tangent/secant
  // circle is always visible in the wireframe. The value comes from the model,
  // so it is the *clamped* standard parallel the surface was built from (a
  // cone at φ₀ = 87° is a cone at 85°).
  const referenceParallels: number[] = [];
  if (surface.kind === 'cone' || surface.kind === 'plane') {
    const reference =
      surface.kind === 'cone'
        ? surface.sign * radToDeg(surface.standardParallelRad)
        : normalized.phiOrigin;
    referenceParallels.push(reference);
  } else if (model.standardParallelDeg !== null) {
    const standardParallel = Math.abs(model.standardParallelDeg);
    if (standardParallel > GRATICULE_EPSILON) {
      referenceParallels.push(standardParallel, -standardParallel);
    }
  }

  // A tangent plane can include a pole even though a latitude band would stop
  // at ±85°; sample the full latitude range and let the cap filter decide what
  // belongs to the visible map.
  const latMin = !band ? -90 : band.minLat;
  const latMax = !band ? 90 : band.maxLat;
  const latitudes = buildLatitudeSamples(
    latMin,
    latMax,
    parallelStep,
    [0, ...referenceParallels],
  );
  // Both the cylinder and the full cone have a single periodic seam at
  // λ₀ + 180°; −180° and +180° are the same meridian, so it is emitted once.
  const meridianOffsets = buildMeridianOffsets(meridianStep);

  const meridians: Vec3[][] = [];
  for (const offset of meridianOffsets) {
    const lon = normalized.lambda0 + offset;
    let points: Vec3[] = [];
    for (const lat of latitudes) {
      const point = toWorld(lon, lat);
      if (point) {
        points.push(point);
      } else {
        pushPolyline(meridians, points);
        points = [];
      }
    }
    pushPolyline(meridians, points);
  }

  const parallels: Vec3[][] = [];
  const parallelSamples = Math.max(2, Math.ceil(360 / sampleStep));
  for (const lat of latitudes) {
    let points: Vec3[] = [];
    for (let index = 0; index <= parallelSamples; index++) {
      const offset = -180 + (index * 360) / parallelSamples;
      const point = toWorld(normalized.lambda0 + offset, lat);
      if (point) {
        points.push(point);
      } else {
        pushPolyline(parallels, points);
        points = [];
      }
    }
    pushPolyline(parallels, points);
  }

  return { meridians, parallels };
}

// ---------------------------------------------------------------------------
// Real auxiliary-surface ↔ globe intersections
// ---------------------------------------------------------------------------

function coneParamsFromSurface(
  surface: AuxSurfaceParams & { kind: 'cone' },
): ConeParams {
  return {
    standardParallelDeg:
      surface.sign * radToDeg(surface.standardParallelRad),
    standardParallelRad: surface.standardParallelRad,
    sign: surface.sign,
    apexY: surface.apexY,
    baseY: surface.baseY,
    height: surface.height,
    baseRadius: surface.baseRadius,
    tangentY: surface.tangentY,
  };
}

/**
 * White lines drawn where the auxiliary figure actually meets the sphere:
 * 0, 1 or 2 full circles for a cylinder or a cone. An azimuthal plane shows the
 * real cut circle when `scaleFactor` pushed it into the globe, and the small
 * tangency marker at `scaleFactor = 1`, where the contact is a single point.
 * Uses the same normalized surface description as the rendered wireframe, so
 * rings and surface cannot disagree.
 */
/**
 * White lines drawn where the auxiliary figure actually meets the sphere, for a
 * surface that was already built. Taking the descriptor (instead of raw
 * parameters) keeps the rings tied to the very same surface the wireframe is
 * drawn from.
 */
export function computeAuxSphereIntersectionsFromSurface(
  surface: AuxSurfaceParams,
  radius = RADIUS,
): Vec3[][] {
  const sphereRadius = safeWorldRadius(radius);

  if (surface.kind === 'plane') {
    // The plane passes through `center - normal·offset` and `center` lies at
    // distance R along the normal, so the plane's distance from the sphere
    // centre is exactly R - offset.
    const distance = sphereRadius - surface.offset;
    const tolerance = 1e-9 * sphereRadius;

    if (distance > sphereRadius - tolerance) {
      // Exactly tangent → a single contact point, marked by a small ring on the
      // sphere; further away the plane misses the globe entirely.
      return distance <= sphereRadius + tolerance
        ? [tangencyMarker(surface, sphereRadius)]
        : [];
    }

    const ringRadius = Math.sqrt(
      Math.max(0, sphereRadius * sphereRadius - distance * distance),
    );
    const center: Vec3 = [
      surface.normal[0] * distance,
      surface.normal[1] * distance,
      surface.normal[2] * distance,
    ];
    return [planeCircle(center, surface.east, surface.north, ringRadius)];
  }

  if (surface.kind === 'cone') {
    // The physical cone is complete: the flat sector's two radial edges are
    // the same antimeridian when rolled up. Every intersection circle is
    // therefore a full circle around the cone, not a sector arc.
    return coneSphereIntersections(
      coneParamsFromSurface(surface),
      sphereRadius,
    ).map((intersection) =>
      circlePoints(
        intersection.radius,
        intersection.y,
        RING_SEGMENTS,
      ),
    );
  }

  // Cylindrical family, or the conic cylinder limit.
  const r = surface.radius;
  const gap = sphereRadius - r;
  const tolerance = 1e-9 * sphereRadius;
  if (gap < -tolerance) return []; // cylinder encloses the sphere
  if (Math.abs(gap) <= tolerance) {
    return [circlePoints(r, 0, RING_SEGMENTS)]; // tangent
  }
  const y = Math.sqrt(Math.max(0, sphereRadius * sphereRadius - r * r));
  // The rendered cylinder is a finite tube: a circle above its rim is not a
  // real intersection of the figure with the globe, so it must not be drawn.
  const rings: Vec3[][] = [];
  if (y <= surface.height / 2 + tolerance) {
    rings.push(circlePoints(r, y, RING_SEGMENTS));
    rings.push(circlePoints(r, -y, RING_SEGMENTS));
  }
  return rings;
}

/**
 * Rings for projection parameters. Kept as the thin entry point for callers
 * that only have the parameters; the 3D scene builds the surface once and
 * calls `computeAuxSphereIntersectionsFromSurface` instead.
 */
export function computeAuxSphereIntersections(
  params: ProjectionParams,
  radius = RADIUS,
): Vec3[][] {
  return computeAuxSphereIntersectionsFromSurface(
    computeAuxSurfaceParams(params, radius),
    radius,
  );
}

/** Closed circle of the given radius around `center` inside its own plane. */
function planeCircle(
  center: Vec3,
  east: Vec3,
  north: Vec3,
  radius: number,
): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i <= RING_SEGMENTS; i++) {
    const angle = (i / RING_SEGMENTS) * Math.PI * 2;
    const c = Math.cos(angle) * radius;
    const n = Math.sin(angle) * radius;
    points.push([
      center[0] + east[0] * c + north[0] * n,
      center[1] + east[1] * c + north[1] * n,
      center[2] + east[2] * c + north[2] * n,
    ]);
  }
  return points;
}

/** Small ring on the sphere around the point where a tangent plane touches it. */
function tangencyMarker(
  surface: Extract<AuxSurfaceParams, { kind: 'plane' }>,
  sphereRadius: number,
): Vec3[] {
  const alpha = degToRad(AZIMUTHAL_POINT_DEG);
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const points: Vec3[] = [];
  for (let i = 0; i <= RING_SEGMENTS; i++) {
    const angle = (i / RING_SEGMENTS) * Math.PI * 2;
    const c = Math.cos(angle) * sinA;
    const s = Math.sin(angle) * sinA;
    points.push([
      sphereRadius *
        (surface.normal[0] * cosA +
          surface.east[0] * c +
          surface.north[0] * s),
      sphereRadius *
        (surface.normal[1] * cosA +
          surface.east[1] * c +
          surface.north[1] * s),
      sphereRadius *
        (surface.normal[2] * cosA +
          surface.east[2] * c +
          surface.north[2] * s),
    ]);
  }
  return points;
}
