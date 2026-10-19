import { Component, lazy, type ComponentType, type ReactNode } from 'react';

const CHUNK_RELOAD_FLAG = 'ahmetweb:chunkReloaded';

const readFlag = () => {
  try {
    return sessionStorage.getItem(CHUNK_RELOAD_FLAG) === '1';
  } catch {
    return true;
  }
};

const writeFlag = (value: boolean) => {
  try {
    if (value) sessionStorage.setItem(CHUNK_RELOAD_FLAG, '1');
    else sessionStorage.removeItem(CHUNK_RELOAD_FLAG);
  } catch {
    // sessionStorage unavailable; nothing to remember.
  }
};

/**
 * React.lazy for a named page export. If the chunk cannot be fetched (typically a new deploy
 * replaced the hashed file names while the tab was open) the page reloads once to pick up the
 * fresh build; a second failure is left to the error boundary.
 */
const pageLoaders: Array<() => Promise<unknown>> = [];

/**
 * Fetches every lazy page chunk in the background (once online) so navigation keeps working if
 * the connection drops later, as it did before code splitting.
 */
export function preloadAllPages() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  pageLoaders.forEach((load) => {
    void load().catch(() => undefined);
  });
}

export function lazyPage<M, K extends keyof M>(loader: () => Promise<M>, exportName: K) {
  pageLoaders.push(loader);
  return lazy(async () => {
    try {
      const module = await loader();
      writeFlag(false);
      return { default: module[exportName] as unknown as ComponentType };
    } catch (error) {
      // Offline: reloading would only show the browser's offline page; let the boundary explain.
      if (navigator.onLine && !readFlag()) {
        writeFlag(true);
        window.location.reload();
        return new Promise<{ default: ComponentType }>(() => undefined);
      }
      throw error;
    }
  });
}

export function PageFallback() {
  return (
    <div className="route-fallback" role="status" aria-live="polite">
      Yükleniyor...
    </div>
  );
}

type RouteErrorBoundaryProps = { resetKey: string; children: ReactNode };
type RouteErrorBoundaryState = { failed: boolean };

/** Shows a recoverable message instead of a blank screen when a page fails to load or render. */
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Sayfa yüklenemedi:', error);
  }

  componentDidUpdate(previousProps: RouteErrorBoundaryProps) {
    if (this.state.failed && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card route-error" role="alert">
        <h3>Sayfa yüklenemedi</h3>
        <p className="muted">Bağlantını kontrol edip sayfayı yeniden yüklemeyi dene. Kaydedilmiş verilerin etkilenmez.</p>
        <div className="card-actions">
          <button type="button" className="primary-btn" onClick={() => window.location.reload()}>
            Yeniden yükle
          </button>
        </div>
      </div>
    );
  }
}
