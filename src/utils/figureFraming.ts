// Camera framing for the 3D scene.
//
// The auxiliary surface is derived from the projection, so its size changes with
// the projection family (a Mercator cylinder is ~2πR tall, a cone can reach
// several radii). These pure helpers turn a surface descriptor into the extent
// the camera has to keep in view and into the distance that fits it. `GlobeScene`
// applies them on mount, on a family change and on a resize — never while the
// user is moving a slider, so distortion models can be compared without the
// view jumping.

import { RADIUS, clamp, degToRad } from '../constants/geometry';
import type { AuxSurfaceParams } from './auxProjection';

/** Slack kept between the figure and the viewport edges when framing. */
export const FRAME_MARGIN = 1.08;

/** Smallest / largest camera distance the framing may ask for. */
export const FRAME_MIN_DISTANCE = 20;
export const FRAME_MAX_DISTANCE = 400;

/** World-space extent of the globe plus the auxiliary figure. */
export interface FigureExtent {
  /** Half-width around the vertical axis, in world units. */
  halfWidth: number;
  /** Lowest world Y of the globe plus the figure. */
  minY: number;
  /** Highest world Y of the globe plus the figure. */
  maxY: number;
  /** Midpoint of `[minY, maxY]` — the height the camera should look at. */
  centerY: number;
  /** Half-height around `centerY`, in world units. */
  halfHeight: number;
}

/**
 * Vertical extent of the globe plus the auxiliary figure, in world units.
 *
 * The cone is deliberately *not* symmetric about the origin (its apex can sit
 * many radii above the sphere), so the extent is reported as an interval and
 * the camera looks at its midpoint instead of at the globe's centre.
 */
export function figureExtent(
  surface: AuxSurfaceParams,
  radius = RADIUS,
): FigureExtent {
  let halfWidth = radius;
  let minY = -radius;
  let maxY = radius;

  if (surface.kind === 'cylinder') {
    halfWidth = Math.max(halfWidth, surface.radius);
    const half = surface.height / 2;
    minY = Math.min(minY, -half);
    maxY = Math.max(maxY, half);
  } else if (surface.kind === 'cone') {
    halfWidth = Math.max(halfWidth, surface.baseRadius);
    minY = Math.min(minY, surface.apexY, surface.baseY);
    maxY = Math.max(maxY, surface.apexY, surface.baseY);
  } else {
    // The plane is tilted with respect to the camera, so bound it by the
    // diagonal of its square around the plane's centre. Its centre is the
    // tangency point shifted along the normal by `offset`, which equals
    // `center - normal·offset` (`surface.center` is the sphere point).
    const planeCenter: [number, number, number] = [
      surface.center[0] - surface.normal[0] * surface.offset,
      surface.center[1] - surface.normal[1] * surface.offset,
      surface.center[2] - surface.normal[2] * surface.offset,
    ];
    const distance = Math.hypot(
      planeCenter[0],
      planeCenter[1],
      planeCenter[2],
    );
    const bound = Math.hypot(distance, surface.size / Math.SQRT2);
    halfWidth = Math.max(halfWidth, bound);
    const planeCenterY = planeCenter[1];
    minY = Math.min(minY, planeCenterY - bound);
    maxY = Math.max(maxY, planeCenterY + bound);
  }

  return {
    halfWidth,
    minY,
    maxY,
    centerY: (minY + maxY) / 2,
    halfHeight: (maxY - minY) / 2,
  };
}

/**
 * Camera distance (world units) that fits `extent` into a viewport of the given
 * aspect ratio with a perspective camera of vertical field of view `fovDeg`.
 * The result is clamped to the range the orbit controls allow.
 */
export function framingDistance(
  extent: FigureExtent,
  aspect: number,
  fovDeg: number,
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const halfFov = degToRad(clamp(Number.isFinite(fovDeg) ? fovDeg : 45, 1, 179) / 2);
  const needed =
    FRAME_MARGIN * Math.max(extent.halfHeight, extent.halfWidth / safeAspect);
  const distance = needed / Math.tan(halfFov);
  return Number.isFinite(distance)
    ? clamp(distance, FRAME_MIN_DISTANCE, FRAME_MAX_DISTANCE)
    : FRAME_MAX_DISTANCE;
}
