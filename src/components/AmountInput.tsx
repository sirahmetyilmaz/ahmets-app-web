import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { formatAmountInput } from '../app/numberFormat';

type AmountInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'inputMode'> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Decimal places allowed after the comma (0 = whole numbers). */
  maxDecimals?: number;
};

/** Money / amount field that groups thousands with dots while typing ("1.250.000,50"), keeping the caret in place. */
export function AmountInput({ value, onValueChange, maxDecimals = 2, ...rest }: AmountInputProps) {
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    // Characters that survive formatting (digits, the decimal comma) before the caret.
    let significant = raw.slice(0, caret).replace(/[^\d,]/g, '').length;
    if (maxDecimals > 0 && raw.endsWith('.') && caret === raw.length && !raw.includes(',')) significant += 1;
    const next = formatAmountInput(raw, maxDecimals);
    onValueChange(next);
    requestAnimationFrame(() => {
      if (document.activeElement !== input) return;
      let position = 0;
      let seen = 0;
      while (position < next.length && seen < significant) {
        if (/[\d,]/.test(next[position])) seen += 1;
        position += 1;
      }
      try {
        input.setSelectionRange(position, position);
      } catch {
        // Some input types do not support selection; nothing to restore.
      }
    });
  };
  return <input {...rest} inputMode="decimal" value={formatAmountInput(value, maxDecimals)} onChange={handleChange} />;
}
