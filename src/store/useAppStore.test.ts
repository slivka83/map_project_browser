import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISTORTION,
  DEFAULT_PHI_ORIGIN,
  defaultParamsForFamily,
  useAppStore,
  type DistortionModel,
  type ProjectionFamily,
} from './useAppStore';
import { selectMapLayers } from '../domain/geoData';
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

const countriesOnlyTopology = {
  ...topology,
  objects: {
    countries: topology.objects.countries,
  },
} as unknown as Topology;

const okResponse = (payload: unknown = topology) => ({
  ok: true,
  json: () => Promise.resolve(payload),
});

describe('useAppStore', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      showTissot: false,
      showBorders: false,
      detailedMap: false,
      geoData: null,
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
    expect(state.geoData).toBeNull();
    expect(state.geoDataStatus).toBe('idle');
    expect(state.geoDataError).toBeNull();
  });

  it('exports the family-default distortions and a meaningful conic parallel', () => {
    expect(DEFAULT_DISTORTION).toEqual({
      cylindrical: 'conformal',
      conic: 'equidistant',
      azimuthal: 'equalArea',
    });
    expect(DEFAULT_PHI_ORIGIN).toEqual({
      cylindrical: 0,
      conic: 45,
      azimuthal: 0,
    });
    expect(defaultParamsForFamily('conic').distortion).toBe('equidistant');
    expect(defaultParamsForFamily('azimuthal').distortion).toBe('equalArea');
    // φ₀ = 0 would immediately fall into the conic cylinder limit.
    expect(defaultParamsForFamily('conic').phiOrigin).toBe(45);
    expect(defaultParamsForFamily('cylindrical').phiOrigin).toBe(0);
    expect(defaultParamsForFamily('azimuthal').phiOrigin).toBe(0);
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

  it('clamps numeric parameters and ignores non-finite values', () => {
    useAppStore.getState().setParam('lambda0', 300);
    expect(useAppStore.getState().lambda0).toBe(180);

    useAppStore.getState().setParam('lambda0', -300);
    expect(useAppStore.getState().lambda0).toBe(-180);

    // The origin latitude is limited by the family: a cylinder's standard
    // parallel beyond 85° is meaningless, so the value is clamped instead of
    // being silently truncated later.
    useAppStore.getState().setParam('phiOrigin', 100);
    expect(useAppStore.getState().phiOrigin).toBe(85);

    useAppStore.getState().setFamily('azimuthal');
    useAppStore.getState().setParam('phiOrigin', 100);
    expect(useAppStore.getState().phiOrigin).toBe(90);
    useAppStore.getState().setFamily('cylindrical');

    useAppStore.getState().setParam('scaleFactor', 2);
    expect(useAppStore.getState().scaleFactor).toBe(1.1);

    // Non-finite input must leave the current value untouched, not reset it.
    useAppStore.setState({ lambda0: 42, phiOrigin: -30 });
    useAppStore.getState().setParam('scaleFactor', Number.NaN);
    expect(useAppStore.getState().scaleFactor).toBe(1.1);

    useAppStore.getState().setParam('lambda0', Number.POSITIVE_INFINITY);
    expect(useAppStore.getState().lambda0).toBe(42);

    useAppStore.getState().setParam('lambda0', Number.NEGATIVE_INFINITY);
    expect(useAppStore.getState().lambda0).toBe(42);

    useAppStore.getState().setParam('phiOrigin', Number.NaN);
    expect(useAppStore.getState().phiOrigin).toBe(-30);
  });

  it('ignores unknown runtime parameter keys', () => {
    const before = useAppStore.getState();
    useAppStore
      .getState()
      .setParam('unknown' as never, 42 as never);
    expect(useAppStore.getState().lambda0).toBe(before.lambda0);
    expect(useAppStore.getState().phiOrigin).toBe(before.phiOrigin);
    expect(useAppStore.getState().scaleFactor).toBe(before.scaleFactor);
  });

  it('ignores invalid runtime family and distortion values', () => {
    useAppStore.setState({ family: 'conic', distortion: 'equidistant' });
    useAppStore.getState().setFamily('unknown' as never);
    useAppStore.getState().setDistortion('unknown' as never);
    const state = useAppStore.getState();
    expect(state.family).toBe('conic');
    expect(state.distortion).toBe('equidistant');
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

  it('applyPreset merges partial fields and clamps them', () => {
    useAppStore.setState({
      family: 'conic',
      distortion: 'equidistant',
      lambda0: 90,
      phiOrigin: 45,
      scaleFactor: 1.1,
    });
    useAppStore.getState().applyPreset({ lambda0: 300, scaleFactor: 9 });
    const state = useAppStore.getState();
    expect(state.lambda0).toBe(180);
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

  it('ignores non-boolean overlay values at runtime', () => {
    useAppStore.getState().setShowTissot('yes' as never);
    useAppStore.getState().setShowBorders(1 as never);
    useAppStore.getState().setDetailedMap(null as never);
    const state = useAppStore.getState();
    expect(state.showTissot).toBe(false);
    expect(state.showBorders).toBe(false);
    expect(state.detailedMap).toBe(false);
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
    const cases: [ProjectionFamily, DistortionModel, number][] = [
      ['cylindrical', 'conformal', 0],
      ['conic', 'equidistant', 45],
      ['azimuthal', 'equalArea', 0],
    ];
    for (const [family, distortion, phiOrigin] of cases) {
      useAppStore.getState().setFamily(family);
      const state = useAppStore.getState();
      expect(state.family).toBe(family);
      expect(state.distortion).toBe(distortion);
      expect(state.lambda0).toBe(0);
      expect(state.phiOrigin).toBe(phiOrigin);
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
    expect(state.phiOrigin).toBe(45);
    expect(state.scaleFactor).toBe(1);
    expect(state.showTissot).toBe(true);
  });

  it('loadGeoData loads both resolutions and marks the status ready', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state.geoDataStatus).toBe('ready');
    expect(state.geoDataError).toBeNull();
    for (const layers of [state.geoData?.detailed, state.geoData?.lightweight]) {
      expect(layers).not.toBeNull();
      if (!layers) continue;
      expect(layers.land?.type).toBe('FeatureCollection');
      expect(layers.countries?.type).toBe('FeatureCollection');
      expect((layers.land?.features.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it('keeps working when one resolution fails', async () => {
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
    expect(state.geoData?.detailed).toBeNull();
    expect(state.geoData?.lightweight?.land).not.toBeNull();

    // The detailed map falls back to the lightweight layers.
    expect(
      selectMapLayers(state.geoData, true).land,
    ).toBe(state.geoData?.lightweight?.land);
  });

  it('marks the status as error when both files fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();
    expect(state.geoDataStatus).toBe('error');
    expect(state.geoDataError).toBeTruthy();
    expect(state.geoData).toEqual({ detailed: null, lightweight: null });
  });

  it('treats a file without any land as a failed load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(okResponse(countriesOnlyTopology)),
    );
    await useAppStore.getState().loadGeoData();
    const state = useAppStore.getState();
    expect(state.geoDataStatus).toBe('error');
    expect(state.geoDataError).toBeTruthy();
  });

  it('does not start a second load while one is in flight', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const first = useAppStore.getState().loadGeoData();
    const second = useAppStore.getState().loadGeoData();
    expect(second).toBe(first);
    await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().geoDataStatus).toBe('ready');
  });

  it('does not reload already loaded data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    await useAppStore.getState().loadGeoData();
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it('does not get stuck when the state says loading without an in-flight request', async () => {
    useAppStore.setState({ geoDataStatus: 'loading' });
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    await useAppStore.getState().loadGeoData();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().geoDataStatus).toBe('ready');
  });
});
