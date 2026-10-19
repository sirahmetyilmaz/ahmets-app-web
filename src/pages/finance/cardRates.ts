import { useCallback, useEffect, useRef, useState } from 'react';
import { CARD_RATES_API_URL, fetchWithWorkerAuth } from '../../app/shared';
import {
  createDefaultRateInfo,
  isRateInfoStale,
  normalizeCachedRateInfo,
  normalizeRatePayload,
  parseTcmbRatesHtml,
  toIsoDate,
  type CardRateInfo,
} from './financeMath';

/** Local-only cache (not a synced key): public rate data, refreshed when older than ~1 month. */
const RATE_CACHE_KEY = 'ahmetWeb:cardRateInfo';
const TCMB_URL = 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Bankacilik+Verileri/Kredi_Karti_Islemlerinde_Uygulanacak_Azami_Faiz_Oranlari';

export function readCachedRateInfo(): CardRateInfo | null {
  try {
    const raw = localStorage.getItem(RATE_CACHE_KEY);
    return raw ? normalizeCachedRateInfo(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCachedRateInfo(info: CardRateInfo) {
  try {
    localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(info));
  } catch {
    // Storage full or blocked: the in-memory value is still used.
  }
}

/**
 * Built-in default rates (TCMB table could not be read) are only a stand-in: retry after at most an
 * hour instead of keeping them for the month-long TCMB cache period.
 */
const DEFAULT_RATES_RETRY_MS = 60 * 60 * 1000;

const needsRefresh = (info: CardRateInfo, nowMs: number) => {
  if (isRateInfoStale(info, nowMs)) return true;
  if (info.rateSource === 'tcmb') return false;
  const fetched = info.fetchedAt ? Date.parse(info.fetchedAt) : Number.NaN;
  return !Number.isFinite(fetched) || nowMs - fetched >= DEFAULT_RATES_RETRY_MS;
};

export type RateFetchOutcome = { info: CardRateInfo; ok: boolean; message: string };

/**
 * Worker first (auth required). If the worker is unreachable, try TCMB directly (usually blocked by CORS
 * in browsers) and finally keep the last cached / built-in values. Never claims "TCMB" for defaults.
 */
export async function fetchCardRateInfo(previous: CardRateInfo | null): Promise<RateFetchOutcome> {
  const fetchedAt = new Date().toISOString();
  if (CARD_RATES_API_URL) {
    try {
      const response = await fetchWithWorkerAuth(CARD_RATES_API_URL);
      if (response.ok) {
        const info = normalizeRatePayload(await response.json(), fetchedAt);
        if (info) {
          // Worker reachable but TCMB failed: keep an earlier real TCMB snapshot instead of defaults.
          if (info.rateSource === 'default' && previous?.rateSource === 'tcmb') {
            const merged: CardRateInfo = { ...previous, minPaymentRule: info.minPaymentRule, ruleSource: info.ruleSource };
            writeCachedRateInfo(merged);
            return { info: merged, ok: false, message: 'TCMB tablosu şu an okunamadı; son alınan TCMB oranları kullanılıyor. Asgari ödeme kuralı güncellendi.' };
          }
          writeCachedRateInfo(info);
          return {
            info,
            ok: info.rateSource === 'tcmb',
            message: info.rateSource === 'tcmb' ? 'Güncel TCMB oranları ve asgari ödeme kuralı alındı.' : 'TCMB tablosu okunamadı; varsayılan oranlar kullanılıyor. Asgari ödeme kuralı güncellendi.',
          };
        }
      }
    } catch {
      // Fall through to the direct TCMB attempt.
    }
  }
  try {
    const response = await fetch(TCMB_URL);
    if (response.ok) {
      const parsed = parseTcmbRatesHtml(await response.text(), toIsoDate(new Date()));
      if (parsed) {
        const base = previous || createDefaultRateInfo();
        const info: CardRateInfo = { ...parsed, minPaymentRule: base.minPaymentRule, ruleSource: base.ruleSource, fetchedAt };
        writeCachedRateInfo(info);
        return { info, ok: true, message: 'TCMB oranları doğrudan alındı (asgari ödeme kuralı son bilinen değer).' };
      }
    }
  } catch {
    // CORS / offline.
  }
  const fallback = previous || createDefaultRateInfo();
  return { info: fallback, ok: false, message: previous ? 'Oranlar güncellenemedi; son kaydedilen değerler kullanılıyor.' : 'Oranlar alınamadı; varsayılan oranlar kullanılıyor.' };
}

/** Rates + BDDK rule for the finance pages: cached value immediately, auto-refresh when stale. */
export function useCardRateInfo() {
  const [info, setInfo] = useState<CardRateInfo>(() => readCachedRateInfo() || createDefaultRateInfo());
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const infoRef = useRef(info);
  infoRef.current = info;
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setMessage('Güncel oranlar ve kurallar alınıyor...');
    const cached = readCachedRateInfo();
    const outcome = await fetchCardRateInfo(cached || (infoRef.current.fetchedAt ? infoRef.current : null));
    if (!mountedRef.current) return outcome;
    setInfo(outcome.info);
    setMessage(outcome.message);
    setLoading(false);
    return outcome;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (needsRefresh(infoRef.current, Date.now())) void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  return { info, loading, message, refresh };
}
