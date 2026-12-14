import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson, ToolIcon } from '../app/shared';
import { formatTry, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { AmountInput } from '../components/AmountInput';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import { useMarketRates } from './wallet/marketRates';
import {
  HISTORY_RANGES,
  MARKET_WATCH_CODES,
  WALLET_ASSETS,
  WALLET_KEY,
  assetToTry,
  createLotId,
  createSaleId,
  formatAssetAmount,
  formatChangePercent,
  formatFeedTime,
  formatIsoDateShort,
  formatTrNumber,
  formatUnitPrice,
  getWalletAsset,
  historyChartGeometry,
  historyInRange,
  historyStats,
  marketSourceName,
  nearestPointIndex,
  normalizeWallet,
  previewSaleProfit,
  recordWalletSnapshot,
  roundAssetAmount,
  summarizeWallet,
  todayIso,
  tryToAsset,
  unitLabel,
  wouldOversell,
  type HistoryRange,
  type HoldingSummary,
  type MarketPrice,
  type MarketRates,
  type SaleResult,
  type WalletAsset,
  type WalletHistoryPoint,
  type WalletLot,
  type WalletSale,
  type WalletState,
} from './wallet/walletCore';

const loadWallet = () => normalizeWallet(loadJson<unknown>(WALLET_KEY, {}));

/** Something is stored but it is not a readable wallet object: never overwrite it automatically. */
const isWalletUnreadable = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(WALLET_KEY);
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

const signedTry = (value: number) => `${value > 0.004 ? '+' : value < -0.004 ? '−' : ''}${formatTry(Math.abs(value))}`;
const toneOf = (value: number | null | undefined): 'good' | 'bad' | undefined =>
  value === null || value === undefined || Math.abs(value) < 0.005 ? undefined : value > 0 ? 'good' : 'bad';

const GROUP_LABELS = { gold: 'Altın', currency: 'Döviz', other: 'Gümüş ve diğer' } as const;

const badgeText = (asset: WalletAsset) => {
  if (asset.group === 'currency') return (asset.symbol || asset.code).trim().slice(0, 3);
  if (asset.code === 'GUMUS') return 'Ag';
  if (asset.group === 'gold') return 'Au';
  return asset.code.slice(0, 2);
};

const OVERSELL_MESSAGE = 'Bu değişiklikle satılan miktar elindekini aşar. Önce ilgili satışı sil.';

const upsertLot = (state: WalletState, lot: WalletLot): WalletState => ({
  ...state,
  lots: state.lots.some((item) => item.id === lot.id) ? state.lots.map((item) => (item.id === lot.id ? lot : item)) : [...state.lots, lot],
});

const withoutEntries = (state: WalletState, lotIds: Set<string>, saleIds: Set<string>): WalletState => ({
  ...state,
  lots: state.lots.filter((lot) => !lotIds.has(lot.id)),
  sales: state.sales.filter((sale) => !saleIds.has(sale.id)),
});

type Removed<T> = { item: T; index: number }[];

/** Puts deleted lots/sales back at their old positions (skips ids that are already there). */
const restoreEntries = (state: WalletState, lots: Removed<WalletLot>, sales: Removed<WalletSale>): WalletState => {
  const lotIds = new Set(state.lots.map((lot) => lot.id));
  const saleIds = new Set(state.sales.map((sale) => sale.id));
  const nextLots = [...state.lots];
  lots.forEach(({ item, index }) => {
    if (!lotIds.has(item.id)) nextLots.splice(Math.min(index, nextLots.length), 0, item);
  });
  const nextSales = [...state.sales];
  sales.forEach(({ item, index }) => {
    if (!saleIds.has(item.id)) nextSales.splice(Math.min(index, nextSales.length), 0, item);
  });
  return { ...state, lots: nextLots, sales: nextSales };
};

const sourceLabel = (rates: MarketRates) =>
  `Kaynak: ${marketSourceName(rates.source)}${rates.source === 'tcmb' ? ' (altın fiyatı yok)' : ''}${rates.stale ? ' · son alınan' : ''}`;

export function AltinDovizPage() {
  const { showToast } = useToast();
  const market = useMarketRates();
  const [unreadable] = useState(isWalletUnreadable);
  const [wallet, setWallet] = useState<WalletState>(loadWallet);
  const [dialog, setDialog] = useState<{ lot: WalletLot | null; asset?: string } | null>(null);
  const [saleFor, setSaleFor] = useState<string | null>(null);
  const [confirmHolding, setConfirmHolding] = useState<HoldingSummary | null>(null);
  const mountedRef = useRef(true);
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(WALLET_KEY, wallet, unreadable);

  useStorageRestoreListener([WALLET_KEY], () => {
    const next = loadWallet();
    markSaved(next);
    setWallet(next);
  });

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyUpdate = (producer: (current: WalletState) => WalletState) => {
    if (mountedRef.current) {
      setWallet(producer);
      return;
    }
    if (isWalletUnreadable()) {
      showToast({ message: 'Kayıtlı cüzdan okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(WALLET_KEY, producer(loadWallet()));
    notifyStorageRestored(WALLET_KEY);
  };

  const summary = useMemo(() => summarizeWallet(wallet, market.rates), [wallet, market.rates]);

  // The one automatic write: today's value snapshot for the chart, at most once a day, only from
  // fresh prices (< 1 hour, not stale) while something is held; merged into the live state.
  useEffect(() => {
    if (unreadable || !market.rates) return;
    const rates = market.rates;
    setWallet((current) => recordWalletSnapshot(current, rates, new Date()));
  }, [market.rates, unreadable, wallet]);

  const saveLot = (lot: WalletLot, isNew: boolean) => {
    if (wouldOversell(walletRef.current, upsertLot(walletRef.current, lot))) {
      showToast({ message: OVERSELL_MESSAGE, tone: 'error' });
      return;
    }
    setWallet((current) => upsertLot(current, lot));
    setDialog(null);
    const asset = getWalletAsset(lot.asset);
    showToast({ message: isNew ? `${formatAssetAmount(asset, lot.amount)} ${asset.short} eklendi.` : 'Alım güncellendi.', tone: 'success' });
  };

  const saveSale = (sale: WalletSale) => {
    const current = walletRef.current;
    if (wouldOversell(current, { ...current, sales: [...current.sales, sale] })) {
      showToast({ message: 'Elindekinden fazlasını satamazsın.', tone: 'error' });
      return;
    }
    setWallet((state) => (wouldOversell(state, { ...state, sales: [...state.sales, sale] }) ? state : { ...state, sales: [...state.sales, sale] }));
    setSaleFor(null);
    const asset = getWalletAsset(sale.asset);
    showToast({ message: `${formatAssetAmount(asset, sale.amount)} ${asset.short} satışı kaydedildi.`, tone: 'success' });
  };

  const deleteEntries = (lotIds: Set<string>, saleIds: Set<string>, message: string) => {
    const current = walletRef.current;
    if (wouldOversell(current, withoutEntries(current, lotIds, saleIds))) {
      showToast({ message: OVERSELL_MESSAGE, tone: 'error' });
      return;
    }
    const removedLots = current.lots.map((item, index) => ({ item, index })).filter(({ item }) => lotIds.has(item.id));
    const removedSales = current.sales.map((item, index) => ({ item, index })).filter(({ item }) => saleIds.has(item.id));
    if (!removedLots.length && !removedSales.length) return;
    setWallet((state) => withoutEntries(state, lotIds, saleIds));
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current) {
            const live = walletRef.current;
            if (wouldOversell(live, restoreEntries(live, removedLots, removedSales))) {
              showToast({ message: 'Geri alınamadı: alımlar değiştiği için satılan miktar elindekini aşar.', tone: 'error' });
              return;
            }
          }
          applyUpdate((state) => {
            const restored = restoreEntries(state, removedLots, removedSales);
            return wouldOversell(state, restored) ? state : restored;
          });
        },
      },
    });
  };

  const deleteLots = (ids: Set<string>, message: string) => deleteEntries(ids, new Set(), message);
  const deleteHolding = (holding: HoldingSummary) =>
    deleteEntries(new Set(holding.lots.map((lot) => lot.id)), new Set(holding.sales.map((sale) => sale.id)), `${holding.asset.label} silindi.`);
  const saleHolding = saleFor ? summary.holdings.find((holding) => holding.asset.code === saleFor) || null : null;

  const rates = market.rates;
  const dayBase = summary.dayChange !== null ? summary.totalValue - summary.dayChange : 0;
  const groupShare = (group: keyof typeof GROUP_LABELS) => (summary.totalValue > 0 ? (summary.valueByGroup[group] / summary.totalValue) * 100 : 0);
  const shares = (Object.keys(GROUP_LABELS) as Array<keyof typeof GROUP_LABELS>)
    .map((group) => ({ group, percent: groupShare(group) }))
    .filter((share) => share.percent > 0.05)
    .sort((a, b) => b.percent - a.percent);

  return (
    <section className="finance-page wallet-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı cüzdan verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <div className="finance-kpis wide">
        <Kpi
          label="Toplam değer"
          value={formatTry(summary.totalValue)}
          tone="accent"
          sub={wallet.lots.length
            ? `${summary.heldCount} varlık · bozdurma fiyatıyla${summary.unpricedCount ? ` · ${summary.unpricedCount} varlığın fiyatı yok` : ''}`
            : 'Henüz varlık eklenmedi'}
        />
        <Kpi
          label="Bugünkü değişim"
          value={summary.dayChange !== null ? signedTry(summary.dayChange) : '--'}
          tone={toneOf(summary.dayChange)}
          sub={summary.dayChange !== null && dayBase > 0 ? `${formatChangePercent((summary.dayChange / dayBase) * 100)} · önceki kapanışa göre` : 'Önceki kapanışa göre'}
        />
        <Kpi
          label={summary.salesCount ? 'Kâr / zarar (eldeki)' : 'Kâr / zarar'}
          value={summary.totalProfit !== null ? signedTry(summary.totalProfit) : '--'}
          tone={toneOf(summary.totalProfit)}
          sub={summary.totalProfit !== null && summary.profitPercent !== null
            ? `${formatChangePercent(summary.profitPercent)} · maliyet ${formatTry(summary.totalCost)}`
            : 'Alış fiyatını girdiğin alımlar için hesaplanır'}
        />
        {summary.salesCount ? (
          <Kpi
            label="Gerçekleşen kâr / zarar"
            value={summary.realizedProfit !== null ? signedTry(summary.realizedProfit) : '--'}
            tone={toneOf(summary.realizedProfit)}
            sub={summary.realizedProfit !== null
              ? `${summary.salesCount} satış · ortalama maliyete göre`
              : `${summary.salesCount} satış · alış fiyatı olmadan hesaplanmaz`}
          />
        ) : null}
        <Kpi
          label="Dağılım"
          value={shares.length ? `%${formatTrNumber(shares[0].percent, 0)} ${GROUP_LABELS[shares[0].group].toLocaleLowerCase('tr-TR')}` : '--'}
          sub={shares.length > 1 ? shares.slice(1).map((share) => `%${formatTrNumber(share.percent, 0)} ${GROUP_LABELS[share.group].toLocaleLowerCase('tr-TR')}`).join(' · ') : 'Altın / döviz payı'}
        />
      </div>

      <FinanceCard
        title="Varlıklarım"
        icon="coins"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setDialog({ lot: null })} disabled={unreadable}>+ Ekle</button>}
      >
        <RateStatus rates={rates} loading={market.loading} error={market.error} onRefresh={() => void market.refresh(true)} />
        {summary.totalValue > 0 && shares.length > 1 ? (
          <div className="wallet-share-bar" aria-label="Varlık dağılımı">
            {shares.map((share) => <span key={share.group} className={share.group} style={{ width: `${share.percent}%` }} title={`${GROUP_LABELS[share.group]} %${formatTrNumber(share.percent, 1)}`} />)}
          </div>
        ) : null}
        {wallet.lots.length === 0 ? (
          <div className="home-empty-state">
            <strong>Cüzdanın boş</strong>
            <span>Elindeki altınları ve dövizleri ekle; güncel fiyatla kaç TL ettiğini, alış fiyatını girersen kâr/zararını gösteririm.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setDialog({ lot: null })} disabled={unreadable}>İlk varlığı ekle</button></div>
          </div>
        ) : (
          <ul className="wallet-holdings">
            {summary.holdings.map((holding) => (
              <HoldingRow
                key={holding.asset.code}
                holding={holding}
                disabled={unreadable}
                onAdd={() => setDialog({ lot: null, asset: holding.asset.code })}
                onSell={() => setSaleFor(holding.asset.code)}
                onEditLot={(lot) => setDialog({ lot })}
                onDeleteLot={(lot) => deleteLots(new Set([lot.id]), `${formatAssetAmount(holding.asset, lot.amount)} ${holding.asset.short} silindi.`)}
                onDeleteSale={(sale) => deleteEntries(new Set(), new Set([sale.id]), `${formatAssetAmount(holding.asset, sale.amount)} ${holding.asset.short} satışı silindi.`)}
                onDeleteAll={() => (holding.lots.length + holding.sales.length > 1 ? setConfirmHolding(holding) : deleteHolding(holding))}
              />
            ))}
          </ul>
        )}
      </FinanceCard>

      {wallet.history.length || summary.heldCount ? <HistoryCard history={wallet.history} /> : null}

      <div className="finance-layout">
        <MarketCard rates={rates} onAdd={(code) => setDialog({ lot: null, asset: code })} disabled={unreadable} />
        <ConverterCard rates={rates} />
      </div>

      <p className="finance-disclaimer">
        Fiyatlar serbest piyasa verisidir ve birkaç dakika gecikebilir; kuyumcu ve banka fiyatları farklı olabilir. Değer, bozdurma (alış) fiyatıyla hesaplanır. Yatırım tavsiyesi değildir.
      </p>

      <Modal
        open={confirmHolding !== null}
        title="Varlık silinsin mi?"
        onClose={() => setConfirmHolding(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmHolding(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmHolding) deleteHolding(confirmHolding);
                setConfirmHolding(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>
          {confirmHolding?.asset.label} için {confirmHolding?.lots.length} alım
          {confirmHolding?.sales.length ? ` ve ${confirmHolding.sales.length} satış` : ''} silinecek
          {confirmHolding && confirmHolding.amount > 0 ? ` (elde ${formatAssetAmount(confirmHolding.asset, confirmHolding.amount)})` : ''}. Hemen ardından “Geri al” ile geri alabilirsin.
        </p>
      </Modal>

      {saleHolding ? (
        <SaleDialog holding={saleHolding} onClose={() => setSaleFor(null)} onSave={saveSale} />
      ) : null}

      {dialog ? (
        <LotDialog
          initial={dialog.lot}
          initialAsset={dialog.asset}
          rates={rates}
          onClose={() => setDialog(null)}
          onSave={(lot) => saveLot(lot, !dialog.lot)}
        />
      ) : null}
    </section>
  );
}

function RateStatus({ rates, loading, error, onRefresh }: { rates: MarketRates | null; loading: boolean; error: string; onRefresh: () => void }) {
  const feedTime = rates ? formatFeedTime(rates.updatedAt) : '';
  return (
    <div className="finance-rate-panel">
      <div className="finance-rate-actions">
        <button type="button" className="secondary-btn home-btn slim" onClick={onRefresh} disabled={loading} aria-busy={loading}>
          <ToolIcon name="refresh" className="tool-icon" /> {loading ? 'Alınıyor...' : 'Fiyatları yenile'}
        </button>
        {rates ? <span className={`finance-chip ${rates.stale || rates.source === 'tcmb' ? 'warn' : 'ok'}`}>{sourceLabel(rates)}</span> : null}
        <span className="finance-muted" aria-live="polite">
          {error || (rates ? `Fiyat zamanı: ${feedTime || 'bilinmiyor'}` : loading ? 'Güncel fiyatlar alınıyor...' : 'Henüz fiyat alınmadı.')}
        </span>
      </div>
    </div>
  );
}

type HoldingRowProps = {
  holding: HoldingSummary;
  disabled: boolean;
  onAdd: () => void;
  onSell: () => void;
  onEditLot: (lot: WalletLot) => void;
  onDeleteLot: (lot: WalletLot) => void;
  onDeleteSale: (sale: WalletSale) => void;
  onDeleteAll: () => void;
};

function HoldingRow({ holding, disabled, onAdd, onSell, onEditLot, onDeleteLot, onDeleteSale, onDeleteAll }: HoldingRowProps) {
  const [open, setOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const { asset, price } = holding;
  const changeTone = toneOf(price?.change ?? null);
  const sortedLots = useMemo(
    () => [...holding.lots].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt),
    [holding.lots],
  );
  const sortedSales = useMemo(() => [...holding.saleResults].reverse(), [holding.saleResults]);
  return (
    <li className="wallet-holding">
      <div className="wallet-holding-main">
        <span className={`wallet-badge ${asset.group}${asset.code === 'GUMUS' ? ' silver' : ''}`} aria-hidden="true">{badgeText(asset)}</span>
        <div className="wallet-holding-info">
          <strong>{asset.label}</strong>
          <span className="finance-muted">
            {holding.amount > 0 ? formatAssetAmount(asset, holding.amount) : 'Tamamı satıldı'}
            {holding.soldAmount > 0 && holding.amount > 0 ? ` (${formatAssetAmount(asset, holding.soldAmount)} satıldı)` : ''}
            {' · '}{price ? `alış ${formatUnitPrice(price.buying)}` : 'güncel fiyat yok'}
          </span>
        </div>
        <div className="wallet-holding-value">
          <strong>{holding.value !== null ? formatTry(holding.value) : '—'}</strong>
          {price && price.change !== null ? <span className={`wallet-change${changeTone ? ` ${changeTone}` : ''}`}>{formatChangePercent(price.change)}</span> : null}
        </div>
      </div>
      {holding.profit !== null ? (
        <div className={`wallet-pl${toneOf(holding.profit) ? ` ${toneOf(holding.profit)}` : ''}`}>
          Kâr/zarar: <strong>{signedTry(holding.profit)}</strong>
          {holding.profitPercent !== null ? ` (${formatChangePercent(holding.profitPercent)})` : ''}
          <span className="finance-muted">
            {' '}· maliyet {formatTry(holding.cost)}
            {holding.avgCost !== null ? ` (ort. ${formatUnitPrice(holding.avgCost)})` : ''}
            {holding.costedAmount < holding.amount - 1e-6 ? ` · ${formatAssetAmount(asset, holding.costedAmount)} için` : ''}
          </span>
        </div>
      ) : null}
      {holding.realizedProfit !== null ? (
        <div className={`wallet-pl${toneOf(holding.realizedProfit) ? ` ${toneOf(holding.realizedProfit)}` : ''}`}>
          Gerçekleşen: <strong>{signedTry(holding.realizedProfit)}</strong>
          <span className="finance-muted"> · {holding.sales.length} satış</span>
        </div>
      ) : null}
      <div className="wallet-holding-actions">
        <button type="button" className="home-text-btn" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? 'Alımları gizle' : `Alımlar (${holding.lots.length})`}
        </button>
        {holding.sales.length ? (
          <button type="button" className="home-text-btn" onClick={() => setSalesOpen((value) => !value)} aria-expanded={salesOpen}>
            {salesOpen ? 'Satışları gizle' : `Satışlar (${holding.sales.length})`}
          </button>
        ) : null}
        <button type="button" className="home-text-btn" onClick={onAdd} disabled={disabled}>+ Alım ekle</button>
        <button type="button" className="home-text-btn" onClick={onSell} disabled={disabled || holding.amount <= 0}>Sat</button>
        <button type="button" className="home-text-btn danger-text" onClick={onDeleteAll} disabled={disabled}>Sil</button>
      </div>
      {salesOpen && holding.sales.length ? (
        <div className="finance-table-wrap">
          <table className="finance-table compact finance-stack-table">
            <thead>
              <tr><th>Tarih</th><th>Miktar</th><th>Satış fiyatı</th><th>Tutar</th><th>Kâr/zarar</th><th><span className="sr-only">İşlem</span></th></tr>
            </thead>
            <tbody>
              {sortedSales.map((result) => (
                <SaleRow key={result.sale.id} asset={asset} result={result} disabled={disabled} onDelete={() => onDeleteSale(result.sale)} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {open ? (
        <div className="finance-table-wrap">
          <table className="finance-table compact finance-stack-table">
            <thead>
              <tr><th>Tarih</th><th>Miktar</th><th>Alış fiyatı</th><th>Şimdiki değer</th><th>Kâr/zarar</th><th><span className="sr-only">İşlem</span></th></tr>
            </thead>
            <tbody>
              {sortedLots.map((lot) => {
                const lotValue = price ? assetToTry(lot.amount, price) : null;
                const lotProfit = lotValue !== null && lot.unitCost !== undefined ? lotValue - lot.amount * lot.unitCost : null;
                return (
                  <tr key={lot.id}>
                    <th scope="row">
                      {formatIsoDateShort(lot.date) || 'Tarihsiz'}
                      {lot.note ? <small>{lot.note}</small> : null}
                    </th>
                    <td data-label="Miktar">{formatAssetAmount(asset, lot.amount)}</td>
                    <td data-label="Alış fiyatı">{lot.unitCost !== undefined ? formatUnitPrice(lot.unitCost) : '—'}</td>
                    <td data-label="Şimdiki değer">{lotValue !== null ? formatTry(lotValue) : '—'}</td>
                    <td data-label="Kâr/zarar" className={lotProfit !== null && toneOf(lotProfit) ? `finance-tone-${toneOf(lotProfit)}` : undefined}>
                      {lotProfit !== null ? signedTry(lotProfit) : '—'}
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

function SaleRow({ asset, result, disabled, onDelete }: { asset: WalletAsset; result: SaleResult; disabled: boolean; onDelete: () => void }) {
  const { sale, profit } = result;
  const tone = toneOf(profit);
  return (
    <tr>
      <th scope="row">
        {formatIsoDateShort(sale.date) || 'Tarihsiz'}
        {sale.note ? <small>{sale.note}</small> : null}
      </th>
      <td data-label="Miktar">{formatAssetAmount(asset, sale.amount)}</td>
      <td data-label="Satış fiyatı">{sale.unitPrice !== undefined ? formatUnitPrice(sale.unitPrice) : '—'}</td>
      <td data-label="Tutar">{result.proceeds !== null ? formatTry(result.proceeds) : '—'}</td>
      <td data-label="Kâr/zarar" className={tone ? `finance-tone-${tone}` : undefined}>
        {profit !== null ? signedTry(profit) : '—'}
        {profit !== null && result.avgCost !== null ? <small className="wallet-sale-basis">ort. maliyet {formatUnitPrice(result.avgCost)}{result.partial ? ' · kısmi' : ''}</small> : null}
      </td>
      <td className="finance-line-actions">
        <button type="button" className="home-text-btn danger-text" onClick={onDelete} disabled={disabled}>Sil</button>
      </td>
    </tr>
  );
}

const CHART_W = 600;
const CHART_H = 180;

function HistoryCard({ history }: { history: WalletHistoryPoint[] }) {
  const [range, setRange] = useState<HistoryRange>('3M');
  const [active, setActive] = useState<number | null>(null);
  const today = todayIso();
  const points = useMemo(() => historyInRange(history, range, today), [history, range, today]);
  const stats = historyStats(points);
  const geometry = useMemo(() => historyChartGeometry(points, CHART_W, CHART_H, 10), [points]);
  const activeIndex = active !== null && active < points.length ? active : null;
  const shown = activeIndex !== null ? points[activeIndex] : stats?.last;
  const shownChange = shown && stats ? shown.value - stats.first.value : null;
  const shownPercent = shownChange !== null && stats && stats.first.value > 0 ? (shownChange / stats.first.value) * 100 : null;
  const markerIndex = activeIndex ?? points.length - 1;

  const pickAt = (clientX: number, element: Element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return;
    setActive(nearestPointIndex(geometry.xs, ((clientX - rect.left) / rect.width) * CHART_W));
  };

  return (
    <FinanceCard title="Değer geçmişi" icon="trend">
      <div className="home-pill-row" role="radiogroup" aria-label="Zaman aralığı">
        {HISTORY_RANGES.map((item) => (
          <button
            key={item.key}
            type="button"
            role="radio"
            aria-checked={range === item.key}
            className={`home-pill${range === item.key ? ' active' : ''}`}
            onClick={() => {
              setRange(item.key);
              setActive(null);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {points.length < 2 || !stats || !shown ? (
        <p className="finance-muted">
          {history.length
            ? 'Bu aralıkta grafik için yeterli gün yok. Değer her gün güncel fiyatlarla bir kez kaydedilir.'
            : 'Toplam değerin her gün güncel fiyatlarla bir kez kaydedilir; birkaç gün sonra grafik burada görünür.'}
        </p>
      ) : (
        <>
          <div className="wallet-chart-readout" aria-live="polite">
            <strong>{formatTry(shown.value)}</strong>
            <span className="finance-muted">{formatIsoDateShort(shown.date)}{activeIndex === null ? ' · son kayıt' : ''}</span>
            {shownChange !== null ? (
              <span className={`wallet-change${toneOf(shownChange) ? ` ${toneOf(shownChange)}` : ''}`}>
                {signedTry(shownChange)}{shownPercent !== null ? ` (${formatChangePercent(shownPercent)})` : ''}
              </span>
            ) : null}
          </div>
          <div
            className="wallet-chart"
            role="img"
            tabIndex={0}
            aria-label={`Toplam değer ${formatIsoDateShort(stats.first.date)} tarihinde ${formatTry(stats.first.value)}, ${formatIsoDateShort(stats.last.date)} tarihinde ${formatTry(stats.last.value)}. Ok tuşlarıyla günler arasında gezin.`}
            onPointerMove={(event) => pickAt(event.clientX, event.currentTarget)}
            onPointerDown={(event) => pickAt(event.clientX, event.currentTarget)}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') setActive(null);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const from = activeIndex ?? points.length - 1;
              setActive(Math.max(0, Math.min(points.length - 1, from + (event.key === 'ArrowLeft' ? -1 : 1))));
            }}
            onBlur={() => setActive(null)}
          >
            <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="wallet-chart-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--wallet-gold)" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="var(--wallet-gold)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={geometry.area} fill="url(#wallet-chart-fill)" />
              <path d={geometry.line} fill="none" stroke="var(--wallet-gold)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              {activeIndex !== null ? (
                <line x1={geometry.xs[activeIndex]} x2={geometry.xs[activeIndex]} y1="0" y2={CHART_H} stroke="var(--text-soft)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
              ) : null}
            </svg>
            <span
              className="wallet-chart-dot"
              style={{ left: `${(geometry.xs[markerIndex] / CHART_W) * 100}%`, top: `${(geometry.ys[markerIndex] / CHART_H) * 100}%` }}
              aria-hidden="true"
            />
          </div>
          <div className="wallet-chart-legend">
            <span>En düşük <strong>{formatTry(stats.min.value)}</strong> <small>{formatIsoDateShort(stats.min.date)}</small></span>
            <span>En yüksek <strong>{formatTry(stats.max.value)}</strong> <small>{formatIsoDateShort(stats.max.date)}</small></span>
            <span>
              Aralık başına göre{' '}
              <strong className={toneOf(stats.change) ? `finance-tone-${toneOf(stats.change)}` : undefined}>
                {signedTry(stats.change)}{stats.changePercent !== null ? ` (${formatChangePercent(stats.changePercent)})` : ''}
              </strong>
            </span>
          </div>
          <p className="finance-muted">Günlük kayıtlar bozdurma fiyatıyla toplam değerdir; alım ve satışlar da değeri değiştirir.</p>
        </>
      )}
    </FinanceCard>
  );
}

function SaleDialog({ holding, onClose, onSave }: { holding: HoldingSummary; onClose: () => void; onSave: (sale: WalletSale) => void }) {
  const { asset, price } = holding;
  const [amount, setAmount] = useState('');
  const [unitPrice, setUnitPrice] = useState(price ? formatTrNumber(price.buying, price.buying < 10 ? 4 : 2) : '');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const amountValue = parseLocaleNumber(amount);
  const amountError = !amount.trim()
    ? 'Miktar gerekli.'
    : !Number.isFinite(amountValue) || amountValue <= 0
      ? 'Geçerli bir miktar gir.'
      : asset.decimals === 0 && !Number.isInteger(amountValue)
        ? 'Adet tam sayı olmalı.'
        : roundAssetAmount(asset, amountValue) > holding.amount + 1e-9
          ? `Elinde ${formatAssetAmount(asset, holding.amount)} var; daha fazlasını satamazsın.`
          : undefined;
  const priceValue = parseLocaleNumber(unitPrice);
  const priceError = !unitPrice.trim()
    ? 'Satış fiyatı gerekli.'
    : !Number.isFinite(priceValue) || priceValue <= 0 || priceValue > 1e9
      ? 'Geçerli bir fiyat gir (örn. 10.500).'
      : undefined;
  const dateError = !date
    ? 'Tarih gerekli.'
    : !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ? 'Geçerli bir tarih seç.'
      : date > todayIso()
        ? 'Gelecek bir tarih olamaz.'
        : undefined;
  const preview = !amountError && !priceError ? previewSaleProfit(holding, roundAssetAmount(asset, amountValue), priceValue) : null;

  const submit = () => {
    setSubmitted(true);
    if (amountError || priceError || dateError) return;
    const sale: WalletSale = {
      id: createSaleId(),
      asset: asset.code,
      amount: roundAssetAmount(asset, amountValue),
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
      title={`${asset.short} sat (bozdur)`}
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
        <Field
          label={asset.unit === 'currency' ? `Tutar (${asset.code})` : asset.unit === 'gr' ? 'Miktar (gram)' : 'Adet'}
          error={submitted || amount ? amountError : undefined}
          hint={`Elinde ${formatAssetAmount(asset, holding.amount)}`}
        >
          <div className="wallet-amount-row">
            <AmountInput className="text-input home-input" maxDecimals={asset.decimals} value={amount} onValueChange={setAmount} placeholder={asset.unit === 'adet' ? 'Örn: 1' : 'Örn: 5'} autoFocus />
            <button type="button" className="home-pill" onClick={() => setAmount(formatTrNumber(holding.amount, asset.decimals))}>Tümü</button>
          </div>
        </Field>
        <Field label="Satış tarihi" error={submitted ? dateError : undefined}>
          <input className="text-input home-input" type="date" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field
          label={asset.unit === 'gr' ? 'Gram satış fiyatı (TL)' : asset.unit === 'adet' ? 'Adet satış fiyatı (TL)' : 'Satış kuru (TL)'}
          error={submitted || unitPrice ? priceError : undefined}
          hint={price ? `Güncel alış (bozdurma) fiyatı ${formatUnitPrice(price.buying)}` : 'Güncel fiyat yok; aldığın fiyatı yaz.'}
          wide
        >
          <AmountInput className="text-input home-input" maxDecimals={4} value={unitPrice} onValueChange={setUnitPrice} placeholder="Örn: 10.500" />
        </Field>
        <div className="finance-field wide">
          {!amountError && !priceError ? (
            <div className="wallet-convert-result" aria-live="polite">
              <strong>{formatTry(roundAssetAmount(asset, amountValue) * priceValue)}</strong>
              <span className="finance-muted">
                {preview !== null
                  ? `Gerçekleşen kâr/zarar ≈ ${signedTry(preview)} (ortalama maliyet ${formatUnitPrice(holding.avgCost as number)})`
                  : 'Alış fiyatı girilmediği için kâr/zarar hesaplanmaz.'}
              </span>
            </div>
          ) : null}
        </div>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Kuyumcuda bozdurdum" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function MarketCard({ rates, onAdd, disabled }: { rates: MarketRates | null; onAdd: (code: string) => void; disabled: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const available = WALLET_ASSETS.filter((asset) => rates?.rates[asset.code]);
  const watch = available.filter((asset) => MARKET_WATCH_CODES.includes(asset.code));
  const rest = available.filter((asset) => !MARKET_WATCH_CODES.includes(asset.code));
  const rows = showAll ? [...watch, ...rest] : watch;
  return (
    <FinanceCard title="Güncel fiyatlar" icon="cash">
      {!rates ? <p className="home-empty-line">Fiyatlar alınınca burada görünecek.</p> : null}
      {rows.length ? (
        <div className="finance-table-wrap">
          <table className="finance-table compact wallet-market-table">
            <thead><tr><th>Varlık</th><th>Alış / Satış</th><th>Gün</th><th><span className="sr-only">Ekle</span></th></tr></thead>
            <tbody>
              {rows.map((asset) => {
                const price = rates?.rates[asset.code] as MarketPrice;
                const tone = toneOf(price.change);
                return (
                  <tr key={asset.code}>
                    <th scope="row">{asset.short}</th>
                    <td className="wallet-price-cell">
                      <span>{formatUnitPrice(price.buying)}</span>
                      <small>{formatUnitPrice(price.selling)}</small>
                    </td>
                    <td className={tone ? `finance-tone-${tone}` : undefined}>{price.change !== null ? formatChangePercent(price.change) : '—'}</td>
                    <td><button type="button" className="home-text-btn" onClick={() => onAdd(asset.code)} disabled={disabled} aria-label={`${asset.label} ekle`}>+ Ekle</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {rest.length ? (
        <button type="button" className="home-text-btn" onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>
          {showAll ? 'Daha az göster' : `Tüm fiyatlar (${available.length})`}
        </button>
      ) : null}
      <p className="finance-muted">Üstteki alış: kuyumcunun/bankanın senden aldığı fiyat (bozdurma). Alttaki satış: senin ödediğin fiyat.</p>
    </FinanceCard>
  );
}

function ConverterCard({ rates }: { rates: MarketRates | null }) {
  const [mode, setMode] = useState<'toTry' | 'fromTry'>('toTry');
  const [code, setCode] = useState('CEYREKALTIN');
  const [text, setText] = useState('');
  const asset = getWalletAsset(code);
  const price = rates?.rates[code] || null;
  const value = parseLocaleNumber(text);
  const valid = Number.isFinite(value) && value > 0;
  let result: { main: string; sub?: string } | null = null;
  if (valid && price) {
    if (mode === 'toTry') {
      result = { main: formatTry(assetToTry(value, price)), sub: `Bozdurursan. Satın almak istersen: ${formatTry(value * price.selling)}` };
    } else {
      const units = tryToAsset(value, price);
      const whole = asset.decimals === 0 ? Math.floor(units) : null;
      result = {
        main: asset.decimals === 0 ? `${formatTrNumber(units, 2)} adet` : formatAssetAmount(asset, roundAssetAmount(asset, units)),
        sub: whole !== null
          ? whole > 0 ? `Tam ${whole} adet alınır, ${formatTry(value - whole * price.selling)} artar.` : `1 adet için ${formatTry(price.selling - value)} daha gerekir.`
          : `Satış fiyatı ${formatUnitPrice(price.selling)} üzerinden.`,
      };
    }
  }
  return (
    <FinanceCard title="Hızlı hesap" icon="calculator">
      <div className="home-pill-row" role="radiogroup" aria-label="Hesap yönü">
        <button type="button" role="radio" aria-checked={mode === 'toTry'} className={`home-pill${mode === 'toTry' ? ' active' : ''}`} onClick={() => setMode('toTry')}>Elimdeki kaç TL?</button>
        <button type="button" role="radio" aria-checked={mode === 'fromTry'} className={`home-pill${mode === 'fromTry' ? ' active' : ''}`} onClick={() => setMode('fromTry')}>Bu parayla ne alırım?</button>
      </div>
      <div className="finance-form-grid two">
        <Field label="Varlık">
          <AssetSelect value={code} onChange={setCode} />
        </Field>
        <Field label={mode === 'toTry' ? `Miktar (${unitLabel(asset)})` : 'Tutar (TL)'} error={text && !valid ? 'Geçerli bir sayı gir.' : undefined}>
          <AmountInput className="text-input home-input" maxDecimals={3} value={text} onValueChange={setText} placeholder={mode === 'toTry' ? 'Örn: 3' : 'Örn: 25.000'} />
        </Field>
      </div>
      {result ? (
        <div className="wallet-convert-result" aria-live="polite">
          <strong>{result.main}</strong>
          {result.sub ? <span className="finance-muted">{result.sub}</span> : null}
        </div>
      ) : (
        <p className="finance-muted">{price ? 'Miktarı yazınca sonuç burada görünür.' : 'Bu varlığın güncel fiyatı yok.'}</p>
      )}
    </FinanceCard>
  );
}

function AssetSelect({ value, onChange, id }: { value: string; onChange: (code: string) => void; id?: string }) {
  const known = WALLET_ASSETS.some((asset) => asset.code === value);
  return (
    <select id={id} className="text-input home-input" value={value} onChange={(event) => onChange(event.target.value)}>
      {!known ? <option value={value}>{value}</option> : null}
      <optgroup label="Altın">
        {WALLET_ASSETS.filter((asset) => asset.group === 'gold').map((asset) => <option key={asset.code} value={asset.code}>{asset.label}</option>)}
      </optgroup>
      <optgroup label="Döviz">
        {WALLET_ASSETS.filter((asset) => asset.group === 'currency').map((asset) => <option key={asset.code} value={asset.code}>{asset.label}</option>)}
      </optgroup>
      <optgroup label="Diğer">
        {WALLET_ASSETS.filter((asset) => asset.group === 'other').map((asset) => <option key={asset.code} value={asset.code}>{asset.label}</option>)}
      </optgroup>
    </select>
  );
}

const amountInputText = (value: number | undefined, decimals: number) => (value === undefined ? '' : formatTrNumber(value, decimals));

function LotDialog({ initial, initialAsset, rates, onClose, onSave }: {
  initial: WalletLot | null;
  initialAsset?: string;
  rates: MarketRates | null;
  onClose: () => void;
  onSave: (lot: WalletLot) => void;
}) {
  const [code, setCode] = useState(initial?.asset || initialAsset || 'GRA');
  const asset = getWalletAsset(code);
  const [amount, setAmount] = useState(amountInputText(initial?.amount, 3));
  const [costMode, setCostMode] = useState<'unit' | 'total'>('unit');
  const [cost, setCost] = useState(amountInputText(initial?.unitCost, 4));
  const [date, setDate] = useState(initial?.date || (initial ? '' : todayIso()));
  const [note, setNote] = useState(initial?.note || '');
  const [submitted, setSubmitted] = useState(false);
  const price = rates?.rates[code] || null;

  const amountValue = parseLocaleNumber(amount);
  const amountError = !amount.trim()
    ? 'Miktar gerekli.'
    : !Number.isFinite(amountValue) || amountValue <= 0 || amountValue > 1e9
      ? 'Geçerli bir miktar gir (örn. 2 ya da 12,5).'
      : asset.decimals === 0 && !Number.isInteger(amountValue)
        ? 'Adet tam sayı olmalı.'
        : undefined;
  const costValue = cost.trim() ? parseLocaleNumber(cost) : null;
  const costError = costValue !== null && (!Number.isFinite(costValue) || costValue <= 0 || costValue > 1e10) ? 'Geçerli bir tutar gir (örn. 10.500).' : undefined;
  const unitCost = costValue !== null && !costError
    ? costMode === 'total'
      ? (!amountError ? costValue / amountValue : null)
      : costValue
    : null;
  const dateError = date && !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 'Geçerli bir tarih seç.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (amountError || costError || dateError) return;
    const lot: WalletLot & Record<string, unknown> = {
      ...(initial || {}),
      id: initial?.id || createLotId(),
      asset: code,
      amount: roundAssetAmount(asset, amountValue),
      createdAt: initial?.createdAt || Date.now(),
    };
    if (unitCost !== null && unitCost > 0) lot.unitCost = Math.round(unitCost * 10000) / 10000;
    else delete lot.unitCost;
    if (date) lot.date = date;
    else delete lot.date;
    const trimmedNote = note.trim().slice(0, 200);
    if (trimmedNote) lot.note = trimmedNote;
    else delete lot.note;
    onSave(lot);
  };

  return (
    <Modal
      open
      title={initial ? 'Alımı düzenle' : 'Varlık ekle'}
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
        <Field label="Varlık" wide>
          <AssetSelect value={code} onChange={setCode} />
        </Field>
        <Field
          label={asset.unit === 'currency' ? `Tutar (${asset.code})` : asset.unit === 'gr' ? 'Miktar (gram)' : 'Adet'}
          error={submitted || amount ? amountError : undefined}
          hint={price && !amountError ? `Şu an ≈ ${formatTry(assetToTry(amountValue, price))}` : undefined}
        >
          <AmountInput className="text-input home-input" maxDecimals={3} value={amount} onValueChange={setAmount} placeholder={asset.unit === 'adet' ? 'Örn: 2' : 'Örn: 12,5'} autoFocus />
        </Field>
        <Field label="Alış tarihi (opsiyonel)" error={dateError}>
          <input className="text-input home-input" type="date" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <div className="finance-field wide">
          <span className="finance-field-label">Ne kadara aldın? (opsiyonel)</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Maliyet giriş şekli">
            <button type="button" role="radio" aria-checked={costMode === 'unit'} className={`home-pill${costMode === 'unit' ? ' active' : ''}`} onClick={() => setCostMode('unit')}>
              {asset.unit === 'gr' ? 'Gram fiyatı' : asset.unit === 'adet' ? 'Adet fiyatı' : 'Kur'}
            </button>
            <button type="button" role="radio" aria-checked={costMode === 'total'} className={`home-pill${costMode === 'total' ? ' active' : ''}`} onClick={() => setCostMode('total')}>Toplam ödediğim</button>
            {price ? (
              <button
                type="button"
                className="home-pill"
                onClick={() => {
                  setCostMode('unit');
                  setCost(formatTrNumber(price.selling, price.selling < 10 ? 4 : 2));
                }}
              >
                Bugünkü satış fiyatı
              </button>
            ) : null}
          </div>
          <AmountInput
            className="text-input home-input"
            maxDecimals={4}
            value={cost}
            onValueChange={setCost}
            placeholder={costMode === 'total' ? 'Örn: 21.500 (TL)' : 'Örn: 10.650 (TL)'}
            aria-label={costMode === 'total' ? 'Toplam ödenen tutar (TL)' : 'Birim fiyat (TL)'}
            aria-invalid={costError ? true : undefined}
          />
          {costError ? <span className="finance-field-error" role="alert">{costError}</span> : (
            <span className="finance-field-hint">
              {unitCost !== null && costMode === 'total' ? `Birim fiyat ≈ ${formatUnitPrice(unitCost)}` : 'Boş bırakırsan kâr/zarar hesaplanmaz.'}
            </span>
          )}
        </div>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Düğün takısı, Kapalıçarşı" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
