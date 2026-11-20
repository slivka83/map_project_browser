// Auxiliary developable surface (cylinder / cone / tangent plane), its
// wireframe graticule and the real surface↔globe intersection rings.
// Everything is expressed in world coordinates by sphereGeometry.ts.

import {
  AZIMUTHAL_FIT_CAP_DEG,
  AZIMUTHAL_POINT_DEG,
  MAP_SCALE,
  RADIUS,
  RING_SEGMENTS,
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
import { fitLatitudeBand, getD3Projection, isInsideFitTarget } from './projection';
import {
  circlePoints,
  computeCone,
  computeCylinder,
  computeTangentBasis,
  coneSphereIntersections,
  type ConeParams,
  type Vec3,
} from './sphereGeometry';

const GRATICULE_MERIDIAN_STEP_DEG = 30;
const GRATICULE_PARALLEL_STEP_DEG = 15;
const GRATICULE_SAMPLE_STEP_DEG = 4;
const GRATICULE_EPSILON = 1e-9;

export type AuxSurfaceParams =
  | {
      kind: 'cylinder';
      radius: number;
      height: number;
      meridianOffset: number;
    }
  | {
      kind: 'cone';
      standardParallelRad: number;
      sign: 1 | -1;
      apexY: number;
      baseY: number;
      height: number;
      baseRadius: number;
      tangentY: number;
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

function cylinderSurface(
  phiOrigin: number,
  scaleFactor: number,
  meridianOffset: number,
  radius: number,
): AuxSurfaceParams {
  const cylinder = computeCylinder(phiOrigin, scaleFactor, radius);
  return {
    kind: 'cylinder',
    radius: cylinder.radius,
    height: cylinder.height,
    meridianOffset,
  };
}

/**
 * Radius of the azimuthal map at the edge of its 100° fit cap, in sphere
 * radii. d3's azimuthal models are normalized to MAP_SCALE at the tangent
 * point; at angular distance θ their map radii are:
 * - stereographic: 2·tan(θ/2) (the extra factor 2 is in projection.ts);
 * - equal-area: 2·sin(θ/2);
 * - equidistant: θ.
 * The plane must contain that radius, otherwise its graticule and rays are
 * clipped before the edge of the map that is actually fitted on screen.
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
      // Side length: the 100° cap fits inside the square with a small margin.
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

  return cylinderSurface(
    safePhiOrigin,
    safeScaleFactor,
    meridianOffset,
    sphereRadius,
  );
}

// ---------------------------------------------------------------------------
// Projected wireframe graticule (the same graticule as the 2D map)
// ---------------------------------------------------------------------------
//
// The auxiliary figure must show the *projection's* graticule, not an arbitrary
// evenly-spaced grid. Otherwise the cylinder/cone looks right geometrically but
// does not correspond to the map next to it. Every point below is produced by
// the same d3 projection and the same world-per-pixel factor as the ray fan.
//
// Conic projections need one extra rule: a cone of half-angle φ₀ rolls the full
// 360° of longitude into a sector of only 2π·sin|φ₀|. Meridian angles therefore
// use n·Δλ, and a parallel is an arc of that sector, not a full circle. Drawing
// a full 360° cone graticule would be geometrically wrong.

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
    .filter((lat) => lat >= minLat - GRATICULE_EPSILON && lat <= maxLat + GRATICULE_EPSILON)
    .sort((a, b) => a - b);
}

function buildMeridianOffsets(
  step: number,
  includeSeamEdge: boolean,
): number[] {
  const offsets: number[] = [];
  for (let offset = -180; offset < 180 - GRATICULE_EPSILON; offset += step) {
    offsets.push(Math.round(offset * 1e9) / 1e9);
  }
  // The conic map is a sector: its two radial edges both represent the
  // antimeridian and must be drawn on both sides of the cut. A cylinder or a
  // tangent plane has a single periodic seam, so +180 is the same meridian as
  // −180 and is omitted.
  if (includeSeamEdge) offsets.push(180);
  if (!offsets.some((offset) => Math.abs(offset) < GRATICULE_EPSILON)) {
    offsets.push(0);
  }
  return offsets.sort((a, b) => a - b);
}

function pushPolyline(target: Vec3[][], points: Vec3[]): void {
  if (points.length >= 2) target.push(points);
}

export function computeAuxGraticule(
  params: ProjectionParams,
  options: AuxGraticuleOptions = {},
): AuxGraticule {
  const normalized = normalizeProjectionParams(params);
  const projection = getD3Projection(normalized);
  const surface = computeAuxSurfaceParams(
    normalized.family,
    normalized.lambda0,
    normalized.phiOrigin,
    normalized.scaleFactor,
    RADIUS,
    normalized.distortion,
  );
  const band = fitLatitudeBand(normalized);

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

  const wpp = RADIUS / MAP_SCALE;
  const lambda0Rad = degToRad(normalized.lambda0);
  const project = (lon: number, lat: number): [number, number] | null => {
    const point = projection([lon, lat]) as [number, number] | null;
    return point && Number.isFinite(point[0]) && Number.isFinite(point[1])
      ? point
      : null;
  };

  let pointOnSurface: (lon: number, lat: number) => Vec3 | null;

  if (surface.kind === 'cylinder') {
    const anchor = project(normalized.lambda0, 0);
    const anchorY = anchor?.[1] ?? 0;
    const halfHeight = surface.height / 2;
    pointOnSurface = (lon, lat) => {
      const projected = project(normalized.lambda0, lat);
      if (!projected) return null;
      const y = clamp(
        -(projected[1] - anchorY) * wpp,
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
    const anchor = project(normalized.lambda0, normalized.phiOrigin);
    const anchorY = anchor?.[1] ?? 0;
    const coneConstant = Math.sin(surface.standardParallelRad);
    const cosParallel = Math.cos(surface.standardParallelRad);
    const tanParallel = Math.tan(surface.standardParallelRad);
    const yMin = Math.min(surface.apexY, surface.baseY);
    const yMax = Math.max(surface.apexY, surface.baseY);
    pointOnSurface = (lon, lat) => {
      // The axial coordinate depends only on latitude; the 2D y coordinate
      // away from the central meridian also contains cos(nΔλ). Using the
      // *central-meridian* radial distance keeps a parallel horizontal on the
      // cone, exactly as it is on a real cone.
      const projected = project(normalized.lambda0, lat);
      if (!projected) return null;
      const y = clamp(
        surface.tangentY - (projected[1] - anchorY) * wpp * cosParallel,
        yMin,
        yMax,
      );
      const radius = Math.abs(surface.apexY - y) * tanParallel;
      const azimuth =
        lambda0Rad + coneConstant * (degToRad(lon) - lambda0Rad);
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
    pointOnSurface = (lon, lat) => {
      if (!isInsideFitTarget(normalized, lon, lat)) return null;
      const projected = project(lon, lat);
      if (!projected) return null;
      const x = clamp((projected[0] - centerX) * wpp, -halfSize, halfSize);
      const y = clamp(-(projected[1] - centerY) * wpp, -halfSize, halfSize);
      return [
        surface.center[0] + surface.east[0] * x + surface.north[0] * y,
        surface.center[1] + surface.east[1] * x + surface.north[1] * y,
        surface.center[2] + surface.east[2] * x + surface.north[2] * y,
      ];
    };
  }

  // Add the projection's natural reference parallel so the tangent/secant
  // circle is always visible in the 3D wireframe.
  const referenceParallels: number[] = [];
  if (surface.kind === 'cone' || surface.kind === 'plane') {
    // The cone's standard parallel and the plane's tangent parallel are the
    // natural reference circles and must be visible in the wireframe.
    referenceParallels.push(normalized.phiOrigin);
  } else if (surface.kind === 'cylinder') {
    const standardParallel = Math.abs(normalized.phiOrigin);
    if (standardParallel > GRATICULE_EPSILON) {
      referenceParallels.push(standardParallel, -standardParallel);
    }
  }

  // A tangent plane can include a pole even though the cylindrical/conic fit
  // band stops at ±85°; sample the full latitude range and let the azimuthal
  // cap filter decide what belongs to the visible map.
  const latMin = surface.kind === 'plane' ? -90 : band.minLat;
  const latMax = surface.kind === 'plane' ? 90 : band.maxLat;
  const latitudes = buildLatitudeSamples(
    latMin,
    latMax,
    parallelStep,
    [0, ...referenceParallels],
  );
  const meridianOffsets = buildMeridianOffsets(
    meridianStep,
    surface.kind === 'cone',
  );

  const meridians: Vec3[][] = [];
  for (const offset of meridianOffsets) {
    const lon = normalized.lambda0 + offset;
    let points: Vec3[] = [];
    for (const lat of latitudes) {
      const point = pointOnSurface(lon, lat);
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
  const parallelSamples = Math.max(
    2,
    Math.ceil(360 / sampleStep),
  );
  for (const lat of latitudes) {
    let points: Vec3[] = [];
    for (let index = 0; index <= parallelSamples; index++) {
      const offset = -180 + (index * 360) / parallelSamples;
      const point = pointOnSurface(normalized.lambda0 + offset, lat);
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

// A cone surface descriptor already contains everything the intersection
// solver needs; only the signed degree value is derived.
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

// White lines drawn where the auxiliary figure actually meets the sphere:
// 0, 1 or 2 full circles for a cylinder, or sector arcs for a cone. An
// azimuthal plane is always tangent, so its single tangency point is marked
// with a small spherical cap ring. Uses the same normalized surface
// description as the rendered wireframe, so rings and surface cannot disagree.
export function computeAuxSphereIntersections(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): Vec3[][] {
  const surface = computeAuxSurfaceParams(
    family,
    lambda0,
    phiOrigin,
    scaleFactor,
    radius,
  );
  const sphereRadius =
    Number.isFinite(radius) && radius > 0 ? radius : RADIUS;

  if (surface.kind === 'plane') {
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
    return [points];
  }

  if (surface.kind === 'cone') {
    // The map only occupies the cone's sector of angle 2π·sin|φ₀|. Showing a
    // full 360° ring would imply that the map wraps all the way around the
    // cone; draw the actual sector arc instead.
    const span = 2 * Math.PI * Math.sin(surface.standardParallelRad);
    const start = surface.meridianOffset - span / 2;
    const segments = Math.max(8, Math.ceil((RING_SEGMENTS * span) / (2 * Math.PI)));
    return coneSphereIntersections(
      coneParamsFromSurface(surface),
      sphereRadius,
    ).map((intersection) => {
      const points: Vec3[] = [];
      for (let index = 0; index <= segments; index++) {
        const angle = start + (span * index) / segments;
        points.push([
          intersection.radius * Math.sin(angle),
          intersection.y,
          intersection.radius * Math.cos(angle),
        ]);
      }
      return points;
    });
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
  return [
    circlePoints(r, y, RING_SEGMENTS),
    circlePoints(r, -y, RING_SEGMENTS),
  ];
}
