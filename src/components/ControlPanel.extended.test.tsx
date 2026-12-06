import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ControlPanel from './ControlPanel';
import { defaultParamsForFamily, useAppStore } from '../store/useAppStore';
import { DISTORTION_OPTIONS } from './ui/labels';

describe('ControlPanel extended', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      showTissot: false,
      showBorders: false,
      detailedMap: false,
    });
  });

  it('sets every slider to the current store value on mount', () => {
    useAppStore.setState({
      lambda0: 42,
      phiOrigin: -33,
      scaleFactor: 1.07,
    });
    render(<ControlPanel />);
    expect(
      (screen.getByRole('slider', { name: 'Центральный меридиан' }) as HTMLInputElement).value,
    ).toBe('42');
    expect(
      (screen.getByRole('slider', { name: 'Широта начала отсчёта' }) as HTMLInputElement).value,
    ).toBe('-33');
    expect(
      (screen.getByRole('slider', { name: 'Погружение фигуры' }) as HTMLInputElement).value,
    ).toBe('1.07');
  });

  it('cycles the family tabs forward and backward with arrow keys', () => {
    render(<ControlPanel />);
    const group = screen.getByRole('radiogroup', { name: 'Семейство проекций' });
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('conic');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('azimuthal');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('cylindrical');
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(useAppStore.getState().family).toBe('azimuthal');
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(useAppStore.getState().family).toBe('conic');
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(useAppStore.getState().family).toBe('cylindrical');
  });

  it('opens and closes the EPSG catalog', () => {
    render(<ControlPanel />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Библиотека EPSG' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('preserves overlay toggles when switching family', () => {
    useAppStore.setState({ showTissot: true, showBorders: true, detailedMap: true });
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Коническая' }));
    const state = useAppStore.getState();
    expect(state.showTissot).toBe(true);
    expect(state.showBorders).toBe(true);
    expect(state.detailedMap).toBe(true);
  });

  it('limits the latitude slider step to 0.5 degrees', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', {
      name: 'Широта начала отсчёта',
    }) as HTMLInputElement;
    expect(slider.step).toBe('0.5');
  });

  it('limits the scale slider step to 0.01', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', {
      name: 'Погружение фигуры',
    }) as HTMLInputElement;
    expect(slider.step).toBe('0.01');
  });

  it('shows the current distortion label in the dropdown trigger', () => {
    useAppStore.setState({ distortion: 'equalArea' });
    render(<ControlPanel />);
    expect(screen.getByRole('button', { name: 'Равновеликая' })).toBeTruthy();
  });

  it('offers all three distortion options', () => {
    useAppStore.setState({ distortion: 'equalArea' });
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Равновеликая' }));
    const labels = screen
      .getAllByRole('option')
      .map((option) => option.textContent);
    for (const option of DISTORTION_OPTIONS) {
      expect(labels).toContain(option.label);
    }
  });

  it('clamps the central meridian slider at ±180', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', {
      name: 'Центральный меридиан',
    }) as HTMLInputElement;
    expect(slider.min).toBe('-180');
    expect(slider.max).toBe('180');
  });

  it('updates phiOrigin after switching to azimuthal and back', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Азимутальная' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Широта начала отсчёта' }), {
      target: { value: '80' },
    });
    expect(useAppStore.getState().phiOrigin).toBe(80);

    fireEvent.click(screen.getByRole('radio', { name: 'Цилиндрическая' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Широта начала отсчёта' }), {
      target: { value: '80' },
    });
    expect(useAppStore.getState().phiOrigin).toBe(80);
  });

  it('applies a different EPSG preset', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Библиотека EPSG' }));
    fireEvent.click(screen.getByText('EPSG:2154'));
    const state = useAppStore.getState();
    expect(state.family).toBe('conic');
    expect(state.distortion).toBe('conformal');
    expect(state.lambda0).toBe(3);
    expect(state.phiOrigin).toBe(46.5);
  });

  it('closes the EPSG catalog on Escape', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Библиотека EPSG' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Закрыть' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the family tab active after reset', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Коническая' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Центральный меридиан' }), {
      target: { value: '120' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить параметры' }));
    expect(useAppStore.getState().family).toBe('conic');
    expect(useAppStore.getState().lambda0).toBe(0);
  });

  it('renders all three family icons', () => {
    render(<ControlPanel />);
    expect(screen.getByRole('radio', { name: 'Цилиндрическая' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Коническая' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Азимутальная' })).toBeTruthy();
  });

  it('sets aria-checked on the active family tab only', () => {
    render(<ControlPanel />);
    expect(
      screen.getByRole('radio', { name: 'Цилиндрическая' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByRole('radio', { name: 'Коническая' }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('shows the helper tooltip text on the latitude slider wrapper', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', { name: 'Широта начала отсчёта' });
    const wrapper = slider.parentElement?.parentElement;
    expect(wrapper?.getAttribute('title')).toBeTruthy();
  });

  it('shows the helper tooltip text on the scale slider wrapper', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', { name: 'Погружение фигуры' });
    const wrapper = slider.parentElement?.parentElement;
    expect(wrapper?.getAttribute('title')).toBeTruthy();
  });

  it('describes the immersion per family in the scale tooltip', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', { name: 'Погружение фигуры' });
    const wrapper = slider.parentElement?.parentElement;
    expect(wrapper?.getAttribute('title')).toContain('радиус цилиндра');

    fireEvent.click(screen.getByRole('radio', { name: 'Коническая' }));
    expect(wrapper?.getAttribute('title')).toContain('вдоль оси');

    fireEvent.click(screen.getByRole('radio', { name: 'Азимутальная' }));
    expect(wrapper?.getAttribute('title')).toContain('по нормали');
  });
});
