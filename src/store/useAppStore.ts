import { create } from 'zustand';
import type { FeatureCollection } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryObject, Topology } from 'topojson-specification';

export type ProjectionFamily = 'cylindrical' | 'conic' | 'azimuthal';
export type DistortionModel = 'conformal' | 'equalArea' | 'equidistant';

// Default distortion per family: cylindrical → conformal, conic → equidistant,
// azimuthal → equal-area.
export const DEFAULT_DISTORTION: Record<ProjectionFamily, DistortionModel> = {
  cylindrical: 'conformal',
  conic: 'equidistant',
  azimuthal: 'equalArea',
};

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

export type NumericParam = 'lambda0' | 'phiOrigin' | 'scaleFactor';
export type GeoDataStatus = 'idle' | 'loading' | 'ready' | 'error';

export function defaultParamsForFamily(family: ProjectionFamily): ProjectionParams {
  return {
    family,
    distortion: DEFAULT_DISTORTION[family],
    lambda0: 0,
    phiOrigin: 0,
    scaleFactor: 1,
  };
}

export interface AppState extends ProjectionParams {
  showTissot: boolean;
  showBorders: boolean;
  detailedMap: boolean;

  // Lightweight 110m land shared by the 3D globe and the lightweight 2D map.
  geoJsonData: FeatureCollection | null;
  // Detailed 1:50m land for the 2D map.
  land50GeoJson: FeatureCollection | null;
  // 1:50m country borders for the detailed 2D map.
  countriesGeoJson: FeatureCollection | null;
  // 1:110m country borders for the lightweight 2D map.
  countries110GeoJson: FeatureCollection | null;

  geoDataStatus: GeoDataStatus;
  geoDataError: string | null;

  setParam: (key: NumericParam, value: number) => void;
  setDistortion: (value: DistortionModel) => void;
  setShowTissot: (value: boolean) => void;
  setShowBorders: (value: boolean) => void;
  setDetailedMap: (value: boolean) => void;
  setFamily: (family: ProjectionFamily) => void;
  resetParams: () => void;
  loadGeoData: () => Promise<void>;
  applyPreset: (preset: Partial<ProjectionParams>) => void;
}

const GEO_DATA_ERROR = 'Не удалось загрузить геоданные';

export const useAppStore = create<AppState>((set, get) => ({
  ...defaultParamsForFamily('cylindrical'),
  showTissot: false,
  showBorders: false,
  detailedMap: false,
  geoJsonData: null,
  land50GeoJson: null,
  countriesGeoJson: null,
  countries110GeoJson: null,
  geoDataStatus: 'idle',
  geoDataError: null,

  setParam: (key, value) => set({ [key]: value } as Pick<AppState, NumericParam>),
  setDistortion: (value) => set({ distortion: value }),
  setShowTissot: (value) => set({ showTissot: value }),
  setShowBorders: (value) => set({ showBorders: value }),
  setDetailedMap: (value) => set({ detailedMap: value }),
  setFamily: (family) => set({ ...defaultParamsForFamily(family) }),
  resetParams: () => set((s) => ({ ...defaultParamsForFamily(s.family) })),
  applyPreset: (preset) => set((s) => ({ ...s, ...preset })),

  loadGeoData: async () => {
    // React StrictMode invokes the mount effect twice; only one load is needed.
    if (get().geoDataStatus === 'loading' || get().geoDataStatus === 'ready') return;

    set({ geoDataStatus: 'loading', geoDataError: null });

    const load = async (url: string, object: string): Promise<FeatureCollection | null> => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const topology = (await response.json()) as Topology;
        const geometry = topology.objects[object] as GeometryObject | undefined;
        if (!geometry) throw new Error(`TopoJSON object "${object}" is missing`);
        return feature(topology, geometry) as FeatureCollection;
      } catch (error) {
        console.error(`loadGeoData: failed to load ${url}`, error);
        return null;
      }
    };

    const [land110, land50, countries, countries110] = await Promise.all([
      load('/world-110m.topojson', 'land'),
      load('/land-50m.json', 'land'),
      load('/countries-50m.json', 'countries'),
      load('/countries-110m.json', 'countries'),
    ]);

    const allFailed = [land110, land50, countries, countries110].every((d) => d === null);
    set({
      geoJsonData: land110,
      land50GeoJson: land50,
      countriesGeoJson: countries,
      countries110GeoJson: countries110,
      geoDataStatus: allFailed ? 'error' : 'ready',
      geoDataError: allFailed ? GEO_DATA_ERROR : null,
    });
  },
}));
