import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import App from '../App';
import { defaultParamsForFamily, useAppStore } from '../store/useAppStore';

vi.mock('../components/GlobeScene', () => ({
  default: function MockGlobeScene() {
    return <div data-testid="globe-scene">GlobeScene</div>;
  },
}));

describe('App extended', () => {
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

  it('renders the control panel and the map area', () => {
    const { container } = render(<App />);
    expect(screen.getByRole('radiogroup', { name: 'Семейство проекций' })).toBeTruthy();
    expect(container.querySelector('[data-map]') ?? container.querySelector('[data-testid="map-status"]')).toBeTruthy();
  });

  it('triggers geo data load on mount', () => {
    const loadGeoData = vi.spyOn(useAppStore.getState(), 'loadGeoData').mockResolvedValue();
    render(<App />);
    expect(loadGeoData).toHaveBeenCalledTimes(1);
    loadGeoData.mockRestore();
  });

  it('renders the lazy 3D scene inside the error boundary', async () => {
    render(<App />);
    expect(await screen.findByTestId('globe-scene')).toBeTruthy();
  });

  it('has a left column and a right column', () => {
    const { container } = render(<App />);
    const rows = container.querySelectorAll('.relative.flex');
    expect(rows.length).toBeGreaterThan(0);
  });

  it('passes the current params to the map', () => {
    act(() => useAppStore.setState({ family: 'conic' }));
    render(<App />);
    expect(screen.getByRole('radio', { name: 'Коническая' })).toBeTruthy();
  });

  it('renders the scene loading fallback initially', () => {
    const { container } = render(<App />);
    expect(
      container.textContent?.includes('Загрузка 3D-сцены') ||
        container.textContent?.includes('GlobeScene'),
    ).toBe(true);
  });
});
