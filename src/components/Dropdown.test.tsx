import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Dropdown from './Dropdown';

const OPTIONS = [
  { value: 'a', label: 'Альфа' },
  { value: 'b', label: 'Бета' },
];

describe('Dropdown', () => {
  it('shows the current option label when closed', () => {
    render(<Dropdown value="a" options={OPTIONS} onChange={() => {}} />);
    expect(screen.getByText('Альфа')).toBeTruthy();
  });

  it('exposes its expanded state', () => {
    render(<Dropdown value="a" options={OPTIONS} onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Альфа' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('opens on trigger click and lists all options', () => {
    render(<Dropdown value="a" options={OPTIONS} onChange={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Бета' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Альфа' }));
    expect(screen.getByRole('button', { name: 'Бета' })).toBeTruthy();
  });

  it('calls onChange with the selected value and closes', () => {
    const onChange = vi.fn();
    render(<Dropdown value="a" options={OPTIONS} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Альфа' }));
    fireEvent.click(screen.getByRole('button', { name: 'Бета' }));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('button', { name: 'Бета' })).toBeNull();
  });

  it('marks the active option with aria-current', () => {
    render(<Dropdown value="b" options={OPTIONS} onChange={() => {}} initialOpen />);
    expect(
      screen
        .getAllByRole('button', { name: 'Бета' })
        .some((button) => button.getAttribute('aria-current') === 'true'),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('button', { name: 'Альфа' })
        .every((button) => button.getAttribute('aria-current') === null),
    ).toBe(true);
  });

  it('falls back to the first option when value is unknown', () => {
    render(<Dropdown value="z" options={OPTIONS} onChange={() => {}} />);
    expect(screen.getByText('Альфа')).toBeTruthy();
  });

  it('prepends an "all" entry and emits the empty string when chosen', () => {
    const onChange = vi.fn();
    render(
      <Dropdown value="" options={OPTIONS} onChange={onChange} allLabel="Все" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Все' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Все' })[1]);
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('closes on outside click and invokes onClose', () => {
    const onClose = vi.fn();
    render(
      <div>
        <Dropdown
          value="a"
          options={OPTIONS}
          onChange={() => {}}
          onClose={onClose}
          initialOpen
        />
        <button type="button">outside</button>
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Бета' })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('button', { name: 'Бета' })).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape and invokes onClose', () => {
    const onClose = vi.fn();
    render(
      <Dropdown
        value="a"
        options={OPTIONS}
        onChange={() => {}}
        onClose={onClose}
        initialOpen
      />,
    );
    const trigger = screen.getAllByRole('button', { name: 'Альфа' })[0];
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Бета' })).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('supports the inline variant', () => {
    render(
      <Dropdown value="a" options={OPTIONS} onChange={() => {}} variant="inline" />,
    );
    expect(screen.getByText('Альфа')).toBeTruthy();
  });
});
