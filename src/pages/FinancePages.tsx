import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CASH_ADVANCE_DRAFT_KEY, CREDIT_CARD_DELAY_DRAFT_KEY, CREDIT_CARD_MIN_DRAFT_KEY, loadJson, saveJson } from '../app/shared';
import { formatNumberTr, formatTry, parseDecimalNumber, parseIntegerStrict, parseLocaleNumber } from '../app/numberFormat';
import { useCardRateInfo } from './finance/cardRates';
import {
  buildPaymentScenarios,
  calcCashAdvance,
  calcLateInterest,
  formatIsoDateTr,
  MAX_INSTALLMENTS,
  pickRateTier,
  toIsoDate,
  type CardRateInfo,
  type PaymentScenario,
} from './finance/financeMath';
import { describeTierRange, Disclaimer, Explain, FinanceCard, Field, formatRate, Kpi, Note, RateInfoPanel, ResultRow } from './finance/FinanceUi';

type Draft = Record<string, unknown>;

const loadDraft = (key: string): Draft => {
  const raw = loadJson<unknown>(key, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Draft) : {};
};
const draftString = (draft: Draft, field: string, fallback = '') => (typeof draft[field] === 'string' ? (draft[field] as string) : fallback);

type DraftFields = Record<string, string | number | boolean | undefined>;

/**
 * Synced draft object. It is written ONLY from user actions (never on mount or when rates arrive), so two
 * open clients can never ping-pong writes. Unknown fields are kept; `undefined` removes optional fields.
 */
function useDraft(key: string) {
  const [draft, setDraft] = useState<Draft>(() => loadDraft(key));
  const draftRef = useRef(draft);
  const update = useCallback(
    (fields: DraftFields) => {
      const next: Draft = { ...draftRef.current };
      let changed = false;
      Object.entries(fields).forEach(([field, value]) => {
        if (value === undefined) {
          if (field in next) {
            delete next[field];
            changed = true;
          }
        } else if (next[field] !== value) {
          next[field] = value;
          changed = true;
        }
      });
      if (!changed) return;
      draftRef.current = next;
      setDraft(next);
      saveJson(key, next);
    },
    [key],
  );
  return { draft, update };
}

/** Money input: empty → null (no error), invalid / not positive → error text. */
const readAmount = (text: string, label: string, allowZero = false): { value: number | null; error?: string } => {
  if (!text.trim()) return { value: null };
  const value = parseLocaleNumber(text);
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) return { value: null, error: `Geçerli bir ${label} girin (örn. 15.000,50).` };
  if (value > 1e10) return { value: null, error: 'Tutar çok büyük.' };
  return { value };
};

const readCount = (text: string, label: string, min: number, max: number): { value: number | null; error?: string } => {
  if (!text.trim()) return { value: null };
  const value = parseIntegerStrict(text);
  if (!Number.isFinite(value)) return { value: null, error: `${label} tam sayı olmalı (nokta/virgül olmadan).` };
  if (value < min || value > max) return { value: null, error: `${label} ${min}–${max} arasında olmalı.` };
  return { value };
};

const readRate = (text: string): { value: number | null; error?: string } => {
  if (!text.trim()) return { value: null };
  const value = parseDecimalNumber(text);
  if (!Number.isFinite(value) || value < 0 || value > 20) return { value: null, error: 'Aylık oran 0 ile 20 arasında olmalı (örn. 3,55).' };
  return { value };
};

const rateText = (value: number) => formatNumberTr(value, 2);

const scenarioLabel: Record<PaymentScenario['key'], string> = {
  minimum: 'Sadece asgariyi ödersem',
  full: 'Tamamını ödersem',
  custom: 'Özel tutar ödersem',
  none: 'Hiç ödemezsem',
};

// ---------------------------------------------------------------------------------------------
// Kredi kartı asgari ödeme
// ---------------------------------------------------------------------------------------------

export function KrediKartiAsgariPage() {
  const { draft, update } = useDraft(CREDIT_CARD_MIN_DRAFT_KEY);
  const donemBorcu = draftString(draft, 'donemBorcu');
  const kartLimiti = draftString(draft, 'kartLimiti');
  const ozelOdeme = draftString(draft, 'customPayment');
  const setDonemBorcu = (value: string) => update({ donemBorcu: value });
  const setKartLimiti = (value: string) => update({ kartLimiti: value });
  const setOzelOdeme = (value: string) => update({ customPayment: value.trim() ? value : undefined });
  const rates = useCardRateInfo();

  const debt = readAmount(donemBorcu, 'dönem borcu');
  const limit = readAmount(kartLimiti, 'kart limiti');
  const custom = readAmount(ozelOdeme, 'ödeme tutarı', true);
  const ready = debt.value !== null && limit.value !== null;
  const analysis = ready
    ? buildPaymentScenarios({ debt: debt.value as number, limit: limit.value as number, rule: rates.info.minPaymentRule, tiers: rates.info.tiers, customPayment: custom.value })
    : null;
  const rule = rates.info.minPaymentRule;

  return (
    <section className="finance-page">
      <div className="finance-layout">
        <FinanceCard title="Kart bilgileri" icon="card">
          <div className="finance-form-grid two">
            <Field label="Dönem borcu (TL)" hint="Ekstredeki toplam dönem borcu." error={debt.error}>
              <input className="text-input home-input" inputMode="decimal" value={donemBorcu} onChange={(event) => setDonemBorcu(event.target.value)} placeholder="Örn: 15.000,50" />
            </Field>
            <Field label="Kart limiti (TL)" hint={`Limit ${formatTry(rule.limitThreshold)} ve altıysa %${formatNumberTr(rule.lowRatePercent)}, üstündeyse %${formatNumberTr(rule.highRatePercent)}.`} error={limit.error}>
              <input className="text-input home-input" inputMode="decimal" value={kartLimiti} onChange={(event) => setKartLimiti(event.target.value)} placeholder="Örn: 120.000" />
            </Field>
            <Field label="Özel ödeme tutarı (opsiyonel)" hint="Ödemeyi düşündüğün tutar; aşağıdaki tabloya eklenir." error={custom.error} wide>
              <input className="text-input home-input" inputMode="decimal" value={ozelOdeme} onChange={(event) => setOzelOdeme(event.target.value)} placeholder="Örn: 5.000" />
            </Field>
          </div>
          <div className="home-form-actions">
            <button type="button" className="secondary-btn home-btn" onClick={() => update({ donemBorcu: '', kartLimiti: '', customPayment: undefined })}>Temizle</button>
            <Link className="secondary-btn home-btn" to="/borc-hesaplayici">Birden çok kart için Borç Hesaplayıcı</Link>
          </div>
          <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} activeTierIndex={analysis?.tier.index} />
        </FinanceCard>

        <FinanceCard title="Sonuç" icon="calculator" className="finance-result">
          {!analysis ? (
            <p className="home-empty-line">Dönem borcunu ve kart limitini girince asgari ödeme ve gelecek ay tahmini burada görünür.</p>
          ) : (
            <>
              <div className="finance-hero">
                <span>Asgari ödeme tutarı</span>
                <strong>{formatTry(analysis.minimum.amount)}</strong>
                <small>
                  Dönem borcunun %{formatNumberTr(analysis.minimum.ratePercent)}’i · limit {analysis.minimum.usesHighRate ? `${formatTry(rule.limitThreshold)} üzerinde` : `${formatTry(rule.limitThreshold)} ve altında`} ({rule.source}, {formatIsoDateTr(rule.effectiveDate)})
                </small>
              </div>
              {analysis.minimum.overLimit > 0 ? (
                <Note tone="warn">
                  Dönem borcu limitinizi {formatTry(analysis.minimum.overLimit)} aşıyor. Birçok banka limit aşan tutarın asgari ödemeye eklenmesini ister; ekstrenizdeki asgari tutarı kontrol edin.
                </Note>
              ) : null}
              <div className="finance-kpis">
                <Kpi label="Uygulanan akdi faiz" value={formatRate(analysis.tier.tier.monthlyContractRate)} sub={describeTierRange(rates.info.tiers, analysis.tier.index)} />
                <Kpi label="Gecikme faizi" value={formatRate(analysis.tier.tier.monthlyDelayRate)} sub="Ödenmeyen asgari kısma" />
              </div>
              <ScenarioTable scenarios={analysis.scenarios} />
              <Explain title="Nasıl hesaplanıyor?">
                <ul className="finance-list">
                  <li>Asgari ödeme = dönem borcu × kural oranı (limit {formatTry(rule.limitThreshold)} ve altı %{formatNumberTr(rule.lowRatePercent)}, üstü %{formatNumberTr(rule.highRatePercent)}).</li>
                  <li>Kalan borca bir aylık <strong>akdi faiz</strong> ({formatRate(analysis.tier.tier.monthlyContractRate)}) uygulanır.</li>
                  <li>Asgari tutarın ödenmeyen kısmına akdi yerine <strong>gecikme faizi</strong> ({formatRate(analysis.tier.tier.monthlyDelayRate)}) uygulanır.</li>
                  <li>Faize KKDF %15 + BSMV %15 eklenir (faiz × 1,30).</li>
                  <li>Bankalar faizi gün bazında ve işlem tarihlerine göre hesaplar; burada bir tam ay varsayılır.</li>
                </ul>
              </Explain>
            </>
          )}
          <Disclaimer />
        </FinanceCard>
      </div>
    </section>
  );
}

function ScenarioTable({ scenarios }: { scenarios: PaymentScenario[] }) {
  return (
    <div className="finance-table-wrap">
      <table className="finance-table">
        <caption>Gelecek ay ne olur?</caption>
        <thead>
          <tr><th>Senaryo</th><th>Ödeme</th><th>Kalan</th><th>Faiz</th><th>KKDF+BSMV</th><th>Gelecek ay borç</th></tr>
        </thead>
        <tbody>
          {scenarios.map((scenario) => (
            <tr key={scenario.key} className={scenario.belowMinimum && scenario.key !== 'none' ? 'warn' : undefined}>
              <th scope="row">
                {scenarioLabel[scenario.key]}
                {scenario.belowMinimum && scenario.key === 'custom' ? <small>Asgarinin altında: eksik kısma gecikme faizi</small> : null}
              </th>
              <td>{formatTry(scenario.result.payment)}</td>
              <td>{formatTry(scenario.result.remaining)}</td>
              <td>{formatTry(scenario.result.interest)}</td>
              <td>{formatTry(scenario.result.kkdf + scenario.result.bsmv)}</td>
              <td><strong>{formatTry(scenario.result.nextBalance)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Auto / manual rate handling shared by Gecikme and Nakit Avans
// ---------------------------------------------------------------------------------------------

/** Date the auto rate was fetched (undefined while only built-in defaults are known). */
const rateDateOf = (info: CardRateInfo) => (info.fetchedAt ? toIsoDate(new Date(info.fetchedAt)) : undefined);

/**
 * The rate input shows the fetched (auto) rate until the user types one (manual, `rateManual: true`).
 * Auto values are display-only: they are written into the draft together with the user's own edits,
 * never on their own, so a stale saved rate is simply replaced by the fresh one on the next edit.
 * Drafts without `rateManual` (older app versions) are treated as auto.
 */
function useAutoRate(params: { draft: Draft; update: (fields: DraftFields) => void; field: string; autoRate: number; info: CardRateInfo; extraAuto?: DraftFields }) {
  const { draft, update, field, autoRate, info, extraAuto } = params;
  const manual = draft.rateManual === true;
  const autoText = rateText(autoRate);
  const text = manual ? draftString(draft, field, autoText) : autoText;
  const autoFields: DraftFields = manual ? {} : { [field]: autoText, rateDate: rateDateOf(info), ...(extraAuto || {}) };
  return {
    text,
    manual,
    /** Merge into every user edit so the stored rate follows the displayed one. */
    autoFields,
    onType: (value: string) => update({ [field]: value, rateManual: true, rateDate: undefined, rateTier: undefined }),
    reset: () => update({ rateManual: undefined, [field]: autoText, rateDate: rateDateOf(info), ...(extraAuto || {}) }),
  };
}

// ---------------------------------------------------------------------------------------------
// Gecikme faizi
// ---------------------------------------------------------------------------------------------

export function KrediKartiGecikmePage() {
  const { draft, update } = useDraft(CREDIT_CARD_DELAY_DRAFT_KEY);
  const rates = useCardRateInfo();
  const anapara = draftString(draft, 'anapara');
  const gun = draftString(draft, 'gun');
  const donemBorcu = draftString(draft, 'donemBorcu');

  const principal = readAmount(anapara, 'anapara');
  const days = readCount(gun, 'Gün sayısı', 1, 3650);
  const statementDebt = readAmount(donemBorcu, 'dönem borcu');
  const tierDebt = statementDebt.value ?? principal.value ?? 0;
  const picked = pickRateTier(rates.info.tiers, tierDebt);
  // The contract (akdi) rate is not used by the delay formula; it is only kept in the synced draft so the
  // stored JSON shape stays compatible (in auto mode it follows the same tier).
  const rate = useAutoRate({
    draft,
    update,
    field: 'aylikGecikmeFaizi',
    autoRate: picked.tier.monthlyDelayRate,
    info: rates.info,
    extraAuto: { aylikAkdiFaiz: rateText(picked.tier.monthlyContractRate), rateTier: picked.index },
  });
  const delayRate = readRate(rate.text);
  /** Auto rate fields for the debt AFTER this edit (the tier depends on the debt being typed). */
  const autoFieldsFor = (nextAnapara: string, nextDonemBorcu: string): DraftFields => {
    if (rate.manual) return {};
    const nextDebt = readAmount(nextDonemBorcu, 'dönem borcu').value ?? readAmount(nextAnapara, 'anapara').value ?? 0;
    const nextPicked = pickRateTier(rates.info.tiers, nextDebt);
    return {
      aylikGecikmeFaizi: rateText(nextPicked.tier.monthlyDelayRate),
      rateDate: rateDateOf(rates.info),
      aylikAkdiFaiz: rateText(nextPicked.tier.monthlyContractRate),
      rateTier: nextPicked.index,
    };
  };
  const setAnapara = (value: string) => update({ anapara: value, ...autoFieldsFor(value, donemBorcu) });
  const setGun = (value: string) => update({ gun: value, ...rate.autoFields });
  const setDonemBorcu = (value: string) => update({ donemBorcu: value.trim() ? value : undefined, ...autoFieldsFor(anapara, value) });

  const result = principal.value !== null && days.value !== null && delayRate.value !== null ? calcLateInterest(principal.value, days.value, delayRate.value) : null;

  return (
    <section className="finance-page">
      <div className="finance-layout">
        <FinanceCard title="Gecikme bilgileri" icon="clock">
          <div className="finance-form-grid two">
            <Field label="Ödenmeyen anapara (TL)" hint="Gecikmeye giren tutar." error={principal.error}>
              <input className="text-input home-input" inputMode="decimal" value={anapara} onChange={(event) => setAnapara(event.target.value)} placeholder="Örn: 1.000" />
            </Field>
            <Field label="Gecikme gün sayısı" hint="Tam sayı, örn. 15." error={days.error}>
              <input className="text-input home-input" inputMode="numeric" value={gun} onChange={(event) => setGun(event.target.value)} placeholder="Örn: 15" />
            </Field>
            <Field label="Dönem borcu (opsiyonel, TL)" hint="Faiz kademesini seçmek için; boşsa anapara kullanılır." error={statementDebt.error}>
              <input className="text-input home-input" inputMode="decimal" value={donemBorcu} onChange={(event) => setDonemBorcu(event.target.value)} placeholder="Örn: 45.000" />
            </Field>
            <Field
              label="Aylık gecikme faizi (%)"
              hint={rate.manual ? 'Elle girildi; otomatik güncellenmez.' : `Otomatik: ${describeTierRange(rates.info.tiers, picked.index)} kademesi.`}
              error={delayRate.error}
            >
              <input className="text-input home-input" inputMode="decimal" value={rate.text} onChange={(event) => rate.onType(event.target.value)} placeholder="Örn: 3,55" />
            </Field>
          </div>
          <div className="home-form-actions">
            <button type="button" className="secondary-btn home-btn" onClick={() => update({ anapara: '', gun: '', donemBorcu: undefined })}>Temizle</button>
            {rate.manual ? <button type="button" className="secondary-btn home-btn" onClick={rate.reset}>Otomatik orana dön</button> : null}
          </div>
          <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} showRule={false} activeTierIndex={rate.manual ? undefined : picked.index} />
        </FinanceCard>

        <FinanceCard title="Sonuç" icon="calculator" className="finance-result">
          {!result ? (
            <p className="home-empty-line">Anapara ve gün sayısını girince gecikme bedeli burada görünür.</p>
          ) : (
            <>
              <div className="finance-hero">
                <span>Toplam gecikme bedeli</span>
                <strong>{formatTry(result.total)}</strong>
                <small>{formatRate(delayRate.value as number)} aylık · günlük %{formatNumberTr(result.dailyRatePercent, 4)} · {days.value} gün{rate.manual ? ' · elle girilen oran' : ''}</small>
              </div>
              <div className="finance-rows">
                <ResultRow label="Gecikme faizi" value={formatTry(result.interest)} hint={`${formatTry(principal.value as number)} × ${formatRate(delayRate.value as number)} ÷ 30 × ${days.value} gün`} />
                <ResultRow label="KKDF (%15)" value={formatTry(result.kkdf)} />
                <ResultRow label="BSMV (%15)" value={formatTry(result.bsmv)} />
                <ResultRow label="Toplam" value={formatTry(result.total)} total />
              </div>
              <Explain title="Nasıl hesaplanıyor?">
                <ul className="finance-list">
                  <li>Gecikme faizi = anapara × (aylık gecikme oranı ÷ 30) × gün.</li>
                  <li>TCMB azami gecikme oranı ekstre borcunun kademesine göre değişir; dönem borcunu girersen doğru kademe seçilir.</li>
                  <li>Faize KKDF %15 ve BSMV %15 eklenir.</li>
                </ul>
              </Explain>
            </>
          )}
          <Disclaimer />
        </FinanceCard>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Taksitli nakit avans
// ---------------------------------------------------------------------------------------------

const COMPARE_COUNTS = [3, 6, 12];

export function TaksitliNakitAvansPage() {
  const { draft, update } = useDraft(CASH_ADVANCE_DRAFT_KEY);
  const rates = useCardRateInfo();
  const tutar = draftString(draft, 'tutar');
  const taksit = draftString(draft, 'taksit');
  const compareCustom = draftString(draft, 'compareCustom');
  const [showSchedule, setShowSchedule] = useState(true);
  const rate = useAutoRate({ draft, update, field: 'aylikFaiz', autoRate: rates.info.monthlyCashAdvanceRate, info: rates.info });
  const setTutar = (value: string) => update({ tutar: value, ...rate.autoFields });
  const setTaksit = (value: string) => update({ taksit: value, ...rate.autoFields });
  const setCompareCustom = (value: string) => update({ compareCustom: value.trim() ? value : undefined });

  const principal = readAmount(tutar, 'nakit avans tutarı');
  const count = readCount(taksit, 'Taksit sayısı', 1, MAX_INSTALLMENTS);
  const monthlyRate = readRate(rate.text);
  const extraCount = readCount(compareCustom, 'Karşılaştırma taksiti', 1, MAX_INSTALLMENTS);
  const result = principal.value !== null && count.value !== null && monthlyRate.value !== null ? calcCashAdvance(principal.value, count.value, monthlyRate.value) : null;
  const compareCounts = useMemo(() => {
    const list = [...COMPARE_COUNTS];
    if (count.value && !list.includes(count.value)) list.push(count.value);
    if (extraCount.value && !list.includes(extraCount.value)) list.push(extraCount.value);
    return list.sort((a, b) => a - b);
  }, [count.value, extraCount.value]);
  const comparisons = principal.value !== null && monthlyRate.value !== null
    ? compareCounts.map((n) => ({ n, result: calcCashAdvance(principal.value as number, n, monthlyRate.value as number) }))
    : [];

  return (
    <section className="finance-page">
      <div className="finance-layout">
        <FinanceCard title="Nakit avans bilgileri" icon="cash">
          <div className="finance-form-grid two">
            <Field label="Nakit avans tutarı (TL)" error={principal.error}>
              <input className="text-input home-input" inputMode="decimal" value={tutar} onChange={(event) => setTutar(event.target.value)} placeholder="Örn: 5.000" />
            </Field>
            <Field label="Taksit sayısı" hint="Tam sayı (ay)." error={count.error}>
              <input className="text-input home-input" inputMode="numeric" value={taksit} onChange={(event) => setTaksit(event.target.value)} placeholder="Örn: 12" />
            </Field>
            <Field
              label="Aylık faiz oranı (%)"
              hint={rate.manual ? 'Elle girildi; otomatik güncellenmez.' : 'Otomatik: TCMB nakit avans azami oranı.'}
              error={monthlyRate.error}
            >
              <input className="text-input home-input" inputMode="decimal" value={rate.text} onChange={(event) => rate.onType(event.target.value)} placeholder="Örn: 4,25" />
            </Field>
            <Field label="Karşılaştırmaya ekle (taksit)" hint="3, 6 ve 12 taksit her zaman gösterilir." error={extraCount.error}>
              <input className="text-input home-input" inputMode="numeric" value={compareCustom} onChange={(event) => setCompareCustom(event.target.value)} placeholder="Örn: 9" />
            </Field>
          </div>
          <div className="home-form-actions">
            <button type="button" className="secondary-btn home-btn" onClick={() => update({ tutar: '', taksit: '', compareCustom: undefined })}>Temizle</button>
            {rate.manual ? <button type="button" className="secondary-btn home-btn" onClick={rate.reset}>Otomatik orana dön</button> : null}
          </div>
          <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} showRule={false} />
        </FinanceCard>

        <FinanceCard title="Sonuç" icon="calculator" className="finance-result">
          {!result ? (
            <p className="home-empty-line">Tutar ve taksit sayısını girince ödeme planı burada görünür.</p>
          ) : (
            <>
              <div className="finance-hero">
                <span>Ortalama aylık taksit (vergiler dahil)</span>
                <strong>{formatTry(result.averageInstallment)}</strong>
                <small>{count.value} taksit · {formatRate(monthlyRate.value as number)} aylık{rate.manual ? ' (elle girilen)' : ''}</small>
              </div>
              <div className="finance-rows">
                <ResultRow label="Aylık taksit (vergi hariç)" value={formatTry(result.nominalInstallment)} />
                <ResultRow label="Toplam faiz" value={formatTry(result.totalInterest)} />
                <ResultRow label="KKDF (%15)" value={formatTry(result.kkdf)} />
                <ResultRow label="BSMV (%15)" value={formatTry(result.bsmv)} />
                <ResultRow label="Toplam geri ödeme" value={formatTry(result.totalRepayment)} total />
                <ResultRow
                  label="Yıllık efektif maliyet"
                  value={`%${formatNumberTr(result.annualEffectiveCostRate * 100, 2)}`}
                  hint={`Vergiler dahil aylık %${formatNumberTr(result.monthlyCostRate * 100, 2)} · yıllık nominal %${formatNumberTr(result.annualNominalRate * 100, 2)}`}
                />
              </div>

              <div className="home-form-actions">
                <button type="button" className="home-text-btn" onClick={() => setShowSchedule((value) => !value)} aria-expanded={showSchedule}>
                  {showSchedule ? 'Ödeme planını gizle' : 'Ödeme planını göster'}
                </button>
              </div>
              {showSchedule ? (
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <caption>Ödeme planı</caption>
                    <thead>
                      <tr><th>Ay</th><th>Taksit</th><th>Anapara</th><th>Faiz</th><th>KKDF</th><th>BSMV</th><th>Kalan</th></tr>
                    </thead>
                    <tbody>
                      {result.schedule.map((row) => (
                        <tr key={row.month}>
                          <th scope="row">{row.month}</th>
                          <td>{formatTry(row.installment)}</td>
                          <td>{formatTry(row.principal)}</td>
                          <td>{formatTry(row.interest)}</td>
                          <td>{formatTry(row.kkdf)}</td>
                          <td>{formatTry(row.bsmv)}</td>
                          <td>{formatTry(row.remaining)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">Toplam</th>
                        <td>{formatTry(result.totalRepayment)}</td>
                        <td>{formatTry(principal.value as number)}</td>
                        <td>{formatTry(result.totalInterest)}</td>
                        <td>{formatTry(result.kkdf)}</td>
                        <td>{formatTry(result.bsmv)}</td>
                        <td>—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : null}
            </>
          )}

          {comparisons.length ? (
            <div className="finance-table-wrap">
              <table className="finance-table">
                <caption>Taksit karşılaştırması</caption>
                <thead>
                  <tr><th>Taksit</th><th>Ort. aylık</th><th>Toplam faiz + vergi</th><th>Toplam geri ödeme</th><th>Yıllık efektif</th></tr>
                </thead>
                <tbody>
                  {comparisons.map((item) => (
                    <tr key={item.n} className={item.n === count.value ? 'active' : undefined}>
                      <th scope="row">{item.n} ay{item.n === count.value ? ' (seçili)' : ''}</th>
                      <td>{formatTry(item.result.averageInstallment)}</td>
                      <td>{formatTry(item.result.totalInterest + item.result.kkdf + item.result.bsmv)}</td>
                      <td>{formatTry(item.result.totalRepayment)}</td>
                      <td>%{formatNumberTr(item.result.annualEffectiveCostRate * 100, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <Explain title="Nasıl hesaplanıyor?">
            <ul className="finance-list">
              <li>Aylık taksit, aylık nominal faizle eşit taksit (anüite) formülüyle bulunur.</li>
              <li>Her ay kalan anaparaya faiz işler; KKDF %15 ve BSMV %15 o ayın faizine eklenir, bu yüzden vergili taksit her ay biraz azalır.</li>
              <li>Yıllık efektif maliyet: vergiler dahil ödemelerin iç verim oranı, (1 + aylık)^12 − 1.</li>
            </ul>
          </Explain>
          <Disclaimer />
        </FinanceCard>
      </div>
    </section>
  );
}
