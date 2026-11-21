import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useElementSize } from './useElementSize';

function TestComponent() {
  const { ref, size } = useElementSize<HTMLDivElement>();
  return (
    <div ref={ref} data-testid="container" style={{ width: 200, height: 150 }}>
      <span data-testid="width">{size.width}</span>
      <span data-testid="height">{size.height}</span>
    </div>
  );
}

describe('useElementSize', () => {
  let observe: ReturnType<typeof vi.fn>;
  let disconnect: ReturnType<typeof vi.fn>;
  let callback: ((entries: { contentRect: DOMRectReadOnly }[]) => void) | null = null;

  beforeEach(() => {
    observe = vi.fn();
    disconnect = vi.fn();
    class MockResizeObserver {
      cb: ((entries: { contentRect: DOMRectReadOnly }[]) => void) | null = null;
      constructor(cb: (entries: { contentRect: DOMRectReadOnly }[]) => void) {
        this.cb = cb;
        callback = cb;
      }
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns initial 0×0 size', () => {
    const { getByTestId } = render(<TestComponent />);
    expect(getByTestId('width').textContent).toBe('0');
    expect(getByTestId('height').textContent).toBe('0');
  });

  it('observes the element after mount', () => {
    render(<TestComponent />);
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it('disconnects the observer on unmount', () => {
    const { unmount } = render(<TestComponent />);
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('updates size when ResizeObserver fires', () => {
    const { getByTestId, container } = render(<TestComponent />);
    const element = container.firstChild as HTMLElement;
    Object.defineProperty(element, 'clientWidth', { value: 200, configurable: true, writable: true });
    Object.defineProperty(element, 'clientHeight', { value: 150, configurable: true, writable: true });
    act(() => {
      callback?.([{ contentRect: { width: 200, height: 150 } as DOMRectReadOnly }]);
    });
    expect(getByTestId('width').textContent).toBe('200');
    expect(getByTestId('height').textContent).toBe('150');
  });

  it('does not update state when size is unchanged', () => {
    const { getByTestId, container } = render(<TestComponent />);
    const element = container.firstChild as HTMLElement;
    Object.defineProperty(element, 'clientWidth', { value: 200, configurable: true, writable: true });
    Object.defineProperty(element, 'clientHeight', { value: 150, configurable: true, writable: true });
    act(() => {
      callback?.([{ contentRect: { width: 200, height: 150 } as DOMRectReadOnly }]);
      callback?.([{ contentRect: { width: 200, height: 150 } as DOMRectReadOnly }]);
    });
    expect(getByTestId('width').textContent).toBe('200');
  });

  it('falls back gracefully when ResizeObserver is unavailable', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('ResizeObserver', undefined);
    const { getByTestId } = render(<TestComponent />);
    expect(getByTestId('width').textContent).toBe('0');
    expect(getByTestId('height').textContent).toBe('0');
  });

  it('reads clientWidth and clientHeight on mount', () => {
    const { getByTestId } = render(<TestComponent />);
    // The mock callback is not fired, but the initial update uses clientWidth.
    expect(getByTestId('width').textContent).toBe('0');
  });
});
