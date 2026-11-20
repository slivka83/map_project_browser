import { getD3Projection } from './projectionMapper';
import type { ProjectionParams } from '../store/useAppStore';
import {
  AUX_LENGTH,
  AZIMUTHAL_POINT_DEG,
  MAP_SCALE,
  RADIUS,
  RAY_COUNT,
  RAY_LAT_MAX,
  RING_SEGMENTS,
  VIEW_CENTER_X,
  VIEW_CENTER_Y,
  clamp,
  degToRad,
} from '../constants/geometry';
import {
  circlePoints,
  computeCone,
  computeCylinder,
  computeTangentBasis,
  coneSphereIntersections,
  isConicCylinderLimit,
  lonLatToVec3,
  type Vec3,
} from './sphereGeometry';
import type { ProjectionFamily } from '../store/useAppStore';

export type { Vec3 };

// ---------------------------------------------------------------------------
// Auxiliary (developable) surface description
// ---------------------------------------------------------------------------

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

export function computeAuxSurfaceParams(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): AuxSurfaceParams {
  const meridianOffset = degToRad(lambda0);

  if (family === 'cylindrical' || (family === 'conic' && isConicCylinderLimit(phiOrigin))) {
    const cylinder = computeCylinder(phiOrigin, scaleFactor, radius);
    return {
      kind: 'cylinder',
      radius: cylinder.radius,
      height: cylinder.height,
      meridianOffset,
    };
  }

  if (family === 'azimuthal') {
    const { center, normal, east, north } = computeTangentBasis(lambda0, phiOrigin, radius);
    return {
      kind: 'plane',
      center,
      normal,
      east,
      north,
      size: AUX_LENGTH * radius * scaleFactor,
    };
  }

  const cone = computeCone(phiOrigin, scaleFactor, radius);
  if (!cone) {
    const cylinder = computeCylinder(phiOrigin, scaleFactor, radius);
    return {
      kind: 'cylinder',
      radius: cylinder.radius,
      height: cylinder.height,
      meridianOffset,
    };
  }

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

// ---------------------------------------------------------------------------
// Wireframe graticule (meridians + parallels) in world coordinates
// ---------------------------------------------------------------------------

export interface AuxGraticule {
  meridians: Vec3[][];
  parallels: Vec3[][];
}

function circleAroundCone(cone: AuxSurfaceParams & { kind: 'cone' }, t: number): Vec3[] {
  const y = cone.apexY + t * (cone.baseY - cone.apexY);
  return circlePoints(t * cone.baseRadius, y, 64, cone.meridianOffset);
}

export function computeAuxGraticule(
  surface: AuxSurfaceParams,
  meridianCount = 16,
  parallelLevels = 7,
): AuxGraticule {
  const meridiansCount = Math.max(1, Math.floor(meridianCount));
  const levels = Math.max(1, Math.floor(parallelLevels));

  if (surface.kind === 'cylinder') {
    const parallels: Vec3[][] = [];
    for (let i = 0; i <= levels; i++) {
      const y = -surface.height / 2 + (i * surface.height) / levels;
      parallels.push(circlePoints(surface.radius, y, 64, surface.meridianOffset));
    }

    const meridians: Vec3[][] = [];
    for (let i = 0; i < meridiansCount; i++) {
      const lon = surface.meridianOffset + (i / meridiansCount) * Math.PI * 2;
      const points: Vec3[] = [];
      for (let j = 0; j <= 48; j++) {
        const y = -surface.height / 2 + (j * surface.height) / 48;
        points.push([
          surface.radius * Math.sin(lon),
          y,
          surface.radius * Math.cos(lon),
        ]);
      }
      meridians.push(points);
    }
    return { meridians, parallels };
  }

  if (surface.kind === 'cone') {
    const parallels: Vec3[][] = [];
    for (let i = 1; i <= levels; i++) {
      parallels.push(circleAroundCone(surface, i / levels));
    }

    const meridians: Vec3[][] = [];
    for (let i = 0; i < meridiansCount; i++) {
      const lon = surface.meridianOffset + (i / meridiansCount) * Math.PI * 2;
      meridians.push([
        [0, surface.apexY, 0],
        [
          surface.baseRadius * Math.sin(lon),
          surface.baseY,
          surface.baseRadius * Math.cos(lon),
        ],
      ]);
    }
    return { meridians, parallels };
  }

  // Azimuthal tangent plane: concentric circles + radial spokes, mapped from
  // the plane's local (east, north) frame into world coordinates.
  const planeRadius = surface.size / 2;
  const toWorld = (x: number, y: number): Vec3 => [
    surface.center[0] + surface.east[0] * x + surface.north[0] * y,
    surface.center[1] + surface.east[1] * x + surface.north[1] * y,
    surface.center[2] + surface.east[2] * x + surface.north[2] * y,
  ];

  const parallels: Vec3[][] = [];
  for (let k = 1; k <= levels; k++) {
    const r = (planeRadius * k) / levels;
    const ring: Vec3[] = [];
    for (let i = 0; i <= 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      ring.push(toWorld(r * Math.cos(angle), r * Math.sin(angle)));
    }
    parallels.push(ring);
  }

  const meridians: Vec3[][] = [];
  for (let i = 0; i < meridiansCount; i++) {
    const angle = (i / meridiansCount) * Math.PI * 2;
    meridians.push([
      toWorld(0, 0),
      toWorld(planeRadius * Math.cos(angle), planeRadius * Math.sin(angle)),
    ]);
  }
  return { meridians, parallels };
}

// ---------------------------------------------------------------------------
// Real auxiliary-surface ↔ globe intersections
// ---------------------------------------------------------------------------

// White rings drawn where the auxiliary figure actually meets the sphere:
// 0, 1 or 2 circles for a cylinder/cone. An azimuthal plane is always tangent,
// so its single tangency point is marked with a small spherical cap ring.
export function computeAuxSphereIntersections(
  family: ProjectionFamily,
  lambda0: number,
  phiOrigin: number,
  scaleFactor: number,
  radius = RADIUS,
): Vec3[][] {
  if (family === 'azimuthal') {
    const { normal, east, north } = computeTangentBasis(lambda0, phiOrigin, radius);
    const alpha = degToRad(AZIMUTHAL_POINT_DEG);
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);
    const points: Vec3[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const angle = (i / RING_SEGMENTS) * Math.PI * 2;
      const c = Math.cos(angle) * sinA;
      const s = Math.sin(angle) * sinA;
      points.push([
        radius * (normal[0] * cosA + east[0] * c + north[0] * s),
        radius * (normal[1] * cosA + east[1] * c + north[1] * s),
        radius * (normal[2] * cosA + east[2] * c + north[2] * s),
      ]);
    }
    return [points];
  }

  if (family === 'cylindrical' || (family === 'conic' && isConicCylinderLimit(phiOrigin))) {
    const cylinder = computeCylinder(phiOrigin, scaleFactor, radius);
    const r = cylinder.radius;
    const disc = radius * radius - r * r;
    if (disc < -1e-9) return []; // cylinder encloses the sphere
    if (disc <= 1e-9) return [circlePoints(r, 0, RING_SEGMENTS)]; // tangent
    const y = Math.sqrt(disc);
    return [
      circlePoints(r, y, RING_SEGMENTS),
      circlePoints(r, -y, RING_SEGMENTS),
    ];
  }

  const cone = computeCone(phiOrigin, scaleFactor, radius);
  if (!cone) return [];

  return coneSphereIntersections(cone, radius).map((intersection) =>
    circlePoints(intersection.radius, intersection.y, RING_SEGMENTS),
  );
}

// ---------------------------------------------------------------------------
// Central-meridian ray fan
// ---------------------------------------------------------------------------

export interface RayParams extends ProjectionParams {
  radius?: number;
  rayCount?: number;
}

// Each segment connects a point on the globe's central meridian to the point
// with the same latitude on the auxiliary surface, at the height/radius given
// by the 2D projection. This visualises the projection's stretch between the
// sphere and the developable figure (BRD §5.3).
export function computeCentralMeridianRays(params: RayParams): [Vec3, Vec3][] {
  const {
    family,
    distortion,
    lambda0,
    phiOrigin,
    scaleFactor,
    radius = RADIUS,
    rayCount = RAY_COUNT,
  } = params;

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
    radius,
  );
  const wpp = radius / MAP_SCALE;
  const lonRad = degToRad(lambda0);
  const count = Math.max(1, Math.floor(rayCount));

  const centerProjection = projection([lambda0, phiOrigin]);
  const cx = centerProjection?.[0] ?? VIEW_CENTER_X;
  const cy = centerProjection?.[1] ?? VIEW_CENTER_Y;
  // A normal cylinder's axial origin is the equator, independent of the
  // standard parallel; use it to anchor the cylindrical ray fan.
  const equatorProjection = projection([lambda0, 0]);
  const equatorY = equatorProjection?.[1] ?? VIEW_CENTER_Y;

  const rays: [Vec3, Vec3][] = [];

  for (let i = 0; i < count; i++) {
    const lat =
      count === 1 ? 0 : -RAY_LAT_MAX + (i * 2 * RAY_LAT_MAX) / (count - 1);
    const start = lonLatToVec3(lambda0, lat, radius);
    const projected = projection([lambda0, lat]);

    let end: Vec3;

    if (surface.kind === 'cylinder') {
      const py = projected?.[1] ?? equatorY;
      const y = clamp(
        (-(py - equatorY) * wpp),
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
      // Cone: map the projected vertical coordinate onto the cone's axial
      // extent, anchored at the nominal tangent circle, then clamp to the
      // (possibly truncated) cone so the beam always lands on the surface.
      const py = projected?.[1] ?? cy;
      const yMin = Math.min(surface.apexY, surface.baseY);
      const yMax = Math.max(surface.apexY, surface.baseY);
      const y = clamp(surface.tangentY - (py - cy) * wpp, yMin, yMax);
      const r = Math.abs(surface.apexY - y) * Math.tan(surface.standardParallelRad);
      end = [r * Math.sin(lonRad), y, r * Math.cos(lonRad)];
    }

    rays.push([start, end]);
  }

  return rays;
}
