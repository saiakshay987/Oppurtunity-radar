import { RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { PixelArt } from "./PixelArt";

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
      <div role="alert" className="mx-auto mt-10 flex max-w-lg flex-col items-center border border-red bg-bg p-8 text-center">
        <div className="mb-5" aria-hidden>
          <PixelArt name="alert" />
        </div>
        <h2 className="flex items-center gap-2 text-sm font-medium tracking-[0.05em] uppercase">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-red" />
          {this.props.label ?? "This page"} hit a snag
        </h2>
        <p className="mt-2 text-[13px] text-fg-muted">{error.message || "Something unexpected happened."}</p>
        <button onClick={() => this.setState({ error: null })} className="btn mt-6">
          <RotateCcw className="size-3.5" aria-hidden /> Try again
        </button>
      </div>
    );
  }
}
