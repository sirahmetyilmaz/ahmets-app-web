import { useId, type ReactNode } from 'react';
import { ToolIcon, type IconName } from '../../app/shared';
import { formatNumberTr, formatTry } from '../../app/numberFormat';
import { formatIsoDateTr, minPaymentTiers, type CardRateInfo, type MinPaymentRule, type RateTier } from './financeMath';

/** Card shell matching the Anasayfa cards (title row + optional actions). */
export function FinanceCard({ title, icon, actions, className, children }: { title: string; icon: IconName; actions?: ReactNode; className?: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <div className={`card home-card finance-card ${className || ''}`.trim()} role="region" aria-labelledby={titleId}>
      <div className="home-card-head">
        <h2 className="home-card-title" id={titleId}>
          <span className="card-title-icon"><ToolIcon name={icon} className="tool-icon" /></span>
          <span>{title}</span>
        </h2>
        {actions ? <div className="home-card-head-actions">{actions}</div> : null}
      </div>
      <div className="home-card-body">{children}</div>
    </div>
  );
}

/** Labelled input wrapper: label, optional hint and inline error. */
export function Field({ label, hint, error, children, wide }: { label: string; hint?: string; error?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`finance-field${wide ? ' wide' : ''}${error ? ' has-error' : ''}`}>
      <span className="finance-field-label">{label}</span>
      {children}
      {error ? <span className="finance-field-error" role="alert">{error}</span> : hint ? <span className="finance-field-hint">{hint}</span> : null}
    </label>
  );
}

export function ResultRow({ label, value, tone, total, hint }: { label: ReactNode; value: ReactNode; tone?: 'good' | 'warn' | 'bad'; total?: boolean; hint?: ReactNode }) {
  return (
    <div className={`finance-row${total ? ' total' : ''}${tone ? ` ${tone}` : ''}`}>
      <span>
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
      <strong>{value}</strong>
    </div>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'accent' | 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`finance-kpi${tone ? ` ${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub ? <small>{sub}</small> : null}
    </div>
  );
}

/** Collapsible explanation block. */
export function Explain({ title, children, defaultOpen }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="finance-explain" open={defaultOpen}>
      <summary>
        <span>{title}</span>
        <span className="finance-explain-chevron" aria-hidden="true">▾</span>
      </summary>
      <div className="finance-explain-body">{children}</div>
    </details>
  );
}

export function Note({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode }) {
  return <div className={`finance-note ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>{children}</div>;
}

export const formatRate = (value: number) => `%${formatNumberTr(value, 2)}`;

export function describeTierRange(tiers: RateTier[], index: number): string {
  const tier = tiers[index];
  const from = index > 0 ? tiers[index - 1].maxDebt : null;
  if (!tier) return '';
  if (from === null && tier.maxDebt === null) return 'Tüm borç tutarları';
  if (from === null) return `${formatTry(tier.maxDebt as number)} ve altı`;
  if (tier.maxDebt === null) return `${formatTry(from)} üzeri`;
  return `${formatTry(from)} – ${formatTry(tier.maxDebt)}`;
}

const formatFetchedAt = (value: string | null) => {
  if (!value) return 'hiç güncellenmedi';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'bilinmiyor';
  return date.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export function describeRateSource(info: CardRateInfo): string {
  return info.rateSource === 'tcmb'
    ? `TCMB azami oranları${info.effectiveDate ? ` · yürürlük ${formatIsoDateTr(info.effectiveDate)}` : ''}`
    : 'Varsayılan oranlar (TCMB verisi alınamadı)';
}

/** Card-limit bracket as text: "100.000 TL ve altı", "100.000 TL – 200.000 TL", "200.000 TL üzeri". */
export function describeLimitBand(from: number | null, to: number | null): string {
  if (from === null && to === null) return 'tüm limitler';
  if (from === null) return `${formatTry(to as number)} ve altı`;
  if (to === null) return `${formatTry(from)} üzeri`;
  return `${formatTry(from)} – ${formatTry(to)}`;
}

/** "limit 100.000 TL ve altı %20, 100.000 TL – 200.000 TL %30, 200.000 TL üzeri %40" */
export function describeMinPaymentTiers(rule: MinPaymentRule): string {
  let previous: number | null = null;
  return `limit ${minPaymentTiers(rule).map((tier) => {
    const text = `${describeLimitBand(previous, tier.maxLimit)} %${formatNumberTr(tier.ratePercent)}`;
    previous = tier.maxLimit;
    return text;
  }).join(', ')}`;
}

export function describeRule(info: CardRateInfo): string {
  const rule = info.minPaymentRule;
  return `${rule.source} · ${formatIsoDateTr(rule.effectiveDate)} · ${describeMinPaymentTiers(rule)}`;
}

/** Source/date of rates and the minimum-payment rule, plus the refresh button. */
export function RateInfoPanel({
  info,
  loading,
  message,
  onRefresh,
  showRule = true,
  showRates = true,
  activeTierIndex,
}: {
  info: CardRateInfo;
  loading: boolean;
  message: string;
  onRefresh: () => void;
  showRule?: boolean;
  showRates?: boolean;
  activeTierIndex?: number;
}) {
  return (
    <div className="finance-rate-panel">
      <div className="finance-chip-row">
        {showRates ? (
          <span className={`finance-chip ${info.rateSource === 'tcmb' ? 'ok' : 'warn'}`}>{describeRateSource(info)}</span>
        ) : null}
        {showRule ? (
          <span className={`finance-chip ${info.ruleSource === 'worker' ? 'ok' : 'info'}`}>
            Asgari ödeme kuralı: {describeRule(info)}{info.ruleSource === 'worker' ? '' : ' (uygulama varsayılanı)'}
          </span>
        ) : null}
      </div>
      <div className="finance-rate-actions">
        <button type="button" className="secondary-btn home-btn slim" onClick={onRefresh} disabled={loading} aria-busy={loading}>
          <ToolIcon name="refresh" className="tool-icon" /> {loading ? 'Alınıyor...' : 'Güncel kuralları/oranları çek'}
        </button>
        <span className="finance-muted" aria-live="polite">{message || `Son güncelleme: ${formatFetchedAt(info.fetchedAt)}`}</span>
      </div>
      {showRates ? (
        <Explain title="Faiz kademeleri (TCMB, ekstre borcuna göre)">
          <div className="finance-table-wrap">
            <table className="finance-table compact">
              <thead>
                <tr><th>Dönem borcu</th><th>Akdi (aylık)</th><th>Gecikme (aylık)</th></tr>
              </thead>
              <tbody>
                {info.tiers.map((tier, index) => (
                  <tr key={index} className={index === activeTierIndex ? 'active' : undefined}>
                    <td>{describeTierRange(info.tiers, index)}{index === activeTierIndex ? ' ← uygulanan' : ''}</td>
                    <td>{formatRate(tier.monthlyContractRate)}</td>
                    <td>{formatRate(tier.monthlyDelayRate)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Nakit avans</td>
                  <td>{formatRate(info.monthlyCashAdvanceRate)}</td>
                  <td>{info.monthlyCashAdvanceDelayRate ? formatRate(info.monthlyCashAdvanceDelayRate) : '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="finance-muted">Bankalar bu azami oranların altında faiz uygulayabilir. Vergiler: KKDF %15 + BSMV %15 (faizin %30’u).</p>
        </Explain>
      ) : null}
    </div>
  );
}

export const DISCLAIMER = 'Tahmini hesaplamadır, bankanızın ekstresi esastır.';

export function Disclaimer() {
  return <p className="finance-disclaimer">{DISCLAIMER} Faiz oranları ve vergiler mevzuata göre değişebilir.</p>;
}
