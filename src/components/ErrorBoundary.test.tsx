import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ErrorBoundary from './ErrorBoundary';

let shouldThrow = true;

function Bomb() {
  if (shouldThrow) throw new Error('boom');
  return <div>restored</div>;
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    shouldThrow = true;
    vi.restoreAllMocks();
  });

  it('renders its children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <div>safe</div>
      </ErrorBoundary>,
    );
    expect(screen.getByText('safe')).toBeTruthy();
  });

  it('shows a Russian fallback and can retry after a render failure', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('scene-error').textContent).toContain(
      'Не удалось отобразить 3D-сцену',
    );

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(screen.getByText('restored')).toBeTruthy();
  });

  it('uses a custom fallback message when one is given', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary message="Не удалось отобразить приложение.">
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('scene-error').textContent).toContain(
      'Не удалось отобразить приложение.',
    );
    expect(screen.getByTestId('scene-error').textContent).not.toContain(
      '3D-сцену',
    );
  });
});
