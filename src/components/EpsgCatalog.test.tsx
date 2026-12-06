import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import EpsgCatalog from './EpsgCatalog';
import type { ProjectionParams } from '../store/useAppStore';

const setup = () => {
  const onClose = vi.fn();
  const applyPreset = vi.fn();
  render(<EpsgCatalog onClose={onClose} applyPreset={applyPreset} />);
  return { onClose, applyPreset };
};

describe('EpsgCatalog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders an accessible dialog with the five column headers', () => {
    setup();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Выбор EPSG-проекции')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Закрыть' })).toBeTruthy();
    for (const header of ['EPSG-код', 'Метод', 'Матмодель', 'Название', 'Единицы']) {
      expect(screen.getByText(header)).toBeTruthy();
    }
  });

  it('moves focus into the dialog and restores it on unmount', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();

    const { unmount } = render(
      <EpsgCatalog onClose={vi.fn()} applyPreset={vi.fn()} />,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('locks column widths via a five-column colgroup', () => {
    setup();
    const colgroup = screen.getByRole('grid').querySelector('colgroup');
    expect(colgroup).not.toBeNull();
    expect(colgroup?.querySelectorAll('col').length).toBe(5);
  });

  it('filters rows by a text query and shows an empty state', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'EPSG-код' }));
    fireEvent.change(screen.getByPlaceholderText('EPSG-код'), {
      target: { value: 'NO_SUCH_CODE' },
    });
    expect(screen.getByText('Ничего не найдено')).toBeTruthy();
  });

  it('filters rows by a text name query', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Название' }));
    fireEvent.change(screen.getByPlaceholderText('Название'), {
      target: { value: 'Меркатор' },
    });
    expect(screen.getByText('EPSG:3857')).toBeTruthy();
    expect(screen.queryByText('EPSG:3031')).toBeNull();
  });

  it('filters rows by projection method', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Метод' }));
    expect(screen.getAllByText('Все').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('option', { name: 'Polar Stereographic' }));

    expect(screen.getByText('EPSG:3031')).toBeTruthy();
    expect(screen.queryByText('EPSG:3857')).toBeNull();
  });

  it('filters rows by distortion model', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Матмодель' }));
    fireEvent.click(screen.getByRole('option', { name: 'Равноугольная' }));

    expect(screen.getByText('EPSG:3395')).toBeTruthy();
    expect(screen.queryByText('EPSG:5070')).toBeNull();
  });

  it('applies a preset and closes when a row is selected', () => {
    const { onClose, applyPreset } = setup();
    fireEvent.click(screen.getByText('EPSG:3857'));

    expect(applyPreset).toHaveBeenCalledTimes(1);
    const preset = applyPreset.mock.calls[0][0] as Partial<ProjectionParams>;
    expect(preset.family).toBe('cylindrical');
    expect(preset.distortion).toBe('conformal');
    expect(preset.phiOrigin).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('selects a row with the keyboard', () => {
    const { applyPreset } = setup();
    const row = screen.getByText('EPSG:3857').closest('tr');
    expect(row).not.toBeNull();
    if (!row) return;
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(applyPreset).toHaveBeenCalledTimes(1);
  });

  it('exposes each row as a focusable grid row', () => {
    setup();
    const row = screen.getByRole('row', { name: 'Выбрать EPSG:3857' });
    expect(row).toBeTruthy();
    expect(row.tagName.toLowerCase()).toBe('tr');
    expect(row.getAttribute('tabindex')).toBe('0');
  });

  it('marks presets with unmodelled parameters as approximations', () => {
    setup();
    expect(
      screen.getAllByTitle(
        'Аппроксимация: параметры исходной проекции заменены ближайшей поддерживаемой моделью',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('closes on Escape and on the close button', () => {
    const { onClose } = setup();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
