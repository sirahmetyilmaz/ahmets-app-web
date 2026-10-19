import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson, ToolIcon } from '../app/shared';
import { formatTry, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import { useMarketRates } from './wallet/marketRates';
import {
  MARKET_WATCH_CODES,
  WALLET_ASSETS,
  WALLET_KEY,
  assetToTry,
  createLotId,
  formatAssetAmount,
  formatChangePercent,
  formatFeedTime,
  formatIsoDateShort,
  formatTrNumber,
  formatUnitPrice,
  getWalletAsset,
  normalizeWallet,
  roundAssetAmount,
  summarizeWallet,
  todayIso,
  tryToAsset,
  unitLabel,
  type HoldingSummary,
  type MarketPrice,
  type MarketRates,
  type WalletAsset,
  type WalletLot,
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

const sourceLabel = (rates: MarketRates) => (rates.source === 'tcmb' ? 'TCMB kurları (altın fiyatı yok)' : 'Serbest piyasa (Truncgil)');

export function AltinDovizPage() {
  const { showToast } = useToast();
  const market = useMarketRates();
  const [unreadable] = useState(isWalletUnreadable);
  const [wallet, setWallet] = useState<WalletState>(loadWallet);
  const [dialog, setDialog] = useState<{ lot: WalletLot | null; asset?: string } | null>(null);
  const [confirmHolding, setConfirmHolding] = useState<HoldingSummary | null>(null);
  const mountedRef = useRef(true);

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

  const saveLot = (lot: WalletLot, isNew: boolean) => {
    setWallet((current) => ({
      ...current,
      lots: current.lots.some((item) => item.id === lot.id) ? current.lots.map((item) => (item.id === lot.id ? lot : item)) : [...current.lots, lot],
    }));
    setDialog(null);
    const asset = getWalletAsset(lot.asset);
    showToast({ message: isNew ? `${formatAssetAmount(asset, lot.amount)} ${asset.short} eklendi.` : 'Alım güncellendi.', tone: 'success' });
  };

  const deleteLots = (ids: Set<string>, message: string) => {
    const removed = wallet.lots.map((lot, index) => ({ lot, index })).filter(({ lot }) => ids.has(lot.id));
    if (!removed.length) return;
    setWallet((current) => ({ ...current, lots: current.lots.filter((lot) => !ids.has(lot.id)) }));
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () =>
          applyUpdate((current) => {
            const existing = new Set(current.lots.map((lot) => lot.id));
            const lots = [...current.lots];
            removed.forEach(({ lot, index }) => {
              if (!existing.has(lot.id)) lots.splice(Math.min(index, lots.length), 0, lot);
            });
            return { ...current, lots };
          }),
      },
    });
  };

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
            ? `${summary.holdings.length} varlık · bozdurma fiyatıyla${summary.unpricedCount ? ` · ${summary.unpricedCount} varlığın fiyatı yok` : ''}`
            : 'Henüz varlık eklenmedi'}
        />
        <Kpi
          label="Bugünkü değişim"
          value={summary.dayChange !== null ? signedTry(summary.dayChange) : '--'}
          tone={toneOf(summary.dayChange)}
          sub={summary.dayChange !== null && dayBase > 0 ? `${formatChangePercent((summary.dayChange / dayBase) * 100)} · önceki kapanışa göre` : 'Önceki kapanışa göre'}
        />
        <Kpi
          label="Kâr / zarar"
          value={summary.totalProfit !== null ? signedTry(summary.totalProfit) : '--'}
          tone={toneOf(summary.totalProfit)}
          sub={summary.totalProfit !== null && summary.profitPercent !== null
            ? `${formatChangePercent(summary.profitPercent)} · maliyet ${formatTry(summary.totalCost)}`
            : 'Alış fiyatını girdiğin alımlar için hesaplanır'}
        />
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
                onEditLot={(lot) => setDialog({ lot })}
                onDeleteLot={(lot) => deleteLots(new Set([lot.id]), `${formatAssetAmount(holding.asset, lot.amount)} ${holding.asset.short} silindi.`)}
                onDeleteAll={() => (holding.lots.length > 1 ? setConfirmHolding(holding) : deleteLots(new Set(holding.lots.map((lot) => lot.id)), `${holding.asset.label} silindi.`))}
              />
            ))}
          </ul>
        )}
      </FinanceCard>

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
                if (confirmHolding) deleteLots(new Set(confirmHolding.lots.map((lot) => lot.id)), `${confirmHolding.asset.label} silindi.`);
                setConfirmHolding(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>{confirmHolding?.asset.label} için {confirmHolding?.lots.length} alım ({confirmHolding ? formatAssetAmount(confirmHolding.asset, confirmHolding.amount) : ''}) silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>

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
  onEditLot: (lot: WalletLot) => void;
  onDeleteLot: (lot: WalletLot) => void;
  onDeleteAll: () => void;
};

function HoldingRow({ holding, disabled, onAdd, onEditLot, onDeleteLot, onDeleteAll }: HoldingRowProps) {
  const [open, setOpen] = useState(false);
  const { asset, price } = holding;
  const changeTone = toneOf(price?.change ?? null);
  const sortedLots = useMemo(
    () => [...holding.lots].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt),
    [holding.lots],
  );
  return (
    <li className="wallet-holding">
      <div className="wallet-holding-main">
        <span className={`wallet-badge ${asset.group}${asset.code === 'GUMUS' ? ' silver' : ''}`} aria-hidden="true">{badgeText(asset)}</span>
        <div className="wallet-holding-info">
          <strong>{asset.label}</strong>
          <span className="finance-muted">
            {formatAssetAmount(asset, holding.amount)} · {price ? `alış ${formatUnitPrice(price.buying)}` : 'güncel fiyat yok'}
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
            {' '}· maliyet {formatTry(holding.cost)}{holding.costedAmount < holding.amount ? ` · ${formatAssetAmount(asset, holding.costedAmount)} için` : ''}
          </span>
        </div>
      ) : null}
      <div className="wallet-holding-actions">
        <button type="button" className="home-text-btn" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? 'Alımları gizle' : `Alımlar (${holding.lots.length})`}
        </button>
        <button type="button" className="home-text-btn" onClick={onAdd} disabled={disabled}>+ Alım ekle</button>
        <button type="button" className="home-text-btn danger-text" onClick={onDeleteAll} disabled={disabled}>Sil</button>
      </div>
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
          <input className="text-input home-input" inputMode="decimal" value={text} onChange={(event) => setText(event.target.value)} placeholder={mode === 'toTry' ? 'Örn: 3' : 'Örn: 25.000'} />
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
          <input className="text-input home-input" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={asset.unit === 'adet' ? 'Örn: 2' : 'Örn: 12,5'} autoFocus />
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
          <input
            className="text-input home-input"
            inputMode="decimal"
            value={cost}
            onChange={(event) => setCost(event.target.value)}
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
