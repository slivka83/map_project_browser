import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ControlPanel from './ControlPanel';
import { defaultParamsForFamily, useAppStore } from '../store/useAppStore';

describe('ControlPanel', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...defaultParamsForFamily('cylindrical'),
      showTissot: false,
      showBorders: false,
      detailedMap: false,
    });
  });

  it('renders family tabs, the distortion control and the EPSG button', () => {
    render(<ControlPanel />);
    expect(screen.getByRole('radio', { name: 'Цилиндрическая' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Коническая' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Азимутальная' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Семейство проекций' })).toBeTruthy();
    expect(screen.getByText('Матмодель')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Библиотека EPSG' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Сбросить параметры' })).toBeTruthy();
  });

  it('updates the central meridian slider', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', {
      name: 'Центральный меридиан',
    }) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '60' } });
    expect(useAppStore.getState().lambda0).toBe(60);
  });

  it('updates the latitude slider', () => {
    render(<ControlPanel />);
    fireEvent.change(screen.getByRole('slider', { name: 'Широта начала отсчёта' }), {
      target: { value: '-25' },
    });
    expect(useAppStore.getState().phiOrigin).toBe(-25);
  });

  it('updates the immersion scale and shows two decimals', () => {
    render(<ControlPanel />);
    fireEvent.change(screen.getByRole('slider', { name: 'Погружение фигуры' }), {
      target: { value: '1.05' },
    });
    expect(useAppStore.getState().scaleFactor).toBe(1.05);
    expect(screen.getByText('1.05')).toBeTruthy();
  });

  it('limits the latitude slider to the family’s own range', () => {
    render(<ControlPanel />);
    const slider = screen.getByRole('slider', {
      name: 'Широта начала отсчёта',
    }) as HTMLInputElement;

    // A cylinder's standard parallel beyond 85° is meaningless, so the
    // slider never offers it — the value shown is the value used.
    expect(slider.min).toBe('-85');
    expect(slider.max).toBe('85');

    fireEvent.click(screen.getByRole('radio', { name: 'Азимутальная' }));
    // The poles are valid tangent points for an azimuthal map.
    expect(slider.min).toBe('-90');
    expect(slider.max).toBe('90');
  });

  it('switches family and resets to the family default distortion', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Азимутальная' }));
    const state = useAppStore.getState();
    expect(state.family).toBe('azimuthal');
    expect(state.distortion).toBe('equalArea');
    expect(state.lambda0).toBe(0);
    expect(state.phiOrigin).toBe(0);
    expect(state.scaleFactor).toBe(1);
  });

  it('resets params to the current family defaults', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Коническая' }));
    expect(useAppStore.getState().phiOrigin).toBe(45);
    fireEvent.change(screen.getByRole('slider', { name: 'Центральный меридиан' }), {
      target: { value: '60' },
    });
    expect(useAppStore.getState().lambda0).toBe(60);

    fireEvent.click(screen.getByRole('button', { name: 'Сбросить параметры' }));
    const state = useAppStore.getState();
    expect(state.family).toBe('conic');
    expect(state.distortion).toBe('equidistant');
    expect(state.lambda0).toBe(0);
    expect(state.phiOrigin).toBe(45);
  });

  it('changes the distortion through the custom dropdown', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Равноугольная' }));
    fireEvent.click(screen.getByRole('option', { name: 'Равновеликая' }));
    expect(useAppStore.getState().distortion).toBe('equalArea');
    expect(useAppStore.getState().family).toBe('cylindrical');
  });

  it('applies an EPSG preset from the catalog', () => {
    render(<ControlPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Библиотека EPSG' }));
    fireEvent.click(screen.getByText('EPSG:3031'));
    const state = useAppStore.getState();
    expect(state.family).toBe('azimuthal');
    expect(state.distortion).toBe('conformal');
    expect(state.phiOrigin).toBe(-90);
  });

  it('navigates the family radio group with arrow keys', () => {
    render(<ControlPanel />);
    const group = screen.getByRole('radiogroup', {
      name: 'Семейство проекций',
    });
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('conic');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('azimuthal');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(useAppStore.getState().family).toBe('cylindrical');
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(useAppStore.getState().family).toBe('azimuthal');
    // Up/Down behave like Left/Right in a horizontal radio group.
    fireEvent.keyDown(group, { key: 'ArrowDown' });
    expect(useAppStore.getState().family).toBe('cylindrical');
    fireEvent.keyDown(group, { key: 'ArrowUp' });
    expect(useAppStore.getState().family).toBe('azimuthal');
    // Any other key is left to the browser.
    fireEvent.keyDown(group, { key: 'Home' });
    expect(useAppStore.getState().family).toBe('azimuthal');
  });

  it('moves focus to the newly selected family radio on arrow keys', () => {
    render(<ControlPanel />);
    const group = screen.getByRole('radiogroup');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: 'Коническая' }),
    );
    fireEvent.keyDown(group, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: 'Азимутальная' }),
    );
    fireEvent.keyDown(group, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: 'Коническая' }),
    );
  });

  it('does not reset parameters when the active family tab is clicked again', () => {
    render(<ControlPanel />);
    fireEvent.change(
      screen.getByRole('slider', { name: 'Центральный меридиан' }),
      { target: { value: '60' } },
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Цилиндрическая' }));
    expect(useAppStore.getState().lambda0).toBe(60);
  });
});
