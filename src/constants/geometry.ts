// Shared numeric constants and small pure helpers for the projection maths.
// Single source of truth so magic numbers never drift between the 2D map
// (utils/projection + areaDistortion) and the 3D scene (auxSurface / rays).

// ---- 2D pixel space -------------------------------------------------------
// The 2D projection is built with a fixed `scale(MAP_SCALE)` and translated to
// (VIEW_CENTER_X, VIEW_CENTER_Y). The 3D helpers convert pixels to world units
// via radius / MAP_SCALE so the unrolled map wraps around the auxiliary figure.
export const MAP_SCALE = 100;
export const VIEW_CENTER_X = 400;
export const VIEW_CENTER_Y = 300;

// Uniform margin (px) used when fitting the 2D map to its viewport.
export const FIT_MARGIN = 16;

// Latitude band used to clip the fit target for cylindrical projections (a
// full Sphere is infinite for Mercator, where the poles map to infinity).
export const CLIP_LAT = 85;

// Conic maps are fitted to a latitude band centred on their standard parallel:
// the far pole is singular for the conformal case, so fitting the whole sphere
// would collapse the visible map to a tiny strip.
export const CONIC_FIT_SPAN_DEG = 75;

// Azimuthal maps are fitted to a spherical cap around the tangent point. A
// stereographic map is infinite at the antipode; using the same finite cap for
// all azimuthal models keeps the visible region consistent when the distortion
// model changes.
export const AZIMUTHAL_FIT_CAP_DEG = 100;

// ---- 3D world -------------------------------------------------------------
// Sphere radius in 3D world units (single source for Globe + aux surfaces).
export const RADIUS = 10;

// Number of rays in the central-meridian fan and the latitude range they cover.
// The poles are excluded because several projections are singular there.
export const RAY_COUNT = 20;
export const RAY_LAT_MAX = 85;

// Auxiliary-surface sizing, expressed relative to RADIUS.
//
// The auxiliary surface must always be large enough to hold exactly the region
// the 2D map is fitted to: a map point that falls off the surface would be
// pressed onto its rim, which falsifies the figure. Height/extent is therefore
// measured from the projection (see utils/auxProjection.ts); the constants
// below are only the *minimum* size and the hard safety cap.
export const CYLINDER_MIN_HEIGHT_FACTOR = 2.6;

// Slack kept between the fitted map and the auxiliary surface so that floating
// point noise can never push a map point back onto the rim.
export const AUX_SIZE_MARGIN = 1.02;

// Globe render inflation: coastlines drawn slightly above the sphere surface.
export const GLOBE_INFLATE = 1.002;

// Maximum angular length of a coastline chord on the globe. Long GeoJSON edges
// are subdivided along the great circle so a straight 3D chord never cuts
// through the sphere; 2° keeps the sagitta below 0.0002·R.
export const GLOBE_ARC_STEP_DEG = 2;

// Segment counts for circular geometry.
export const RING_SEGMENTS = 96;

// ---- Parallels / clamps ---------------------------------------------------
// A normal cylindrical projection cannot use a standard parallel at the pole.
export const CYLINDER_MAX_PARALLEL = 85;

// A normal conic projection degenerates to a cylinder as its standard parallel
// approaches 0 (the apex runs to infinity), so the 3D surface switches to a
// secant-cylinder approximation below this threshold. Near the pole the cone is
// truncated so its base radius stays finite.
export const CONE_MIN_PARALLEL = 10;
export const CONE_MAX_PARALLEL = 85;

// Cone immersion: shifting the cone along its axis by (scaleFactor - 1) * this
// many sphere radii models "погружение". Negative shift (sf < 1) makes the cone
// secant (two intersection circles); positive shift (sf > 1) detaches it.
export const CONE_SHIFT_PER_SCALE = 2;

// The cone is cut off at this radius (in sphere radii) so near-polar cones stay
// a finite, visible cap instead of an enormous disk. The map-derived extent
// never reaches this cap for any standard parallel (covered by tests), so it
// only guards against pathological input.
export const CONE_MAX_RADIUS_FACTOR = 2.6;

// Base offset of the cone from the sphere centre (in sphere radii): how far the
// cone reaches past the fitted map when the map itself needs less.
export const CONE_Y_BASE = 0.35;

// Angular radius (deg) of the small marker drawn at an azimuthal tangency point.
export const AZIMUTHAL_POINT_DEG = 4;

// ---- Pure helpers ---------------------------------------------------------
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/**
 * Wrap a longitude (or longitude difference) to the half-open interval
 * [-180, 180). This keeps antimeridian checks and seam detection consistent
 * across the codebase.
 */
export function normalizeLongitude(deg: number): number {
  return (((deg + 180) % 360) + 360) % 360 - 180;
}

/**
 * Tolerance (in degrees) used when deciding whether a geographic point still
 * belongs to the fitted band/cap. Shared by the projection fit predicates so
 * `isInsideFitTarget` and the surface mapping can never disagree.
 */
export const DEG_EPSILON = 1e-9;

/**
 * A world radius an algorithm can safely compute with: a non-finite or
 * non-positive request falls back to the globe radius instead of producing
 * NaN geometry. One shared definition for the tangent basis, the cylinder,
 * the cone, the rings and the ray fan.
 */
export function safeWorldRadius(
  value: number | undefined,
  fallback = RADIUS,
): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}
