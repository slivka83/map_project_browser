import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISTORTION,
  defaultParamsForFamily,
  useAppStore,
  type DistortionModel,
  type ProjectionFamily,
} from './useAppStore';
import type { Topology } from 'topojson-specification';

const topology = {
  type: 'Topology',
  transform: { scale: [1, 1], translate: [0, 0] },
  objects: {
    land: {
      type: 'GeometryCollection',
      geometries: [{ type: 'Polygon', arcs: [[0]] }],
    },
    countries: {
      type: 'GeometryCollection',
      geometries: [{ type: 'Polygon', arcs: [[0]] }],
    },
  },
  arcs: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
} as unknown as Topology;

const okResponse = () => ({
  ok: true,
  json: () => Promise.resolve(topology),
});

describe('useAppStore', () => {
  beforeEach(() => {
    useAppStore.setState({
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
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('has the documented defaults', () => {
    const state = useAppStore.getState();
    expect(state.family).toBe('cylindrical');
    expect(state.distortion).toBe('conformal');
    expect(state.lambda0).toBe(0);
    expect(state.phiOrigin).toBe(0);
    expect(state.scaleFactor).toBe(1);
    expect(state.showTissot).toBe(false);
    expect(state.showBorders).toBe(false);
    expect(state.detailedMap).toBe(false);
    expect(state.geoDataStatus).toBe('idle');
    expect(state.geoDataError).toBeNull();
  });

  it('exports the family-default distortions', () => {
    expect(DEFAULT_DISTORTION).toEqual({
      cylindrical: 'conformal',
      conic: 'equidistant',
      azimuthal: 'equalArea',
    });
    expect(defaultParamsForFamily('conic').distortion).toBe('equidistant');
  });

  it('changes numeric parameters via setParam', () => {
    const store = useAppStore.getState();
    store.setParam('lambda0', 90);
    store.setParam('phiOrigin', -45);
    store.setParam('scaleFactor', 1.05);
    const state = useAppStore.getState();
    expect(state.lambda0).toBe(90);
    expect(state.phiOrigin).toBe(-45);
    expect(state.scaleFactor).toBe(1.05);
    expect(state.family).toBe('cylindrical');
  });

  it('changes the distortion without touching the family or other params', () => {
    useAppStore.setState({ family: 'conic', lambda0: 30 });
    useAppStore.getState().setDistortion('equalArea');
    const state = useAppStore.getState();
    expect(state.distortion).toBe('equalArea');
    expect(state.family).toBe('conic');
    expect(state.lambda0).toBe(30);
  });

  it('applies a preset, overwriting several fields at once', () => {
    const preset = {
      family: 'azimuthal' as const,
      distortion: 'conformal' as const,
      lambda0: 45,
      phiOrigin: 30,
      scaleFactor: 1.05,
    };
    useAppStore.getState().applyPreset(preset);
    const state = useAppStore.getState();
    expect(state.family).toBe('azimuthal');
    expect(state.distortion).toBe('conformal');
    expect(state.lambda0).toBe(45);
    expect(state.phiOrigin).toBe(30);
    expect(state.scaleFactor).toBe(1.05);
    expect(state.showTissot).toBe(false);
  });

  it('applyPreset merges partial fields and preserves the rest', () => {
    useAppStore.setState({
      family: 'conic',
      distortion: 'equidistant',
      lambda0: 90,
      phiOrigin: 45,
      scaleFactor: 1.1,
    });
    useAppStore.getState().applyPreset({ lambda0: 10 });
    const state = useAppStore.getState();
    expect(state.lambda0).toBe(10);
    expect(state.family).toBe('conic');
    expect(state.distortion).toBe('equidistant');
    expect(state.phiOrigin).toBe(45);
    expect(state.scaleFactor).toBe(1.1);
  });

  it('toggles the 2D overlays', () => {
    useAppStore.getState().setShowTissot(true);
    useAppStore.getState().setShowBorders(true);
    useAppStore.getState().setDetailedMap(true);
    const state = useAppStore.getState();
    expect(state.showTissot).toBe(true);
    expect(state.showBorders).toBe(true);
    expect(state.detailedMap).toBe(true);

    useAppStore.getState().setShowTissot(false);
    useAppStore.getState().setShowBorders(false);
    useAppStore.getState().setDetailedMap(false);
    expect(useAppStore.getState().showTissot).toBe(false);
    expect(useAppStore.getState().showBorders).toBe(false);
    expect(useAppStore.getState().detailedMap).toBe(false);
  });

  it('setFamily resets params to the family defaults and preserves UI flags', () => {
    useAppStore.setState({
      showTissot: true,
      showBorders: true,
      detailedMap: true,
      lambda0: 90,
      phiOrigin: 45,
      scaleFactor: 1.1,
    });
    const cases: [ProjectionFamily, DistortionModel][] = [
      ['cylindrical', 'conformal'],
      ['conic', 'equidistant'],
      ['azimuthal', 'equalArea'],
    ];
    for (const [family, distortion] of cases) {
      useAppStore.getState().setFamily(family);
      const state = useAppStore.getState();
      expect(state.family).toBe(family);
      expect(state.distortion).toBe(distortion);
      expect(state.lambda0).toBe(0);
      expect(state.phiOrigin).toBe(0);
      expect(state.scaleFactor).toBe(1);
    }
    expect(useAppStore.getState().showTissot).toBe(true);
    expect(useAppStore.getState().showBorders).toBe(true);
    expect(useAppStore.getState().detailedMap).toBe(true);
  });

  it('resetParams restores the current family defaults', () => {
    useAppStore.setState({
      family: 'conic',
      distortion: 'conformal',
      lambda0: 90,
      phiOrigin: 45,
      scaleFactor: 1.1,
      showTissot: true,
    });
    useAppStore.getState().resetParams();
    const state = useAppStore.getState();
    expect(state.family).toBe('conic');
    expect(state.distortion).toBe('equidistant');
    expect(state.lambda0).toBe(0);
    expect(state.phiOrigin).toBe(0);
    expect(state.scaleFactor).toBe(1);
    expect(state.showTissot).toBe(true);
  });

  it('loadGeoData loads all four datasets and marks the status ready', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(state.geoDataStatus).toBe('ready');
    expect(state.geoDataError).toBeNull();
    for (const dataset of [
      state.geoJsonData,
      state.land50GeoJson,
      state.countriesGeoJson,
      state.countries110GeoJson,
    ]) {
      expect(dataset).not.toBeNull();
      expect(dataset?.type).toBe('FeatureCollection');
      expect((dataset?.features.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it('isolates a single failed dataset and keeps the others', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url === '/countries-50m.json'
          ? Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })
          : Promise.resolve(okResponse()),
      ),
    );

    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();
    expect(state.geoDataStatus).toBe('ready');
    expect(state.geoJsonData).not.toBeNull();
    expect(state.land50GeoJson).not.toBeNull();
    expect(state.countries110GeoJson).not.toBeNull();
    expect(state.countriesGeoJson).toBeNull();
  });

  it('marks the status as error when every dataset fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();
    expect(state.geoDataStatus).toBe('error');
    expect(state.geoDataError).toBeTruthy();
    expect(state.geoJsonData).toBeNull();
    expect(state.land50GeoJson).toBeNull();
    expect(state.countriesGeoJson).toBeNull();
    expect(state.countries110GeoJson).toBeNull();
  });

  it('does not start a second load while one is in flight', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const first = useAppStore.getState().loadGeoData();
    const second = useAppStore.getState().loadGeoData();
    await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(useAppStore.getState().geoDataStatus).toBe('ready');
  });

  it('does not reload an already ready dataset', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    await useAppStore.getState().loadGeoData();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('allows a retry after an error', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    expect(useAppStore.getState().geoDataStatus).toBe('error');

    fetchMock.mockResolvedValue(okResponse());
    await useAppStore.getState().loadGeoData();
    expect(useAppStore.getState().geoDataStatus).toBe('ready');
    expect(useAppStore.getState().geoDataError).toBeNull();
  });
});
