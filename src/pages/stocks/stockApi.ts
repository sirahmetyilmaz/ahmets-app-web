import { useCallback, useEffect, useRef, useState } from 'react';
import { STOCKS_API_URL, fetchWithWorkerAuth } from '../../app/shared';
import {
  QUOTES_MAX_AGE_MS,
  mergeStockQuotes,
  normalizeStockChart,
  normalizeStockProfile,
  normalizeStockQuotes,
  normalizeSymbol,
  type ChartRange,
  type StockChart,
  type StockProfile,
  type StockQuotes,
  type StockSearchResult,
} from './stocksCore';

/** Local-only cache (not a synced key): public prices, so the page shows the last values offline. */
const QUOTES_CACHE_KEY = 'ahmetWeb:stockQuotes';
const CHECK_INTERVAL_MS = 30 * 1000;
const SYMBOLS_PER_REQUEST = 40;

const readCachedQuotes = (): StockQuotes | null => {
  try {
    const raw = localStorage.getItem(QUOTES_CACHE_KEY);
    return raw ? normalizeStockQuotes(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

const writeCachedQuotes = (quotes: StockQuotes) => {
  try {
    localStorage.setItem(QUOTES_CACHE_KEY, JSON.stringify(quotes));
  } catch {
    // Storage full or blocked: the in-memory value is still used.
  }
};

const getJson = async (path: string): Promise<unknown> => {
  if (!STOCKS_API_URL) throw new Error('Borsa servisi ayarlı değil (VITE_WORKER_BASE_URL).');
  const response = await fetchWithWorkerAuth(`${STOCKS_API_URL}${path}`);
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string' ? (body as { message: string }).message : '';
    if (response.status === 404) throw new Error('Borsa servisi henüz yayında değil (worker güncellenmeli).');
    if (response.status === 429) throw new Error('Çok sık istek gönderildi; biraz sonra tekrar dene.');
    throw new Error(message || `Borsa verisi alınamadı (HTTP ${response.status}).`);
  }
  return body;
};

export async function fetchStockQuotes(symbols: string[]): Promise<StockQuotes> {
  const chunks: string[][] = [];
  for (let index = 0; index < symbols.length; index += SYMBOLS_PER_REQUEST) chunks.push(symbols.slice(index, index + SYMBOLS_PER_REQUEST));
  const parts = await Promise.all(chunks.map(async (chunk) => normalizeStockQuotes(await getJson(`/quotes?symbols=${chunk.map(encodeURIComponent).join(',')}`))));
  let merged: StockQuotes | null = null;
  parts.forEach((part) => {
    if (part) merged = merged ? mergeStockQuotes(merged, part) : part;
  });
  if (!merged) throw new Error('Fiyat verisi okunamadı.');
  return merged;
}

export async function fetchStockChart(symbol: string, range: ChartRange): Promise<StockChart> {
  const chart = normalizeStockChart(await getJson(`/chart?symbol=${encodeURIComponent(symbol)}&range=${range}`));
  if (!chart) throw new Error('Grafik verisi okunamadı.');
  return chart;
}

export async function fetchStockProfile(symbol: string): Promise<StockProfile | null> {
  return normalizeStockProfile(await getJson(`/profile?symbol=${encodeURIComponent(symbol)}`));
}

export async function searchStocks(query: string): Promise<StockSearchResult[]> {
  const body = await getJson(`/search?q=${encodeURIComponent(query)}`);
  const list = body && typeof body === 'object' && Array.isArray((body as { results?: unknown }).results) ? (body as { results: unknown[] }).results : [];
  return list
    .map((item) => {
      const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const symbol = normalizeSymbol(record.symbol);
      if (!symbol) return null;
      return {
        symbol,
        name: typeof record.name === 'string' && record.name ? record.name.slice(0, 80) : symbol,
        exchange: typeof record.exchange === 'string' ? record.exchange : null,
        type: typeof record.type === 'string' ? record.type : null,
      };
    })
    .filter((item): item is StockSearchResult => item !== null);
}

/**
 * Quotes for `symbols`: cached copy immediately, refreshed when older than a minute (checked every
 * 30 s while the tab is visible and when it becomes visible again) or when a new symbol appears.
 */
export function useStockQuotes(symbols: string[]) {
  const [quotes, setQuotes] = useState<StockQuotes | null>(readCachedQuotes);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  const symbolsRef = useRef(symbols);
  symbolsRef.current = symbols;
  const loadingRef = useRef(false);
  const mountedRef = useRef(true);
  const symbolsKey = symbols.join(',');

  const refresh = useCallback(async () => {
    const list = symbolsRef.current;
    if (loadingRef.current || !list.length) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const next = await fetchStockQuotes(list);
      if (!mountedRef.current) return;
      setQuotes((previous) => {
        const merged = mergeStockQuotes(previous, next);
        writeCachedQuotes(merged);
        return merged;
      });
      setError(next.missing.length ? `${next.missing.length} sembolün fiyatı şu an alınamadı.` : '');
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(caught instanceof Error ? caught.message : 'Fiyatlar alınamadı.');
    } finally {
      loadingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
    // Symbols added while this request ran (a detail or Keşfet opened) are fetched right away; the
    // answer quotes them or lists them as missing, so this does not repeat.
    if (mountedRef.current && symbolsRef.current.some((symbol) => !list.includes(symbol))) void refreshRef.current();
  }, []);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    mountedRef.current = true;
    const refreshIfNeeded = () => {
      if (document.visibilityState !== 'visible' || loadingRef.current) return;
      const current = quotesRef.current;
      const fetched = current ? Date.parse(current.fetchedAt) : NaN;
      const stale = !Number.isFinite(fetched) || Date.now() - fetched >= QUOTES_MAX_AGE_MS;
      // A symbol the server just reported as missing waits for the next regular refresh.
      const unknown = symbolsRef.current.some((symbol) => !current?.quotes[symbol] && !current?.missing.includes(symbol));
      if (stale || unknown) void refresh();
    };
    refreshIfNeeded();
    const timer = window.setInterval(refreshIfNeeded, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfNeeded);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfNeeded);
    };
  }, [refresh, symbolsKey]);

  return { quotes, loading, error, refresh };
}
