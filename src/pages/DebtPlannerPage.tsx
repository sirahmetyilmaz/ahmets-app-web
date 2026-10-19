import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson, ToolIcon } from '../app/shared';
import { formatNumberTr, formatTry, parseIntegerStrict, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { useCardRateInfo } from './finance/cardRates';
import {
  calcCardPeriod,
  calcMinimumPayment,
  calcNextMonth,
  createId,
  currentStatementMonthIndex,
  daysInMonth,
  dueDateForStatement,
  formatIsoDateTr,
  formatMonthIndexTr,
  MAX_INSTALLMENTS,
  monthFromIndex,
  normalizeDebtPlanner,
  parseUserDate,
  pickRateTier,
  simulatePayoff,
  summarizePlanner,
  toIsoDate,
  type CardRateInfo,
  type DebtCard,
  type DebtExpense,
  type DebtPlannerState,
} from './finance/financeMath';
import { DISCLAIMER, Explain, Field, FinanceCard, formatRate, Kpi, Note, RateInfoPanel, ResultRow, describeTierRange } from './finance/FinanceUi';

const DEBT_PLANNER_KEY = '@Finance:debtPlanner';

const amountText = (value: number | undefined) => (value === undefined || value === null ? '' : formatNumberTr(value));

function readMoney(text: string, { required, allowZero }: { required?: boolean; allowZero?: boolean } = {}): { value: number | null; error?: string } {
  if (!text.trim()) return required ? { value: null, error: 'Bu alan gerekli.' } : { value: null };
  const value = parseLocaleNumber(text);
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0) || value > 1e10) return { value: null, error: 'Geçerli bir tutar girin (örn. 12.500,75).' };
  return { value };
}

function readDay(text: string): { value: number | null; error?: string } {
  if (!text.trim()) return { value: null };
  const value = parseIntegerStrict(text);
  if (!Number.isFinite(value) || value < 1 || value > 31) return { value: null, error: '1–31 arası bir gün girin.' };
  return { value };
}

/** A date that falls into the statement of `monthIndex` (today when it is the open statement). */
function defaultDateForPeriod(card: DebtCard, monthIndex: number, today: string, currentIndex: number): string {
  if (monthIndex === currentIndex) return today;
  const { year, month } = monthFromIndex(monthIndex);
  const day = card.statementDay ? Math.min(card.statementDay, daysInMonth(year, month)) : 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function DebtPlannerPage() {
  const { showToast } = useToast();
  const rates = useCardRateInfo();
  const [planner, setPlanner] = useState<DebtPlannerState>(() => normalizeDebtPlanner(loadJson<unknown>(DEBT_PLANNER_KEY, {})));
  const [cardDialog, setCardDialog] = useState<{ mode: 'add' } | { mode: 'edit'; card: DebtCard } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DebtCard | null>(null);
  const today = toIsoDate(new Date());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (not the initial normalized read), so opening the page never syncs.
  // StrictMode-safe: compared with the last saved JSON instead of a one-shot "first save" flag.
  const markPlannerSaved = usePersistOnChange(DEBT_PLANNER_KEY, planner);

  // An undo applied from storage after this page instance was replaced: reload the live state.
  useStorageRestoreListener([DEBT_PLANNER_KEY], () => {
    const next = normalizeDebtPlanner(loadJson<unknown>(DEBT_PLANNER_KEY, {}));
    markPlannerSaved(next);
    setPlanner(next);
  });

  /**
   * Live state while this page is mounted; a late "Geri al" whose page instance is gone goes to
   * storage instead (the live page reloads). Never writes over a stored value that is unreadable.
   */
  const applyPlannerUpdate = (producer: (current: DebtPlannerState) => DebtPlannerState) => {
    if (mountedRef.current) {
      setPlanner(producer);
      return;
    }
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(DEBT_PLANNER_KEY);
    } catch {
      return;
    }
    const parsed = loadJson<unknown>(DEBT_PLANNER_KEY, null);
    if (raw && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) {
      showToast({ message: 'Kayıtlı borç planı okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(DEBT_PLANNER_KEY, producer(normalizeDebtPlanner(parsed || {})));
    notifyStorageRestored(DEBT_PLANNER_KEY);
  };

  const updateCard = (cardId: string, producer: (card: DebtCard) => DebtCard) => {
    applyPlannerUpdate((current) => ({ ...current, cards: current.cards.map((card) => (card.id === cardId ? producer(card) : card)) }));
  };

  const setPlannedPayment = (cardId: string, value: number | null) => {
    setPlanner((current) => {
      const plannedPayments = { ...(current.plannedPayments || {}) };
      if (value === null) delete plannedPayments[cardId];
      else plannedPayments[cardId] = value;
      return { ...current, plannedPayments };
    });
  };

  const deleteCard = (card: DebtCard) => {
    const index = planner.cards.findIndex((item) => item.id === card.id);
    setPlanner((current) => ({ ...current, cards: current.cards.filter((item) => item.id !== card.id) }));
    // Undo re-inserts only this card, so edits made meanwhile on other cards are kept.
    const restore = () =>
      applyPlannerUpdate((current) => {
        if (current.cards.some((item) => item.id === card.id)) return current;
        const cards = [...current.cards];
        cards.splice(Math.min(Math.max(index, 0), cards.length), 0, card);
        return { ...current, cards };
      });
    showToast({ message: `“${card.name}” silindi.`, tone: 'info', action: { label: 'Geri al', onAction: restore } });
  };

  const moveCard = (cardId: string, direction: -1 | 1) => {
    setPlanner((current) => {
      const index = current.cards.findIndex((card) => card.id === cardId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.cards.length) return current;
      const cards = [...current.cards];
      [cards[index], cards[target]] = [cards[target], cards[index]];
      return { ...current, cards };
    });
  };

  const summaryRows = planner.cards.map((card) => {
    const currentIndex = currentStatementMonthIndex(card, today);
    const period = calcCardPeriod(card, currentIndex, currentIndex);
    return { card, period, minimum: calcMinimumPayment(period.statementDebt, card.limit, rates.info.minPaymentRule).amount };
  });
  const summary = summarizePlanner(summaryRows);

  return (
    <section className="finance-page">
      <div className="finance-kpis wide">
        <Kpi label="Toplam ekstre borcu" value={formatTry(summary.totalStatementDebt)} sub={`${planner.cards.length} kart · açık ekstreler`} tone="accent" />
        <Kpi label="Toplam asgari ödeme" value={formatTry(summary.totalMinimum)} sub="Kartların güncel kuralına göre" />
        <Kpi label="Toplam limit" value={formatTry(summary.totalLimit)} sub={`Kullanılan ${formatTry(summary.totalUsed)} (taksitler dahil)`} />
        <Kpi
          label="Limit kullanımı"
          value={summary.utilizationPercent === null ? '--' : `%${formatNumberTr(summary.utilizationPercent, 1)}`}
          sub={summary.utilizationPercent !== null && summary.utilizationPercent > 100 ? 'Limit aşımı var' : 'Kullanılan / toplam limit'}
          tone={summary.utilizationPercent !== null && summary.utilizationPercent > 80 ? 'warn' : undefined}
        />
      </div>

      <FinanceCard
        title="Kartlarım"
        icon="card"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setCardDialog({ mode: 'add' })}>+ Kart ekle</button>}
      >
        <Note tone="info">{DISCLAIMER} Harcamaları tek tek ya da tek toplam olarak gir; taksitli harcamaların her ay düşen payı ilgili ekstreye eklenir.</Note>
        <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} />
        {planner.cards.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz kart yok</strong>
            <span>Kart ekleyip limitini, hesap kesim ve son ödeme gününü gir; ardından harcamalarını ekle.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setCardDialog({ mode: 'add' })}>İlk kartı ekle</button></div>
          </div>
        ) : null}
      </FinanceCard>

      {planner.cards.map((card, index) => (
        <DebtCardPanel
          key={card.id}
          card={card}
          info={rates.info}
          today={today}
          plannedPayment={planner.plannedPayments?.[card.id]}
          isFirst={index === 0}
          isLast={index === planner.cards.length - 1}
          onMove={(direction) => moveCard(card.id, direction)}
          onEdit={() => setCardDialog({ mode: 'edit', card })}
          onDelete={() => (card.expenses.length ? setConfirmDelete(card) : deleteCard(card))}
          onChange={(producer) => updateCard(card.id, producer)}
          onPlannedPaymentChange={(value) => setPlannedPayment(card.id, value)}
          onDeletedExpense={(expense, restore) =>
            showToast({ message: `“${expense.title}” silindi.`, action: { label: 'Geri al', onAction: restore } })
          }
        />
      ))}

      <Modal
        open={confirmDelete !== null}
        title="Kart silinsin mi?"
        onClose={() => setConfirmDelete(null)}
        actions={
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmDelete(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmDelete) deleteCard(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              Sil
            </button>
          </>
        }
      >
        <p>“{confirmDelete?.name}” kartı ve {confirmDelete?.expenses.length} harcaması silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>

      {cardDialog ? (
        <CardDialog
          initial={cardDialog.mode === 'edit' ? cardDialog.card : null}
          onClose={() => setCardDialog(null)}
          onSave={(values) => {
            if (cardDialog.mode === 'edit') {
              updateCard(cardDialog.card.id, (card) => applyCardValues(card, values));
            } else {
              setPlanner((current) => ({ ...current, cards: [...current.cards, applyCardValues({ id: createId('card'), name: '', limit: 0, expenses: [] }, values)] }));
            }
            setCardDialog(null);
          }}
        />
      ) : null}
    </section>
  );
}

type CardFormValues = { name: string; limit: number; carriedBalance: number | null; statementDay: number | null; dueDay: number | null };

function applyCardValues(card: DebtCard, values: CardFormValues): DebtCard {
  const next: DebtCard = { ...card, name: values.name, limit: values.limit };
  if (values.carriedBalance && values.carriedBalance > 0) next.carriedBalance = values.carriedBalance;
  else delete next.carriedBalance;
  if (values.statementDay) next.statementDay = values.statementDay;
  else delete next.statementDay;
  if (values.dueDay) next.dueDay = values.dueDay;
  else delete next.dueDay;
  return next;
}

function CardDialog({ initial, onClose, onSave }: { initial: DebtCard | null; onClose: () => void; onSave: (values: CardFormValues) => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [limit, setLimit] = useState(amountText(initial?.limit || undefined));
  const [carried, setCarried] = useState(amountText(initial?.carriedBalance));
  const [statementDay, setStatementDay] = useState(initial?.statementDay ? String(initial.statementDay) : '');
  const [dueDay, setDueDay] = useState(initial?.dueDay ? String(initial.dueDay) : '');
  const [submitted, setSubmitted] = useState(false);

  const limitValue = readMoney(limit, { required: true });
  const carriedValue = readMoney(carried, { allowZero: true });
  const statementValue = readDay(statementDay);
  const dueValue = readDay(dueDay);
  const nameError = name.trim() ? undefined : 'Kart adı gerekli.';
  const valid = !nameError && limitValue.value !== null && !carriedValue.error && !statementValue.error && !dueValue.error;

  const submit = () => {
    setSubmitted(true);
    if (!valid) return;
    onSave({ name: name.trim().slice(0, 80), limit: limitValue.value as number, carriedBalance: carriedValue.value, statementDay: statementValue.value, dueDay: dueValue.value });
  };

  return (
    <Modal
      open
      title={initial ? 'Kartı düzenle' : 'Kart ekle'}
      onClose={onClose}
      disableBackdropClose
      actions={
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Kaydet</button>
        </>
      }
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Kart adı" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Bonus" autoFocus />
        </Field>
        <Field label="Kart limiti (TL)" error={submitted || limit ? limitValue.error : undefined}>
          <input className="text-input home-input" inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} placeholder="Örn: 85.000" />
        </Field>
        <Field label="Hesap kesim günü (opsiyonel)" hint="Bu günden sonraki harcamalar sonraki ekstreye yazılır." error={statementValue.error}>
          <input className="text-input home-input" inputMode="numeric" value={statementDay} onChange={(event) => setStatementDay(event.target.value)} placeholder="Örn: 15" />
        </Field>
        <Field label="Son ödeme günü (opsiyonel)" error={dueValue.error}>
          <input className="text-input home-input" inputMode="numeric" value={dueDay} onChange={(event) => setDueDay(event.target.value)} placeholder="Örn: 25" />
        </Field>
        <Field label="Devreden bakiye (opsiyonel, TL)" hint="Önceki aydan kalan ve açık ekstreye eklenecek borç." error={carriedValue.error} wide>
          <input className="text-input home-input" inputMode="decimal" value={carried} onChange={(event) => setCarried(event.target.value)} placeholder="Örn: 2.500" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

type CardPanelProps = {
  card: DebtCard;
  info: CardRateInfo;
  today: string;
  plannedPayment: number | undefined;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
  onChange: (producer: (card: DebtCard) => DebtCard) => void;
  onPlannedPaymentChange: (value: number | null) => void;
  onDeletedExpense: (expense: DebtExpense, restore: () => void) => void;
};

function DebtCardPanel({ card, info, today, plannedPayment, isFirst, isLast, onMove, onEdit, onDelete, onChange, onPlannedPaymentChange, onDeletedExpense }: CardPanelProps) {
  const currentIndex = currentStatementMonthIndex(card, today);
  const [offset, setOffset] = useState(0);
  const monthIndex = currentIndex + offset;
  const period = useMemo(() => calcCardPeriod(card, monthIndex, currentIndex), [card, monthIndex, currentIndex]);
  const minimum = calcMinimumPayment(period.statementDebt, card.limit, info.minPaymentRule);
  const tier = pickRateTier(info.tiers, period.statementDebt);
  const [paymentText, setPaymentText] = useState(() => amountText(plannedPayment));
  const payment = readMoney(paymentText, { allowZero: true });
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const [editingExpense, setEditingExpense] = useState<DebtExpense | null>(null);

  useEffect(() => {
    if (payment.error) return;
    if ((payment.value ?? undefined) !== plannedPayment) onPlannedPaymentChange(payment.value);
    // Only the typed text drives the stored value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentText]);

  const planned = payment.value !== null && period.statementDebt > 0
    ? calcNextMonth({ debt: period.statementDebt, payment: payment.value, minPayment: minimum.amount, tier: tier.tier })
    : null;
  const unpaid = period.statementDebt > 0 ? calcNextMonth({ debt: period.statementDebt, payment: 0, minPayment: minimum.amount, tier: tier.tier }) : null;
  const payoff = payment.value !== null && payment.value > 0
    ? simulatePayoff({ startBalance: period.statementDebt, monthlyPayment: payment.value, limit: card.limit, rule: info.minPaymentRule, tiers: info.tiers, futureCharges: period.futureCharges })
    : null;
  const usagePercent = card.limit > 0 ? (period.usedLimit / card.limit) * 100 : null;
  const dueDate = dueDateForStatement(card, monthIndex);

  const saveExpense = (expense: DebtExpense) => {
    onChange((current) => {
      const exists = current.expenses.some((item) => item.id === expense.id);
      return { ...current, expenses: exists ? current.expenses.map((item) => (item.id === expense.id ? expense : item)) : [...current.expenses, expense] };
    });
    setEditingExpense(null);
  };

  const deleteExpense = (expense: DebtExpense) => {
    const index = card.expenses.findIndex((item) => item.id === expense.id);
    onChange((current) => ({ ...current, expenses: current.expenses.filter((item) => item.id !== expense.id) }));
    onDeletedExpense(expense, () =>
      onChange((current) => {
        if (current.expenses.some((item) => item.id === expense.id)) return current;
        const expenses = [...current.expenses];
        expenses.splice(Math.min(Math.max(index, 0), expenses.length), 0, expense);
        return { ...current, expenses };
      })
    );
  };

  return (
    <FinanceCard
      title={card.name}
      icon="card"
      className="finance-debt-card"
      actions={
        <>
          <button type="button" className="home-icon-btn" onClick={() => onMove(-1)} disabled={isFirst} aria-label={`${card.name} kartını yukarı taşı`}>↑</button>
          <button type="button" className="home-icon-btn" onClick={() => onMove(1)} disabled={isLast} aria-label={`${card.name} kartını aşağı taşı`}>↓</button>
          <button type="button" className="secondary-btn home-btn slim" onClick={onEdit}>Düzenle</button>
          <button type="button" className="home-icon-btn subtle-danger" onClick={onDelete} aria-label={`${card.name} kartını sil`}><ToolIcon name="trash" className="tool-icon" /></button>
        </>
      }
    >
      <div className="finance-card-meta">
        <span>Limit {formatTry(card.limit)}</span>
        {card.statementDay ? <span>Hesap kesim: her ayın {card.statementDay}’i</span> : <span>Hesap kesim günü yok (takvim ayı)</span>}
        {card.dueDay ? <span>Son ödeme: {dueDate ? formatIsoDateTr(dueDate) : `her ayın ${card.dueDay}’i`}</span> : null}
      </div>

      <div className="finance-usage" aria-label="Limit kullanımı">
        <div className="finance-usage-bar"><span style={{ width: `${Math.min(100, Math.max(0, usagePercent ?? 0))}%` }} className={usagePercent !== null && usagePercent > 100 ? 'over' : usagePercent !== null && usagePercent > 80 ? 'high' : undefined} /></div>
        <span className="finance-muted">
          Kullanılan {formatTry(period.usedLimit)} / {formatTry(card.limit)}{usagePercent !== null ? ` (%${formatNumberTr(usagePercent, 1)})` : ''} · kullanılabilir {formatTry(period.availableLimit)}
        </span>
      </div>

      <div className="finance-period-nav" role="group" aria-label="Ekstre dönemi">
        <button type="button" className="home-icon-btn" onClick={() => setOffset((value) => value - 1)} aria-label="Önceki ekstre">‹</button>
        <strong>{formatMonthIndexTr(monthIndex)} ekstresi</strong>
        <button type="button" className="home-icon-btn" onClick={() => setOffset((value) => value + 1)} aria-label="Sonraki ekstre">›</button>
        {offset !== 0 ? <button type="button" className="home-text-btn" onClick={() => setOffset(0)}>Açık ekstreye dön</button> : <span className="finance-chip info">Açık ekstre</span>}
      </div>

      <div className="finance-debt-grid">
        <div className="finance-debt-col">
          <h3 className="finance-subtitle">Bu ekstredeki kalemler</h3>
          {period.lines.length === 0 && period.carried === 0 ? <p className="home-empty-line">Bu döneme düşen harcama yok.</p> : null}
          <ul className="finance-line-list">
            {period.carried > 0 ? (
              <li><span>Devreden bakiye</span><strong>{formatTry(period.carried)}</strong></li>
            ) : null}
            {period.lines.map((line) => (
              <li key={line.expense.id}>
                <span>
                  {line.expense.title}
                  <small>{formatIsoDateTr(line.expense.date)}{line.installmentCount > 1 ? ` · ${line.installmentNo}/${line.installmentCount}. taksit (${formatTry(line.expense.amount)})` : ''}</small>
                </span>
                <strong>{formatTry(line.share)}</strong>
                <span className="finance-line-actions">
                  <button type="button" className="home-text-btn" onClick={() => setEditingExpense(line.expense)}>Düzenle</button>
                  <button type="button" className="home-text-btn danger-text" onClick={() => deleteExpense(line.expense)}>Sil</button>
                </span>
              </li>
            ))}
          </ul>
          <ResultRow label="Ekstre borcu" value={formatTry(period.statementDebt)} total />
          {period.futureInstallmentTotal > 0 ? <p className="finance-muted">Sonraki ekstrelere kalan taksitler: {formatTry(period.futureInstallmentTotal)}</p> : null}

          <ExpenseForm
            key={editingExpense ? editingExpense.id : `new-${monthIndex}`}
            initial={editingExpense}
            defaultDate={defaultDateForPeriod(card, monthIndex, today, currentIndex)}
            onCancel={editingExpense ? () => setEditingExpense(null) : undefined}
            onSave={saveExpense}
          />

          <button type="button" className="home-text-btn" onClick={() => setShowAllExpenses((value) => !value)} aria-expanded={showAllExpenses}>
            {showAllExpenses ? 'Tüm harcamaları gizle' : `Tüm harcamalar (${card.expenses.length})`}
          </button>
          {showAllExpenses ? (
            <div className="finance-table-wrap">
              <table className="finance-table compact finance-stack-table">
                <thead><tr><th>Harcama</th><th>Tarih</th><th>Tutar</th><th>Taksit</th><th><span className="sr-only">İşlem</span></th></tr></thead>
                <tbody>
                  {[...card.expenses].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map((expense) => (
                    <tr key={expense.id}>
                      <th scope="row">{expense.title}</th>
                      {/* data-label: column name shown in the stacked phone layout (finance.css). */}
                      <td data-label="Tarih">{formatIsoDateTr(expense.date)}</td>
                      <td data-label="Tutar">{formatTry(expense.amount)}</td>
                      <td data-label="Taksit">{expense.installments ? `${expense.installments} ay` : 'Tek çekim'}</td>
                      <td className="finance-line-actions">
                        <button type="button" className="home-text-btn" onClick={() => setEditingExpense(expense)}>Düzenle</button>
                        <button type="button" className="home-text-btn danger-text" onClick={() => deleteExpense(expense)}>Sil</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        <div className="finance-debt-col">
          <h3 className="finance-subtitle">Ödeme planı</h3>
          <div className="finance-kpis">
            <Kpi label="Asgari ödeme" value={formatTry(minimum.amount)} sub={`%${formatNumberTr(minimum.ratePercent)} · ${info.minPaymentRule.source}`} tone="accent" />
            <Kpi label="Faiz kademesi" value={formatRate(tier.tier.monthlyContractRate)} sub={`${describeTierRange(info.tiers, tier.index)} · gecikme ${formatRate(tier.tier.monthlyDelayRate)}`} />
          </div>
          {minimum.overLimit > 0 ? <Note tone="warn">Borç limiti {formatTry(minimum.overLimit)} aşıyor; banka limit aşımını asgariye ekleyebilir.</Note> : null}
          <Field label="Planlanan aylık ödeme (TL)" hint="Bu ay ve sonraki aylarda ödemeyi düşündüğün sabit tutar." error={payment.error}>
            <input className="text-input home-input" inputMode="decimal" value={paymentText} onChange={(event) => setPaymentText(event.target.value)} placeholder={`Örn: ${formatNumberTr(Math.ceil(minimum.amount))}`} />
          </Field>
          <div className="home-pill-row">
            <button type="button" className="home-pill" onClick={() => setPaymentText(amountText(minimum.amount))} disabled={period.statementDebt <= 0}>Asgari</button>
            <button type="button" className="home-pill" onClick={() => setPaymentText(amountText(period.statementDebt))} disabled={period.statementDebt <= 0}>Tamamı</button>
            {paymentText ? <button type="button" className="home-pill" onClick={() => setPaymentText('')}>Temizle</button> : null}
          </div>

          {planned ? (
            <div className="finance-rows">
              <ResultRow label="Ödeme" value={formatTry(planned.payment)} />
              <ResultRow label="Kalan borç" value={formatTry(planned.remaining)} />
              <ResultRow label="Gelecek ay faiz" value={formatTry(planned.interest)} hint={planned.unpaidMinimum > 0 ? `Gecikme ${formatTry(planned.delayInterest)} + akdi ${formatTry(planned.contractInterest)}` : `Akdi ${formatRate(tier.tier.monthlyContractRate)}`} />
              <ResultRow label="KKDF + BSMV" value={formatTry(planned.kkdf + planned.bsmv)} />
              <ResultRow label="Gelecek ay devreden" value={formatTry(planned.nextBalance)} total tone={planned.unpaidMinimum > 0 ? 'bad' : undefined} />
              {planned.unpaidMinimum > 0 ? <Note tone="bad">Ödeme asgarinin {formatTry(planned.unpaidMinimum)} altında: bu kısma gecikme faizi işler ve kart kullanımı kısıtlanabilir.</Note> : null}
            </div>
          ) : null}

          {unpaid ? (
            <Explain title="Hiç ödemezsem ne olur?">
              <div className="finance-rows">
                <ResultRow label={`Asgari kısma gecikme faizi (${formatRate(tier.tier.monthlyDelayRate)})`} value={formatTry(unpaid.delayInterest)} hint={`${formatTry(unpaid.unpaidMinimum)} üzerinden`} />
                <ResultRow label={`Kalan kısma akdi faiz (${formatRate(tier.tier.monthlyContractRate)})`} value={formatTry(unpaid.contractInterest)} hint={`${formatTry(unpaid.contractBase)} üzerinden`} />
                <ResultRow label="KKDF + BSMV (%30)" value={formatTry(unpaid.kkdf + unpaid.bsmv)} />
                <ResultRow label="Gelecek ay borç" value={formatTry(unpaid.nextBalance)} total tone="bad" />
              </div>
              <p className="finance-muted">Varsayımlar: bir tam aylık faiz; asgari tutarın ödenmeyen kısmına gecikme, kalanına akdi faiz; yasal takip, gecikme ücreti ve kart kapanması gibi sonuçlar dahil değil.</p>
            </Explain>
          ) : null}

          {payoff ? <PayoffSection payoff={payoff} startMonthIndex={monthIndex} /> : null}
        </div>
      </div>
    </FinanceCard>
  );
}

function ExpenseForm({ initial, defaultDate, onSave, onCancel }: { initial: DebtExpense | null; defaultDate: string; onSave: (expense: DebtExpense) => void; onCancel?: () => void }) {
  const [mode, setMode] = useState<'single' | 'total'>(() => (initial && initial.title === 'Dönem toplamı' ? 'total' : 'single'));
  const [title, setTitle] = useState(initial?.title || '');
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [date, setDate] = useState(initial?.date || defaultDate);
  const [installments, setInstallments] = useState(initial?.installments ? String(initial.installments) : '');
  const [submitted, setSubmitted] = useState(false);

  const amountValue = readMoney(amount, { required: true });
  const isoDate = parseUserDate(date);
  const installmentValue = installments.trim() ? parseIntegerStrict(installments) : 1;
  const installmentError = !Number.isFinite(installmentValue) || installmentValue < 1 || installmentValue > MAX_INSTALLMENTS ? `Taksit 1–${MAX_INSTALLMENTS} arası tam sayı olmalı.` : undefined;
  const titleError = mode === 'single' && !title.trim() ? 'Başlık gerekli.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (amountValue.value === null || !isoDate || installmentError || titleError) return;
    const expense: DebtExpense = {
      ...(initial || {}),
      id: initial?.id || createId('exp'),
      title: mode === 'total' ? 'Dönem toplamı' : title.trim().slice(0, 80),
      amount: amountValue.value,
      date: isoDate,
    };
    if (installmentValue > 1) expense.installments = installmentValue;
    else delete expense.installments;
    onSave(expense);
    if (!initial) {
      setTitle('');
      setAmount('');
      setInstallments('');
      setSubmitted(false);
    }
  };

  return (
    <form className="finance-expense-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="finance-expense-head">
        <strong>{initial ? 'Harcamayı düzenle' : 'Harcama ekle'}</strong>
        <div className="home-pill-row" role="radiogroup" aria-label="Giriş şekli">
          <button type="button" role="radio" aria-checked={mode === 'single'} className={`home-pill${mode === 'single' ? ' active' : ''}`} onClick={() => setMode('single')}>Tek tek</button>
          <button type="button" role="radio" aria-checked={mode === 'total'} className={`home-pill${mode === 'total' ? ' active' : ''}`} onClick={() => setMode('total')}>Tek toplam</button>
        </div>
      </div>
      <div className="finance-form-grid three">
        {mode === 'single' ? (
          <Field label="Başlık" error={submitted ? titleError : undefined}>
            <input className="text-input home-input" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Market" />
          </Field>
        ) : null}
        <Field label={mode === 'total' ? 'Dönem toplamı (TL)' : 'Tutar (TL)'} error={submitted || amount ? amountValue.error : undefined}>
          <input className="text-input home-input" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Örn: 1.250,90" />
        </Field>
        <Field label="Tarih" error={submitted && !isoDate ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Taksit (opsiyonel)" hint="Boş = tek çekim." error={installments ? installmentError : undefined}>
          <input className="text-input home-input" inputMode="numeric" value={installments} onChange={(event) => setInstallments(event.target.value)} placeholder="Örn: 6" />
        </Field>
      </div>
      {amountValue.value !== null && installmentValue > 1 && !installmentError ? (
        <p className="finance-muted">Aylık pay ≈ {formatTry(amountValue.value / installmentValue)} × {installmentValue} ay</p>
      ) : null}
      <div className="home-form-actions">
        <button type="submit" className="primary-btn home-btn">{initial ? 'Kaydet' : 'Ekle'}</button>
        {onCancel ? <button type="button" className="secondary-btn home-btn" onClick={onCancel}>Vazgeç</button> : null}
      </div>
    </form>
  );
}

function PayoffSection({ payoff, startMonthIndex }: { payoff: ReturnType<typeof simulatePayoff>; startMonthIndex: number }) {
  const [showTable, setShowTable] = useState(false);
  const headline =
    payoff.status === 'paid'
      ? `${payoff.months} ayda kapanır`
      : payoff.status === 'never'
        ? 'Bu ödemeyle borç hiç kapanmaz'
        : payoff.status === 'capped'
          ? '120 ayda kapanmıyor'
          : 'Borç yok';
  return (
    <div className="finance-payoff">
      <h3 className="finance-subtitle">Kapanma projeksiyonu</h3>
      <div className="finance-kpis">
        <Kpi label="Sonuç" value={headline} tone={payoff.status === 'paid' ? 'good' : payoff.status === 'empty' ? undefined : 'bad'} sub={payoff.status === 'paid' ? `Son ödeme: ${formatMonthIndexTr(startMonthIndex + payoff.lastPaymentMonth - 1)}` : 'Faiz, ödemeden hızlı büyüyor ya da 10 yılı aşıyor'} />
        <Kpi label="Toplam faiz + vergi" value={formatTry(payoff.totalInterest + payoff.totalTaxes)} sub={`Faiz ${formatTry(payoff.totalInterest)} · vergi ${formatTry(payoff.totalTaxes)}`} />
      </div>
      {payoff.belowMinimumMonths > 0 ? <Note tone="bad">{payoff.belowMinimumMonths} ayda ödeme asgarinin altında kalıyor; bu aylarda eksik kısma gecikme faizi uygulandı.</Note> : null}
      <button type="button" className="home-text-btn" onClick={() => setShowTable((value) => !value)} aria-expanded={showTable}>
        {showTable ? 'Aylık tabloyu gizle' : `Aylık tabloyu göster (${payoff.rows.length} ay)`}
      </button>
      {showTable ? (
        <div className="finance-table-wrap tall">
          <table className="finance-table compact">
            <thead><tr><th>Ay</th><th>Borç</th><th>Asgari</th><th>Ödeme</th><th>Faiz</th><th>Vergi</th><th>Yeni taksit</th><th>Devreden</th></tr></thead>
            <tbody>
              {payoff.rows.map((row) => (
                <tr key={row.month} className={row.belowMinimum ? 'warn' : undefined}>
                  <th scope="row">{formatMonthIndexTr(startMonthIndex + row.month - 1)}</th>
                  <td>{formatTry(row.startBalance)}</td>
                  <td>{formatTry(row.minimumPayment)}</td>
                  <td>{formatTry(row.payment)}</td>
                  <td>{formatTry(row.interest)}</td>
                  <td>{formatTry(row.taxes)}</td>
                  <td>{row.newCharges > 0 ? formatTry(row.newCharges) : '—'}</td>
                  <td>{formatTry(row.endBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="finance-muted">Varsayımlar: her ay aynı tutar ödenir, yeni harcama yapılmaz, bilinen taksitler ilgili aya eklenir, faiz bir tam ay üzerinden ve ekstre borcunun kademesine göre hesaplanır. En fazla 120 ay gösterilir.</p>
    </div>
  );
}
