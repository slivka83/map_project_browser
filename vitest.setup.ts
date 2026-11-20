// Minimal ResizeObserver stub. useElementSize reads clientWidth/clientHeight
// synchronously (jsdom reports 0), so Map2D uses its documented fallback size
// in unit tests. No callback/timer is needed and none should leak between tests.
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
