import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Changing this value resets the boundary (e.g. the route path). */
  resetKey?: string;
  fallback?: ReactNode;
  label?: string;
}
interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div role="alert" className="glass mx-auto mt-10 max-w-lg rounded-2xl p-8 text-center">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-deadline-urgent/15 text-deadline-urgent">
          <AlertTriangle className="size-6" aria-hidden />
        </div>
        <h2 className="text-lg font-semibold">{this.props.label ?? "This page"} hit a snag</h2>
        <p className="mt-1 text-sm text-fg-muted">{error.message || "Something unexpected happened."}</p>
        <button
          onClick={() => this.setState({ error: null })}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-line-strong bg-white/5 px-4 py-2 text-sm font-medium hover:bg-white/10"
        >
          <RotateCcw className="size-4" aria-hidden /> Try again
        </button>
      </div>
    );
  }
}
