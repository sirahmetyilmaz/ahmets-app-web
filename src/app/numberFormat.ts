/**
 * Locale-aware number helpers for Turkish input/output.
 *
 * parseLocaleNumber rules (input is trimmed; spaces and a leading/trailing "₺"/"TL" are ignored):
 *  1. Empty string → NaN.
 *  2. Contains a comma → Turkish format: every "." is a thousands separator and the (single) ","
 *     is the decimal separator. "15.000,50" → 15000.5, "65,5" → 65.5. More than one comma → NaN.
 *  3. No comma, one or more dots:
 *     - If there are 2+ dots ("1.250.000") → all dots are thousands separators, but only when every
 *       group after the first has exactly 3 digits; otherwise NaN.
 *     - If there is exactly one dot, the part after it has exactly 3 digits and the part before it is
 *       a non-zero integer ("15.000", "1.500") → thousands separator → 15000, 1500.
 *       NOTE: this means "1.500" is read as 1500, not 1.5 (Turkish users type thousands this way).
 *       "0.500" is still read as 0.5 because a leading 0 cannot be a thousands group.
 *     - Otherwise the dot is a decimal point ("15000.5", "3.55", "65.25") → plain JS number.
 *  4. Anything left that is not a plain signed decimal number → NaN.
 */
export function parseLocaleNumber(value: string): number {
  if (typeof value !== 'string') return Number.NaN;
  let text = value.trim().replace(/\s+/g, '').replace(/^₺|₺$/g, '').replace(/TL$/i, '');
  if (!text) return Number.NaN;

  let sign = '';
  if (text[0] === '-' || text[0] === '+') {
    sign = text[0] === '-' ? '-' : '';
    text = text.slice(1);
  }
  if (!text) return Number.NaN;

  let normalized: string;
  const commaCount = (text.match(/,/g) || []).length;
  if (commaCount > 1) return Number.NaN;

  if (commaCount === 1) {
    const [intPart, decPart] = text.split(',');
    if (!/^\d*$/.test(decPart)) return Number.NaN;
    if (intPart.includes('.')) {
      // Dots before the comma must be well-formed thousands groups: "15.000,50".
      if (!/^\d{1,3}(\.\d{3})+$/.test(intPart)) return Number.NaN;
    } else if (!/^\d*$/.test(intPart)) {
      return Number.NaN;
    }
    if (!intPart && !decPart) return Number.NaN;
    normalized = `${intPart.replace(/\./g, '') || '0'}.${decPart || '0'}`;
  } else {
    const dotCount = (text.match(/\./g) || []).length;
    if (dotCount > 1) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(text)) return Number.NaN;
      normalized = text.replace(/\./g, '');
    } else if (dotCount === 1) {
      const [intPart, decPart] = text.split('.');
      if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart) || (!intPart && !decPart)) return Number.NaN;
      const looksLikeThousands = decPart.length === 3 && /^[1-9]\d{0,2}$/.test(intPart);
      normalized = looksLikeThousands ? `${intPart}${decPart}` : `${intPart || '0'}.${decPart || '0'}`;
    } else {
      if (!/^\d+$/.test(text)) return Number.NaN;
      normalized = text;
    }
  }

  const result = Number(`${sign}${normalized}`);
  return Number.isFinite(result) ? result : Number.NaN;
}

/**
 * For small decimal values (rates, percentages, grades): a single dot is always a decimal point,
 * so "4.250" is 4.25 (parseLocaleNumber would read it as 4250). A comma also works ("4,25").
 */
export function parseDecimalNumber(value: string): number {
  if (typeof value !== 'string') return Number.NaN;
  const text = value.trim().replace(/\s+/g, '').replace(/%$/, '');
  if (/^[+-]?\d*\.\d+$/.test(text) || /^[+-]?\d+\.?$/.test(text)) {
    const result = Number(text);
    return Number.isFinite(result) ? result : Number.NaN;
  }
  return parseLocaleNumber(text);
}

/**
 * Whole numbers only (days, installment counts): digits with optional surrounding spaces.
 * "15" → 15, "1.500" / "1,5" / "12a" / "" → NaN (parseInt("1.500") used to give 1).
 */
export function parseIntegerStrict(value: string): number {
  if (typeof value !== 'string') return Number.NaN;
  const text = value.trim();
  if (!/^\d{1,9}$/.test(text)) return Number.NaN;
  return Number(text);
}

/** Half-up rounding that ignores binary noise (1.005 → 1.01); never returns -0. */
export function roundHalfUp(value: number, fractionDigits = 2): number {
  if (!Number.isFinite(value)) return value;
  const factor = Math.pow(10, fractionDigits);
  const sign = value < 0 ? -1 : 1;
  const rounded = Math.round(Math.abs(value) * factor + 1e-7) / factor;
  return rounded === 0 ? 0 : sign * rounded;
}

const tryFormatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

/** "₺15.000,50" */
export function formatTry(amount: number): string {
  return tryFormatter.format(Number.isFinite(amount) ? roundHalfUp(amount, 2) : 0);
}

/** Turkish grouping/decimal separators, e.g. formatNumberTr(65.5, 2) → "65,50". */
export function formatNumberTr(value: number, fractionDigits?: number): string {
  if (!Number.isFinite(value)) return '--';
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: fractionDigits ?? 0,
    maximumFractionDigits: fractionDigits ?? 2,
  }).format(roundHalfUp(value, fractionDigits ?? 2));
}

/** "%3,25" style percent label (value already in percent units). */
export function formatPercentTr(value: number, fractionDigits = 2): string {
  return `%${formatNumberTr(value, fractionDigits)}`;
}

/**
 * Live formatting of a typed amount (Turkish): "1250000" → "1.250.000", "1250,5" → "1.250,5".
 * A dot typed at the end (English keypad) starts the decimals. Idempotent on its own output, and
 * parseLocaleNumber reads every result. KEEP IDENTICAL in web and mobile numberFormat.ts.
 */
export function formatAmountInput(raw: string, maxDecimals = 2): string {
  let text = String(raw ?? '').replace(/[^\d.,]/g, '');
  if (!text) return '';
  if (maxDecimals > 0 && text.endsWith('.') && !text.includes(',')) text = `${text.slice(0, -1)},`;
  const commaIndex = maxDecimals > 0 ? text.indexOf(',') : -1;
  let intPart = (commaIndex >= 0 ? text.slice(0, commaIndex) : text).replace(/\D/g, '');
  const fracPart = commaIndex >= 0 ? text.slice(commaIndex + 1).replace(/\D/g, '').slice(0, maxDecimals) : '';
  intPart = intPart.replace(/^0+(?=\d)/, '');
  if (!intPart && commaIndex >= 0) intPart = '0';
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return commaIndex >= 0 ? `${grouped},${fracPart}` : grouped;
}