import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Fallback text. Defaults to the 3D-scene wording. */
  message?: string;
}

interface State {
  error: Error | null;
}

/**
 * Keeps a WebGL/Three.js failure from taking down the whole application.
 * React Error Boundaries only catch render/lifecycle errors; that is exactly
 * the class of failures a broken Canvas or a failed lazy chunk produces.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught an error', error, info.componentStack);
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div
          role="alert"
          data-testid="scene-error"
          className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-[12px] text-gray-400"
        >
          <span>{this.props.message ?? 'Не удалось отобразить 3D-сцену.'}</span>
          <button
            type="button"
            onClick={this.reset}
            className="rounded border border-neon-blue/50 px-3 py-1 text-neon-blue transition hover:bg-neon-blue/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-blue/70"
          >
            Повторить
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
