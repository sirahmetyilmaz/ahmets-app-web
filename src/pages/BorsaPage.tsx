import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson, ToolIcon } from '../app/shared';
import { formatTry, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { AmountInput } from '../components/AmountInput';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import { fetchStockChart, fetchStockProfile, searchStocks, useStockQuotes } from './stocks/stockApi';
import {
  BIST_CATALOG,
  CHART_RANGES,
  MARKET_INDICES,
  STOCKS_KEY,
  STOCK_TERMS,
  US_CATALOG,
  chartChange,
  currencyOf,
  displaySymbol,
  findCatalogStock,
  formatChartTime,
  formatDateFromMs,
  formatMarketCap,
  formatPrice,
  formatQuoteValue,
  formatShares,
  formatSignedPrice,
  formatVolume,
  marketOf,
  marketStateLabel,
  mergeSearchResults,
  normalizeStocks,
  rangePosition,
  recordStocksSnapshot,
  rememberNames,
  searchCatalog,
  sharesHeld,
  stockName,
  stockSourceName,
  summarizePortfolio,
  summarizePosition,
  symbolsToQuote,
  toTry,
  toggleWatch,
  trailingDividends,
  usdTryOf,
  type CatalogStock,
  type ChartRange,
  type PositionSummary,
  type StockChart,
  type StockMarket,
  type StockProfile,
  type StockQuote,
  type StockQuotes,
  type StockSearchResult,
  type StocksState,
} from './stocks/stocksCore';
import {
  HISTORY_RANGES,
  applyWalletLedger,
  createLotId,
  createSaleId,
  formatChangePercent,
  formatIsoDateShort,
  formatTrNumber,
  historyChartGeometry,
  historyInRange,
  historyStats,
  nearestPointIndex,
  todayIso,
  wouldOversell,
  type HistoryRange,
  type WalletHistoryPoint,
  type WalletLot,
  type WalletSale,
  type WalletState,
} from './wallet/walletCore';

const loadStocks = () => normalizeStocks(loadJson<unknown>(STOCKS_KEY, {}));

/** Something is stored but it is not a readable object: never overwrite it automatically. */
const isStocksUnreadable = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STOCKS_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
};

/** walletCore's sell check works on { lots, sales }; the stocks state has the same shapes. */
const asLedger = (state: StocksState) => state as unknown as WalletState;

const signedTry = (value: number) => `${value > 0.004 ? '+' : value < -0.004 ? '−' : ''}${formatTry(Math.abs(value))}`;
const toneOf = (value: number | null | undefined): 'good' | 'bad' | undefined =>
  value === null || value === undefined || Math.abs(value) < 1e-9 ? undefined : value > 0 ? 'good' : 'bad';
const toneClass = (value: number | null | undefined) => (toneOf(value) ? ` ${toneOf(value)}` : '');

const OVERSELL_MESSAGE = 'Bu değişiklikle satılan adet elindekini aşar. Önce ilgili satışı sil.';
const MARKET_LABELS: Record<StockMarket, string> = { TR: 'Borsa İstanbul', US: 'ABD' };

type Tab = 'portfoy' | 'takip' | 'kesfet' | 'terimler';
const TABS: { key: Tab; label: string }[] = [
  { key: 'portfoy', label: 'Portföyüm' },
  { key: 'takip', label: 'Takip listem' },
  { key: 'kesfet', label: 'Keşfet' },
  { key: 'terimler', label: 'Terimler' },
];

const DISCOVER_SYMBOLS = [...BIST_CATALOG, ...US_CATALOG].map((item) => item.symbol);

const isIndexSymbol = (symbol: string) => MARKET_INDICES.some((item) => item.symbol === symbol);

export function BorsaPage() {
  const { showToast } = useToast();
  const [unreadable] = useState(isStocksUnreadable);
  const [stocks, setStocks] = useState<StocksState>(loadStocks);
  const [tab, setTab] = useState<Tab>(() => (stocks.lots.length ? 'portfoy' : 'takip'));
  const [detail, setDetail] = useState<string | null>(null);
  const [lotDialog, setLotDialog] = useState<{ lot: WalletLot | null; symbol?: string } | null>(null);
  const [saleFor, setSaleFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PositionSummary | null>(null);
  const mountedRef = useRef(true);
  const stocksRef = useRef(stocks);
  stocksRef.current = stocks;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(STOCKS_KEY, stocks, unreadable);

  useStorageRestoreListener([STOCKS_KEY], () => {
    const next = loadStocks();
    markSaved(next);
    setStocks(next);
  });

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyUpdate = (producer: (current: StocksState) => StocksState) => {
    if (mountedRef.current) {
      setStocks(producer);
      return;
    }
    if (isStocksUnreadable()) {
      showToast({ message: 'Kayıtlı borsa verisi okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(STOCKS_KEY, producer(loadStocks()));
    notifyStorageRestored(STOCKS_KEY);
  };

  const quoteSymbols = useMemo(() => {
    const list = symbolsToQuote(stocks);
    const extra = [...(tab === 'kesfet' ? DISCOVER_SYMBOLS : []), ...(detail ? [detail] : []), ...(saleFor ? [saleFor] : []), ...(lotDialog?.symbol ? [lotDialog.symbol] : [])];
    extra.forEach((symbol) => {
      if (!list.includes(symbol)) list.push(symbol);
    });
    return list;
  }, [stocks, tab, detail, saleFor, lotDialog]);
  const market = useStockQuotes(quoteSymbols);
  const quotes = market.quotes;
  const summary = useMemo(() => summarizePortfolio(stocks, quotes), [stocks, quotes]);

  // The one automatic write: today's portfolio value for the chart, once a day, from fresh prices.
  useEffect(() => {
    if (unreadable || !quotes) return;
    setStocks((current) => recordStocksSnapshot(current, quotes, new Date()));
  }, [quotes, unreadable, stocks]);

  const nameOf = (symbol: string) => {
    const name = stockName(stocks, symbol);
    return name === displaySymbol(symbol) && quotes?.quotes[symbol]?.name ? quotes.quotes[symbol].name : name;
  };

  const toggleWatchlist = (symbol: string, name?: string) => {
    const watching = stocksRef.current.watchlist.includes(symbol);
    setStocks((current) => {
      const next = toggleWatch(current, symbol);
      return name && !watching ? rememberNames(next, [{ symbol, name }]) : next;
    });
    showToast({ message: watching ? `${displaySymbol(symbol)} takip listesinden çıkarıldı.` : `${displaySymbol(symbol)} takip listesine eklendi.`, tone: 'success' });
  };

  const saveLot = (lot: WalletLot, isNew: boolean, name?: string) => {
    const current = stocksRef.current;
    const upsert = (state: StocksState): StocksState => ({
      ...state,
      lots: state.lots.some((item) => item.id === lot.id) ? state.lots.map((item) => (item.id === lot.id ? lot : item)) : [...state.lots, lot],
    });
    if (wouldOversell(asLedger(current), asLedger(upsert(current)))) {
      showToast({ message: OVERSELL_MESSAGE, tone: 'error' });
      return;
    }
    setStocks((state) => {
      const next = upsert(state);
      return name ? rememberNames(next, [{ symbol: lot.asset, name }]) : next;
    });
    setLotDialog(null);
    setTab('portfoy');
    showToast({ message: isNew ? `${formatShares(lot.amount)} ${displaySymbol(lot.asset)} eklendi.` : 'Alım güncellendi.', tone: 'success' });
  };

  const saveSale = (sale: WalletSale) => {
    const current = stocksRef.current;
    if (wouldOversell(asLedger(current), asLedger({ ...current, sales: [...current.sales, sale] }))) {
      showToast({ message: 'Elindekinden fazlasını satamazsın.', tone: 'error' });
      return;
    }
    setStocks((state) => (wouldOversell(asLedger(state), asLedger({ ...state, sales: [...state.sales, sale] })) ? state : { ...state, sales: [...state.sales, sale] }));
    setSaleFor(null);
    showToast({ message: `${formatShares(sale.amount)} ${displaySymbol(sale.asset)} satışı kaydedildi.`, tone: 'success' });
  };

  const deleteEntries = (lotIds: Set<string>, saleIds: Set<string>, message: string) => {
    const current = stocksRef.current;
    const without = (state: StocksState): StocksState => ({
      ...state,
      lots: state.lots.filter((lot) => !lotIds.has(lot.id)),
      sales: state.sales.filter((sale) => !saleIds.has(sale.id)),
    });
    if (wouldOversell(asLedger(current), asLedger(without(current)))) {
      showToast({ message: OVERSELL_MESSAGE, tone: 'error' });
      return;
    }
    const removedLots = current.lots.map((item, index) => ({ item, index })).filter(({ item }) => lotIds.has(item.id));
    const removedSales = current.sales.map((item, index) => ({ item, index })).filter(({ item }) => saleIds.has(item.id));
    if (!removedLots.length && !removedSales.length) return;
    const restore = (state: StocksState): StocksState => {
      const lotIdsNow = new Set(state.lots.map((lot) => lot.id));
      const saleIdsNow = new Set(state.sales.map((sale) => sale.id));
      const lots = [...state.lots];
      removedLots.forEach(({ item, index }) => {
        if (!lotIdsNow.has(item.id)) lots.splice(Math.min(index, lots.length), 0, item);
      });
      const sales = [...state.sales];
      removedSales.forEach(({ item, index }) => {
        if (!saleIdsNow.has(item.id)) sales.splice(Math.min(index, sales.length), 0, item);
      });
      return { ...state, lots, sales };
    };
    setStocks(without);
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current && wouldOversell(asLedger(stocksRef.current), asLedger(restore(stocksRef.current)))) {
            showToast({ message: 'Geri alınamadı: alımlar değiştiği için satılan adet elindekini aşar.', tone: 'error' });
            return;
          }
          applyUpdate((state) => {
            const restored = restore(state);
            return wouldOversell(asLedger(state), asLedger(restored)) ? state : restored;
          });
        },
      },
    });
  };

  const deletePosition = (position: PositionSummary) => {
    const lotIds = new Set(stocks.lots.filter((lot) => lot.asset === position.symbol).map((lot) => lot.id));
    const saleIds = new Set(stocks.sales.filter((sale) => sale.asset === position.symbol).map((sale) => sale.id));
    deleteEntries(lotIds, saleIds, `${displaySymbol(position.symbol)} portföyden silindi.`);
  };

  const salePosition = saleFor ? summarizePosition(stocks, saleFor, quotes?.quotes[saleFor] || null, usdTryOf(quotes)) : null;

  return (
    <section className="finance-page wallet-page borsa-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı borsa verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <MarketStrip quotes={quotes} onOpen={setDetail} />

      <QuoteStatus quotes={quotes} loading={market.loading} error={market.error} onRefresh={() => void market.refresh()} />

      <SearchCard
        stocks={stocks}
        quotes={quotes}
        disabled={unreadable}
        onOpen={setDetail}
        onToggleWatch={toggleWatchlist}
      />

      <div className="home-pill-row borsa-tabs" role="tablist" aria-label="Borsa bölümleri">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`home-pill${tab === item.key ? ' active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
            {item.key === 'portfoy' && summary.held.length ? ` (${summary.held.length})` : ''}
            {item.key === 'takip' && stocks.watchlist.length ? ` (${stocks.watchlist.length})` : ''}
          </button>
        ))}
      </div>

      {tab === 'portfoy' ? (
        <PortfolioView
          stocks={stocks}
          summary={summary}
          disabled={unreadable}
          nameOf={nameOf}
          onAdd={(symbol) => setLotDialog({ lot: null, symbol })}
          onSell={setSaleFor}
          onOpen={setDetail}
          onEditLot={(lot) => setLotDialog({ lot })}
          onDeleteLot={(lot) => deleteEntries(new Set([lot.id]), new Set(), `${formatShares(lot.amount)} ${displaySymbol(lot.asset)} alımı silindi.`)}
          onDeleteSale={(sale) => deleteEntries(new Set(), new Set([sale.id]), `${formatShares(sale.amount)} ${displaySymbol(sale.asset)} satışı silindi.`)}
          onDeletePosition={(position) => {
            const count = stocks.lots.filter((lot) => lot.asset === position.symbol).length + stocks.sales.filter((sale) => sale.asset === position.symbol).length;
            if (count > 1) setConfirmDelete(position);
            else deletePosition(position);
          }}
        />
      ) : null}
      {tab === 'takip' ? (
        <WatchlistView stocks={stocks} quotes={quotes} nameOf={nameOf} disabled={unreadable} onOpen={setDetail} onRemove={(symbol) => toggleWatchlist(symbol)} />
      ) : null}
      {tab === 'kesfet' ? <DiscoverView stocks={stocks} quotes={quotes} disabled={unreadable} onOpen={setDetail} onToggleWatch={toggleWatchlist} /> : null}
      {tab === 'terimler' ? <TermsView /> : null}

      <p className="finance-disclaimer">
        Fiyatlar Yahoo Finance’ten (yedek: CNBC, İş Yatırım, Nasdaq) alınır ve 15 dakikaya kadar gecikmeli olabilir. ABD hisselerinin TL karşılığı güncel dolar kuruyla hesaplanır; kâr/zarar dolar cinsinden alış fiyatına göredir (kur farkı ayrıca hesaplanmaz). Yatırım tavsiyesi değildir.
      </p>

      {detail ? (
        <StockDetail
          symbol={detail}
          stocks={stocks}
          quotes={quotes}
          disabled={unreadable}
          name={nameOf(detail)}
          onClose={() => setDetail(null)}
          onToggleWatch={() => toggleWatchlist(detail, quotes?.quotes[detail]?.name)}
          onAdd={() => {
            setLotDialog({ lot: null, symbol: detail });
            setDetail(null);
          }}
          onSell={() => {
            setSaleFor(detail);
            setDetail(null);
          }}
        />
      ) : null}

      <Modal
        open={confirmDelete !== null}
        title="Hisse portföyden silinsin mi?"
        onClose={() => setConfirmDelete(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmDelete(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmDelete) deletePosition(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>
          {confirmDelete ? `${nameOf(confirmDelete.symbol)} için tüm alım ve satış kayıtları silinecek` : ''}
          {confirmDelete && confirmDelete.shares > 0 ? ` (elde ${formatShares(confirmDelete.shares)})` : ''}. Hemen ardından “Geri al” ile geri alabilirsin.
        </p>
      </Modal>

      {salePosition ? (
        <SaleDialog position={salePosition} name={nameOf(salePosition.symbol)} onClose={() => setSaleFor(null)} onSave={saveSale} />
      ) : null}

      {lotDialog ? (
        <LotDialog
          initial={lotDialog.lot}
          initialSymbol={lotDialog.symbol}
          stocks={stocks}
          quotes={quotes}
          onClose={() => setLotDialog(null)}
          onSave={(lot, name) => saveLot(lot, !lotDialog.lot, name)}
        />
      ) : null}
    </section>
  );
}

/* ---------------- Small pieces ---------------- */

function Sparkline({ values, base, className }: { values: number[]; base?: number | null; className?: string }) {
  if (values.length < 2) return <span className={`borsa-spark empty ${className || ''}`.trim()} aria-hidden="true" />;
  const width = 80;
  const height = 28;
  const all = base ? [...values, base] : values;
  let low = Math.min(...all);
  let high = Math.max(...all);
  if (high - low < 1e-9) {
    low -= 1;
    high += 1;
  }
  const y = (value: number) => 2 + (height - 4) - ((value - low) / (high - low)) * (height - 4);
  const path = values.map((value, index) => `${index ? 'L' : 'M'}${((index / (values.length - 1)) * width).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= (base ?? values[0]);
  return (
    <svg className={`borsa-spark ${up ? 'good' : 'bad'} ${className || ''}`.trim()} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {base ? <line x1="0" x2={width} y1={y(base)} y2={y(base)} className="borsa-spark-base" vectorEffect="non-scaling-stroke" /> : null}
      <path d={path} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function ChangeBadge({ quote }: { quote: StockQuote | null | undefined }) {
  if (!quote || quote.changePercent === null) return <span className="wallet-change">—</span>;
  return <span className={`wallet-change${toneClass(quote.changePercent)}`}>{formatChangePercent(quote.changePercent)}</span>;
}

function SymbolBadge({ symbol }: { symbol: string }) {
  const market = marketOf(symbol);
  return <span className={`borsa-badge ${market === 'TR' ? 'tr' : 'us'}`} aria-hidden="true">{displaySymbol(symbol).slice(0, 5)}</span>;
}

function MarketStrip({ quotes, onOpen }: { quotes: StockQuotes | null; onOpen: (symbol: string) => void }) {
  return (
    <div className="borsa-indices" aria-label="Piyasa özeti">
      {MARKET_INDICES.map((index) => {
        const quote = quotes?.quotes[index.symbol];
        const state = marketStateLabel(quote || null);
        return (
          <button key={index.symbol} type="button" className="borsa-index" onClick={() => onOpen(index.symbol)} title={index.description}>
            <span className="borsa-index-head">
              <strong>{index.short}</strong>
              {state ? <small className={`borsa-state ${quote?.marketState || ''}`}>{state}</small> : null}
            </span>
            <span className="borsa-index-value">{quote ? formatQuoteValue(quote) : '—'}</span>
            <span className="borsa-index-foot">
              <ChangeBadge quote={quote} />
              <Sparkline values={quote?.spark || []} base={quote?.previousClose} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function QuoteStatus({ quotes, loading, error, onRefresh }: { quotes: StockQuotes | null; loading: boolean; error: string; onRefresh: () => void }) {
  const fetched = quotes ? Date.parse(quotes.fetchedAt) : NaN;
  const sources = quotes ? Array.from(new Set(Object.values(quotes.quotes).map((quote) => quote.source))) : [];
  const time = Number.isFinite(fetched) && fetched > 0 ? new Date(fetched).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className="finance-rate-actions borsa-status">
      <button type="button" className="secondary-btn home-btn slim" onClick={onRefresh} disabled={loading} aria-busy={loading}>
        <ToolIcon name="refresh" className="tool-icon" /> {loading ? 'Alınıyor...' : 'Yenile'}
      </button>
      {sources.length ? (
        <span className={`finance-chip ${sources.length === 1 && sources[0] === 'yahoo' ? 'ok' : 'warn'}`}>
          Kaynak: {sources.map(stockSourceName).join(', ')}
        </span>
      ) : null}
      <span className="finance-muted" aria-live="polite">
        {error || (time ? `Son güncelleme ${time} · dakikada bir yenilenir` : loading ? 'Fiyatlar alınıyor...' : 'Henüz fiyat alınmadı.')}
      </span>
    </div>
  );
}

/* ---------------- Search ---------------- */

function useStockSearch(query: string) {
  const [remote, setRemote] = useState<{ query: string; results: StockSearchResult[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const trimmed = query.trim();
  const local = useMemo(() => searchCatalog(trimmed), [trimmed]);

  useEffect(() => {
    if (trimmed.length < 2) {
      setSearching(false);
      setError('');
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchStocks(trimmed)
        .then((results) => {
          if (cancelled) return;
          setRemote({ query: trimmed, results });
          setError('');
        })
        .catch((caught) => {
          if (!cancelled) setError(caught instanceof Error ? caught.message : 'Arama yapılamadı.');
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const results = mergeSearchResults(local, remote && remote.query === trimmed ? remote.results : []);
  return { results, searching, error };
}

function SearchCard({ stocks, quotes, disabled, onOpen, onToggleWatch }: {
  stocks: StocksState;
  quotes: StockQuotes | null;
  disabled: boolean;
  onOpen: (symbol: string) => void;
  onToggleWatch: (symbol: string, name?: string) => void;
}) {
  const [query, setQuery] = useState('');
  const search = useStockSearch(query);
  const trimmed = query.trim();
  return (
    <FinanceCard title="Hisse ara" icon="search">
      <input
        className="text-input home-input"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Şirket adı ya da kod: türk hava, THYAO, apple, NVDA..."
        aria-label="Hisse ara"
        maxLength={60}
      />
      {trimmed ? (
        search.results.length ? (
          <ul className="borsa-list">
            {search.results.map((result) => {
              const watching = stocks.watchlist.includes(result.symbol);
              const quote = quotes?.quotes[result.symbol];
              const catalog = findCatalogStock(result.symbol);
              return (
                <li key={result.symbol} className="borsa-row">
                  <button type="button" className="borsa-row-main" onClick={() => onOpen(result.symbol)}>
                    <SymbolBadge symbol={result.symbol} />
                    <span className="borsa-row-info">
                      <strong>{catalog?.name || result.name}</strong>
                      <small>{displaySymbol(result.symbol)} · {marketOf(result.symbol) === 'TR' ? 'Borsa İstanbul' : result.exchange || 'ABD'}{result.type === 'ETF' ? ' · ETF' : result.type === 'INDEX' ? ' · endeks' : ''}</small>
                    </span>
                    {quote ? (
                      <span className="borsa-row-price">
                        <strong>{formatQuoteValue(quote)}</strong>
                        <ChangeBadge quote={quote} />
                      </span>
                    ) : null}
                  </button>
                  {!isIndexSymbol(result.symbol) ? (
                    <button type="button" className={`home-text-btn${watching ? '' : ' borsa-watch-btn'}`} onClick={() => onToggleWatch(result.symbol, result.name)} disabled={disabled}>
                      {watching ? 'Takipte ✓' : '+ Takip et'}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="finance-muted">{search.searching ? 'Aranıyor...' : search.error || 'Sonuç yok. Şirketin kodunu ya da İngilizce adını dene.'}</p>
        )
      ) : (
        <p className="finance-muted">Bir hisseye tıklayınca grafiğini, günlük ve yıllık aralığını, temettülerini ve senin pozisyonunu görürsün.</p>
      )}
      {trimmed && search.searching && search.results.length ? <p className="finance-muted">Daha fazla sonuç aranıyor...</p> : null}
    </FinanceCard>
  );
}

/* ---------------- Watchlist ---------------- */

function WatchlistView({ stocks, quotes, nameOf, disabled, onOpen, onRemove }: {
  stocks: StocksState;
  quotes: StockQuotes | null;
  nameOf: (symbol: string) => string;
  disabled: boolean;
  onOpen: (symbol: string) => void;
  onRemove: (symbol: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | StockMarket>('all');
  const [sort, setSort] = useState<'list' | 'up' | 'down'>('list');
  const rows = useMemo(() => {
    const list = stocks.watchlist.filter((symbol) => filter === 'all' || marketOf(symbol) === filter);
    if (sort === 'list') return list;
    const change = (symbol: string) => quotes?.quotes[symbol]?.changePercent ?? (sort === 'up' ? -Infinity : Infinity);
    return [...list].sort((a, b) => (sort === 'up' ? change(b) - change(a) : change(a) - change(b)));
  }, [stocks.watchlist, filter, sort, quotes]);
  return (
    <FinanceCard title="Takip listem" icon="stock">
      <div className="borsa-toolbar">
        <div className="home-pill-row" role="radiogroup" aria-label="Piyasa">
          {(['all', 'TR', 'US'] as const).map((key) => (
            <button key={key} type="button" role="radio" aria-checked={filter === key} className={`home-pill${filter === key ? ' active' : ''}`} onClick={() => setFilter(key)}>
              {key === 'all' ? 'Tümü' : key === 'TR' ? 'BIST' : 'ABD'}
            </button>
          ))}
        </div>
        <select className="text-input home-input borsa-sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sıralama">
          <option value="list">Eklenme sırası</option>
          <option value="up">En çok yükselen</option>
          <option value="down">En çok düşen</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <div className="home-empty-state">
          <strong>{stocks.watchlist.length ? 'Bu piyasada takip ettiğin hisse yok' : 'Takip listen boş'}</strong>
          <span>Yukarıdan arayarak ya da Keşfet sekmesinden hisse ekle; fiyatı ve günlük değişimi burada görünür.</span>
        </div>
      ) : (
        <ul className="borsa-list">
          {rows.map((symbol) => {
            const quote = quotes?.quotes[symbol];
            const held = sharesHeld(stocks, symbol);
            return (
              <li key={symbol} className="borsa-row">
                <button type="button" className="borsa-row-main" onClick={() => onOpen(symbol)}>
                  <SymbolBadge symbol={symbol} />
                  <span className="borsa-row-info">
                    <strong>{nameOf(symbol)}</strong>
                    <small>
                      {displaySymbol(symbol)} · {MARKET_LABELS[marketOf(symbol)]}
                      {held > 0 ? ` · elinde ${formatShares(held)}` : ''}
                    </small>
                  </span>
                  <Sparkline values={quote?.spark || []} base={quote?.previousClose} className="borsa-row-spark" />
                  <span className="borsa-row-price">
                    <strong>{quote ? formatQuoteValue(quote) : '—'}</strong>
                    <ChangeBadge quote={quote} />
                  </span>
                </button>
                <button type="button" className="home-text-btn danger-text" onClick={() => onRemove(symbol)} disabled={disabled} aria-label={`${displaySymbol(symbol)} takipten çıkar`}>
                  Çıkar
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </FinanceCard>
  );
}

/* ---------------- Discover ---------------- */

function DiscoverView({ stocks, quotes, disabled, onOpen, onToggleWatch }: {
  stocks: StocksState;
  quotes: StockQuotes | null;
  disabled: boolean;
  onOpen: (symbol: string) => void;
  onToggleWatch: (symbol: string, name?: string) => void;
}) {
  const [market, setMarket] = useState<StockMarket>('TR');
  const list: CatalogStock[] = market === 'TR' ? BIST_CATALOG : US_CATALOG;
  const groups = useMemo(() => {
    const map = new Map<string, CatalogStock[]>();
    list.forEach((item) => map.set(item.sector, [...(map.get(item.sector) || []), item]));
    return Array.from(map.entries());
  }, [list]);
  return (
    <FinanceCard title="Keşfet" icon="spark">
      <div className="home-pill-row" role="radiogroup" aria-label="Piyasa">
        <button type="button" role="radio" aria-checked={market === 'TR'} className={`home-pill${market === 'TR' ? ' active' : ''}`} onClick={() => setMarket('TR')}>BIST’in büyükleri</button>
        <button type="button" role="radio" aria-checked={market === 'US'} className={`home-pill${market === 'US' ? ' active' : ''}`} onClick={() => setMarket('US')}>ABD’nin büyükleri ve fonlar</button>
      </div>
      <p className="finance-muted">
        {market === 'TR'
          ? 'Borsa İstanbul’da en çok bilinen ve en çok işlem gören şirketlerden bir seçki. Fiyatlar TL.'
          : 'Dünyanın en büyük şirketleri ve tek alımla yüzlerce şirkete yatırım yapan fonlar (ETF). Fiyatlar dolar.'}
      </p>
      {groups.map(([sector, items]) => (
        <div key={sector} className="borsa-discover-group">
          <h4>{sector}</h4>
          <ul className="borsa-list">
            {items.map((item) => {
              const quote = quotes?.quotes[item.symbol];
              const watching = stocks.watchlist.includes(item.symbol);
              return (
                <li key={item.symbol} className="borsa-row">
                  <button type="button" className="borsa-row-main" onClick={() => onOpen(item.symbol)}>
                    <SymbolBadge symbol={item.symbol} />
                    <span className="borsa-row-info">
                      <strong>{item.name} <small>{displaySymbol(item.symbol)}</small></strong>
                      <small>{item.description}</small>
                    </span>
                    <span className="borsa-row-price">
                      <strong>{quote ? formatQuoteValue(quote) : '—'}</strong>
                      <ChangeBadge quote={quote} />
                    </span>
                  </button>
                  <button type="button" className={`home-text-btn${watching ? '' : ' borsa-watch-btn'}`} onClick={() => onToggleWatch(item.symbol)} disabled={disabled}>
                    {watching ? 'Takipte ✓' : '+ Takip'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </FinanceCard>
  );
}

function TermsView() {
  return (
    <FinanceCard title="Kısaca borsa terimleri" icon="books">
      <dl className="borsa-terms">
        {STOCK_TERMS.map((item) => (
          <div key={item.term}>
            <dt>{item.term}</dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
      <Note>
        Hisse fiyatları kısa vadede çok oynak olabilir. Tek bir şirkete değil birkaç şirkete ya da fonlara yaymak (çeşitlendirme) riski azaltır. Bu sayfa bilgi amaçlıdır; yatırım tavsiyesi değildir.
      </Note>
    </FinanceCard>
  );
}

/* ---------------- Portfolio ---------------- */

type PortfolioViewProps = {
  stocks: StocksState;
  summary: ReturnType<typeof summarizePortfolio>;
  disabled: boolean;
  nameOf: (symbol: string) => string;
  onAdd: (symbol?: string) => void;
  onSell: (symbol: string) => void;
  onOpen: (symbol: string) => void;
  onEditLot: (lot: WalletLot) => void;
  onDeleteLot: (lot: WalletLot) => void;
  onDeleteSale: (sale: WalletSale) => void;
  onDeletePosition: (position: PositionSummary) => void;
};

function PortfolioView({ stocks, summary, disabled, nameOf, onAdd, onSell, onOpen, onEditLot, onDeleteLot, onDeleteSale, onDeletePosition }: PortfolioViewProps) {
  const sold = summary.positions.filter((position) => position.shares <= 0);
  const trShare = summary.totalValueTry > 0 ? (summary.valueByMarket.TR / summary.totalValueTry) * 100 : 0;
  const usShare = summary.totalValueTry > 0 ? (summary.valueByMarket.US / summary.totalValueTry) * 100 : 0;
  return (
    <>
      {stocks.lots.length ? (
        <div className="finance-kpis wide">
          <Kpi
            label="Portföy değeri"
            value={formatTry(summary.totalValueTry)}
            tone="accent"
            sub={`${summary.held.length} hisse${summary.usdTry && summary.valueByMarket.US > 0 ? ` · dolar ${formatTrNumber(summary.usdTry, 4)} TL` : ''}${summary.unpricedCount ? ` · ${summary.unpricedCount} hissenin fiyatı yok` : ''}`}
          />
          <Kpi
            label="Bugünkü değişim"
            value={summary.dayChangeTry !== null ? signedTry(summary.dayChangeTry) : '--'}
            tone={toneOf(summary.dayChangeTry)}
            sub={summary.dayChangePercent !== null ? `${formatChangePercent(summary.dayChangePercent)} · önceki kapanışa göre` : 'Önceki kapanışa göre'}
          />
          <Kpi
            label="Kâr / zarar"
            value={summary.profitTry !== null ? signedTry(summary.profitTry) : '--'}
            tone={toneOf(summary.profitTry)}
            sub={summary.profitTry !== null && summary.profitPercent !== null ? `${formatChangePercent(summary.profitPercent)} · maliyet ${formatTry(summary.totalCostTry)}` : 'Alış fiyatını girdiğin alımlar için hesaplanır'}
          />
          {summary.realizedTry !== null ? (
            <Kpi label="Gerçekleşen kâr / zarar" value={signedTry(summary.realizedTry)} tone={toneOf(summary.realizedTry)} sub={`${stocks.sales.length} satış · ortalama maliyete göre`} />
          ) : null}
          <Kpi
            label="Dağılım"
            value={summary.totalValueTry > 0 ? `%${formatTrNumber(trShare, 0)} BIST` : '--'}
            sub={summary.totalValueTry > 0 ? `%${formatTrNumber(usShare, 0)} ABD` : 'BIST / ABD payı'}
          />
        </div>
      ) : null}

      <FinanceCard
        title="Hisselerim"
        icon="wallet"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => onAdd()} disabled={disabled}>+ Alım ekle</button>}
      >
        {summary.totalValueTry > 0 && trShare > 0.05 && usShare > 0.05 ? (
          <div className="wallet-share-bar" aria-label="BIST / ABD dağılımı">
            <span className="tr" style={{ width: `${trShare}%` }} title={`BIST %${formatTrNumber(trShare, 1)}`} />
            <span className="us" style={{ width: `${usShare}%` }} title={`ABD %${formatTrNumber(usShare, 1)}`} />
          </div>
        ) : null}
        {stocks.lots.length === 0 ? (
          <div className="home-empty-state">
            <strong>Portföyün boş</strong>
            <span>Aldığın hisseleri adet ve alış fiyatıyla ekle; güncel değerini, günlük değişimini ve kâr/zararını gösteririm. BIST ve ABD hisseleri birlikte, TL karşılığıyla görünür.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => onAdd()} disabled={disabled}>İlk hisseni ekle</button></div>
          </div>
        ) : (
          <ul className="wallet-holdings">
            {[...summary.held, ...sold].map((position) => (
              <PositionRow
                key={position.symbol}
                position={position}
                name={nameOf(position.symbol)}
                lots={stocks.lots.filter((lot) => lot.asset === position.symbol)}
                sales={stocks.sales.filter((sale) => sale.asset === position.symbol)}
                totalValueTry={summary.totalValueTry}
                usdTry={summary.usdTry}
                disabled={disabled}
                onOpen={() => onOpen(position.symbol)}
                onAdd={() => onAdd(position.symbol)}
                onSell={() => onSell(position.symbol)}
                onEditLot={onEditLot}
                onDeleteLot={onDeleteLot}
                onDeleteSale={onDeleteSale}
                onDeleteAll={() => onDeletePosition(position)}
              />
            ))}
          </ul>
        )}
      </FinanceCard>

      {stocks.history.length || summary.held.length ? <HistoryCard history={stocks.history} /> : null}
    </>
  );
}

type PositionRowProps = {
  position: PositionSummary;
  name: string;
  lots: WalletLot[];
  sales: WalletSale[];
  totalValueTry: number;
  usdTry: number | null;
  disabled: boolean;
  onOpen: () => void;
  onAdd: () => void;
  onSell: () => void;
  onEditLot: (lot: WalletLot) => void;
  onDeleteLot: (lot: WalletLot) => void;
  onDeleteSale: (sale: WalletSale) => void;
  onDeleteAll: () => void;
};

function PositionRow({ position, name, lots, sales, totalValueTry, usdTry, disabled, onOpen, onAdd, onSell, onEditLot, onDeleteLot, onDeleteSale, onDeleteAll }: PositionRowProps) {
  const [open, setOpen] = useState(false);
  const { symbol, quote, currency } = position;
  const sortedLots = useMemo(() => [...lots].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt), [lots]);
  const saleResults = useMemo(() => [...applyWalletLedger(lots, sales).results].reverse(), [lots, sales]);
  const share = position.valueTry !== null && totalValueTry > 0 ? (position.valueTry / totalValueTry) * 100 : null;
  const inTry = (value: number | null) => (value !== null && currency === 'USD' && usdTry ? ` (${formatTry(value * usdTry)})` : '');
  return (
    <li className="wallet-holding">
      <div className="wallet-holding-main">
        <SymbolBadge symbol={symbol} />
        <button type="button" className="wallet-holding-info borsa-link" onClick={onOpen}>
          <strong>{name}</strong>
          <span className="finance-muted">
            {position.shares > 0 ? formatShares(position.shares) : 'Tamamı satıldı'}
            {position.avgCost !== null ? ` · ort. maliyet ${formatPrice(position.avgCost, currency)}` : ''}
            {' · '}{quote ? `fiyat ${formatPrice(quote.price, currency)}` : 'güncel fiyat yok'}
          </span>
        </button>
        <div className="wallet-holding-value">
          <strong>{position.valueTry !== null ? formatTry(position.valueTry) : position.value !== null ? formatPrice(position.value, currency) : '—'}</strong>
          {position.shares > 0 ? <ChangeBadge quote={quote} /> : null}
        </div>
      </div>
      {position.shares > 0 && (position.value !== null || share !== null) ? (
        <div className="wallet-pl">
          <span className="finance-muted">
            {currency === 'USD' && position.value !== null ? `${formatPrice(position.value, 'USD')} · ` : ''}
            {share !== null ? `portföyün %${formatTrNumber(share, 1)}’i` : ''}
            {position.dayChange !== null ? ` · bugün ${formatSignedPrice(position.dayChange, currency)}` : ''}
          </span>
        </div>
      ) : null}
      {position.profit !== null ? (
        <div className={`wallet-pl${toneClass(position.profit)}`}>
          Kâr/zarar: <strong>{formatSignedPrice(position.profit, currency)}</strong>
          {position.profitPercent !== null ? ` (${formatChangePercent(position.profitPercent)})` : ''}
          <span className="finance-muted">
            {inTry(position.profit)} · maliyet {formatPrice(position.cost, currency)}
            {position.costedShares < position.shares - 1e-6 ? ` · ${formatShares(position.costedShares)} için` : ''}
          </span>
        </div>
      ) : null}
      {position.realized !== null ? (
        <div className={`wallet-pl${toneClass(position.realized)}`}>
          Gerçekleşen: <strong>{formatSignedPrice(position.realized, currency)}</strong>
          <span className="finance-muted">{inTry(position.realized)} · {sales.length} satış</span>
        </div>
      ) : null}
      <div className="wallet-holding-actions">
        <button type="button" className="home-text-btn" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? 'İşlemleri gizle' : `İşlemler (${lots.length + sales.length})`}
        </button>
        <button type="button" className="home-text-btn" onClick={onOpen}>Detay</button>
        <button type="button" className="home-text-btn" onClick={onAdd} disabled={disabled}>+ Alım</button>
        <button type="button" className="home-text-btn" onClick={onSell} disabled={disabled || position.shares <= 0}>Sat</button>
        <button type="button" className="home-text-btn danger-text" onClick={onDeleteAll} disabled={disabled}>Sil</button>
      </div>
      {open ? (
        <div className="finance-table-wrap">
          <table className="finance-table compact finance-stack-table">
            <thead>
              <tr><th>Tarih</th><th>İşlem</th><th>Adet</th><th>Fiyat</th><th>Kâr/zarar</th><th><span className="sr-only">İşlem</span></th></tr>
            </thead>
            <tbody>
              {saleResults.map((result) => (
                <tr key={result.sale.id}>
                  <th scope="row">{formatIsoDateShort(result.sale.date) || 'Tarihsiz'}{result.sale.note ? <small>{result.sale.note}</small> : null}</th>
                  <td data-label="İşlem">Satış</td>
                  <td data-label="Adet">{formatShares(result.sale.amount)}</td>
                  <td data-label="Fiyat">{result.sale.unitPrice !== undefined ? formatPrice(result.sale.unitPrice, currency) : '—'}</td>
                  <td data-label="Kâr/zarar" className={toneOf(result.profit) ? `finance-tone-${toneOf(result.profit)}` : undefined}>
                    {result.profit !== null ? formatSignedPrice(result.profit, currency) : '—'}
                    {result.profit !== null && result.avgCost !== null ? <small className="wallet-sale-basis">ort. maliyet {formatPrice(result.avgCost, currency)}{result.partial ? ' · kısmi' : ''}</small> : null}
                  </td>
                  <td className="finance-line-actions">
                    <button type="button" className="home-text-btn danger-text" onClick={() => onDeleteSale(result.sale)} disabled={disabled}>Sil</button>
                  </td>
                </tr>
              ))}
              {sortedLots.map((lot) => {
                const lotProfit = quote && lot.unitCost !== undefined ? lot.amount * (quote.price - lot.unitCost) : null;
                return (
                  <tr key={lot.id}>
                    <th scope="row">{formatIsoDateShort(lot.date) || 'Tarihsiz'}{lot.note ? <small>{lot.note}</small> : null}</th>
                    <td data-label="İşlem">Alış</td>
                    <td data-label="Adet">{formatShares(lot.amount)}</td>
                    <td data-label="Fiyat">{lot.unitCost !== undefined ? formatPrice(lot.unitCost, currency) : '—'}</td>
                    <td data-label="Kâr/zarar" className={toneOf(lotProfit) ? `finance-tone-${toneOf(lotProfit)}` : undefined}>
                      {lotProfit !== null ? formatSignedPrice(lotProfit, currency) : '—'}
                    </td>
                    <td className="finance-line-actions">
                      <button type="button" className="home-text-btn" onClick={() => onEditLot(lot)} disabled={disabled}>Düzenle</button>
                      <button type="button" className="home-text-btn danger-text" onClick={() => onDeleteLot(lot)} disabled={disabled}>Sil</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </li>
  );
}

/* ---------------- Charts ---------------- */

const CHART_W = 600;
const CHART_H = 180;

type ChartPoint = { label: string; value: number };

/** Interactive line chart: hover / touch / arrow keys pick a point; `onPick(null)` when released. */
function LineChart({ points, base, ariaLabel, onPick, gradientId }: {
  points: ChartPoint[];
  base?: number | null;
  ariaLabel: string;
  onPick: (index: number | null) => void;
  gradientId: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const series = useMemo(() => {
    const list: WalletHistoryPoint[] = points.map((point, index) => ({ date: String(index), value: point.value }));
    return list;
  }, [points]);
  const geometry = useMemo(() => historyChartGeometry(base ? [...series, { date: 'base', value: base }] : series, CHART_W, CHART_H, 10), [series, base]);
  // With a base value the last geometry point is the base line (not drawn as data).
  const xs = base ? points.map((_, index) => (points.length === 1 ? CHART_W / 2 : (index / (points.length - 1)) * CHART_W)) : geometry.xs;
  const ys = geometry.ys.slice(0, points.length);
  const baseY = base ? geometry.ys[geometry.ys.length - 1] : null;
  const line = xs.map((x, index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${ys[index].toFixed(2)}`).join(' ');
  const area = xs.length ? `${line} L${xs[xs.length - 1].toFixed(2)},${CHART_H} L${xs[0].toFixed(2)},${CHART_H} Z` : '';
  const up = points.length ? points[points.length - 1].value >= (base ?? points[0].value) : true;
  const color = up ? 'var(--finance-good)' : 'var(--finance-bad)';
  const activeIndex = active !== null && active < points.length ? active : null;
  const markerIndex = activeIndex ?? points.length - 1;

  const pick = (index: number | null) => {
    setActive(index);
    onPick(index);
  };
  const pickAt = (clientX: number, element: Element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return;
    pick(nearestPointIndex(xs, ((clientX - rect.left) / rect.width) * CHART_W));
  };

  if (points.length < 2) return null;
  return (
    <div
      className="wallet-chart"
      role="img"
      tabIndex={0}
      aria-label={ariaLabel}
      onPointerMove={(event) => pickAt(event.clientX, event.currentTarget)}
      onPointerDown={(event) => pickAt(event.clientX, event.currentTarget)}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') pick(null);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const from = activeIndex ?? points.length - 1;
        pick(Math.max(0, Math.min(points.length - 1, from + (event.key === 'ArrowLeft' ? -1 : 1))));
      }}
      onBlur={() => pick(null)}
    >
      <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {baseY !== null ? <line x1="0" x2={CHART_W} y1={baseY} y2={baseY} stroke="var(--text-dim)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" /> : null}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {activeIndex !== null ? (
          <line x1={xs[activeIndex]} x2={xs[activeIndex]} y1="0" y2={CHART_H} stroke="var(--text-soft)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        ) : null}
      </svg>
      <span className="wallet-chart-dot borsa-chart-dot" style={{ left: `${(xs[markerIndex] / CHART_W) * 100}%`, top: `${(ys[markerIndex] / CHART_H) * 100}%`, background: color }} aria-hidden="true" />
    </div>
  );
}

function HistoryCard({ history }: { history: WalletHistoryPoint[] }) {
  const [range, setRange] = useState<HistoryRange>('3M');
  const [active, setActive] = useState<number | null>(null);
  const today = todayIso();
  const points = useMemo(() => historyInRange(history, range, today), [history, range, today]);
  const stats = historyStats(points);
  const chartPoints = useMemo(() => points.map((point) => ({ label: formatIsoDateShort(point.date), value: point.value })), [points]);
  const shown = active !== null && active < points.length ? points[active] : stats?.last;
  const shownChange = shown && stats ? shown.value - stats.first.value : null;
  const shownPercent = shownChange !== null && stats && stats.first.value > 0 ? (shownChange / stats.first.value) * 100 : null;
  return (
    <FinanceCard title="Portföy değeri geçmişi" icon="trend">
      <div className="home-pill-row" role="radiogroup" aria-label="Zaman aralığı">
        {HISTORY_RANGES.map((item) => (
          <button key={item.key} type="button" role="radio" aria-checked={range === item.key} className={`home-pill${range === item.key ? ' active' : ''}`} onClick={() => { setRange(item.key); setActive(null); }}>
            {item.label}
          </button>
        ))}
      </div>
      {points.length < 2 || !stats || !shown ? (
        <p className="finance-muted">
          {history.length
            ? 'Bu aralıkta grafik için yeterli gün yok. Portföy değeri her gün güncel fiyatlarla bir kez kaydedilir.'
            : 'Portföy değerin her gün güncel fiyatlarla bir kez kaydedilir; birkaç gün sonra grafik burada görünür.'}
        </p>
      ) : (
        <>
          <div className="wallet-chart-readout" aria-live="polite">
            <strong>{formatTry(shown.value)}</strong>
            <span className="finance-muted">{formatIsoDateShort(shown.date)}{active === null ? ' · son kayıt' : ''}</span>
            {shownChange !== null ? (
              <span className={`wallet-change${toneClass(shownChange)}`}>{signedTry(shownChange)}{shownPercent !== null ? ` (${formatChangePercent(shownPercent)})` : ''}</span>
            ) : null}
          </div>
          <LineChart
            points={chartPoints}
            gradientId="borsa-history-fill"
            ariaLabel={`Portföy değeri ${formatIsoDateShort(stats.first.date)} tarihinde ${formatTry(stats.first.value)}, ${formatIsoDateShort(stats.last.date)} tarihinde ${formatTry(stats.last.value)}. Ok tuşlarıyla günler arasında gezin.`}
            onPick={setActive}
          />
          <div className="wallet-chart-legend">
            <span>En düşük <strong>{formatTry(stats.min.value)}</strong> <small>{formatIsoDateShort(stats.min.date)}</small></span>
            <span>En yüksek <strong>{formatTry(stats.max.value)}</strong> <small>{formatIsoDateShort(stats.max.date)}</small></span>
            <span>Aralık başına göre <strong className={toneOf(stats.change) ? `finance-tone-${toneOf(stats.change)}` : undefined}>{signedTry(stats.change)}{stats.changePercent !== null ? ` (${formatChangePercent(stats.changePercent)})` : ''}</strong></span>
          </div>
          <p className="finance-muted">Günlük kayıtlar portföyün TL değeridir; alım ve satışlar da değeri değiştirir.</p>
        </>
      )}
    </FinanceCard>
  );
}

/* ---------------- Detail ---------------- */

function useStockChart(symbol: string, range: ChartRange) {
  const [charts, setCharts] = useState<Record<string, StockChart>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const key = `${symbol}:${range}`;
  useEffect(() => {
    if (charts[key]) return;
    let cancelled = false;
    fetchStockChart(symbol, range)
      .then((chart) => {
        if (!cancelled) setCharts((current) => ({ ...current, [key]: chart }));
      })
      .catch((caught) => {
        if (!cancelled) setErrors((current) => ({ ...current, [key]: caught instanceof Error ? caught.message : 'Grafik alınamadı.' }));
      });
    return () => {
      cancelled = true;
    };
    // charts is only read to skip a range already loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, symbol, range]);
  return { chart: charts[key] || null, error: errors[key] || '' };
}

function StockDetail({ symbol, stocks, quotes, disabled, name, onClose, onToggleWatch, onAdd, onSell }: {
  symbol: string;
  stocks: StocksState;
  quotes: StockQuotes | null;
  disabled: boolean;
  name: string;
  onClose: () => void;
  onToggleWatch: () => void;
  onAdd: () => void;
  onSell: () => void;
}) {
  const [range, setRange] = useState<ChartRange>('1d');
  const [active, setActive] = useState<number | null>(null);
  const [profile, setProfile] = useState<StockProfile | null>(null);
  const { chart, error } = useStockChart(symbol, range);
  const longChart = useStockChart(symbol, '5y');
  const index = MARKET_INDICES.find((item) => item.symbol === symbol) || null;
  const catalog = findCatalogStock(symbol);
  const quote = quotes?.quotes[symbol] || chart?.quote || longChart.chart?.quote || null;
  const currency = quote?.currency || currencyOf(symbol);
  const market = marketOf(symbol);
  const isUs = market === 'US' && !index;
  const usdTry = usdTryOf(quotes);
  const position = summarizePosition(stocks, symbol, quote, usdTry);
  const watching = stocks.watchlist.includes(symbol);

  useEffect(() => {
    if (!isUs) return;
    let cancelled = false;
    fetchStockProfile(symbol)
      .then((result) => {
        if (!cancelled) setProfile(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [symbol, isUs]);

  const points = useMemo(() => (chart ? chart.points.map(([time, value]) => ({ label: formatChartTime(time, range), value })) : []), [chart, range]);
  const change = chart ? chartChange(chart, range === '1d' ? quote?.price : null) : null;
  const shownPoint = active !== null && active < points.length ? points[active] : null;
  const shownChange = shownPoint && change ? shownPoint.value - change.start : null;
  const priceText = (value: number) => (index?.kind === 'index' ? formatTrNumber(value, 2, 2) : formatPrice(value, symbol === 'USDTRY=X' ? 'TRY' : currency));
  const dividends = longChart.chart?.dividends || [];
  const trailing = trailingDividends(dividends, Date.now());
  const dividendYield = quote && trailing.total > 0 ? (trailing.total / quote.price) * 100 : null;
  const yearPos = quote ? rangePosition(quote.price, quote.yearLow, quote.yearHigh) : null;
  const dayPos = quote ? rangePosition(quote.price, quote.dayLow, quote.dayHigh) : null;
  const state = marketStateLabel(quote);
  const sources = Array.from(new Set([quote?.source, chart?.source].filter((item): item is string => Boolean(item)))).map(stockSourceName);

  return (
    <Modal open title={name} onClose={onClose} className="borsa-detail-modal">
      <div className="borsa-detail">
        <div className="borsa-detail-head">
          <div>
            <span className="finance-muted">
              {displaySymbol(symbol)} · {index ? (index.kind === 'fx' ? 'Döviz kuru' : 'Endeks') : quote?.exchange || MARKET_LABELS[market]}
              {state ? <> · <span className={`borsa-state ${quote?.marketState || ''}`}>Piyasa {state.toLocaleLowerCase('tr-TR')}</span></> : null}
            </span>
            <strong className="borsa-detail-price">{shownPoint ? priceText(shownPoint.value) : quote ? priceText(quote.price) : '—'}</strong>
            {shownPoint ? (
              <span className="finance-muted">
                {shownPoint.label}
                {shownChange !== null && change ? <span className={`wallet-change${toneClass(shownChange)}`}> {formatChangePercent((shownChange / change.start) * 100)}</span> : null}
              </span>
            ) : quote ? (
              <span className={`wallet-change${toneClass(quote.change)}`}>
                {index?.kind === 'index' ? `${quote.change !== null && quote.change > 0 ? '+' : ''}${quote.change !== null ? formatTrNumber(quote.change, 2) : '--'}` : formatSignedPrice(quote.change, symbol === 'USDTRY=X' ? 'TRY' : currency)}
                {quote.changePercent !== null ? ` (${formatChangePercent(quote.changePercent)})` : ''} · bugün
              </span>
            ) : null}
          </div>
          {!index ? (
            <div className="borsa-detail-actions">
              <button type="button" className={watching ? 'secondary-btn home-btn slim' : 'primary-btn home-btn slim'} onClick={onToggleWatch} disabled={disabled}>
                {watching ? 'Takipten çıkar' : '+ Takip et'}
              </button>
              <button type="button" className="secondary-btn home-btn slim" onClick={onAdd} disabled={disabled}>Alım ekle</button>
              {position.shares > 0 ? <button type="button" className="secondary-btn home-btn slim" onClick={onSell} disabled={disabled}>Sat</button> : null}
            </div>
          ) : null}
        </div>

        {catalog || index ? <p className="finance-muted">{catalog?.description || index?.description}</p> : null}

        <div className="home-pill-row" role="radiogroup" aria-label="Grafik aralığı">
          {CHART_RANGES.map((item) => (
            <button key={item.key} type="button" role="radio" aria-checked={range === item.key} className={`home-pill${range === item.key ? ' active' : ''}`} onClick={() => { setRange(item.key); setActive(null); }}>
              {item.label}
            </button>
          ))}
          {change && change.changePercent !== null ? (
            <span className={`wallet-change${toneClass(change.change)}`}>{formatChangePercent(change.changePercent)} bu aralıkta</span>
          ) : null}
        </div>
        {chart && points.length >= 2 ? (
          <LineChart
            key={`${symbol}-${range}`}
            points={points}
            base={range === '1d' ? chart.basePrice : null}
            gradientId={`borsa-detail-fill-${range}`}
            ariaLabel={`${name} fiyat grafiği, ${CHART_RANGES.find((item) => item.key === range)?.label}. Ok tuşlarıyla noktalar arasında gezin.`}
            onPick={setActive}
          />
        ) : (
          <p className="finance-muted borsa-chart-placeholder">{error || (chart ? 'Bu aralıkta grafik verisi yok (piyasa henüz açılmamış olabilir).' : 'Grafik yükleniyor...')}</p>
        )}

        {quote ? (
          <div className="borsa-stats">
            <Stat label="Önceki kapanış" value={quote.previousClose !== null ? priceText(quote.previousClose) : '--'} />
            <Stat label="Gün aralığı" value={quote.dayLow !== null && quote.dayHigh !== null ? `${priceText(quote.dayLow)} – ${priceText(quote.dayHigh)}` : '--'} bar={dayPos} />
            <Stat label="52 haftalık aralık" value={quote.yearLow !== null && quote.yearHigh !== null ? `${priceText(quote.yearLow)} – ${priceText(quote.yearHigh)}` : '--'} bar={yearPos} hint={yearPos !== null ? `Fiyat bu aralığın %${formatTrNumber(yearPos * 100, 0)} noktasında` : undefined} />
            {!index || index.kind === 'index' ? <Stat label="Hacim (bugün)" value={formatVolume(quote.volume)} /> : null}
            {!index ? (
              <Stat
                label="Temettü (son 12 ay)"
                value={trailing.total > 0 ? `${formatPrice(trailing.total, currency)} / hisse` : longChart.chart ? 'Ödeme yok' : '...'}
                hint={dividendYield !== null ? `Verim ≈ %${formatTrNumber(dividendYield, 2)} · ${trailing.count} ödeme` : undefined}
              />
            ) : null}
            {isUs && profile?.available ? (
              <>
                <Stat label="F/K oranı" value={profile.pe !== null ? formatTrNumber(profile.pe, 1) : '--'} hint="Fiyatın yıllık hisse başı kâra oranı" />
                <Stat label="Piyasa değeri" value={formatMarketCap(profile.marketCap)} />
                <Stat label="Hisse başı kâr" value={profile.eps !== null ? formatPrice(profile.eps, 'USD') : '--'} hint="Son 12 ay" />
                <Stat label="Beta (oynaklık)" value={profile.beta !== null ? formatTrNumber(profile.beta, 2) : '--'} hint="1’den büyükse piyasadan daha oynak" />
              </>
            ) : null}
            {currency === 'USD' && usdTry && !index ? <Stat label="TL karşılığı" value={formatTry(quote.price * usdTry)} hint={`Dolar ${formatTrNumber(usdTry, 4)} TL`} /> : null}
          </div>
        ) : null}

        {dividends.length && !index ? (
          <details className="borsa-dividends">
            <summary>Son temettüler ({Math.min(dividends.length, 8)})</summary>
            <ul>
              {[...dividends].reverse().slice(0, 8).map((item) => (
                <li key={item.time}><span>{formatDateFromMs(item.time)}</span><strong>{formatPrice(item.amount, currency)}</strong></li>
              ))}
            </ul>
          </details>
        ) : null}

        {position.shares > 0 ? (
          <div className="borsa-position">
            <strong>Senin pozisyonun</strong>
            <span>{formatShares(position.shares)}{position.avgCost !== null ? ` · ort. maliyet ${formatPrice(position.avgCost, currency)}` : ''}</span>
            <span>
              Değer {position.value !== null ? formatPrice(position.value, currency) : '--'}
              {currency === 'USD' && position.valueTry !== null ? ` (${formatTry(position.valueTry)})` : ''}
              {position.profit !== null ? (
                <> · <span className={`wallet-change${toneClass(position.profit)}`}>{formatSignedPrice(position.profit, currency)}{position.profitPercent !== null ? ` (${formatChangePercent(position.profitPercent)})` : ''}</span></>
              ) : null}
            </span>
          </div>
        ) : null}

        <p className="finance-muted">
          {sources.length ? `Kaynak: ${sources.join(', ')}. ` : ''}Fiyatlar 15 dakikaya kadar gecikmeli olabilir.
          {quote?.marketTime ? ` Son işlem: ${formatDateFromMs(quote.marketTime)} ${new Date(quote.marketTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}.` : ''}
        </p>
      </div>
    </Modal>
  );
}

function Stat({ label, value, hint, bar }: { label: string; value: string; hint?: string; bar?: number | null }) {
  return (
    <div className="borsa-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {bar !== undefined && bar !== null ? (
        <span className="borsa-range-bar" aria-hidden="true"><span style={{ left: `${bar * 100}%` }} /></span>
      ) : null}
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

/* ---------------- Dialogs ---------------- */

const priceInputText = (value: number | undefined) => (value === undefined ? '' : formatTrNumber(value, 4));

function SymbolPicker({ value, onChange }: { value: { symbol: string; name: string } | null; onChange: (value: { symbol: string; name: string } | null) => void }) {
  const [query, setQuery] = useState('');
  const search = useStockSearch(query);
  if (value) {
    return (
      <div className="borsa-picked">
        <SymbolBadge symbol={value.symbol} />
        <span className="borsa-row-info">
          <strong>{value.name}</strong>
          <small>{displaySymbol(value.symbol)} · {MARKET_LABELS[marketOf(value.symbol)]} · fiyatlar {currencyOf(value.symbol) === 'USD' ? 'dolar' : 'TL'}</small>
        </span>
        <button type="button" className="home-text-btn" onClick={() => onChange(null)}>Değiştir</button>
      </div>
    );
  }
  const results = search.results.filter((item) => !isIndexSymbol(item.symbol) && item.type !== 'INDEX');
  return (
    <div className="borsa-picker">
      <input className="text-input home-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Hisse ara: aselsan, THYAO, apple..." aria-label="Hisse ara" autoFocus maxLength={60} />
      {query.trim() ? (
        results.length ? (
          <ul className="borsa-list compact">
            {results.slice(0, 8).map((item) => (
              <li key={item.symbol} className="borsa-row">
                <button type="button" className="borsa-row-main" onClick={() => onChange({ symbol: item.symbol, name: findCatalogStock(item.symbol)?.name || item.name })}>
                  <SymbolBadge symbol={item.symbol} />
                  <span className="borsa-row-info">
                    <strong>{findCatalogStock(item.symbol)?.name || item.name}</strong>
                    <small>{displaySymbol(item.symbol)} · {MARKET_LABELS[marketOf(item.symbol)]}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <span className="finance-field-hint">{search.searching ? 'Aranıyor...' : search.error || 'Sonuç yok.'}</span>
        )
      ) : null}
    </div>
  );
}

function LotDialog({ initial, initialSymbol, stocks, quotes, onClose, onSave }: {
  initial: WalletLot | null;
  initialSymbol?: string;
  stocks: StocksState;
  quotes: StockQuotes | null;
  onClose: () => void;
  onSave: (lot: WalletLot, name?: string) => void;
}) {
  const startSymbol = initial?.asset || initialSymbol || '';
  const [picked, setPicked] = useState<{ symbol: string; name: string } | null>(
    startSymbol ? { symbol: startSymbol, name: stockName(stocks, startSymbol) === displaySymbol(startSymbol) ? quotes?.quotes[startSymbol]?.name || displaySymbol(startSymbol) : stockName(stocks, startSymbol) } : null,
  );
  const [amount, setAmount] = useState(initial ? formatTrNumber(initial.amount, 4) : '');
  const [costMode, setCostMode] = useState<'unit' | 'total'>('unit');
  const [cost, setCost] = useState(priceInputText(initial?.unitCost));
  const [date, setDate] = useState(initial?.date || (initial ? '' : todayIso()));
  const [note, setNote] = useState(initial?.note || '');
  const [submitted, setSubmitted] = useState(false);
  const symbol = picked?.symbol || '';
  const currency = symbol ? currencyOf(symbol) : 'TRY';
  const sign = currency === 'USD' ? '$' : 'TL';
  const quote = symbol ? quotes?.quotes[symbol] || null : null;
  const usdTry = usdTryOf(quotes);

  const amountValue = parseLocaleNumber(amount);
  const amountError = !amount.trim()
    ? 'Adet gerekli.'
    : !Number.isFinite(amountValue) || amountValue <= 0 || amountValue > 1e9
      ? 'Geçerli bir adet gir (örn. 10).'
      : marketOf(symbol) === 'TR' && !Number.isInteger(amountValue)
        ? 'BIST hisseleri tam adet alınır.'
        : undefined;
  const costValue = cost.trim() ? parseLocaleNumber(cost) : null;
  const costError = costValue !== null && (!Number.isFinite(costValue) || costValue <= 0 || costValue > 1e10) ? 'Geçerli bir tutar gir.' : undefined;
  const unitCost = costValue !== null && !costError ? (costMode === 'total' ? (!amountError ? costValue / amountValue : null) : costValue) : null;
  const dateError = date && !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 'Geçerli bir tarih seç.' : date > todayIso() ? 'Gelecek bir tarih olamaz.' : undefined;
  const nowValue = quote && !amountError ? amountValue * quote.price : null;
  const nowValueTry = nowValue !== null ? toTry(nowValue, symbol, usdTry) : null;

  const submit = () => {
    setSubmitted(true);
    if (!picked || amountError || costError || dateError) return;
    const lot: WalletLot & Record<string, unknown> = {
      ...(initial || {}),
      id: initial?.id || createLotId(),
      asset: picked.symbol,
      amount: Math.round(amountValue * 10000) / 10000,
      createdAt: initial?.createdAt || Date.now(),
    };
    if (unitCost !== null && unitCost > 0) lot.unitCost = Math.round(unitCost * 10000) / 10000;
    else delete lot.unitCost;
    if (date) lot.date = date;
    else delete lot.date;
    const trimmedNote = note.trim().slice(0, 200);
    if (trimmedNote) lot.note = trimmedNote;
    else delete lot.note;
    onSave(lot, picked.name);
  };

  return (
    <Modal
      open
      title={initial ? 'Alımı düzenle' : 'Hisse alımı ekle'}
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>{initial ? 'Kaydet' : 'Ekle'}</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className="finance-field wide">
          <span className="finance-field-label">Hisse</span>
          {initial ? (
            <div className="borsa-picked"><SymbolBadge symbol={initial.asset} /><span className="borsa-row-info"><strong>{picked?.name}</strong><small>{displaySymbol(initial.asset)}</small></span></div>
          ) : (
            <SymbolPicker value={picked} onChange={setPicked} />
          )}
          {submitted && !picked ? <span className="finance-field-error" role="alert">Hisse seç.</span> : null}
        </div>
        {picked ? (
          <>
            <Field
              label="Adet"
              error={submitted || amount ? amountError : undefined}
              hint={nowValue !== null ? `Şu an ≈ ${formatPrice(nowValue, currency)}${currency === 'USD' && nowValueTry !== null ? ` (${formatTry(nowValueTry)})` : ''}` : marketOf(symbol) === 'US' ? 'ABD hisselerinde küsuratlı adet olabilir.' : undefined}
            >
              <AmountInput className="text-input home-input" maxDecimals={marketOf(symbol) === 'TR' ? 0 : 4} value={amount} onValueChange={setAmount} placeholder="Örn: 10" autoFocus={Boolean(initialSymbol || initial)} />
            </Field>
            <Field label="Alış tarihi (opsiyonel)" error={dateError}>
              <input className="text-input home-input" type="date" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} />
            </Field>
            <div className="finance-field wide">
              <span className="finance-field-label">Ne kadara aldın? (opsiyonel, {currency === 'USD' ? 'dolar' : 'TL'})</span>
              <div className="home-pill-row" role="radiogroup" aria-label="Maliyet giriş şekli">
                <button type="button" role="radio" aria-checked={costMode === 'unit'} className={`home-pill${costMode === 'unit' ? ' active' : ''}`} onClick={() => setCostMode('unit')}>Hisse başı fiyat</button>
                <button type="button" role="radio" aria-checked={costMode === 'total'} className={`home-pill${costMode === 'total' ? ' active' : ''}`} onClick={() => setCostMode('total')}>Toplam ödediğim</button>
                {quote ? (
                  <button type="button" className="home-pill" onClick={() => { setCostMode('unit'); setCost(formatTrNumber(quote.price, 4)); }}>Güncel fiyat</button>
                ) : null}
              </div>
              <AmountInput
                className="text-input home-input"
                maxDecimals={4}
                value={cost}
                onValueChange={setCost}
                placeholder={costMode === 'total' ? `Örn: 3.350 (${sign})` : `Örn: 335 (${sign})`}
                aria-label={costMode === 'total' ? `Toplam ödenen (${sign})` : `Hisse başı fiyat (${sign})`}
                aria-invalid={costError ? true : undefined}
              />
              {costError ? <span className="finance-field-error" role="alert">{costError}</span> : (
                <span className="finance-field-hint">
                  {unitCost !== null && costMode === 'total' ? `Hisse başı ≈ ${formatPrice(unitCost, currency)}` : 'Komisyonu dahil etmek istersen toplam ödediğini yaz. Boş bırakırsan kâr/zarar hesaplanmaz.'}
                </span>
              )}
            </div>
            <Field label="Not (opsiyonel)" wide>
              <input className="text-input home-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Halka arzdan, temettü için" />
            </Field>
          </>
        ) : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function SaleDialog({ position, name, onClose, onSave }: { position: PositionSummary; name: string; onClose: () => void; onSave: (sale: WalletSale) => void }) {
  const { symbol, quote, currency } = position;
  const [amount, setAmount] = useState('');
  const [unitPrice, setUnitPrice] = useState(quote ? formatTrNumber(quote.price, 4) : '');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const amountValue = parseLocaleNumber(amount);
  const amountError = !amount.trim()
    ? 'Adet gerekli.'
    : !Number.isFinite(amountValue) || amountValue <= 0
      ? 'Geçerli bir adet gir.'
      : marketOf(symbol) === 'TR' && !Number.isInteger(amountValue)
        ? 'BIST hisseleri tam adet satılır.'
        : amountValue > position.shares + 1e-9
          ? `Elinde ${formatShares(position.shares)} var; daha fazlasını satamazsın.`
          : undefined;
  const priceValue = parseLocaleNumber(unitPrice);
  const priceError = !unitPrice.trim() ? 'Satış fiyatı gerekli.' : !Number.isFinite(priceValue) || priceValue <= 0 || priceValue > 1e9 ? 'Geçerli bir fiyat gir.' : undefined;
  const dateError = !date ? 'Tarih gerekli.' : !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 'Geçerli bir tarih seç.' : date > todayIso() ? 'Gelecek bir tarih olamaz.' : undefined;
  const preview = !amountError && !priceError && position.avgCost !== null ? amountValue * (priceValue - position.avgCost) : null;

  const submit = () => {
    setSubmitted(true);
    if (amountError || priceError || dateError) return;
    const sale: WalletSale = {
      id: createSaleId(),
      asset: symbol,
      amount: Math.round(amountValue * 10000) / 10000,
      unitPrice: Math.round(priceValue * 10000) / 10000,
      date,
      createdAt: Date.now(),
    };
    const trimmedNote = note.trim().slice(0, 200);
    if (trimmedNote) sale.note = trimmedNote;
    onSave(sale);
  };

  return (
    <Modal
      open
      title={`${name} sat`}
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Satışı kaydet</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Adet" error={submitted || amount ? amountError : undefined} hint={`Elinde ${formatShares(position.shares)}`}>
          <div className="wallet-amount-row">
            <AmountInput className="text-input home-input" maxDecimals={marketOf(symbol) === 'TR' ? 0 : 4} value={amount} onValueChange={setAmount} placeholder="Örn: 5" autoFocus />
            <button type="button" className="home-pill" onClick={() => setAmount(formatTrNumber(position.shares, 4))}>Tümü</button>
          </div>
        </Field>
        <Field label="Satış tarihi" error={submitted ? dateError : undefined}>
          <input className="text-input home-input" type="date" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field
          label={`Hisse başı satış fiyatı (${currency === 'USD' ? '$' : 'TL'})`}
          error={submitted || unitPrice ? priceError : undefined}
          hint={quote ? `Güncel fiyat ${formatPrice(quote.price, currency)}` : 'Güncel fiyat yok; sattığın fiyatı yaz.'}
          wide
        >
          <AmountInput className="text-input home-input" maxDecimals={4} value={unitPrice} onValueChange={setUnitPrice} placeholder="Örn: 340" />
        </Field>
        <div className="finance-field wide">
          {!amountError && !priceError ? (
            <div className="wallet-convert-result" aria-live="polite">
              <strong>{formatPrice(amountValue * priceValue, currency)}</strong>
              <span className="finance-muted">
                {preview !== null && position.avgCost !== null
                  ? `Gerçekleşen kâr/zarar ≈ ${formatSignedPrice(preview, currency)} (ortalama maliyet ${formatPrice(position.avgCost, currency)})`
                  : 'Alış fiyatı girilmediği için kâr/zarar hesaplanmaz.'}
              </span>
            </div>
          ) : null}
        </div>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Kâr aldım" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

