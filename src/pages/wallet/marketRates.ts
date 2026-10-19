import { useCallback, useEffect, useRef, useState } from 'react';
import { MARKET_RATES_API_URL, fetchWithWorkerAuth } from '../../app/shared';
import { isMarketRatesStale, normalizeMarketRates, type MarketRates } from './walletCore';

/** Local-only cache (not a synced key): public prices, so the page shows the last values offline. */
const MARKET_CACHE_KEY = 'ahmetWeb:marketRates';
const STALE_CHECK_INTERVAL_MS = 60 * 1000;

export function readCachedMarketRates(): MarketRates | null {
  try {
    const raw = localStorage.getItem(MARKET_CACHE_KEY);
    return raw ? normalizeMarketRates(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCachedMarketRates(rates: MarketRates) {
  try {
    localStorage.setItem(MARKET_CACHE_KEY, JSON.stringify(rates));
  } catch {
    // Storage full or blocked: the in-memory value is still used.
  }
}

async function fetchMarketRates(force: boolean): Promise<MarketRates> {
  if (!MARKET_RATES_API_URL) throw new Error('Kur servisi ayarlı değil (VITE_WORKER_BASE_URL).');
  const response = await fetchWithWorkerAuth(`${MARKET_RATES_API_URL}${force ? '?force=1' : ''}`);
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string' ? (body as { message: string }).message : '';
    if (response.status === 404) throw new Error('Kur servisi henüz yayında değil (worker güncellenmeli).');
    throw new Error(message || `Kurlar alınamadı (HTTP ${response.status}).`);
  }
  const rates = normalizeMarketRates(body);
  if (!rates) throw new Error('Kur verisi okunamadı.');
  return rates;
}

/**
 * Gold/currency prices: cached copy immediately, refreshed when older than 5 minutes (on open,
 * every minute while the tab is visible, and when the tab becomes visible again).
 */
export function useMarketRates() {
  const [rates, setRates] = useState<MarketRates | null>(readCachedMarketRates);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const ratesRef = useRef(rates);
  ratesRef.current = rates;
  const loadingRef = useRef(false);
  const mountedRef = useRef(true);

  const refresh = useCallback(async (force = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const next = await fetchMarketRates(force);
      writeCachedMarketRates(next);
      if (!mountedRef.current) return;
      setRates(next);
      setError(next.stale ? 'Kaynak şu an yanıt vermiyor; son alınan fiyatlar gösteriliyor.' : '');
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(caught instanceof Error ? caught.message : 'Kurlar alınamadı.');
    } finally {
      loadingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible' || loadingRef.current) return;
      if (isMarketRatesStale(ratesRef.current, Date.now())) void refresh();
    };
    refreshIfStale();
    const timer = window.setInterval(refreshIfStale, STALE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfStale);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfStale);
    };
  }, [refresh]);

  return { rates, loading, error, refresh };
}
