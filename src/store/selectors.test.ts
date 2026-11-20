import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  useGeoData,
  useGlobeLand,
  useMapProjectionParams,
  useProjectionParams,
} from './selectors';
import { defaultParamsForFamily, useAppStore } from './useAppStore';
import type { FeatureCollection } from 'geojson';

const emptyCollection: FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const landCollection = (): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    },
  ],
});

describe('store selectors', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      geoData: null,
    });
  });

  it('useProjectionParams returns the full projection slice and updates it', () => {
    const { result } = renderHook(() => useProjectionParams());
    expect(result.current.family).toBe('cylindrical');
    expect(result.current.scaleFactor).toBe(1);

    act(() => useAppStore.setState({ scaleFactor: 1.05, lambda0: 30 }));
    expect(result.current.scaleFactor).toBe(1.05);
    expect(result.current.lambda0).toBe(30);
  });

  it('useMapProjectionParams omits scaleFactor and stays referentially stable on immersion changes', () => {
    const { result } = renderHook(() => useMapProjectionParams());
    const before = result.current;
    expect(before).not.toHaveProperty('scaleFactor');

    act(() => useAppStore.setState({ scaleFactor: 1.1 }));
    expect(result.current).toBe(before);

    act(() => useAppStore.setState({ lambda0: 45 }));
    expect(result.current).not.toBe(before);
    expect(result.current.lambda0).toBe(45);
  });

  it('useGeoData returns both resolution sets', () => {
    const { result } = renderHook(() => useGeoData());
    expect(result.current).toBeNull();

    const detailed = { land: emptyCollection, countries: emptyCollection };
    act(() =>
      useAppStore.setState({
        geoData: { detailed, lightweight: null },
      }),
    );
    expect(result.current?.detailed).toBe(detailed);
    expect(result.current?.lightweight).toBeNull();
  });

  it('useGlobeLand prefers the lightweight land and falls back to detailed', () => {
    const { result } = renderHook(() => useGlobeLand());
    expect(result.current).toBeNull();

    const detailedLand = landCollection();
    const lightweightLand = landCollection();

    act(() =>
      useAppStore.setState({
        geoData: {
          detailed: { land: detailedLand, countries: null },
          lightweight: null,
        },
      }),
    );
    expect(result.current).toBe(detailedLand);

    act(() =>
      useAppStore.setState({
        geoData: {
          detailed: { land: detailedLand, countries: null },
          lightweight: { land: lightweightLand, countries: null },
        },
      }),
    );
    expect(result.current).toBe(lightweightLand);
  });
});
