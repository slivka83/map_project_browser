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

describe('Map2D', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      showTissot: false,
      showBorders: false,
      detailedMap: false,
      geoJsonData: sampleFc,
      land50GeoJson: sampleFc,
      countriesGeoJson: null,
      countries110GeoJson: null,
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
        countriesGeoJson: sampleFc,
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
        countries110GeoJson: sampleFc,
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('falls back to 110m land when the detailed land failed to load', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        land50GeoJson: null,
        geoJsonData: sampleFc,
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).not.toBeNull();
  });

  it('falls back to 110m borders when the detailed borders failed to load', () => {
    act(() =>
      useAppStore.setState({
        detailedMap: true,
        showBorders: true,
        countriesGeoJson: null,
        countries110GeoJson: sampleFc,
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(2);
  });

  it('shows a loading state when no map data is available yet', () => {
    act(() =>
      useAppStore.setState({
        geoJsonData: null,
        land50GeoJson: null,
        geoDataStatus: 'loading',
      }),
    );
    const { container } = render(<Map2D />);
    expect(container.querySelector('svg[data-map="true"]')).toBeNull();
    expect(screen.getByTestId('map-status').textContent).toContain('Загрузка карты');
  });

  it('shows an error state with a retry action', () => {
    const retry = vi
      .spyOn(useAppStore.getState(), 'loadGeoData')
      .mockResolvedValue();
    act(() =>
      useAppStore.setState({
        geoJsonData: null,
        land50GeoJson: null,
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

  it('shows a ready-but-empty state when all datasets are missing', () => {
    act(() =>
      useAppStore.setState({
        geoJsonData: null,
        land50GeoJson: null,
        geoDataStatus: 'ready',
      }),
    );
    render(<Map2D />);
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
});
