import React from "react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Unexpected rendering error.",
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="editorial-card mx-auto my-12 max-w-xl p-6"
        >
          <p className="editorial-label text-[var(--status-critical)]">
            Application Error
          </p>
          <h1 className="mt-2 text-lg font-semibold">
            This view failed to render.
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-row-hover)]"
          >
            Reload application
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
