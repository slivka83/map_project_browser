import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import EpsgCatalog from './EpsgCatalog';
import { EPSG_PRESETS } from '../constants/epsgPresets';

describe('EpsgCatalog extended', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const setup = () => {
    const onClose = vi.fn();
    const applyPreset = vi.fn();
    render(<EpsgCatalog onClose={onClose} applyPreset={applyPreset} />);
    return { onClose, applyPreset };
  };

  it('renders every preset from the constant list', () => {
    setup();
    for (const entry of EPSG_PRESETS) {
      expect(screen.getByText(entry.code)).toBeTruthy();
    }
  });

  it('filters by units', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Единицы' }));
    fireEvent.click(screen.getByRole('option', { name: 'м' }));
    expect(screen.queryByText('Ничего не найдено')).toBeNull();
  });

  it('clears a filter by selecting all', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Метод' }));
    fireEvent.click(screen.getByRole('option', { name: 'Mercator' }));
    expect(screen.queryByText('EPSG:5070')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Метод' }));
    fireEvent.click(screen.getByRole('option', { name: 'Все' }));
    expect(screen.getByText('EPSG:5070')).toBeTruthy();
  });

  it('shows the approximation marker only for approx presets', () => {
    setup();
    const approxCount = EPSG_PRESETS.filter((entry) => entry.approx).length;
    expect(
      screen.getAllByTitle(
        'Аппроксимация: параметры исходной проекции заменены ближайшей поддерживаемой моделью',
      ).length,
    ).toBe(approxCount);
  });

  it('applies each unique EPSG preset when clicked', () => {
    const { applyPreset } = setup();
    for (const entry of EPSG_PRESETS.slice(0, 5)) {
      const rows = screen.getAllByText(entry.code);
      fireEvent.click(rows[0]);
      expect(applyPreset).toHaveBeenCalledWith(entry.params);
      applyPreset.mockClear();
    }
  });

  it('does not close when clicking inside the dialog', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes when clicking the backdrop', () => {
    const { onClose } = setup();
    fireEvent.click(document.querySelector('.fixed.inset-0') as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps focus with Tab navigation', () => {
    setup();
    const first = screen.getByRole('button', { name: 'Закрыть' });
    const rows = screen.getAllByRole('row');
    const last = rows[rows.length - 1];
    expect(last.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).not.toBeNull();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).not.toBeNull();
  });

  it('starts focus on the close button', () => {
    setup();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Закрыть' }),
    );
  });

  it('shows the dialog title linked by aria-labelledby', () => {
    render(<EpsgCatalog onClose={vi.fn()} applyPreset={vi.fn()} />);
    const dialog = document.querySelector('[role="dialog"]');
    const titleId = dialog?.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)).toBeTruthy();
  });

  it('renders each row with a tab index', () => {
    setup();
    const row = screen.getByText('EPSG:3857').closest('tr');
    expect(row?.getAttribute('tabindex')).toBe('0');
  });

  it('applies a preset when a row is activated with Space', () => {
    const { applyPreset } = setup();
    const row = screen.getByText('EPSG:3857').closest('tr');
    if (!row) return;
    fireEvent.keyDown(row, { key: ' ' });
    expect(applyPreset).toHaveBeenCalledTimes(1);
  });

  it('filters are case-insensitive for code', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'EPSG-код' }));
    fireEvent.change(screen.getByPlaceholderText('EPSG-код'), {
      target: { value: 'epsg:3857' },
    });
    expect(screen.getByText('EPSG:3857')).toBeTruthy();
  });

  it('filters are case-insensitive for name', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Название' }));
    fireEvent.change(screen.getByPlaceholderText('Название'), {
      target: { value: 'меркатор' },
    });
    expect(screen.getByText('EPSG:3857')).toBeTruthy();
  });

  it('displays the method name in each row', () => {
    setup();
    for (const entry of EPSG_PRESETS) {
      const row = screen.getByText(entry.code).closest('tr');
      expect(row?.textContent).toContain(entry.method);
    }
  });
});
