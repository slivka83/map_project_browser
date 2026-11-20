import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  useMapProjectionParams,
  useProjectionParams,
  useGeoData,
} from './selectors';
import { defaultParamsForFamily, useAppStore } from './useAppStore';
import type { FeatureCollection } from 'geojson';

const emptyCollection: FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

describe('store selectors', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      geoJsonData: null,
      land50GeoJson: null,
      countriesGeoJson: null,
      countries110GeoJson: null,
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

  it('useGeoData returns the four datasets', () => {
    const { result } = renderHook(() => useGeoData());
    expect(result.current.geoJsonData).toBeNull();

    act(() =>
      useAppStore.setState({
        geoJsonData: emptyCollection,
        countries110GeoJson: emptyCollection,
      }),
    );
    expect(result.current.geoJsonData).toBe(emptyCollection);
    expect(result.current.countries110GeoJson).toBe(emptyCollection);
    expect(result.current.land50GeoJson).toBeNull();
  });
});
