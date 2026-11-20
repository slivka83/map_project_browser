import { create } from 'zustand';
import {
  DEFAULT_DISTORTION,
  DEFAULT_PHI_ORIGIN,
  defaultParamsForFamily,
  isDistortionModel,
  isNumericParam,
  isProjectionFamily,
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
import type { GeoData, GeoDataStatus } from '../domain/geoData';

export type {
  DistortionModel,
  NumericParam,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
export {
  DEFAULT_DISTORTION,
  DEFAULT_PHI_ORIGIN,
  defaultParamsForFamily,
};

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

// Concurrent `loadGeoData()` calls share one request. Without this, a second
// caller would resolve immediately while the first request is still in flight.
let activeLoad: Promise<void> | null = null;

export const useAppStore = create<AppState>((set, get) => ({
  ...defaultParamsForFamily('cylindrical'),
  showTissot: false,
  showBorders: false,
  detailedMap: false,
  geoData: null,
  geoDataStatus: 'idle',
  geoDataError: null,

  setParam: (key, value) => {
    // `setParam` is a UI action: a non-finite slider value must leave the
    // current parameter untouched instead of resetting it to the default.
    if (!isNumericParam(key) || !Number.isFinite(value)) return;
    const normalized = normalizeNumericParam(key, value);
    set((state) =>
      state[key] === normalized ? state : ({ [key]: normalized } as Pick<AppState, NumericParam>),
    );
  },
  setDistortion: (value) => {
    if (isDistortionModel(value)) set({ distortion: value });
  },
  setShowTissot: (value) => {
    if (typeof value === 'boolean') set({ showTissot: value });
  },
  setShowBorders: (value) => {
    if (typeof value === 'boolean') set({ showBorders: value });
  },
  setDetailedMap: (value) => {
    if (typeof value === 'boolean') set({ detailedMap: value });
  },
  setFamily: (family) => {
    if (isProjectionFamily(family)) set(defaultParamsForFamily(family));
  },
  resetParams: () => set((state) => defaultParamsForFamily(state.family)),
  applyPreset: (preset) =>
    set((state) => mergeProjectionParams(state, preset)),

  loadGeoData: () => {
    if (activeLoad) return activeLoad;

    const state = get();
    if (state.geoDataStatus === 'ready' && hasGeoLand(state.geoData)) {
      return Promise.resolve();
    }
    // `loading` is not a no-op by itself: a manually restored/persisted state
    // could be stuck in it without an in-flight request. Only the shared
    // promise above can prove that a request is actually running.

    set({ geoDataStatus: 'loading', geoDataError: null });

    const task = (async () => {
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
    })();

    activeLoad = task;
    // Keep the shared promise until it settles, then allow a retry.
    void task.then(
      () => {
        if (activeLoad === task) activeLoad = null;
      },
      () => {
        if (activeLoad === task) activeLoad = null;
      },
    );
    return task;
  },
}));
