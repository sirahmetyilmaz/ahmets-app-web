import { useCallback, useRef, useState } from 'react';
import { formatNumberTr, formatTry, parseDecimalNumber, parseIntegerStrict, parseLocaleNumber } from '../app/numberFormat';
import { AmountInput } from '../components/AmountInput';
import { formatIsoDateTr, toIsoDate } from './finance/financeMath';
import { Explain, FinanceCard, Field, Kpi, Note, ResultRow } from './finance/FinanceUi';
import {
  addDaysIso,
  calcRequiredMonthly,
  calcSavingsPlan,
  calcTermDeposit,
  daysBetweenIso,
  DEFAULT_WITHHOLDING_PERCENT,
  MAX_ANNUAL_RATE,
  MAX_PERIODS,
  MAX_TERM_DAYS,
  MAX_YEARS,
  niceAxisMax,
  type SavingsYearRow,
} from './finance/investCore';

// Device-local draft only (not in syncKeys, never synced): plain localStorage.
const DRAFT_KEY = '@Finance:yatirimDraft';

type Tab = 'mevduat' | 'birikim' | 'hedef';
type Draft = Record<string, string | boolean>;

const loadDraft = (): Draft => {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Draft = {};
    Object.entries(raw as Record<string, unknown>).forEach(([key, value]) => {
      if (typeof value === 'string' || typeof value === 'boolean') out[key] = value;
    });
    return out;
  } catch {
    return {};
  }
};

function useLocalDraft() {
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const draftRef = useRef(draft);
  const update = useCallback((fields: Draft) => {
    const next = { ...draftRef.current, ...fields };
    draftRef.current = next;
    setDraft(next);
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
    } catch {
      // Storage full / blocked: the calculator still works for this session.
    }
  }, []);
  return { draft, update };
}

type Parsed = { value: number | null; error?: string };

const readAmount = (text: string, allowZero = false): Parsed => {
  if (!text.trim()) return { value: null };
  const value = parseLocaleNumber(text);
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) return { value: null, error: 'Geçerli bir tutar girin (örn. 15.000,50).' };
  if (value > 1e10) return { value: null, error: 'Tutar çok büyük.' };
  return { value };
};

const readPercent = (text: string, max: number, label = 'Oran'): Parsed => {
  if (!text.trim()) return { value: null };
  const value = parseDecimalNumber(text);
  if (!Number.isFinite(value) || value < 0 || value > max) return { value: null, error: `${label} 0 ile ${formatNumberTr(max)} arasında olmalı (örn. 42,5).` };
  return { value };
};

const readCount = (text: string, min: number, max: number, label: string): Parsed => {
  if (!text.trim()) return { value: null };
  const value = parseIntegerStrict(text);
  if (!Number.isFinite(value)) return { value: null, error: `${label} tam sayı olmalı (nokta/virgül olmadan).` };
  if (value < min || value > max) return { value: null, error: `${label} ${min}–${max} arasında olmalı.` };
  return { value };
};

const pct = (value: number) => `%${formatNumberTr(value, 2)}`;
const str = (draft: Draft, key: string, fallback = '') => (typeof draft[key] === 'string' ? (draft[key] as string) : fallback);
const flag = (draft: Draft, key: string) => draft[key] === true;

const compactTry = (value: number) => {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${formatNumberTr(value / 1e9, 1)} mr`;
  if (abs >= 1e6) return `${formatNumberTr(value / 1e6, 1)} mn`;
  if (abs >= 1e3) return `${formatNumberTr(value / 1e3, 0)} bin`;
  return formatNumberTr(value, 0);
};

/** Stacked bars per year: money put in (bottom) + accumulated interest (top). */
function GrowthChart({ rows }: { rows: SavingsYearRow[] }) {
  if (!rows.length) return null;
  const width = 640;
  const height = 240;
  const pad = { top: 12, right: 8, bottom: 26, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceAxisMax(Math.max(...rows.map((row) => row.balance)));
  const slot = plotW / rows.length;
  const barW = Math.max(2, Math.min(36, slot * 0.7));
  const y = (value: number) => pad.top + plotH - (Math.max(0, value) / max) * plotH;
  const labelEvery = Math.max(1, Math.ceil(rows.length / 10));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ratio * max);
  const last = rows[rows.length - 1];
  return (
    <figure className="invest-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Birikim grafiği: ${rows.length}. yıl sonunda ${formatTry(last.balance)}; bunun ${formatTry(last.deposited)} yatırılan, ${formatTry(last.interest)} faiz.`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="invest-chart-grid" />
            <text x={pad.left - 6} y={y(tick) + 4} textAnchor="end" className="invest-chart-axis">{compactTry(tick)}</text>
          </g>
        ))}
        {rows.map((row, index) => {
          const x = pad.left + index * slot + (slot - barW) / 2;
          const depositTop = y(Math.min(row.deposited, row.balance));
          const interestTop = y(row.balance);
          return (
            <g key={row.year}>
              <title>{`${row.year}. yıl · Bakiye ${formatTry(row.balance)} · Yatırılan ${formatTry(row.deposited)} · Faiz ${formatTry(row.interest)}`}</title>
              <rect x={x} y={depositTop} width={barW} height={Math.max(0, y(0) - depositTop)} className="invest-bar-deposit" />
              {row.interest > 0 ? <rect x={x} y={interestTop} width={barW} height={Math.max(0, depositTop - interestTop)} className="invest-bar-interest" /> : null}
              {(index + 1) % labelEvery === 0 || index === 0 ? (
                <text x={x + barW / 2} y={height - 8} textAnchor="middle" className="invest-chart-axis">{row.year}</text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <figcaption className="invest-legend">
        <span><i className="invest-swatch deposit" aria-hidden="true" /> Yatırılan</span>
        <span><i className="invest-swatch interest" aria-hidden="true" /> Faiz getirisi</span>
        <span className="finance-muted">Yatay eksen: yıl</span>
      </figcaption>
    </figure>
  );
}

function InflationField({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <Field label="Yıllık enflasyon beklentisi (%) — opsiyonel" hint="Girersen sonucun bugünkü parayla (reel) değeri de gösterilir." error={error}>
      <input className="text-input home-input" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Örn: 30" />
    </Field>
  );
}

// ---------------------------------------------------------------------------------------------
// Vadeli mevduat
// ---------------------------------------------------------------------------------------------

function DepositTab({ draft, update }: { draft: Draft; update: (fields: Draft) => void }) {
  const today = toIsoDate(new Date());
  const anapara = str(draft, 'depAnapara');
  const oran = str(draft, 'depOran');
  const gun = str(draft, 'depGun', '32');
  const useEndDate = flag(draft, 'depUseEndDate');
  const startDate = str(draft, 'depBaslangic', today);
  const endDate = str(draft, 'depBitis', addDaysIso(today, 32));
  const stopaj = str(draft, 'depStopaj', formatNumberTr(DEFAULT_WITHHOLDING_PERCENT));
  const reinvest = flag(draft, 'depTekrar');
  const donem = str(draft, 'depDonem', '12');
  const enflasyon = str(draft, 'enflasyon');

  const principal = readAmount(anapara);
  const rate = readPercent(oran, MAX_ANNUAL_RATE, 'Yıllık oran');
  const tax = readPercent(stopaj, 100, 'Stopaj');
  const inflation = readPercent(enflasyon, MAX_ANNUAL_RATE, 'Enflasyon');
  let days: Parsed;
  if (useEndDate) {
    const diff = daysBetweenIso(startDate, endDate);
    days = diff === null
      ? { value: null, error: 'Geçerli başlangıç ve vade tarihi seçin.' }
      : diff < 1 || diff > MAX_TERM_DAYS
        ? { value: null, error: `Vade tarihi başlangıçtan 1–${MAX_TERM_DAYS} gün sonra olmalı.` }
        : { value: diff };
  } else {
    days = readCount(gun, 1, MAX_TERM_DAYS, 'Gün sayısı');
  }
  const periods = reinvest ? readCount(donem, 1, MAX_PERIODS, 'Dönem sayısı') : { value: 1 };
  const result = principal.value !== null && rate.value !== null && days.value !== null && tax.value !== null && periods.value !== null
    ? calcTermDeposit({ principal: principal.value, annualRatePercent: rate.value, days: days.value, withholdingPercent: tax.value, periods: periods.value, inflationPercent: inflation.value })
    : null;
  const multi = result && result.periods > 1;

  return (
    <div className="finance-layout">
      <FinanceCard title="Mevduat bilgileri" icon="cash">
        <div className="finance-form-grid two">
          <Field label="Anapara (TL)" error={principal.error}>
            <AmountInput className="text-input home-input" value={anapara} onValueChange={(value) => update({ depAnapara: value })} placeholder="Örn: 100.000" />
          </Field>
          <Field label="Yıllık brüt faiz oranı (%)" hint="Bankanın ilan ettiği yıllık oran." error={rate.error}>
            <input className="text-input home-input" inputMode="decimal" value={oran} onChange={(event) => update({ depOran: event.target.value })} placeholder="Örn: 42,5" />
          </Field>
        </div>
        <div className="home-pill-row finance-tabs" role="radiogroup" aria-label="Vade girişi">
          <button type="button" role="radio" aria-checked={!useEndDate} className={`home-pill${!useEndDate ? ' active' : ''}`} onClick={() => update({ depUseEndDate: false })}>Gün sayısı</button>
          <button type="button" role="radio" aria-checked={useEndDate} className={`home-pill${useEndDate ? ' active' : ''}`} onClick={() => update({ depUseEndDate: true })}>Vade tarihi</button>
        </div>
        <div className="finance-form-grid two">
          {useEndDate ? (
            <>
              <Field label="Başlangıç tarihi">
                <input type="date" className="text-input home-input" value={startDate} onChange={(event) => update({ depBaslangic: event.target.value })} />
              </Field>
              <Field label="Vade tarihi" hint={days.value !== null ? `${days.value} gün` : undefined} error={days.error}>
                <input type="date" className="text-input home-input" value={endDate} onChange={(event) => update({ depBitis: event.target.value })} />
              </Field>
            </>
          ) : (
            <Field label="Vade (gün)" hint="Örn. 32 gün (aylık), 92 gün (3 ay)." error={days.error}>
              <input className="text-input home-input" inputMode="numeric" value={gun} onChange={(event) => update({ depGun: event.target.value })} placeholder="Örn: 32" />
            </Field>
          )}
          <Field label="Stopaj (%)" hint="Oranlar vadeye göre değişir ve sık güncellenir; bankanın güncel oranını kontrol et." error={tax.error}>
            <input className="text-input home-input" inputMode="decimal" value={stopaj} onChange={(event) => update({ depStopaj: event.target.value })} placeholder={formatNumberTr(DEFAULT_WITHHOLDING_PERCENT)} />
          </Field>
        </div>
        <label className="invest-check">
          <input type="checkbox" checked={reinvest} onChange={(event) => update({ depTekrar: event.target.checked })} />
          <span>Vade sonunda tekrar yatır (net getiri anaparaya eklenir)</span>
        </label>
        {reinvest ? (
          <div className="finance-form-grid two">
            <Field label="Kaç vade?" hint="Aynı oran ve gün sayısıyla yenilendiği varsayılır." error={periods.error}>
              <input className="text-input home-input" inputMode="numeric" value={donem} onChange={(event) => update({ depDonem: event.target.value })} placeholder="Örn: 12" />
            </Field>
          </div>
        ) : null}
        <InflationField value={enflasyon} error={inflation.error} onChange={(value) => update({ enflasyon: value })} />
        <div className="home-form-actions">
          <button type="button" className="secondary-btn home-btn" onClick={() => update({ depAnapara: '', depOran: '' })}>Temizle</button>
          <button type="button" className="secondary-btn home-btn" onClick={() => update({ depStopaj: formatNumberTr(DEFAULT_WITHHOLDING_PERCENT) })}>Varsayılan stopaj</button>
        </div>
      </FinanceCard>

      <FinanceCard title="Sonuç" icon="calculator" className="finance-result">
        {!result ? (
          <p className="finance-muted">Anapara, oran ve vadeyi girince getiri burada görünür.</p>
        ) : (
          <>
            <div className="finance-hero">
              <span>{multi ? `${result.periods} vade sonunda toplam` : 'Vade sonunda eline geçecek'}</span>
              <strong>{formatTry(multi ? result.finalAmount : result.maturityAmount)}</strong>
              <small>
                {multi ? `${result.periods} × ${result.days} gün = ${result.totalDays} gün · net getiri ${formatTry(result.totalNetInterest)}` : `${result.days} gün · net faiz ${formatTry(result.netInterest)}`}
                {useEndDate && !multi && days.value !== null ? ` · vade ${formatIsoDateTr(endDate)}` : ''}
              </small>
            </div>
            <div className="finance-rows">
              <ResultRow label={multi ? 'Brüt faiz (ilk vade)' : 'Brüt faiz'} value={formatTry(result.grossInterest)} />
              <ResultRow label={`Stopaj (${pct(tax.value as number)})`} value={`− ${formatTry(result.tax)}`} tone="bad" />
              <ResultRow label={multi ? 'Net faiz (ilk vade)' : 'Net faiz'} value={formatTry(result.netInterest)} tone="good" total />
              <ResultRow label="Net yıllık getiri (basit)" value={pct(result.netAnnualSimplePercent)} hint="Net faiz / anapara × 365 / gün" />
              <ResultRow label="Net yıllık getiri (bileşik)" value={pct(result.netAnnualEffectivePercent)} hint="Aynı vadeyle yıl boyu yenilenirse" />
              {multi ? (
                <>
                  <ResultRow label="Toplam brüt faiz" value={formatTry(result.totalGrossInterest)} />
                  <ResultRow label="Toplam stopaj" value={formatTry(result.totalTax)} />
                  <ResultRow label="Toplam net getiri" value={formatTry(result.totalNetInterest)} total />
                </>
              ) : null}
              {result.realFinalAmount !== null ? (
                <ResultRow
                  label="Bugünkü parayla (reel)"
                  value={formatTry(result.realFinalAmount)}
                  tone={(result.realReturnPercent as number) >= 0 ? 'good' : 'bad'}
                  hint={`Reel getiri ${pct(result.realReturnPercent as number)} (enflasyon ${pct(inflation.value as number)} yıllık)`}
                />
              ) : null}
            </div>
            {multi ? (
              <Explain title="Vade vade tablo">
                <div className="finance-table-wrap">
                  <table className="finance-table compact">
                    <thead>
                      <tr><th>Vade</th><th>Başlangıç</th><th>Brüt faiz</th><th>Stopaj</th><th>Net faiz</th><th>Vade sonu</th></tr>
                    </thead>
                    <tbody>
                      {result.rows.map((row) => (
                        <tr key={row.period}>
                          <td>{row.period}</td>
                          <td>{formatTry(row.startBalance)}</td>
                          <td>{formatTry(row.grossInterest)}</td>
                          <td>{formatTry(row.tax)}</td>
                          <td>{formatTry(row.netInterest)}</td>
                          <td>{formatTry(row.endBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Explain>
            ) : null}
          </>
        )}
        <Explain title="Nasıl hesaplanıyor?">
          <ul className="finance-list">
            <li>Brüt faiz = anapara × yıllık oran × gün / 365 (TL mevduatta bankaların kullandığı 365 gün esası).</li>
            <li>Stopaj brüt faizden kesilir; net faiz = brüt faiz − stopaj.</li>
            <li>“Tekrar yatır” seçiliyse her vadenin net faizi anaparaya eklenir ve aynı oranla yenilenir (bileşik getiri). Gerçekte oranlar vade yenilenirken değişebilir.</li>
          </ul>
        </Explain>
        <Note tone="warn">Stopaj oranları vadeye göre farklıdır ve dönem dönem değişir; varsayılan değer yalnızca başlangıç içindir. Bankanın uyguladığı oranı girmen en doğrusu.</Note>
        <p className="finance-disclaimer">Tahmini hesaplamadır, bankanızın hesaplaması esastır.</p>
      </FinanceCard>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Düzenli birikim
// ---------------------------------------------------------------------------------------------

function SavingsTab({ draft, update }: { draft: Draft; update: (fields: Draft) => void }) {
  const aylik = str(draft, 'birAylik');
  const oran = str(draft, 'birOran');
  const yil = str(draft, 'birYil', '5');
  const baslangic = str(draft, 'birBaslangic');
  const enflasyon = str(draft, 'enflasyon');

  const monthly = readAmount(aylik, true);
  const rate = readPercent(oran, MAX_ANNUAL_RATE, 'Yıllık oran');
  const years = readCount(yil, 1, MAX_YEARS, 'Yıl');
  const initial = readAmount(baslangic, true);
  const inflation = readPercent(enflasyon, MAX_ANNUAL_RATE, 'Enflasyon');
  const result = monthly.value !== null && rate.value !== null && years.value !== null && !initial.error
    ? calcSavingsPlan({ monthlyDeposit: monthly.value, annualRatePercent: rate.value, years: years.value, initialAmount: initial.value ?? 0, inflationPercent: inflation.value })
    : null;
  const nothingToSave = monthly.value === 0 && !(initial.value && initial.value > 0);

  return (
    <div className="finance-layout">
      <FinanceCard title="Birikim planı" icon="coins">
        <div className="finance-form-grid two">
          <Field label="Aylık yatırılacak tutar (TL)" error={monthly.error || (nothingToSave ? 'Aylık tutar ya da başlangıç tutarı girin.' : undefined)}>
            <AmountInput className="text-input home-input" value={aylik} onValueChange={(value) => update({ birAylik: value })} placeholder="Örn: 5.000" />
          </Field>
          <Field label="Yıllık getiri oranı (%)" hint="Vergi/stopaj sonrası net oranı girmen daha gerçekçi olur." error={rate.error}>
            <input className="text-input home-input" inputMode="decimal" value={oran} onChange={(event) => update({ birOran: event.target.value })} placeholder="Örn: 35" />
          </Field>
          <Field label="Süre (yıl)" error={years.error}>
            <input className="text-input home-input" inputMode="numeric" value={yil} onChange={(event) => update({ birYil: event.target.value })} placeholder="Örn: 5" />
          </Field>
          <Field label="Başlangıç tutarı (TL) — opsiyonel" error={initial.error}>
            <AmountInput className="text-input home-input" value={baslangic} onValueChange={(value) => update({ birBaslangic: value })} placeholder="Örn: 20.000" />
          </Field>
        </div>
        <InflationField value={enflasyon} error={inflation.error} onChange={(value) => update({ enflasyon: value })} />
        <div className="home-form-actions">
          <button type="button" className="secondary-btn home-btn" onClick={() => update({ birAylik: '', birOran: '', birBaslangic: '' })}>Temizle</button>
        </div>
      </FinanceCard>

      <FinanceCard title="Sonuç" icon="trend" className="finance-result">
        {!result ? (
          <p className="finance-muted">Aylık tutar, oran ve süreyi girince birikimin burada görünür.</p>
        ) : (
          <>
            <div className="finance-hero">
              <span>{years.value} yıl sonunda birikim</span>
              <strong>{formatTry(result.finalBalance)}</strong>
              <small>{result.months} ay · aylık bileşik {pct((rate.value as number) / 12)}</small>
            </div>
            <div className="finance-kpis">
              <Kpi label="Toplam yatırılan" value={formatTry(result.totalDeposited)} />
              <Kpi label="Faiz getirisi" value={formatTry(result.totalInterest)} tone="good" />
              {result.realFinalBalance !== null ? <Kpi label="Bugünkü parayla" value={formatTry(result.realFinalBalance)} sub={`Enflasyon ${pct(inflation.value as number)} yıllık`} tone="warn" /> : null}
            </div>
            <GrowthChart rows={result.rows} />
            <Explain title="Yıl yıl tablo" defaultOpen={result.rows.length <= 10}>
              <div className="finance-table-wrap">
                <table className="finance-table compact">
                  <thead>
                    <tr><th>Yıl</th><th>Yatırılan</th><th>Faiz</th><th>Bakiye</th>{result.realFinalBalance !== null ? <th>Reel</th> : null}</tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.year}>
                        <td>{row.year}</td>
                        <td>{formatTry(row.deposited)}</td>
                        <td>{formatTry(row.interest)}</td>
                        <td>{formatTry(row.balance)}</td>
                        {row.realBalance !== null ? <td>{formatTry(row.realBalance)}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Explain>
          </>
        )}
        <Explain title="Nasıl hesaplanıyor?">
          <ul className="finance-list">
            <li>Aylık oran = yıllık oran / 12; faiz her ay bakiyeye eklenir (aylık bileşik).</li>
            <li>Aylık tutarın her ayın sonunda yatırıldığı varsayılır; başlangıç tutarı ilk günden faiz kazanır.</li>
            <li>Reel değer = bakiye / (1 + enflasyon)^yıl.</li>
          </ul>
        </Explain>
        <p className="finance-disclaimer">Tahmini hesaplamadır; gerçek getiri oranlara, vergilere ve ürün koşullarına göre değişir.</p>
      </FinanceCard>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Hedef
// ---------------------------------------------------------------------------------------------

function GoalTab({ draft, update }: { draft: Draft; update: (fields: Draft) => void }) {
  const hedef = str(draft, 'hedTutar');
  const yil = str(draft, 'hedYil', '5');
  const oran = str(draft, 'hedOran');
  const baslangic = str(draft, 'hedBaslangic');
  const bugunku = flag(draft, 'hedBugunku');
  const enflasyon = str(draft, 'enflasyon');

  const target = readAmount(hedef);
  const years = readCount(yil, 1, MAX_YEARS, 'Yıl');
  const rate = readPercent(oran, MAX_ANNUAL_RATE, 'Yıllık oran');
  const initial = readAmount(baslangic, true);
  const inflation = readPercent(enflasyon, MAX_ANNUAL_RATE, 'Enflasyon');
  const result = target.value !== null && years.value !== null && rate.value !== null && !initial.error
    ? calcRequiredMonthly({
      targetAmount: target.value,
      years: years.value,
      annualRatePercent: rate.value,
      initialAmount: initial.value ?? 0,
      inflationPercent: inflation.value,
      targetInTodayMoney: bugunku,
    })
    : null;

  return (
    <div className="finance-layout">
      <FinanceCard title="Hedefin" icon="target">
        <div className="finance-form-grid two">
          <Field label="Hedef tutar (TL)" error={target.error}>
            <AmountInput className="text-input home-input" value={hedef} onValueChange={(value) => update({ hedTutar: value })} placeholder="Örn: 1.000.000" />
          </Field>
          <Field label="Süre (yıl)" error={years.error}>
            <input className="text-input home-input" inputMode="numeric" value={yil} onChange={(event) => update({ hedYil: event.target.value })} placeholder="Örn: 5" />
          </Field>
          <Field label="Yıllık getiri oranı (%)" hint="Vergi/stopaj sonrası net oran." error={rate.error}>
            <input className="text-input home-input" inputMode="decimal" value={oran} onChange={(event) => update({ hedOran: event.target.value })} placeholder="Örn: 35" />
          </Field>
          <Field label="Elindeki birikim (TL) — opsiyonel" error={initial.error}>
            <AmountInput className="text-input home-input" value={baslangic} onValueChange={(value) => update({ hedBaslangic: value })} placeholder="Örn: 50.000" />
          </Field>
        </div>
        <InflationField value={enflasyon} error={inflation.error} onChange={(value) => update({ enflasyon: value })} />
        <label className="invest-check">
          <input type="checkbox" checked={bugunku} onChange={(event) => update({ hedBugunku: event.target.checked })} />
          <span>Hedef tutar bugünkü parayla (enflasyon kadar büyütülerek hesaplanır)</span>
        </label>
        {bugunku && inflation.value === null ? <Note>Bu seçenek için enflasyon beklentisi gir.</Note> : null}
        <div className="home-form-actions">
          <button type="button" className="secondary-btn home-btn" onClick={() => update({ hedTutar: '', hedOran: '', hedBaslangic: '' })}>Temizle</button>
        </div>
      </FinanceCard>

      <FinanceCard title="Sonuç" icon="calculator" className="finance-result">
        {!result ? (
          <p className="finance-muted">Hedef tutar, süre ve oranı girince gereken aylık birikim burada görünür.</p>
        ) : (
          <>
            <div className="finance-hero">
              <span>Her ay biriktirmen gereken</span>
              <strong>{formatTry(result.monthlyDeposit)}</strong>
              <small>{result.months} ay boyunca, ay sonlarında · hedef {formatTry(result.nominalTarget)}</small>
            </div>
            {result.alreadyReached ? <Note tone="info">Elindeki birikim bu oranla tek başına hedefe ulaşıyor ({formatTry(result.initialFutureValue)}).</Note> : null}
            <div className="finance-rows">
              <ResultRow label="Hedeflenen tutar (nominal)" value={formatTry(result.nominalTarget)} hint={bugunku && inflation.value !== null ? `Bugünkü ${formatTry(target.value as number)}, ${pct(inflation.value)} enflasyonla` : undefined} />
              {initial.value ? <ResultRow label="Elindeki birikimin vade sonu değeri" value={formatTry(result.initialFutureValue)} /> : null}
              <ResultRow label="Toplam yatıracağın" value={formatTry(result.totalDeposited)} />
              <ResultRow label="Faiz getirisi" value={formatTry(result.totalInterest)} tone="good" total />
              {result.realTarget !== null && !bugunku ? (
                <ResultRow label="Hedefin bugünkü parayla değeri" value={formatTry(result.realTarget)} tone="warn" hint={`Enflasyon ${pct(inflation.value as number)} yıllık`} />
              ) : null}
            </div>
          </>
        )}
        <Explain title="Nasıl hesaplanıyor?">
          <ul className="finance-list">
            <li>Gereken aylık tutar = (hedef − birikimin gelecekteki değeri) × i / ((1 + i)^n − 1); i = yıllık oran / 12, n = ay sayısı.</li>
            <li>Tutar kuruşa yukarı yuvarlanır, böylece plan hedefin altında kalmaz.</li>
          </ul>
        </Explain>
        <p className="finance-disclaimer">Tahmini hesaplamadır; gerçek getiri oranlara, vergilere ve ürün koşullarına göre değişir.</p>
      </FinanceCard>
    </div>
  );
}

export function YatirimPage() {
  const { draft, update } = useLocalDraft();
  const rawTab = str(draft, 'tab', 'mevduat');
  const tab: Tab = rawTab === 'birikim' || rawTab === 'hedef' ? rawTab : 'mevduat';
  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'mevduat', label: 'Vadeli mevduat' },
    { key: 'birikim', label: 'Düzenli birikim' },
    { key: 'hedef', label: 'Hedef' },
  ];
  return (
    <section className="finance-page invest-page">
      <div className="home-pill-row finance-tabs" role="tablist" aria-label="Yatırım hesaplayıcı">
        {tabs.map((item) => (
          <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={`home-pill${tab === item.key ? ' active' : ''}`} onClick={() => update({ tab: item.key })}>
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'mevduat' ? <DepositTab draft={draft} update={update} /> : null}
      {tab === 'birikim' ? <SavingsTab draft={draft} update={update} /> : null}
      {tab === 'hedef' ? <GoalTab draft={draft} update={update} /> : null}
    </section>
  );
}
