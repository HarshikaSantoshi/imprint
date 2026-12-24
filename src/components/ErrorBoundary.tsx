import { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  label?: string;
  retry?: boolean;
}

interface State {
  failed: boolean;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('[imprint] artwork failed to render:', error);
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <span className="art-fallback" role="img" aria-label="Artwork unavailable">
          <span className="art-fallback-note">
            {this.props.label ?? 'This artwork could not be rendered.'}
          </span>
          {this.props.retry && (
            <button type="button" className="art-fallback-retry" onClick={() => this.setState({ failed: false })}>
              Try again
            </button>
          )}
        </span>
      );
    }
    return this.props.children;
  }
}
