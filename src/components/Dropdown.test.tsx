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
    expect(screen.queryByRole('option', { name: 'Бета' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Альфа' }));
    expect(screen.getByRole('option', { name: 'Бета' })).toBeTruthy();
  });

  it('calls onChange with the selected value and closes', () => {
    const onChange = vi.fn();
    render(<Dropdown value="a" options={OPTIONS} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Альфа' }));
    fireEvent.click(screen.getByRole('option', { name: 'Бета' }));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('option', { name: 'Бета' })).toBeNull();
  });

  it('exposes the popup as a listbox with selectable options', () => {
    render(<Dropdown value="b" options={OPTIONS} onChange={() => {}} initialOpen />);
    expect(screen.getByRole('listbox')).toBeTruthy();
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0].getAttribute('aria-selected')).toBe('false');
    expect(options[1].getAttribute('aria-selected')).toBe('true');
  });

  it('puts the option role on the focusable button, not on the wrapper', () => {
    render(<Dropdown value="a" options={OPTIONS} onChange={() => {}} initialOpen />);
    const option = screen.getByRole('option', { name: 'Бета' });
    expect(option.tagName.toLowerCase()).toBe('button');
    expect(option.parentElement?.tagName.toLowerCase()).toBe('li');
    expect(option.parentElement?.getAttribute('role')).toBe('presentation');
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
    fireEvent.click(screen.getByRole('option', { name: 'Все' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('closes when keyboard focus leaves the dropdown', () => {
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
    const outside = screen.getByRole('button', { name: 'outside' });
    const option = screen.getByRole('option', { name: 'Альфа' });
    fireEvent.blur(option, { relatedTarget: outside });
    expect(screen.queryByRole('option', { name: 'Бета' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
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
    expect(screen.getByRole('option', { name: 'Бета' })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('option', { name: 'Бета' })).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('opens with the keyboard and moves focus through the options', () => {
    render(<Dropdown value="a" options={OPTIONS} onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Альфа' });

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getByRole('option', { name: 'Альфа' }),
    );

    fireEvent.keyDown(document.activeElement as Element, {
      key: 'ArrowDown',
    });
    expect(document.activeElement).toBe(
      screen.getByRole('option', { name: 'Бета' }),
    );

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('option', { name: 'Бета' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports Home and End in the open menu', () => {
    render(
      <Dropdown value="a" options={OPTIONS} onChange={() => {}} initialOpen />,
    );
    const beta = screen.getByRole('option', { name: 'Бета' });

    fireEvent.keyDown(beta, { key: 'End' });
    expect(document.activeElement).toBe(beta);

    const alpha = screen.getByRole('option', { name: 'Альфа' });
    fireEvent.keyDown(beta, { key: 'Home' });
    expect(document.activeElement).toBe(alpha);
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
