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

export const NUMERIC_PARAM_RANGES: Record<NumericParam, NumericParamRange> = {
  lambda0: { min: -180, max: 180, step: 1 },
  phiOrigin: { min: -90, max: 90, step: 1 },
  scaleFactor: { min: 0.9, max: 1.1, step: 0.01 },
};

const NUMERIC_PARAM_DEFAULTS: Record<NumericParam, number> = {
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
};

const FAMILY_SET: ReadonlySet<string> = new Set(PROJECTION_FAMILIES);
const DISTORTION_SET: ReadonlySet<string> = new Set(DISTORTION_MODELS);

export function isProjectionFamily(value: string): value is ProjectionFamily {
  return FAMILY_SET.has(value);
}

export function isDistortionModel(value: string): value is DistortionModel {
  return DISTORTION_SET.has(value);
}

export function normalizeNumericParam(key: NumericParam, value: number): number {
  if (!Number.isFinite(value)) return NUMERIC_PARAM_DEFAULTS[key];
  const { min, max } = NUMERIC_PARAM_RANGES[key];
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
    phiOrigin: normalizeNumericParam('phiOrigin', params.phiOrigin),
    scaleFactor: normalizeNumericParam('scaleFactor', params.scaleFactor),
  };
}

export function defaultParamsForFamily(
  family: ProjectionFamily,
): ProjectionParams {
  return {
    family,
    distortion: DEFAULT_DISTORTION[family],
    lambda0: NUMERIC_PARAM_DEFAULTS.lambda0,
    phiOrigin: NUMERIC_PARAM_DEFAULTS.phiOrigin,
    scaleFactor: NUMERIC_PARAM_DEFAULTS.scaleFactor,
  };
}

/** Merge a partial preset over a base and clamp every numeric field. */
export function mergeProjectionParams(
  base: ProjectionParams,
  patch: Partial<ProjectionParams>,
): ProjectionParams {
  return normalizeProjectionParams({ ...base, ...patch });
}
