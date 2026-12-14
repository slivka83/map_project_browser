import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import Map2D from './Map2D';
import { defaultParamsForFamily, useAppStore } from '../store/useAppStore';
import type { FeatureCollection } from 'geojson';

const sampleFc: FeatureCollection = {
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
            [10, 0],
            [10, 10],
            [0, 0],
          ],
        ],
      },
    },
  ],
};

const layers = () => ({
  land: sampleFc,
  countries: sampleFc,
});

describe('Map2D extended', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      showTissot: false,
      showBorders: false,
      detailedMap: false,
      geoData: {
        detailed: layers(),
        lightweight: layers(),
      },
      geoDataStatus: 'ready',
      geoDataError: null,
    });
  });

  it('renders with all families without crashing', () => {
    for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
      act(() => useAppStore.setState({ ...defaultParamsForFamily(family) }));
      const { container } = render(<Map2D />);
      expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
    }
  });

  it('renders with all distortion models without crashing', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      act(() => useAppStore.setState({ distortion }));
      const { container } = render(<Map2D />);
      expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
    }
  });

  it('does not re-render on scaleFactor changes', () => {
    const renderSpy = vi.fn();
    function Instrumented() {
      renderSpy();
      return <Map2D />;
    }
    render(<Instrumented />);
    const before = renderSpy.mock.calls.length;
    act(() => useAppStore.setState({ scaleFactor: 0.95 }));
    expect(renderSpy.mock.calls.length).toBe(before);
  });

  it('hides the area-distortion label while loading', () => {
    act(() =>
      useAppStore.setState({
        geoData: null,
        geoDataStatus: 'loading',
      }),
    );
    render(<Map2D />);
    expect(screen.queryByTestId('area-distortion-label')).toBeNull();
  });

  it('shows area distortion with one decimal for small values', () => {
    act(() => useAppStore.setState({ distortion: 'equalArea' }));
    render(<Map2D />);
    const label = screen.getByTestId('area-distortion-label').textContent;
    expect(label).toMatch(/^Искажение площади: \d+\.\d%$/);
  });

  it('toggles Tissot overlay off again', () => {
    const { container } = render(<Map2D />);
    const base = container.querySelectorAll('path').length;
    act(() => useAppStore.setState({ showTissot: true }));
    expect(container.querySelectorAll('path').length).toBeGreaterThan(base);
    act(() => useAppStore.setState({ showTissot: false }));
    expect(container.querySelectorAll('path').length).toBe(base);
  });

  it('toggles border overlay off again', () => {
    act(() => useAppStore.setState({ showBorders: true }));
    const { container } = render(<Map2D />);
    const withBorders = container.querySelectorAll('path').length;
    act(() => useAppStore.setState({ showBorders: false }));
    expect(container.querySelectorAll('path').length).toBeLessThan(withBorders);
  });

  it('toggles detailed map off again', () => {
    act(() => useAppStore.setState({ detailedMap: true }));
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
    act(() => useAppStore.setState({ detailedMap: false }));
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });

  it('uses the SVG viewBox sized to the container', () => {
    const { container } = render(<Map2D />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBeTruthy();
  });

  it('renders the graticule above the land fill', () => {
    const { container } = render(<Map2D />);
    const paths = container.querySelectorAll('path');
    let foundGraticule = false;
    for (const path of paths) {
      const stroke = path.getAttribute('stroke');
      if (stroke === '#334155') {
        foundGraticule = true;
        break;
      }
    }
    expect(foundGraticule).toBe(true);
  });

  it('passes aria label to the map SVG', () => {
    const { container } = render(<Map2D />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-label')).toBeTruthy();
  });

  it('calls loadGeoData when retry is clicked in error state', () => {
    const retry = vi.spyOn(useAppStore.getState(), 'loadGeoData').mockResolvedValue();
    act(() =>
      useAppStore.setState({
        geoData: null,
        geoDataStatus: 'error',
        geoDataError: 'Ошибка',
      }),
    );
    render(<Map2D />);
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(retry).toHaveBeenCalledTimes(1);
    retry.mockRestore();
  });

  it('calls loadGeoData when retry is clicked in empty ready state', () => {
    const retry = vi.spyOn(useAppStore.getState(), 'loadGeoData').mockResolvedValue();
    act(() =>
      useAppStore.setState({
        geoData: { detailed: null, lightweight: null },
        geoDataStatus: 'ready',
      }),
    );
    render(<Map2D />);
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(retry).toHaveBeenCalledTimes(1);
    retry.mockRestore();
  });

  it('does not show retry button while loading', () => {
    act(() =>
      useAppStore.setState({
        geoData: null,
        geoDataStatus: 'loading',
      }),
    );
    render(<Map2D />);
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();
  });

  it('sets aria-pressed on overlay buttons', () => {
    render(<Map2D />);
    const tissot = screen.getByRole('button', { name: 'Индикатрисы Тиссо' });
    expect(tissot.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(tissot);
    expect(tissot.getAttribute('aria-pressed')).toBe('true');
  });

  it('falls back to detailed borders when lightweight borders are empty', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: false,
        showBorders: true,
        geoData: {
          detailed: layers(),
          lightweight: { land: sampleFc, countries: { type: 'FeatureCollection', features: [] } },
        },
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('falls back to lightweight land when detailed land is empty', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        geoData: {
          detailed: { land: { type: 'FeatureCollection', features: [] }, countries: sampleFc },
          lightweight: layers(),
        },
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });

  it('merges all border features into one compound path', () => {
    const borderFeature = (offset: number) => ({
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [offset, 0],
            [offset, 5],
            [offset + 5, 0],
            [offset, 0],
          ],
        ],
      },
    });
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        showBorders: true,
        geoData: {
          detailed: {
            land: sampleFc,
            countries: {
              type: 'FeatureCollection',
              features: [borderFeature(0), borderFeature(20), borderFeature(40)],
            },
          },
          lightweight: layers(),
        },
      }),
    );
    const { container } = render(<Map2D />);
    // Graticule + land + one compound border path inside the clipped group
    // (the clipPath outline lives in <defs>).
    const borderPaths = container.querySelectorAll(
      'g[clip-path] path[stroke="rgba(0, 229, 255, 0.55)"]',
    );
    expect(borderPaths).toHaveLength(1);
    expect((borderPaths[0].getAttribute('d') ?? '').match(/M/g)?.length).toBe(3);
  });
});
