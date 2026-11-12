import { useMemo, useState, type ChangeEvent } from 'react';
import { formatTry } from '../../app/numberFormat';
import { Modal } from '../../components/Modal';
import { formatIsoDateTr, formatMonthIndexTr, type DebtCard, type DebtExpense } from '../finance/financeMath';
import { Field, Note } from '../finance/FinanceUi';
import {
  buildImportRows,
  categoryName,
  detectDelimiter,
  guessMapping,
  guessNegativeIsExpense,
  importRowsToExpenses,
  parseCsv,
  todayIsoLocal,
  type CsvDelimiter,
  type ImportMapping,
  type MoneyCategory,
} from './moneyCore';

const DELIMITERS: { value: CsvDelimiter; label: string }[] = [
  { value: ';', label: 'Noktalı virgül (;)' },
  { value: ',', label: 'Virgül (,)' },
  { value: '\t', label: 'Sekme (Tab)' },
];

const STATUS_LABEL = { ok: 'Eklenecek', duplicate: 'Zaten var', credit: 'İade / alacak', invalid: 'Okunamadı' } as const;

/** Statement (CSV) import into one debt-planner card. Nothing is written until "İçe aktar". */
export function ImportDialog({ card, categories, currentMonthIndex, onClose, onImport }: {
  card: DebtCard;
  categories: MoneyCategory[];
  currentMonthIndex: number;
  onClose: () => void;
  onImport: (expenses: DebtExpense[]) => void;
}) {
  const [text, setText] = useState('');
  const [fileError, setFileError] = useState('');
  const [delimiter, setDelimiter] = useState<CsvDelimiter | null>(null);
  const [mappingOverride, setMappingOverride] = useState<ImportMapping | null>(null);
  const [negativeOverride, setNegativeOverride] = useState<boolean | null>(null);
  const [target, setTarget] = useState<'auto' | number>('auto');
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set());
  const [categoryOverride, setCategoryOverride] = useState<Record<number, string>>({});

  const activeDelimiter = delimiter ?? detectDelimiter(text);
  const rows = useMemo(() => (text.trim() ? parseCsv(text, activeDelimiter) : []), [text, activeDelimiter]);
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const guessed = useMemo(() => guessMapping(rows), [rows]);
  const mapping = mappingOverride && Math.max(mappingOverride.date, mappingOverride.amount, mappingOverride.description) < width ? mappingOverride : guessed;
  const negativeIsExpense = negativeOverride ?? guessNegativeIsExpense(rows, mapping);
  const targetMonth = target === 'auto' ? null : target;
  const result = useMemo(
    () => buildImportRows(rows, mapping, { negativeIsExpense, statementDay: card.statementDay, existing: card.expenses, categories, targetMonthIndex: targetMonth }),
    [rows, mapping, negativeIsExpense, card.statementDay, card.expenses, categories, targetMonth],
  );
  const selected = result.filter((row) => row.status === 'ok' && !excluded.has(row.rowIndex));
  const total = selected.reduce((sum, row) => sum + row.amount, 0);
  const count = (status: keyof typeof STATUS_LABEL) => result.filter((row) => row.status === status).length;
  const expenseCategories = categories.filter((category) => category.kind === 'expense');

  const resetChoices = () => {
    setMappingOverride(null);
    setNegativeOverride(null);
    setExcluded(new Set());
    setCategoryOverride({});
  };

  const readFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setFileError('Dosya çok büyük (en fazla 3 MB).');
      return;
    }
    setFileError('');
    const read = (encoding: string) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file, encoding);
      });
    void (async () => {
      try {
        let content = await read('utf-8');
        // Turkish bank exports are often Windows-1254: re-read when UTF-8 shows broken characters.
        if (content.includes('�')) content = await read('windows-1254');
        setText(content);
        setDelimiter(null);
        resetChoices();
      } catch {
        setFileError('Dosya okunamadı.');
      }
    })();
  };

  const setColumn = (field: 'date' | 'description' | 'amount', value: number) => setMappingOverride({ ...mapping, [field]: value });
  const columnLabel = (index: number) => {
    const head = mapping.hasHeader ? rows[0]?.[index] : '';
    const sample = rows[mapping.hasHeader ? 1 : 0]?.[index] || '';
    return `${index + 1}. sütun${head ? ` · ${head}` : ''}${sample ? ` (${sample.slice(0, 18)})` : ''}`;
  };
  const months = Array.from({ length: 9 }, (_, index) => currentMonthIndex - 6 + index);

  const submit = () => {
    const chosen = result
      .filter((row) => row.status === 'ok' && !excluded.has(row.rowIndex))
      .map((row) => ({ ...row, categoryId: categoryOverride[row.rowIndex] ?? row.categoryId }));
    if (!chosen.length) return;
    onImport(importRowsToExpenses(chosen, targetMonth, todayIsoLocal()) as DebtExpense[]);
  };

  return (
    <Modal
      open
      title={`Ekstreden içe aktar · ${card.name}`}
      onClose={onClose}
      disableBackdropClose
      className="money-import-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit} disabled={!selected.length}>
            {selected.length ? `${selected.length} harcamayı içe aktar` : 'İçe aktar'}
          </button>
        </>
      )}
    >
      <div className="money-import">
        <p className="finance-muted">Bankanın ekstre CSV dosyasını seç ya da satırları yapıştır. Tarih (gg.aa.yyyy), açıklama ve tutar (1.234,56) sütunlarını eşleştir. Aynı tarih + tutar + açıklamalı harcamalar tekrar eklenmez.</p>
        <div className="money-import-source">
          <label className="secondary-btn home-btn slim money-file-btn">
            Dosya seç (.csv)
            <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={readFile} hidden />
          </label>
          {fileError ? <span className="finance-field-error" role="alert">{fileError}</span> : null}
        </div>
        <Field label="Ekstre metni" wide>
          <textarea
            className="text-input home-input money-import-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              resetChoices();
            }}
            placeholder={'Tarih;Açıklama;Tutar\n03.11.2026;MIGROS;1.234,56'}
            rows={5}
            spellCheck={false}
          />
        </Field>

        {rows.length ? (
          <>
            <div className="finance-form-grid two">
              <Field label="Ayraç">
                <select className="text-input home-input" value={activeDelimiter} onChange={(event) => { setDelimiter(event.target.value as CsvDelimiter); resetChoices(); }}>
                  {DELIMITERS.map((item) => <option key={item.label} value={item.value}>{item.label}</option>)}
                </select>
              </Field>
              <Field label="Hangi ekstreye?">
                <select className="text-input home-input" value={target === 'auto' ? 'auto' : String(target)} onChange={(event) => setTarget(event.target.value === 'auto' ? 'auto' : Number(event.target.value))}>
                  <option value="auto">Tarihe göre (otomatik)</option>
                  {months.map((month) => <option key={month} value={month}>{formatMonthIndexTr(month)}</option>)}
                </select>
              </Field>
              <Field label="Tarih sütunu">
                <select className="text-input home-input" value={mapping.date} onChange={(event) => setColumn('date', Number(event.target.value))}>
                  {Array.from({ length: width }, (_, index) => <option key={index} value={index}>{columnLabel(index)}</option>)}
                </select>
              </Field>
              <Field label="Açıklama sütunu">
                <select className="text-input home-input" value={mapping.description} onChange={(event) => setColumn('description', Number(event.target.value))}>
                  {Array.from({ length: width }, (_, index) => <option key={index} value={index}>{columnLabel(index)}</option>)}
                </select>
              </Field>
              <Field label="Tutar sütunu">
                <select className="text-input home-input" value={mapping.amount} onChange={(event) => setColumn('amount', Number(event.target.value))}>
                  {Array.from({ length: width }, (_, index) => <option key={index} value={index}>{columnLabel(index)}</option>)}
                </select>
              </Field>
              <div className="finance-field money-checks">
                <label><input type="checkbox" checked={mapping.hasHeader} onChange={(event) => setMappingOverride({ ...mapping, hasHeader: event.target.checked })} /> İlk satır başlık</label>
                <label><input type="checkbox" checked={negativeIsExpense} onChange={(event) => setNegativeOverride(event.target.checked)} /> Eksi (−) tutarlar harcama</label>
              </div>
            </div>

            <div className="finance-table-wrap">
              <table className="finance-table compact">
                <caption>İlk satırlar</caption>
                <tbody>
                  {rows.slice(0, 4).map((row, rowIndex) => (
                    <tr key={rowIndex}>{Array.from({ length: width }, (_, index) => <td key={index}>{row[index] || ''}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Note tone={selected.length ? 'info' : 'warn'}>
              {selected.length} harcama ({formatTry(total)}) eklenecek
              {count('duplicate') ? ` · ${count('duplicate')} zaten var` : ''}
              {count('credit') ? ` · ${count('credit')} iade/alacak atlandı` : ''}
              {count('invalid') ? ` · ${count('invalid')} satır okunamadı` : ''}
            </Note>

            <ul className="finance-line-list money-import-rows">
              {result.slice(0, 200).map((row) => {
                const ok = row.status === 'ok';
                const checked = ok && !excluded.has(row.rowIndex);
                return (
                  <li key={row.rowIndex} className={ok ? undefined : 'money-row-muted'}>
                    <span>
                      <label className="money-row-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!ok}
                          onChange={() =>
                            setExcluded((current) => {
                              const next = new Set(current);
                              if (next.has(row.rowIndex)) next.delete(row.rowIndex);
                              else next.add(row.rowIndex);
                              return next;
                            })
                          }
                        />
                        {row.title}
                      </label>
                      <small>
                        {row.date ? formatIsoDateTr(row.date) : 'tarih yok'}
                        {row.monthIndex !== null ? ` · ${formatMonthIndexTr(row.monthIndex)} ekstresi` : ''} · {STATUS_LABEL[row.status]}
                      </small>
                      {ok ? (
                        <select
                          className="text-input home-input money-row-category"
                          value={categoryOverride[row.rowIndex] ?? row.categoryId ?? ''}
                          onChange={(event) => setCategoryOverride((current) => ({ ...current, [row.rowIndex]: event.target.value }))}
                          aria-label="Kategori"
                        >
                          <option value="">Kategorisiz</option>
                          {expenseCategories.map((category) => <option key={category.id} value={category.id}>{categoryName(categories, category.id)}</option>)}
                        </select>
                      ) : null}
                    </span>
                    <strong>{formatTry(row.amount)}</strong>
                  </li>
                );
              })}
            </ul>
            {result.length > 200 ? <p className="finance-muted">İlk 200 satır gösteriliyor; hepsi içe aktarılır.</p> : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
