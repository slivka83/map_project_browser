// Projection domain model: types, ranges and pure parameter helpers.
// Kept free of React, D3 and Three.js so the store, the pure math modules and
// the UI can all depend on one definition.

export type ProjectionFamily = 'cylindrical' | 'conic' | 'azimuthal';
export type DistortionModel = 'conformal' | 'equalArea' | 'equidistant';
export type NumericParam = 'lambda0' | 'phiOrigin' | 'scaleFactor';

export interface ProjectionParams {
  family: ProjectionFamily;
  distortion: DistortionModel;
  /** Central meridian, -180…180. */
  lambda0: number;
  /**
   * Standard parallel / latitude of origin, -90…90.
   * Cylindrical: |φ| is the standard parallel of the secant cylinder.
   * Conic: signed tangent/standard parallel (negative = southern cone).
   * Azimuthal: latitude of the tangent point.
   */
  phiOrigin: number;
  /** Auxiliary-figure immersion, 0.9…1.1 (does not change the 2D map maths). */
  scaleFactor: number;
}

export interface NumericParamRange {
  min: number;
  max: number;
  step: number;
}

export const PROJECTION_FAMILIES = [
  'cylindrical',
  'conic',
  'azimuthal',
] as const satisfies readonly ProjectionFamily[];

export const DISTORTION_MODELS = [
  'conformal',
  'equalArea',
  'equidistant',
] as const satisfies readonly DistortionModel[];

// Default distortion per family: cylindrical → conformal, conic → equidistant,
// azimuthal → equal-area.
export const DEFAULT_DISTORTION: Record<ProjectionFamily, DistortionModel> = {
  cylindrical: 'conformal',
  conic: 'equidistant',
  azimuthal: 'equalArea',
};

// A conic projection with φ₀ = 0 is the cylinder limit (the apex is at
// infinity), so selecting the conic family would show a cylinder until the
// user dragged the latitude slider. A 45° standard parallel is the classic
// teaching cone and keeps the family's default visually meaningful.
export const DEFAULT_PHI_ORIGIN: Record<ProjectionFamily, number> = {
  cylindrical: 0,
  conic: 45,
  azimuthal: 0,
};

/**
 * Numeric parameters with one global range. `phiOrigin` is deliberately absent:
 * its range depends on the family and lives in `PHI_ORIGIN_RANGES`, so every
 * parameter has exactly one source of truth for its limits.
 */
export type RangeBoundedParam = Exclude<NumericParam, 'phiOrigin'>;

export const NUMERIC_PARAM_RANGES: Record<RangeBoundedParam, NumericParamRange> = {
  lambda0: { min: -180, max: 180, step: 1 },
  scaleFactor: { min: 0.9, max: 1.1, step: 0.01 },
};

/**
 * Latitude range of the origin parameter *per family*.
 *
 * The parameter means different things in different families, so its range
 * does too: for a cylinder or a cone it is a standard parallel, and a
 * standard parallel beyond 85° would collapse the auxiliary figure (the
 * cylinder's radius would be `R·cos 85°`, a needle) and push the cone's
 * tangent circle to the pole; for an azimuthal map it is the tangent point,
 * and the poles are perfectly valid (±90°).
 *
 * The limits live here so the store, the slider and the projection maths all
 * agree — a slider that shows 90° while the projection silently uses 85° is
 * a lie the user can see.
 */
export const PHI_ORIGIN_RANGES: Record<ProjectionFamily, NumericParamRange> = {
  // EPSG presets use half-degree latitudes (e.g. Lambert-93 at 46.5°), so the
  // control must not snap them to whole degrees.
  cylindrical: { min: -85, max: 85, step: 0.5 },
  conic: { min: -85, max: 85, step: 0.5 },
  azimuthal: { min: -90, max: 90, step: 0.5 },
};

const NUMERIC_PARAM_DEFAULTS: Record<RangeBoundedParam, number> = {
  lambda0: 0,
  scaleFactor: 1,
};

const FAMILY_SET: ReadonlySet<string> = new Set(PROJECTION_FAMILIES);
const DISTORTION_SET: ReadonlySet<string> = new Set(DISTORTION_MODELS);

export function isProjectionFamily(value: unknown): value is ProjectionFamily {
  return typeof value === 'string' && FAMILY_SET.has(value);
}

export function isDistortionModel(value: unknown): value is DistortionModel {
  return typeof value === 'string' && DISTORTION_SET.has(value);
}

export function isNumericParam(value: unknown): value is NumericParam {
  return (
    typeof value === 'string' &&
    (value === 'phiOrigin' ||
      Object.prototype.hasOwnProperty.call(NUMERIC_PARAM_RANGES, value))
  );
}

/**
 * Clamp one numeric parameter to its documented range.
 * Non-finite values fall back to the parameter's neutral default; callers that
 * need to *ignore* an invalid input must check `Number.isFinite` first.
 *
 * `phiOrigin` is not accepted here: use `normalizePhiOrigin(family, value)`,
 * because its range depends on the family.
 */
export function normalizeNumericParam(
  key: RangeBoundedParam,
  value: number,
): number {
  if (!Number.isFinite(value)) return NUMERIC_PARAM_DEFAULTS[key];
  const { min, max } = NUMERIC_PARAM_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/**
 * Clamp the origin latitude to the range its family allows (a standard
 * parallel for a cylinder/cone, a tangent point for an azimuthal map).
 */
export function normalizePhiOrigin(
  family: ProjectionFamily,
  value: number,
): number {
  if (!Number.isFinite(value)) return DEFAULT_PHI_ORIGIN[family];
  const { min, max } = PHI_ORIGIN_RANGES[family];
  return Math.min(max, Math.max(min, value));
}

export function normalizeProjectionParams(
  params: ProjectionParams,
): ProjectionParams {
  const family = isProjectionFamily(params.family)
    ? params.family
    : 'cylindrical';
  const distortion = isDistortionModel(params.distortion)
    ? params.distortion
    : DEFAULT_DISTORTION[family];

  return {
    family,
    distortion,
    lambda0: normalizeNumericParam('lambda0', params.lambda0),
    // A non-finite φ₀ falls back to the *family* default, not always 0: for a
    // conic projection 0 is the cylinder limit, so a damaged value must not
    // silently turn a requested cone into a cylinder. A finite φ₀ is clamped
    // to the range its family allows, so the stored value is always the value
    // the projection really uses.
    phiOrigin: normalizePhiOrigin(family, params.phiOrigin),
    scaleFactor: normalizeNumericParam('scaleFactor', params.scaleFactor),
  };
}

export function defaultParamsForFamily(
  family: ProjectionFamily,
): ProjectionParams {
  const safeFamily = isProjectionFamily(family) ? family : 'cylindrical';
  return {
    family: safeFamily,
    distortion: DEFAULT_DISTORTION[safeFamily],
    lambda0: NUMERIC_PARAM_DEFAULTS.lambda0,
    phiOrigin: DEFAULT_PHI_ORIGIN[safeFamily],
    scaleFactor: NUMERIC_PARAM_DEFAULTS.scaleFactor,
  };
}

/**
 * Merge a partial preset over a base and clamp every numeric field.
 *
 * Missing/undefined fields keep the base value. Non-finite numeric fields are
 * ignored rather than treated as a reset (a preset must never silently zero a
 * slider), while invalid family/distortion values keep the base value too.
 */
export function mergeProjectionParams(
  base: ProjectionParams,
  patch: Partial<ProjectionParams>,
): ProjectionParams {
  const safePatch = patch ?? {};
  const family = isProjectionFamily(safePatch.family)
    ? safePatch.family
    : base.family;
  const distortion = isDistortionModel(safePatch.distortion)
    ? safePatch.distortion
    : base.distortion;

  const numeric = (key: NumericParam): number => {
    const value = safePatch[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : base[key];
  };

  return normalizeProjectionParams({
    family,
    distortion,
    lambda0: numeric('lambda0'),
    phiOrigin: numeric('phiOrigin'),
    scaleFactor: numeric('scaleFactor'),
  });
}
