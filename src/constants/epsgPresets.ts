import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../store/useAppStore';

export interface EpsgEntry {
  /** Authority code, e.g. EPSG:3857. */
  code: string;
  /** Human-readable CRS name. */
  name: string;
  /** Projection method (Mercator, LCC, Albers, …). */
  method: string;
  /** CRS units. */
  units: string;
  /**
   * True when the real CRS uses two standard parallels (or another detail the
   * simulator cannot represent exactly); the nearest single-parallel model is
   * used.
   */
  approx?: boolean;
  params: ProjectionParams;
}

function preset(
  code: string,
  name: string,
  method: string,
  family: ProjectionFamily,
  distortion: DistortionModel,
  lambda0: number,
  phiOrigin: number,
  approx = false,
): EpsgEntry {
  return {
    code,
    name,
    method,
    units: 'м',
    ...(approx ? { approx: true } : {}),
    params: { family, distortion, lambda0, phiOrigin, scaleFactor: 1 },
  };
}

// Real, widely used projected CRS that map onto the simulator's nine
// family × distortion models. The simulator is spherical, so every entry is a
// spherical approximation of the ellipsoidal EPSG definition.
export const EPSG_PRESETS: EpsgEntry[] = [
  preset('EPSG:3857', 'WGS 84 / Псевдо-Меркатор', 'Mercator', 'cylindrical', 'conformal', 0, 0),
  preset('EPSG:3395', 'WGS 84 / Всемирный Меркатор', 'Mercator', 'cylindrical', 'conformal', 0, 0),
  preset('EPSG:32662', 'WGS 84 / Плате-Карре', 'Equidistant Cylindrical', 'cylindrical', 'equidistant', 0, 0),
  preset('EPSG:4087', 'WGS 84 / Всемирная равнопромежуточная', 'Equidistant Cylindrical', 'cylindrical', 'equidistant', 0, 0),
  preset('EPSG:3031', 'WGS 84 / Антарктическая полярная стереографическая', 'Polar Stereographic', 'azimuthal', 'conformal', 0, -90),
  preset('EPSG:3995', 'WGS 84 / Арктическая полярная стереографическая', 'Polar Stereographic', 'azimuthal', 'conformal', 0, 90),
  preset('EPSG:3413', 'WGS 84 / NSIDC Sea Ice Polar Stereographic North', 'Polar Stereographic', 'azimuthal', 'conformal', -45, 90, true),
  preset('EPSG:3035', 'ETRS89-extended / LAEA Europe', 'Lambert Azimuthal Equal Area', 'azimuthal', 'equalArea', 10, 52),
  preset('EPSG:3574', 'North Pole LAEA Atlantic', 'Lambert Azimuthal Equal Area', 'azimuthal', 'equalArea', -40, 90),
  preset('EPSG:3034', 'ETRS89 / LCC Europe', 'Lambert Conformal Conic', 'conic', 'conformal', 10, 52, true),
  preset('EPSG:2154', 'RGF93 v1 / Lambert-93', 'Lambert Conformal Conic', 'conic', 'conformal', 3, 46.5, true),
  preset('EPSG:5070', 'NAD83 / Conus Albers', 'Albers Equal Area', 'conic', 'equalArea', -96, 37.5, true),
  preset('EPSG:3577', 'GDA94 / Australian Albers', 'Albers Equal Area', 'conic', 'equalArea', 132, -27, true),
  preset('EPSG:3338', 'NAD83 / Alaska Albers', 'Albers Equal Area', 'conic', 'equalArea', -154, 60, true),
];
