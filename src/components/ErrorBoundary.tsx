import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('SONARA UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-8 bg-[var(--sonara-bg)] text-[var(--sonara-text)]">
          <div className="max-w-md w-full border border-[var(--sonara-border)] bg-[var(--sonara-surface)] p-8 sonara-radius">
            <h1 className="font-display text-2xl font-semibold mb-2">SONARA paused unexpectedly</h1>
            <p className="text-sm text-[var(--sonara-text-muted)] mb-6 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[var(--sonara-accent)] text-[var(--sonara-accent-contrast)] hover:opacity-90 transition-opacity"
            >
              Reload SONARA
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
