import { beforeEach, describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import { defaultParamsForFamily, useAppStore } from './useAppStore';
import {
  useGeoData,
  useGlobeLand,
  useMapProjectionParams,
  useProjectionParams,
} from './selectors';
import type { FeatureCollection } from 'geojson';

const sampleFc: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
      },
    },
  ],
};

describe('selectors extended', () => {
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

  it('useProjectionParams returns all five params', () => {
    function Reader() {
      const params = useProjectionParams();
      return <span data-testid="family">{params.family}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('family').textContent).toBe('cylindrical');
  });

  it('useMapProjectionParams omits scaleFactor', () => {
    function Reader() {
      const params = useMapProjectionParams();
      return <span data-testid="keys">{Object.keys(params).join(',')}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('keys').textContent).toBe('family,distortion,lambda0,phiOrigin');
  });

  it('useGeoData returns null initially', () => {
    function Reader() {
      const data = useGeoData();
      return <span data-testid="data">{data === null ? 'null' : 'data'}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('data').textContent).toBe('null');
  });

  it('useGlobeLand returns null when no land is loaded', () => {
    function Reader() {
      const land = useGlobeLand();
      return <span data-testid="land">{land === null ? 'null' : 'land'}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('land').textContent).toBe('null');
  });

  it('useGlobeLand prefers lightweight land', () => {
    useAppStore.setState({
      geoData: {
        detailed: { land: sampleFc, countries: null },
        lightweight: { land: sampleFc, countries: null },
      },
    });
    function Reader() {
      const land = useGlobeLand();
      return <span data-testid="land">{land === null ? 'null' : 'land'}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('land').textContent).toBe('land');
  });

  it('useGlobeLand falls back to detailed land', () => {
    useAppStore.setState({
      geoData: {
        detailed: { land: sampleFc, countries: null },
        lightweight: null,
      },
    });
    function Reader() {
      const land = useGlobeLand();
      return <span data-testid="land">{land === null ? 'null' : 'land'}</span>;
    }
    const { getByTestId } = render(<Reader />);
    expect(getByTestId('land').textContent).toBe('land');
  });

  it('useProjectionParams does not change identity on unrelated state changes', () => {
    let lastParams: ReturnType<typeof useProjectionParams> | null = null;
    function Reader() {
      const params = useProjectionParams();
      lastParams = params;
      return null;
    }
    render(<Reader />);
    const first = lastParams;
    act(() => useAppStore.setState({ showTissot: true }));
    expect(lastParams).toBe(first);
  });

  it('useMapProjectionParams does not change identity on scaleFactor changes', () => {
    let lastParams: ReturnType<typeof useMapProjectionParams> | null = null;
    function Reader() {
      const params = useMapProjectionParams();
      lastParams = params;
      return null;
    }
    render(<Reader />);
    const first = lastParams;
    act(() => useAppStore.setState({ scaleFactor: 0.95 }));
    expect(lastParams).toBe(first);
  });

  it('useProjectionParams updates identity when a projection field changes', () => {
    let lastParams: ReturnType<typeof useProjectionParams> | null = null;
    function Reader() {
      const params = useProjectionParams();
      lastParams = params;
      return null;
    }
    render(<Reader />);
    const first = lastParams;
    act(() => useAppStore.setState({ lambda0: 30 }));
    expect(lastParams).not.toBe(first);
    expect(lastParams!).toBeTruthy();
    expect(lastParams!.lambda0).toBe(30);
  });

  it('useMapProjectionParams updates when phiOrigin changes', () => {
    let lastParams: ReturnType<typeof useMapProjectionParams> | null = null;
    function Reader() {
      const params = useMapProjectionParams();
      lastParams = params;
      return null;
    }
    render(<Reader />);
    act(() => useAppStore.setState({ phiOrigin: 45 }));
    expect(lastParams!).toBeTruthy();
    expect(lastParams!.phiOrigin).toBe(45);
  });
});
