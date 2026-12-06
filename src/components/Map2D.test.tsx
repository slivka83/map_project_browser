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

describe('Map2D', () => {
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

  it('renders the SVG and the coastline once geo data is loaded', () => {
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
    // graticule + one land path
    expect(container.querySelectorAll('path').length).toBeGreaterThan(1);
  });

  it('adds Tissot indicatrix paths when enabled and removes them when disabled', () => {
    const { container } = render(<Map2D />);
    const base = container.querySelectorAll('path').length;

    act(() => useAppStore.setState({ showTissot: true }));
    expect(container.querySelectorAll('path').length).toBeGreaterThan(base + 50);

    act(() => useAppStore.setState({ showTissot: false }));
    expect(container.querySelectorAll('path').length).toBe(base);
  });

  it('renders 50m country borders in detailed mode', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        showBorders: true,
      }),
    );
    const { container } = render(<Map2D />);
    // graticule + land + border
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('renders 110m borders in lightweight mode', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: false,
        showBorders: true,
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('falls back to lightweight land when the detailed file failed', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        geoData: {
          detailed: null,
          lightweight: layers(),
        },
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });

  it('falls back to detailed land when the lightweight file failed', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: false,
        geoData: {
          detailed: layers(),
          lightweight: null,
        },
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });

  it('falls back to lightweight borders when the detailed file failed', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        showBorders: true,
        geoData: {
          detailed: null,
          lightweight: layers(),
        },
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('shows a loading state when no map data is available yet', () => {
    act(() =>
      useAppStore.setState({
        geoData: null,
        geoDataStatus: 'loading',
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).toBeNull();
    expect(screen.getByTestId('map-status').textContent).toContain('Загрузка карты');
    expect(screen.queryByTestId('area-distortion-label')).toBeNull();
  });

  it('shows an error state with a retry action', () => {
    const retry = vi
      .spyOn(useAppStore.getState(), 'loadGeoData')
      .mockResolvedValue();
    act(() =>
      useAppStore.setState({
        geoData: null,
        geoDataStatus: 'error',
        geoDataError: 'Сеть недоступна',
      }),
    );
    render(<Map2D />);
    expect(screen.getByTestId('map-status').textContent).toContain('Сеть недоступна');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(retry).toHaveBeenCalledTimes(1);
    retry.mockRestore();
  });

  it('shows a ready-but-empty state with a retry action', () => {
    const retry = vi
      .spyOn(useAppStore.getState(), 'loadGeoData')
      .mockResolvedValue();
    act(() =>
      useAppStore.setState({
        geoData: { detailed: null, lightweight: null },
        geoDataStatus: 'ready',
      }),
    );
    render(<Map2D />);
    expect(screen.getByTestId('map-status').textContent).toContain(
      'Геоданные недоступны',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(retry).toHaveBeenCalledTimes(1);
    retry.mockRestore();
  });

  it('does not treat an empty land collection as a drawable map', () => {
    const empty: FeatureCollection = {
      type: 'FeatureCollection',
      features: [],
    };
    act(() =>
      useAppStore.setState({
        geoData: {
          detailed: { land: empty, countries: empty },
          lightweight: null,
        },
        geoDataStatus: 'ready',
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).toBeNull();
    expect(screen.getByTestId('map-status').textContent).toContain(
      'Геоданные недоступны',
    );
  });

  it('shows the area-distortion label', () => {
    render(<Map2D />);
    expect(screen.getByTestId('area-distortion-label').textContent).toMatch(
      /^Искажение площади: \d+(\.\d+)?%$/,
    );
  });

  it('keeps all three overlay buttons visible and toggles them', () => {
    render(<Map2D />);
    const tissot = screen.getByRole('button', { name: 'Индикатрисы Тиссо' });
    const detail = screen.getByRole('button', { name: 'Детализация карты' });
    const borders = screen.getByRole('button', { name: 'Границы стран' });

    expect(tissot.getAttribute('aria-pressed')).toBe('false');
    expect(detail.getAttribute('aria-pressed')).toBe('false');
    expect(borders.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(tissot);
    fireEvent.click(detail);
    fireEvent.click(borders);

    expect(useAppStore.getState().showTissot).toBe(true);
    expect(useAppStore.getState().detailedMap).toBe(true);
    expect(useAppStore.getState().showBorders).toBe(true);
  });

  it('clips every layer to the region the map is fitted to', () => {
    const { container } = render(<Map2D />);
    const clipPath = container.querySelector('clipPath');
    expect(clipPath).not.toBeNull();
    expect(clipPath?.getAttribute('id')).toMatch(/^map-clip-/);
    // The clip outline is a projected polygon; `d` is generated, not hand-made.
    expect((clipPath?.querySelector('path')?.getAttribute('d') ?? '').length).toBeGreaterThan(0);

    const group = container.querySelector('g[clip-path]');
    expect(group).not.toBeNull();
    expect(group?.getAttribute('clip-path')).toBe(`url(#${clipPath?.getAttribute('id')})`);
    // Land and graticule live inside the clipped group.
    expect(group?.querySelectorAll('path').length).toBeGreaterThan(1);
  });

  it('does not draw land that lies entirely outside the fitted band', () => {
    const farNorth: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 100],
                [10, 100],
                [10, 101],
                [0, 100],
              ],
            ],
          },
        },
      ],
    };
    act(() =>
      useAppStore.setState({
        geoData: {
          detailed: { land: farNorth, countries: null },
          lightweight: { land: farNorth, countries: null },
        },
      }),
    );
    const { container } = render(<Map2D />);
    // Only the graticule remains: the out-of-band land ring is dropped before
    // the projection (it would be invisible anyway).
    expect(container.querySelectorAll('path[fill="#05050A"]').length).toBe(0);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });
});
