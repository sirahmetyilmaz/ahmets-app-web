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
  cardPersonId,
  createId,
  currentStatementMonthIndex,
  DEFAULT_PERSON_ID,
  daysInMonth,
  dueDateForStatement,
  formatIsoDateTr,
  formatMonthIndexTr,
  MAX_INSTALLMENTS,
  monthFromIndex,
  normalizeDebtPlanner,
  parseUserDate,
  pickRateTier,
  plannerPeople,
  simulatePayoff,
  summarizePlanner,
  toIsoDate,
  type CardChainContext,
  type CardRateInfo,
  type DebtCard,
  type DebtExpense,
  type DebtPayment,
  type DebtPerson,
  type DebtPlannerState,
} from './finance/financeMath';
import { DISCLAIMER, Explain, Field, FinanceCard, formatRate, Kpi, Note, RateInfoPanel, ResultRow, describeTierRange } from './finance/FinanceUi';

const DEBT_PLANNER_KEY = '@Finance:debtPlanner';
/** Device-local choice of the profile being viewed (not synced: switching never writes data). */
const SELECTED_PERSON_KEY = 'ahmetWeb:debtPerson';

const readSelectedPerson = () => {
  try {
    return localStorage.getItem(SELECTED_PERSON_KEY) || DEFAULT_PERSON_ID;
  } catch {
    return DEFAULT_PERSON_ID;
  }
};

const chainContext = (info: CardRateInfo, today: string): CardChainContext => ({ today, rule: info.minPaymentRule, tiers: info.tiers });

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
  const [personDialog, setPersonDialog] = useState<{ mode: 'add' } | { mode: 'rename'; person: DebtPerson } | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState(readSelectedPerson);
  const today = toIsoDate(new Date());
  const ctx = chainContext(rates.info, today);
  const mountedRef = useRef(true);

  const people = plannerPeople(planner);
  const selectedPerson = people.find((person) => person.id === selectedPersonId) || people[0];
  const personCards = planner.cards.filter((card) => cardPersonId(card) === selectedPerson.id);

  const selectPerson = (id: string) => {
    setSelectedPersonId(id);
    try {
      localStorage.setItem(SELECTED_PERSON_KEY, id);
    } catch {
      // Not critical.
    }
  };

  const savePerson = (name: string) => {
    if (!personDialog) return;
    if (personDialog.mode === 'rename') {
      const id = personDialog.person.id;
      setPlanner((current) => {
        const list = current.people || [];
        const exists = list.some((person) => person.id === id);
        return { ...current, people: exists ? list.map((person) => (person.id === id ? { ...person, name } : person)) : [...list, { id, name }] };
      });
    } else {
      const id = createId('person');
      setPlanner((current) => ({ ...current, people: [...(current.people || []), { id, name }] }));
      selectPerson(id);
    }
    setPersonDialog(null);
  };

  const deletePerson = (person: DebtPerson) => {
    if (person.id === DEFAULT_PERSON_ID) return;
    if (planner.cards.some((card) => cardPersonId(card) === person.id)) {
      showToast({ message: `Önce ${person.name} kişisinin kartlarını sil ya da başka bir kişiye taşı.`, tone: 'error' });
      return;
    }
    const index = (planner.people || []).findIndex((item) => item.id === person.id);
    setPlanner((current) => ({ ...current, people: (current.people || []).filter((item) => item.id !== person.id) }));
    selectPerson(DEFAULT_PERSON_ID);
    showToast({
      message: `“${person.name}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          applyPlannerUpdate((current) => {
            const list = [...(current.people || [])];
            if (list.some((item) => item.id === person.id)) return current;
            list.splice(Math.min(Math.max(index, 0), list.length), 0, person);
            return { ...current, people: list };
          }),
      },
    });
  };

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
      if (index < 0) return current;
      // Swap with the nearest card of the same person (other people's cards are hidden).
      const owner = cardPersonId(current.cards[index]);
      let target = index + direction;
      while (target >= 0 && target < current.cards.length && cardPersonId(current.cards[target]) !== owner) target += direction;
      if (target < 0 || target >= current.cards.length) return current;
      const cards = [...current.cards];
      [cards[index], cards[target]] = [cards[target], cards[index]];
      return { ...current, cards };
    });
  };

  const summaryRows = personCards.map((card) => {
    const currentIndex = currentStatementMonthIndex(card, today);
    const period = calcCardPeriod(card, currentIndex, currentIndex, undefined, ctx);
    return { card, period, minimum: calcMinimumPayment(period.statementDebt, card.limit, rates.info.minPaymentRule).amount };
  });
  const summary = summarizePlanner(summaryRows);

  return (
    <section className="finance-page">
      <div className="debt-people" role="group" aria-label="Kimin borçları">
        <div className="home-pill-row">
          {people.map((person) => {
            const count = planner.cards.filter((card) => cardPersonId(card) === person.id).length;
            const active = person.id === selectedPerson.id;
            return (
              <button key={person.id} type="button" className={`home-pill${active ? ' active' : ''}`} aria-pressed={active} onClick={() => selectPerson(person.id)}>
                {person.name} <span className="debt-people-count">{count}</span>
              </button>
            );
          })}
          <button type="button" className="home-pill" onClick={() => setPersonDialog({ mode: 'add' })}>+ Kişi ekle</button>
        </div>
        <div className="debt-people-actions">
          <button type="button" className="home-text-btn" onClick={() => setPersonDialog({ mode: 'rename', person: selectedPerson })}>Adını değiştir</button>
          {selectedPerson.id !== DEFAULT_PERSON_ID ? (
            <button type="button" className="home-text-btn danger-text" onClick={() => deletePerson(selectedPerson)}>Kişiyi sil</button>
          ) : null}
        </div>
      </div>

      <div className="finance-kpis wide">
        <Kpi label="Toplam ekstre borcu" value={formatTry(summary.totalStatementDebt)} sub={`${selectedPerson.name} · ${personCards.length} kart · açık ekstreler`} tone="accent" />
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
        title={selectedPerson.id === DEFAULT_PERSON_ID ? 'Kartlarım' : `${selectedPerson.name} · kartlar`}
        icon="card"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setCardDialog({ mode: 'add' })}>+ Kart ekle</button>}
      >
        <Note tone="info">{DISCLAIMER} Harcamaları ve yaptığın ödemeleri gir; ödenmeyen kısım faiz ve vergisiyle bir sonraki ekstreye devreder.</Note>
        <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} />
        {personCards.length === 0 ? (
          <div className="home-empty-state">
            <strong>{selectedPerson.id === DEFAULT_PERSON_ID ? 'Henüz kart yok' : `${selectedPerson.name} için henüz kart yok`}</strong>
            <span>Kart ekleyip limitini, hesap kesim ve son ödeme gününü gir; ardından harcamalarını ve ödemelerini ekle.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setCardDialog({ mode: 'add' })}>İlk kartı ekle</button></div>
          </div>
        ) : null}
      </FinanceCard>

      {personCards.map((card, index) => (
        <DebtCardPanel
          key={card.id}
          card={card}
          info={rates.info}
          today={today}
          plannedPayment={planner.plannedPayments?.[card.id]}
          isFirst={index === 0}
          isLast={index === personCards.length - 1}
          onMove={(direction) => moveCard(card.id, direction)}
          onEdit={() => setCardDialog({ mode: 'edit', card })}
          onDelete={() => (card.expenses.length || (card.payments || []).length ? setConfirmDelete(card) : deleteCard(card))}
          onChange={(producer) => updateCard(card.id, producer)}
          onPlannedPaymentChange={(value) => setPlannedPayment(card.id, value)}
          onDeletedExpense={(expense, restore) =>
            showToast({ message: `“${expense.title}” silindi.`, action: { label: 'Geri al', onAction: restore } })
          }
          onDeletedPayment={(payment, restore) =>
            showToast({ message: `${formatTry(payment.amount)} ödeme silindi.`, action: { label: 'Geri al', onAction: restore } })
          }
        />
      ))}

      {personDialog ? (
        <PersonDialog
          initial={personDialog.mode === 'rename' ? personDialog.person.name : ''}
          isRename={personDialog.mode === 'rename'}
          onClose={() => setPersonDialog(null)}
          onSave={savePerson}
        />
      ) : null}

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
        <p>“{confirmDelete?.name}” kartı, {confirmDelete?.expenses.length} harcaması ve {(confirmDelete?.payments || []).length} ödemesi silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>

      {cardDialog ? (
        <CardDialog
          initial={cardDialog.mode === 'edit' ? cardDialog.card : null}
          people={people}
          defaultPersonId={selectedPerson.id}
          onClose={() => setCardDialog(null)}
          onSave={(values) => {
            if (cardDialog.mode === 'edit') {
              updateCard(cardDialog.card.id, (card) => applyCardValues(card, values, today));
              if (values.personId !== cardPersonId(cardDialog.card)) {
                const owner = people.find((person) => person.id === values.personId);
                showToast({ message: `“${values.name}” kartı ${owner?.name || 'diğer kişi'} kişisine taşındı.`, tone: 'success' });
              }
            } else {
              setPlanner((current) => ({ ...current, cards: [...current.cards, applyCardValues({ id: createId('card'), name: '', limit: 0, expenses: [] }, values, today)] }));
            }
            setCardDialog(null);
          }}
        />
      ) : null}
    </section>
  );
}

type CardFormValues = { name: string; limit: number; carriedBalance: number | null; statementDay: number | null; dueDay: number | null; personId: string };

function applyCardValues(card: DebtCard, values: CardFormValues, today: string): DebtCard {
  const next: DebtCard = { ...card, name: values.name, limit: values.limit };
  if (values.statementDay) next.statementDay = values.statementDay;
  else delete next.statementDay;
  if (values.dueDay) next.dueDay = values.dueDay;
  else delete next.dueDay;
  if (values.carriedBalance && values.carriedBalance > 0) {
    // The opening balance is pinned to the statement it was entered for, so it does not follow
    // every new month (payments then carry the rest on).
    if (values.carriedBalance !== card.carriedBalance || card.carriedMonth === undefined) {
      next.carriedMonth = currentStatementMonthIndex(next, today);
    }
    next.carriedBalance = values.carriedBalance;
  } else {
    delete next.carriedBalance;
    delete next.carriedMonth;
  }
  if (values.personId && values.personId !== DEFAULT_PERSON_ID) next.personId = values.personId;
  else delete next.personId;
  return next;
}

function PersonDialog({ initial, isRename, onClose, onSave }: { initial: string; isRename: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const error = name.trim() ? undefined : 'İsim gerekli.';
  const submit = () => {
    setSubmitted(true);
    if (error) return;
    onSave(name.trim().replace(/\s+/g, ' ').slice(0, 40));
  };
  return (
    <Modal
      open
      title={isRename ? 'Adını değiştir' : 'Kişi ekle'}
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Kaydet</button>
        </>
      )}
    >
      <form className="finance-form-grid" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="İsim" hint={isRename ? undefined : 'Kartlarını ve ödemelerini bu kişi adına ayrı takip edersin. Veriler senin hesabında durur.'} error={submitted ? error : undefined}>
          <input className="text-input home-input" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="Örn: Mehmet" autoFocus />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function CardDialog({ initial, people, defaultPersonId, onClose, onSave }: { initial: DebtCard | null; people: DebtPerson[]; defaultPersonId: string; onClose: () => void; onSave: (values: CardFormValues) => void }) {
  const [personId, setPersonId] = useState(initial ? cardPersonId(initial) : defaultPersonId);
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
    onSave({ name: name.trim().slice(0, 80), limit: limitValue.value as number, carriedBalance: carriedValue.value, statementDay: statementValue.value, dueDay: dueValue.value, personId });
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
        <Field label="Başlangıç devreden borcu (opsiyonel, TL)" hint="Ödemelerini girmeye başlamadan önceki aydan kalan borç; açık ekstreye eklenir. Sonraki aylarda devreden tutar ödemelerinden otomatik hesaplanır." error={carriedValue.error} wide>
          <input className="text-input home-input" inputMode="decimal" value={carried} onChange={(event) => setCarried(event.target.value)} placeholder="Örn: 2.500" />
        </Field>
        {people.length > 1 ? (
          <Field label="Kimin kartı?" wide>
            <select className="text-input home-input" value={personId} onChange={(event) => setPersonId(event.target.value)}>
              {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </Field>
        ) : null}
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
  onDeletedPayment: (payment: DebtPayment, restore: () => void) => void;
};

function DebtCardPanel({ card, info, today, plannedPayment, isFirst, isLast, onMove, onEdit, onDelete, onChange, onPlannedPaymentChange, onDeletedExpense, onDeletedPayment }: CardPanelProps) {
  const currentIndex = currentStatementMonthIndex(card, today);
  const [offset, setOffset] = useState(0);
  const monthIndex = currentIndex + offset;
  const period = useMemo(() => calcCardPeriod(card, monthIndex, currentIndex, undefined, chainContext(info, today)), [card, monthIndex, currentIndex, info, today]);
  // The last statement that was cut: usually the one being paid right now.
  const previous = useMemo(() => calcCardPeriod(card, currentIndex - 1, currentIndex, 0, chainContext(info, today)), [card, currentIndex, info, today]);
  const minimum = calcMinimumPayment(period.statementDebt, card.limit, info.minPaymentRule);
  const minimumLeft = Math.max(0, minimum.amount - period.paidTotal);
  const tier = pickRateTier(info.tiers, period.statementDebt);
  const [paymentText, setPaymentText] = useState(() => amountText(plannedPayment));
  const payment = readMoney(paymentText, { allowZero: true });
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const [editingExpense, setEditingExpense] = useState<DebtExpense | null>(null);
  const [editingPayment, setEditingPayment] = useState<DebtPayment | null>(null);

  const savePayment = (saved: DebtPayment) => {
    onChange((current) => {
      const list = current.payments || [];
      const exists = list.some((item) => item.id === saved.id);
      return { ...current, payments: exists ? list.map((item) => (item.id === saved.id ? saved : item)) : [...list, saved] };
    });
    setEditingPayment(null);
  };

  const deletePayment = (removed: DebtPayment) => {
    const index = (card.payments || []).findIndex((item) => item.id === removed.id);
    onChange((current) => {
      const payments = (current.payments || []).filter((item) => item.id !== removed.id);
      const next: DebtCard = { ...current, payments };
      if (!payments.length) delete next.payments;
      return next;
    });
    onDeletedPayment(removed, () =>
      onChange((current) => {
        const payments = [...(current.payments || [])];
        if (payments.some((item) => item.id === removed.id)) return current;
        payments.splice(Math.min(Math.max(index, 0), payments.length), 0, removed);
        return { ...current, payments };
      })
    );
  };

  useEffect(() => {
    if (payment.error) return;
    if ((payment.value ?? undefined) !== plannedPayment) onPlannedPaymentChange(payment.value);
    // Only the typed text drives the stored value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentText]);

  // Plans start from what is still unpaid on this statement (recorded payments already count).
  const planned = payment.value !== null && period.remaining > 0
    ? calcNextMonth({ debt: period.remaining, payment: payment.value, minPayment: minimumLeft, tier: tier.tier })
    : null;
  const unpaid = period.remaining > 0 ? calcNextMonth({ debt: period.remaining, payment: 0, minPayment: minimumLeft, tier: tier.tier }) : null;
  const payoff = payment.value !== null && payment.value > 0
    ? simulatePayoff({ startBalance: period.remaining, monthlyPayment: payment.value, limit: card.limit, rule: info.minPaymentRule, tiers: info.tiers, futureCharges: period.futureCharges })
    : null;
  const showPreviousReminder = offset === 0 && previous.remaining > 0 && !previous.duePassed;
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

      {showPreviousReminder ? (
        <Note tone="warn">
          {formatMonthIndexTr(currentIndex - 1)} ekstresinde {formatTry(previous.remaining)} ödenmemiş görünüyor
          {previous.dueDate ? ` (son ödeme ${formatIsoDateTr(previous.dueDate)})` : ''}.{' '}
          <button type="button" className="home-text-btn" onClick={() => setOffset(-1)}>O ekstreye git ve ödeme ekle</button>
        </Note>
      ) : null}

      <div className="finance-debt-grid">
        <div className="finance-debt-col">
          <h3 className="finance-subtitle">Bu ekstredeki kalemler</h3>
          {period.lines.length === 0 && period.carried === 0 && period.carriedIn === 0 && period.creditIn === 0 ? <p className="home-empty-line">Bu döneme düşen harcama yok.</p> : null}
          <ul className="finance-line-list">
            {period.carriedIn > 0 ? (
              <li><span>Önceki ekstreden devreden<small>Ödenmeyen kısım + faiz ve vergi</small></span><strong>{formatTry(period.carriedIn)}</strong></li>
            ) : null}
            {period.creditIn > 0 ? (
              <li><span>Önceki fazla ödeme<small>Bu ekstreden düşülür</small></span><strong>−{formatTry(period.creditIn)}</strong></li>
            ) : null}
            {period.carried > 0 ? (
              <li><span>Başlangıç devreden borcu</span><strong>{formatTry(period.carried)}</strong></li>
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

          <PaymentsBlock
            card={card}
            period={period}
            monthIndex={monthIndex}
            currentIndex={currentIndex}
            minimumLeft={minimumLeft}
            today={today}
            editing={editingPayment}
            onEdit={setEditingPayment}
            onCancelEdit={() => setEditingPayment(null)}
            onSave={savePayment}
            onDelete={deletePayment}
          />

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
            <Kpi
              label="Asgari ödeme"
              value={formatTry(minimum.amount)}
              sub={period.paidTotal > 0 ? (minimumLeft > 0 ? `Kalan asgari ${formatTry(minimumLeft)}` : 'Asgari ödendi') : `%${formatNumberTr(minimum.ratePercent)} · ${info.minPaymentRule.source}`}
              tone={period.paidTotal > 0 && minimumLeft === 0 ? 'good' : 'accent'}
            />
            <Kpi label="Faiz kademesi" value={formatRate(tier.tier.monthlyContractRate)} sub={`${describeTierRange(info.tiers, tier.index)} · gecikme ${formatRate(tier.tier.monthlyDelayRate)}`} />
          </div>
          {minimum.overLimit > 0 ? <Note tone="warn">Borç limiti {formatTry(minimum.overLimit)} aşıyor; banka limit aşımını asgariye ekleyebilir.</Note> : null}
          <Field
            label="Planlanan aylık ödeme (TL)"
            hint={period.paidTotal > 0 ? `Bu ekstrede ödenen ${formatTry(period.paidTotal)} düşüldü; plan kalan ${formatTry(period.remaining)} üzerinden.` : 'Bu ay ve sonraki aylarda ödemeyi düşündüğün sabit tutar.'}
            error={payment.error}
          >
            <input className="text-input home-input" inputMode="decimal" value={paymentText} onChange={(event) => setPaymentText(event.target.value)} placeholder={`Örn: ${formatNumberTr(Math.ceil(minimumLeft || minimum.amount))}`} />
          </Field>
          <div className="home-pill-row">
            <button type="button" className="home-pill" onClick={() => setPaymentText(amountText(minimumLeft))} disabled={minimumLeft <= 0}>Asgari</button>
            <button type="button" className="home-pill" onClick={() => setPaymentText(amountText(period.remaining))} disabled={period.remaining <= 0}>Tamamı</button>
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

type PaymentsBlockProps = {
  card: DebtCard;
  period: ReturnType<typeof calcCardPeriod>;
  monthIndex: number;
  currentIndex: number;
  minimumLeft: number;
  today: string;
  editing: DebtPayment | null;
  onEdit: (payment: DebtPayment) => void;
  onCancelEdit: () => void;
  onSave: (payment: DebtPayment) => void;
  onDelete: (payment: DebtPayment) => void;
};

function PaymentsBlock({ card, period, monthIndex, currentIndex, minimumLeft, today, editing, onEdit, onCancelEdit, onSave, onDelete }: PaymentsBlockProps) {
  const carry = period.carryOut;
  const due = period.dueDate ? formatIsoDateTr(period.dueDate) : '';
  return (
    <div className="debt-payments">
      <h3 className="finance-subtitle">Ödemeler</h3>
      {monthIndex > currentIndex ? (
        <p className="finance-muted">Bu ekstre henüz kesilmedi; ödemesini ekstre kesildikten sonra gir.</p>
      ) : (
        <>
          {period.payments.length ? (
            <ul className="finance-line-list">
              {[...period.payments].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((payment) => (
                <li key={payment.id}>
                  <span>
                    {payment.note || 'Ödeme'}
                    <small>{formatIsoDateTr(payment.date)}</small>
                  </span>
                  <strong>{formatTry(payment.amount)}</strong>
                  <span className="finance-line-actions">
                    <button type="button" className="home-text-btn" onClick={() => onEdit(payment)}>Düzenle</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(payment)}>Sil</button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-empty-line">Bu ekstreye henüz ödeme girilmedi.</p>
          )}
          {period.statementDebt > 0 || period.paidTotal > 0 ? (
            <div className="finance-rows">
              <ResultRow label="Ödenen" value={formatTry(period.paidTotal)} tone={period.paidTotal > 0 ? 'good' : undefined} />
              <ResultRow label="Kalan" value={formatTry(period.remaining)} total tone={period.remaining > 0 ? 'bad' : undefined} />
            </div>
          ) : null}
          {period.remaining === 0 && period.overpaid > 0 ? (
            <Note tone="info">{formatTry(period.overpaid)} fazla ödendi; bir sonraki ekstreden düşülür.</Note>
          ) : period.remaining === 0 && period.paidTotal > 0 ? (
            <div className="finance-verdict good"><strong>Bu ekstre tamamen ödendi.</strong></div>
          ) : carry && period.paidTotal + period.remaining > 0 ? (
            <>
              <div className="finance-rows">
                <ResultRow label={`Faiz (${carry.unpaidMinimum > 0 ? 'gecikme + akdi' : 'akdi'})`} value={formatTry(carry.interest)} />
                <ResultRow label="KKDF + BSMV" value={formatTry(carry.kkdf + carry.bsmv)} />
                <ResultRow
                  label={period.duePassed ? `${formatMonthIndexTr(monthIndex + 1)} ekstresine devreden` : `Ödenmezse ${formatMonthIndexTr(monthIndex + 1)} ekstresine devredecek`}
                  value={formatTry(carry.nextBalance)}
                  total
                  tone="bad"
                />
              </div>
              <p className="finance-muted">
                {period.duePassed
                  ? `Son ödeme tarihi${due ? ` (${due})` : ''} geçti; bu tutar bir sonraki ekstreye eklendi.`
                  : `${due ? `Son ödeme ${due}` : 'Son ödeme tarihi'}: kalanı o güne kadar ödersen hiçbir şey devretmez.`}
              </p>
              {carry.unpaidMinimum > 0 ? (
                <Note tone={period.duePassed ? 'bad' : 'warn'}>
                  {period.duePassed
                    ? `Asgari ödemenin ${formatTry(carry.unpaidMinimum)} kadarı ödenmedi; bu kısma gecikme faizi işledi.`
                    : `Asgari ödemeye ${formatTry(carry.unpaidMinimum)} daha gerekiyor; son ödeme tarihine kadar ödenmezse bu kısma gecikme faizi işler.`}
                </Note>
              ) : null}
            </>
          ) : null}
          <PaymentForm
            key={editing ? editing.id : `new-${monthIndex}`}
            card={card}
            initial={editing}
            monthIndex={monthIndex}
            today={today}
            minimumLeft={minimumLeft}
            remaining={period.remaining}
            onCancel={editing ? onCancelEdit : undefined}
            onSave={onSave}
          />
        </>
      )}
    </div>
  );
}

function PaymentForm({ card, initial, monthIndex, today, minimumLeft, remaining, onSave, onCancel }: {
  card: DebtCard;
  initial: DebtPayment | null;
  monthIndex: number;
  today: string;
  minimumLeft: number;
  remaining: number;
  onSave: (payment: DebtPayment) => void;
  onCancel?: () => void;
}) {
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [date, setDate] = useState(initial?.date || today);
  const [note, setNote] = useState(initial?.note || '');
  const [submitted, setSubmitted] = useState(false);
  const amountValue = readMoney(amount, { required: true });
  const isoDate = parseUserDate(date);
  const forMonth = initial?.forMonth ?? monthIndex;

  const submit = () => {
    setSubmitted(true);
    if (amountValue.value === null || !isoDate) return;
    const saved: DebtPayment = { ...(initial || {}), id: initial?.id || createId('pay'), amount: amountValue.value, date: isoDate, forMonth };
    const trimmed = note.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (trimmed) saved.note = trimmed;
    else delete saved.note;
    onSave(saved);
    if (!initial) {
      setAmount('');
      setNote('');
      setSubmitted(false);
    }
  };

  return (
    <form className="finance-expense-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="finance-expense-head">
        <strong>{initial ? 'Ödemeyi düzenle' : 'Ödeme ekle'}</strong>
        <div className="home-pill-row">
          <button type="button" className="home-pill" onClick={() => setAmount(amountText(minimumLeft))} disabled={minimumLeft <= 0}>Kalan asgari</button>
          <button type="button" className="home-pill" onClick={() => setAmount(amountText(remaining))} disabled={remaining <= 0}>Kalanın tamamı</button>
        </div>
      </div>
      <div className="finance-form-grid three">
        <Field label="Ödenen tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <input className="text-input home-input" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Örn: 5.000" />
        </Field>
        <Field label="Ödeme tarihi" error={submitted && !isoDate ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Not (opsiyonel)">
          <input className="text-input home-input" value={note} maxLength={80} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Maaştan" />
        </Field>
      </div>
      <p className="finance-muted">Bu ödeme {card.name} kartının {formatMonthIndexTr(forMonth)} ekstresine yazılır.</p>
      <div className="home-form-actions">
        <button type="submit" className="primary-btn home-btn">{initial ? 'Kaydet' : 'Ödemeyi ekle'}</button>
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
