import { create } from 'zustand';
import {
  DEFAULT_DISTORTION,
  defaultParamsForFamily,
  mergeProjectionParams,
  normalizeNumericParam,
} from '../domain/projection';
import type {
  DistortionModel,
  NumericParam,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
import {
  GEO_DATA_ERROR,
  hasGeoLand,
  loadAllGeoData,
} from '../domain/geoData';
import type {
  GeoData,
  GeoDataStatus,
} from '../domain/geoData';

export type {
  DistortionModel,
  NumericParam,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
export { DEFAULT_DISTORTION, defaultParamsForFamily };

export interface AppState extends ProjectionParams {
  showTissot: boolean;
  showBorders: boolean;
  detailedMap: boolean;

  /**
   * Loaded TopoJSON layers. Both resolutions contain land and country borders;
   * a failed file is stored as null so consumers can fall back to the other
   * resolution.
   */
  geoData: GeoData | null;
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

export const useAppStore = create<AppState>((set, get) => ({
  ...defaultParamsForFamily('cylindrical'),
  showTissot: false,
  showBorders: false,
  detailedMap: false,
  geoData: null,
  geoDataStatus: 'idle',
  geoDataError: null,

  setParam: (key, value) => {
    const normalized = normalizeNumericParam(key, value);
    set((state) => {
      switch (key) {
        case 'lambda0':
          return state.lambda0 === normalized ? state : { lambda0: normalized };
        case 'phiOrigin':
          return state.phiOrigin === normalized
            ? state
            : { phiOrigin: normalized };
        case 'scaleFactor':
          return state.scaleFactor === normalized
            ? state
            : { scaleFactor: normalized };
        default:
          return state;
      }
    });
  },
  setDistortion: (value) => set({ distortion: value }),
  setShowTissot: (value) => set({ showTissot: value }),
  setShowBorders: (value) => set({ showBorders: value }),
  setDetailedMap: (value) => set({ detailedMap: value }),
  setFamily: (family) => set(defaultParamsForFamily(family)),
  resetParams: () => set((state) => defaultParamsForFamily(state.family)),
  applyPreset: (preset) =>
    set((state) => mergeProjectionParams(state, preset)),

  loadGeoData: async () => {
    const state = get();
    // React StrictMode invokes the mount effect twice; a second load is only
    // needed after an error (or when a previous attempt loaded no land).
    if (state.geoDataStatus === 'loading') return;
    if (state.geoDataStatus === 'ready' && hasGeoLand(state.geoData)) return;

    set({ geoDataStatus: 'loading', geoDataError: null });

    let data: GeoData = { detailed: null, lightweight: null };
    try {
      ({ data } = await loadAllGeoData());
    } catch (error) {
      console.error('loadGeoData: unexpected failure', error);
    }

    const hasLand = hasGeoLand(data);
    set({
      geoData: data,
      geoDataStatus: hasLand ? 'ready' : 'error',
      geoDataError: hasLand ? null : GEO_DATA_ERROR,
    });
  },
}));
