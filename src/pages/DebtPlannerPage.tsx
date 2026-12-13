import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { loadJson, saveJson, ToolIcon } from '../app/shared';
import { formatNumberTr, formatTry, parseIntegerStrict, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { AmountInput } from '../components/AmountInput';
import { useToast } from '../components/Toast';
import { useCardRateInfo } from './finance/cardRates';
import {
  calcCardPeriod,
  calcMinimumPayment,
  cardPersonId,
  createId,
  currentStatementMonthIndex,
  DEFAULT_PERSON_ID,
  daysInMonth,
  formatIsoDateTr,
  formatMonthIndexTr,
  MAX_INSTALLMENTS,
  monthFromIndex,
  normalizeDebtPlanner,
  parseUserDate,
  pickRateTier,
  plannerPeople,
  sortNewestFirst,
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
import { categoryName, resolveCategory, withSubscriptionCharges, type MoneyCategory, type MoneySubscription } from './money/moneyCore';
import { loadMoney, MONEY_KEY } from './money/moneyStorage';
import { ImportDialog } from './money/ImportDialog';

const DEBT_PLANNER_KEY = '@Finance:debtPlanner';
/** Device-local choice of the profile being viewed (not synced: switching never writes data). */
const SELECTED_PERSON_KEY = 'ahmetWeb:debtPerson';
const SELECTED_CARD_KEY = 'ahmetWeb:debtCard';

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
  // Para (read-only here): shared categories and the subscriptions shown on card statements.
  const [money, setMoney] = useState(loadMoney);
  useStorageRestoreListener([MONEY_KEY], () => setMoney(loadMoney()));

  const people = plannerPeople(planner);
  const selectedPerson = people.find((person) => person.id === selectedPersonId) || people[0];
  const personCards = planner.cards.filter((card) => cardPersonId(card) === selectedPerson.id);
  // One card at a time: a quick switch instead of scrolling past every card's lists.
  const [selectedCardId, setSelectedCardId] = useState(() => {
    try {
      return localStorage.getItem(SELECTED_CARD_KEY) || '';
    } catch {
      return '';
    }
  });
  const activeCard = personCards.find((card) => card.id === selectedCardId) || personCards[0] || null;
  const selectCard = (id: string) => {
    setSelectedCardId(id);
    try {
      localStorage.setItem(SELECTED_CARD_KEY, id);
    } catch {
      // Not critical.
    }
  };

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

  const summaryRows = personCards.map((card) => {
    const currentIndex = currentStatementMonthIndex(card, today);
    const period = calcCardPeriod(withSubscriptionCharges(card, money.subscriptions, currentIndex), currentIndex, currentIndex, undefined, ctx);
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
        <p className="finance-muted">Harcamalarını ve ödemelerini gir; ‹ › ile aylar arasında gez. Ödenmeyen kısım faiz ve vergisiyle sonraki aya devreder. {DISCLAIMER}</p>
        <Explain title="Faiz oranları ve asgari ödeme kuralı">
          <RateInfoPanel info={rates.info} loading={rates.loading} message={rates.message} onRefresh={() => void rates.refresh()} />
        </Explain>
        {personCards.length === 0 ? (
          <div className="home-empty-state">
            <strong>{selectedPerson.id === DEFAULT_PERSON_ID ? 'Henüz kart yok' : `${selectedPerson.name} için henüz kart yok`}</strong>
            <span>Kart ekleyip limitini, hesap kesim ve son ödeme gününü gir; ardından harcamalarını ve ödemelerini ekle.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setCardDialog({ mode: 'add' })}>İlk kartı ekle</button></div>
          </div>
        ) : null}
      </FinanceCard>

      {personCards.length > 1 ? (
        <div className="debt-card-switch" role="tablist" aria-label="Kart seç">
          {personCards.map((card) => {
            const active = card.id === activeCard?.id;
            return (
              <button key={card.id} type="button" role="tab" aria-selected={active} className={`debt-card-tab${active ? ' active' : ''}`} onClick={() => selectCard(card.id)}>
                <ToolIcon name="card" className="tool-icon" />
                <span>{card.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {activeCard ? [activeCard].map((card) => (
        <DebtCardPanel
          key={card.id}
          card={card}
          info={rates.info}
          today={today}
          subscriptions={money.subscriptions}
          categories={money.categories}
          onImported={(count, restore) => showToast({ message: `${count} harcama içe aktarıldı.`, tone: 'success', action: { label: 'Geri al', onAction: restore } })}
          onEdit={() => setCardDialog({ mode: 'edit', card })}
          onDelete={() => (card.expenses.length || (card.payments || []).length ? setConfirmDelete(card) : deleteCard(card))}
          onChange={(producer) => updateCard(card.id, producer)}
          onDeletedExpense={(expense, restore) =>
            showToast({ message: `“${expense.title}” silindi.`, action: { label: 'Geri al', onAction: restore } })
          }
          onDeletedPayment={(payment, restore) =>
            showToast({ message: `${formatTry(payment.amount)} ödeme silindi.`, action: { label: 'Geri al', onAction: restore } })
          }
        />
      )) : null}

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
              const newId = createId('card');
              setPlanner((current) => ({ ...current, cards: [...current.cards, applyCardValues({ id: newId, name: '', limit: 0, expenses: [] }, values, today)] }));
              selectCard(newId);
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
          <AmountInput className="text-input home-input" value={limit} onValueChange={setLimit} placeholder="Örn: 85.000" />
        </Field>
        <Field label="Hesap kesim günü (opsiyonel)" hint="Bu günden sonraki harcamalar sonraki ekstreye yazılır." error={statementValue.error}>
          <input className="text-input home-input" inputMode="numeric" value={statementDay} onChange={(event) => setStatementDay(event.target.value)} placeholder="Örn: 15" />
        </Field>
        <Field label="Son ödeme günü (opsiyonel)" error={dueValue.error}>
          <input className="text-input home-input" inputMode="numeric" value={dueDay} onChange={(event) => setDueDay(event.target.value)} placeholder="Örn: 25" />
        </Field>
        <Field label="Başlangıç devreden borcu (opsiyonel, TL)" hint="Ödemelerini girmeye başlamadan önceki aydan kalan borç; açık ekstreye eklenir. Sonraki aylarda devreden tutar ödemelerinden otomatik hesaplanır." error={carriedValue.error} wide>
          <AmountInput className="text-input home-input" value={carried} onValueChange={setCarried} placeholder="Örn: 2.500" />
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
  onEdit: () => void;
  onDelete: () => void;
  onChange: (producer: (card: DebtCard) => DebtCard) => void;
  onDeletedExpense: (expense: DebtExpense, restore: () => void) => void;
  onDeletedPayment: (payment: DebtPayment, restore: () => void) => void;
  subscriptions: MoneySubscription[];
  categories: MoneyCategory[];
  onImported: (count: number, restore: () => void) => void;
};

type OpenForm = { kind: 'expense'; item: DebtExpense | null } | { kind: 'payment'; item: DebtPayment | null } | null;

function DebtCardPanel({ card, info, today, onEdit, onDelete, onChange, onDeletedExpense, onDeletedPayment, subscriptions, categories, onImported }: CardPanelProps) {
  const currentIndex = currentStatementMonthIndex(card, today);
  const [offset, setOffset] = useState(0);
  const monthIndex = currentIndex + offset;
  const ctx = useMemo(() => chainContext(info, today), [info, today]);
  // Para subscriptions paid with this card: read-only virtual charges, computed on the fly (never stored).
  const viewCard = useMemo(() => withSubscriptionCharges(card, subscriptions, Math.max(monthIndex, currentIndex)), [card, subscriptions, monthIndex, currentIndex]);
  const period = useMemo(() => calcCardPeriod(viewCard, monthIndex, currentIndex, undefined, ctx), [viewCard, monthIndex, currentIndex, ctx]);
  const previous = useMemo(() => calcCardPeriod(viewCard, monthIndex - 1, currentIndex, 0, ctx), [viewCard, monthIndex, currentIndex, ctx]);
  const [importOpen, setImportOpen] = useState(false);
  const expenseCategory = (expense: DebtExpense) => (expense.categoryId ? categoryName(categories, expense.categoryId) : '');

  const importExpenses = (added: DebtExpense[]) => {
    const ids = new Set(added.map((expense) => expense.id));
    onChange((current) => ({ ...current, expenses: [...current.expenses, ...added] }));
    setImportOpen(false);
    onImported(added.length, () => onChange((current) => ({ ...current, expenses: current.expenses.filter((expense) => !ids.has(expense.id)) })));
  };
  const minimum = calcMinimumPayment(period.statementDebt, card.limit, info.minPaymentRule);
  const minimumLeft = Math.max(0, minimum.amount - period.paidTotal);
  const tier = pickRateTier(info.tiers, period.statementDebt);
  const [openForm, setOpenForm] = useState<OpenForm>(null);
  const [listTab, setListTab] = useState<'expenses' | 'payments'>('expenses');
  const [showAllExpenses, setShowAllExpenses] = useState(false);
  const usagePercent = card.limit > 0 ? (period.usedLimit / card.limit) * 100 : null;
  const carry = period.carryOut;

  const changeMonth = (next: number) => {
    setOffset(next);
    setOpenForm(null);
  };

  const saveExpense = (expense: DebtExpense) => {
    onChange((current) => {
      const exists = current.expenses.some((item) => item.id === expense.id);
      return { ...current, expenses: exists ? current.expenses.map((item) => (item.id === expense.id ? expense : item)) : [...current.expenses, expense] };
    });
    setOpenForm(null);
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

  const savePayment = (saved: DebtPayment) => {
    onChange((current) => {
      const list = current.payments || [];
      const exists = list.some((item) => item.id === saved.id);
      return { ...current, payments: exists ? list.map((item) => (item.id === saved.id ? saved : item)) : [...list, saved] };
    });
    setOpenForm(null);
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

  // Newest first; derived on every render, so an edited date moves the row to its new place.
  const sortedPayments = sortNewestFirst(period.payments);
  const sortedLines = sortNewestFirst(period.lines.map((line) => ({ ...line, date: line.expense.date })));

  return (
    <FinanceCard
      title={card.name}
      icon="card"
      className="finance-debt-card"
      actions={
        <>
          <button type="button" className="secondary-btn home-btn slim" onClick={onEdit}>Düzenle</button>
          <button type="button" className="home-icon-btn subtle-danger" onClick={onDelete} aria-label={`${card.name} kartını sil`}><ToolIcon name="trash" className="tool-icon" /></button>
        </>
      }
    >
      <div className="finance-usage" aria-label="Limit kullanımı">
        <div className="finance-usage-bar"><span style={{ width: `${Math.min(100, Math.max(0, usagePercent ?? 0))}%` }} className={usagePercent !== null && usagePercent > 100 ? 'over' : usagePercent !== null && usagePercent > 80 ? 'high' : undefined} /></div>
        <span className="finance-muted">
          Limit {formatTry(card.limit)} · kullanılabilir {formatTry(period.availableLimit)}
          {card.statementDay ? ` · kesim her ayın ${card.statementDay}’i` : ''}
        </span>
      </div>

      <div className="finance-period-nav" role="group" aria-label="Ekstre dönemi">
        <button type="button" className="home-icon-btn" onClick={() => changeMonth(offset - 1)} aria-label="Önceki ay">‹</button>
        <strong>{formatMonthIndexTr(monthIndex)}</strong>
        <button type="button" className="home-icon-btn" onClick={() => changeMonth(offset + 1)} aria-label="Sonraki ay">›</button>
        {offset !== 0 ? <button type="button" className="home-text-btn" onClick={() => changeMonth(0)}>Bu aya dön</button> : <span className="finance-chip info">Açık ekstre</span>}
      </div>

      <div className="debt-hero" aria-label="Bu ayın özeti">
        <div className={`debt-hero-tile${period.remaining > 0 ? ' bad' : period.statementDebt > 0 ? ' good' : ''}`}>
          <span>Kalan borç</span>
          <strong>{formatTry(period.remaining)}</strong>
          <small>Ekstre {formatTry(period.statementDebt)} · ödenen {formatTry(period.paidTotal)}</small>
        </div>
        <div className={`debt-hero-tile${minimumLeft > 0 ? ' warn' : period.statementDebt > 0 ? ' good' : ''}`}>
          <span>Asgari ödeme</span>
          <strong>{formatTry(period.paidTotal > 0 ? minimumLeft : minimum.amount)}</strong>
          <small>
            {period.paidTotal > 0 ? (minimumLeft > 0 ? `Kalan asgari (toplam ${formatTry(minimum.amount)})` : 'Asgari ödendi ✓') : `%${formatNumberTr(minimum.ratePercent)} asgari`}
            {period.dueDate ? ` · son ödeme ${formatIsoDateTr(period.dueDate)}` : ''}
          </small>
        </div>
        <div className={`debt-hero-tile${period.remaining > 0 && carry ? ' bad' : period.overpaid > 0 ? ' good' : ''}`}>
          <span>{period.overpaid > 0 && period.remaining === 0 ? 'Sonraki aya alacak' : 'Sonraki aya devreden'}</span>
          <strong>{formatTry(period.remaining > 0 && carry ? carry.nextBalance : period.overpaid)}</strong>
          <small>
            {period.remaining > 0 && carry
              ? <>Faiz + vergi <b>{formatTry(carry.interest + carry.kkdf + carry.bsmv)}</b>{previous.duePassed || period.duePassed ? '' : ' (ödenmezse)'}</>
              : period.statementDebt > 0 ? 'Bu ekstre tamamen ödendi' : 'Bu ayın borcu yok'}
          </small>
        </div>
      </div>

      <div className="debt-summary">
        {period.carriedIn > 0 ? (
          <ResultRow
            label={`${formatMonthIndexTr(monthIndex - 1)} ayından devreden`}
            hint={previous.duePassed ? 'Ödenmeyen kısım + faiz ve vergi' : 'Son ödeme tarihine kadar ödenmezse'}
            value={formatTry(period.carriedIn)}
            tone="bad"
          />
        ) : null}
        {period.creditIn > 0 ? <ResultRow label="Önceki aydan alacak" value={`−${formatTry(period.creditIn)}`} tone="good" /> : null}
        {period.carried > 0 ? <ResultRow label="Başlangıç devreden borcu" value={formatTry(period.carried)} /> : null}
        <ResultRow label="Bu ayın harcamaları" value={formatTry(period.expenseTotal)} />
        {period.remaining > 0 && carry ? (
          <ResultRow label="Faiz (akdi / gecikme) + KKDF/BSMV" hint={`Faiz ${formatTry(carry.interest)} · vergi ${formatTry(carry.kkdf + carry.bsmv)}`} value={formatTry(carry.interest + carry.kkdf + carry.bsmv)} tone="bad" />
        ) : null}
        {carry && carry.unpaidMinimum > 0 && period.paidTotal > 0 ? <Note tone="warn">Asgarinin {formatTry(carry.unpaidMinimum)} kadarı ödenmezse o kısma gecikme faizi işler.</Note> : null}
      </div>

      <div className="debt-tabs-head">
        <div className="home-pill-row" role="tablist" aria-label="Liste">
          <button type="button" role="tab" aria-selected={listTab === 'expenses'} className={`home-pill${listTab === 'expenses' ? ' active' : ''}`} onClick={() => setListTab('expenses')}>
            Harcamalar <span className="debt-people-count">{period.lines.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={listTab === 'payments'} className={`home-pill${listTab === 'payments' ? ' active' : ''}`} onClick={() => setListTab('payments')}>
            Ödemeler <span className="debt-people-count">{sortedPayments.length}</span>
          </button>
        </div>
        <button type="button" className="primary-btn home-btn slim" onClick={() => setOpenForm({ kind: listTab === 'expenses' ? 'expense' : 'payment', item: null })}>
          {listTab === 'expenses' ? '+ Harcama ekle' : '+ Ödeme ekle'}
        </button>
      </div>

      {listTab === 'expenses' ? (
        period.lines.length === 0 ? <p className="home-empty-line">Bu aya düşen harcama yok.</p> : (
          <ul className="finance-line-list debt-list-scroll">
            {sortedLines.map((line) => (
              <li key={line.expense.id}>
                <span>
                  {line.expense.title}
                  <small>
                    {formatIsoDateTr(line.expense.date)}{line.installmentCount > 1 ? ` · ${line.installmentNo}/${line.installmentCount}. taksit` : ''}
                    {expenseCategory(line.expense) ? ` · ${expenseCategory(line.expense)}` : ''}
                  </small>
                  {line.expense.virtual ? <span className="finance-chip info money-chip">Abonelik</span> : line.expense.source?.kind === 'bill' ? <span className="finance-chip info money-chip">Fatura</span> : null}
                </span>
                <strong>{formatTry(line.share)}</strong>
                <span className="finance-line-actions">
                  {line.expense.virtual ? (
                    <Link to="/para" className="home-text-btn">Para’da düzenle</Link>
                  ) : (
                    <>
                      <button type="button" className="home-text-btn" onClick={() => setOpenForm({ kind: 'expense', item: line.expense })}>Düzenle</button>
                      <button type="button" className="home-text-btn danger-text" onClick={() => deleteExpense(line.expense)}>Sil</button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : sortedPayments.length === 0 ? <p className="home-empty-line">Bu aya ödeme girilmedi.</p> : (
        <ul className="finance-line-list debt-list-scroll">
          {sortedPayments.map((payment) => (
            <li key={payment.id}>
              <span>
                {payment.note || 'Ödeme'}
                <small>{formatIsoDateTr(payment.date)}{payment.date > today ? ' · planlanan' : ''}</small>
              </span>
              <strong>{formatTry(payment.amount)}</strong>
              <span className="finance-line-actions">
                <button type="button" className="home-text-btn" onClick={() => setOpenForm({ kind: 'payment', item: payment })}>Düzenle</button>
                <button type="button" className="home-text-btn danger-text" onClick={() => deletePayment(payment)}>Sil</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <Modal open={openForm?.kind === 'expense'} title={openForm?.item ? 'Harcamayı düzenle' : `Harcama ekle · ${formatMonthIndexTr(monthIndex)}`} onClose={() => setOpenForm(null)} disableBackdropClose>
        {openForm?.kind === 'expense' ? (
          <ExpenseForm key={openForm.item?.id || `new-${monthIndex}`} initial={openForm.item} categories={categories} monthIndex={monthIndex} defaultDate={defaultDateForPeriod(card, monthIndex, today, currentIndex)} onSave={saveExpense} onCancel={() => setOpenForm(null)} />
        ) : null}
      </Modal>
      <Modal open={openForm?.kind === 'payment'} title={openForm?.item ? 'Ödemeyi düzenle' : `Ödeme ekle · ${formatMonthIndexTr(monthIndex)}`} onClose={() => setOpenForm(null)} disableBackdropClose>
        {openForm?.kind === 'payment' ? (
          <PaymentForm
            key={openForm.item?.id || `new-${monthIndex}`}
            initial={openForm.item}
            monthIndex={monthIndex}
            today={today}
            defaultDate={period.dueDate && period.dueDate > today ? period.dueDate : today}
            minimumLeft={minimumLeft}
            remaining={period.remaining}
            onSave={savePayment}
            onCancel={() => setOpenForm(null)}
          />
        ) : null}
      </Modal>

      <div className="debt-footer-links">
        <button type="button" className="home-text-btn" onClick={() => setImportOpen(true)}>Ekstreden içe aktar</button>
        <button type="button" className="home-text-btn" onClick={() => setShowAllExpenses((value) => !value)} aria-expanded={showAllExpenses}>
          {showAllExpenses ? 'Tüm harcamaları gizle' : `Tüm harcamalar (${card.expenses.length})`}
        </button>
      </div>
      {showAllExpenses ? (
        <div className="finance-table-wrap">
          <table className="finance-table compact finance-stack-table">
            <thead><tr><th>Harcama</th><th>Tarih</th><th>Tutar</th><th>Taksit</th><th><span className="sr-only">İşlem</span></th></tr></thead>
            <tbody>
              {sortNewestFirst(card.expenses).map((expense) => (
                <tr key={expense.id}>
                  <th scope="row">{expense.title}{expenseCategory(expense) ? <small>{expenseCategory(expense)}</small> : null}</th>
                  <td data-label="Tarih">{formatIsoDateTr(expense.date)}</td>
                  <td data-label="Tutar">{formatTry(expense.amount)}</td>
                  <td data-label="Taksit">{expense.installments ? `${expense.installments} ay` : 'Tek çekim'}</td>
                  <td className="finance-line-actions">
                    <button type="button" className="home-text-btn" onClick={() => setOpenForm({ kind: 'expense', item: expense })}>Düzenle</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => deleteExpense(expense)}>Sil</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {importOpen ? <ImportDialog card={card} categories={categories} currentMonthIndex={currentIndex} onClose={() => setImportOpen(false)} onImport={importExpenses} /> : null}

      <Explain title="Faiz nasıl hesaplanıyor?">
        <p className="finance-muted">
          Ödenmeyen kısma bir aylık akdi faiz ({formatRate(tier.tier.monthlyContractRate)}, {describeTierRange(info.tiers, tier.index)}), asgarinin ödenmeyen kısmına gecikme faizi ({formatRate(tier.tier.monthlyDelayRate)}) ve faizin %30’u kadar KKDF + BSMV eklenir. Planladığın (ileri tarihli) ödemeler de hesaba katılır. Tahminidir; bankanın ekstresi esastır.
        </p>
      </Explain>
    </FinanceCard>
  );
}

function ExpenseForm({ initial, categories, monthIndex, defaultDate, onSave, onCancel }: { initial: DebtExpense | null; categories: MoneyCategory[]; monthIndex: number; defaultDate: string; onSave: (expense: DebtExpense) => void; onCancel: () => void }) {
  // New expenses go to the month being viewed; older ones keep their date-based statement.
  const forMonth = initial ? initial.forMonth : monthIndex;
  const [title, setTitle] = useState(initial?.title || '');
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [date, setDate] = useState(initial?.date || defaultDate);
  const [installments, setInstallments] = useState(initial?.installments ? String(initial.installments) : '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ? resolveCategory(categories, initial.categoryId, 'expense').id : '');
  const [submitted, setSubmitted] = useState(false);

  const amountValue = readMoney(amount, { required: true });
  const isoDate = parseUserDate(date);
  const installmentValue = installments.trim() ? parseIntegerStrict(installments) : 1;
  const installmentError = !Number.isFinite(installmentValue) || installmentValue < 1 || installmentValue > MAX_INSTALLMENTS ? `Taksit 1–${MAX_INSTALLMENTS} arası tam sayı olmalı.` : undefined;

  const submit = () => {
    setSubmitted(true);
    if (amountValue.value === null || !isoDate || installmentError) return;
    const expense: DebtExpense = {
      ...(initial || {}),
      id: initial?.id || createId('exp'),
      title: title.trim().slice(0, 80) || 'Harcama',
      amount: amountValue.value,
      date: isoDate,
    };
    if (installmentValue > 1) expense.installments = installmentValue;
    else delete expense.installments;
    if (categoryId) expense.categoryId = categoryId;
    else delete expense.categoryId;
    // Added from a month view: it belongs to that statement whatever the date (e.g. the 30th).
    if (forMonth !== undefined) expense.forMonth = forMonth;
    onSave(expense);
  };

  return (
    <form className="finance-expense-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {forMonth !== undefined ? <p className="finance-muted">{formatMonthIndexTr(forMonth)} ekstresine yazılır{installmentValue > 1 && !installmentError ? `; taksitler sonraki aylara bölünür` : ''}.</p> : null}
      <div className="finance-form-grid two">
        <Field label="Tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 1.250,90" autoFocus />
        </Field>
        <Field label="Tarih" error={submitted && !isoDate ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Açıklama (opsiyonel)">
          <input className="text-input home-input" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Market" />
        </Field>
        <Field label="Taksit (opsiyonel)" error={installments ? installmentError : undefined}>
          <input className="text-input home-input" inputMode="numeric" value={installments} onChange={(event) => setInstallments(event.target.value)} placeholder="Tek çekim" />
        </Field>
        <Field label="Kategori (opsiyonel)" hint="Para sayfasındaki bütçede bu kategoride görünür." wide>
          <select className="text-input home-input" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Kategorisiz (Kartla harcama)</option>
            {categories.filter((category) => category.kind === 'expense').map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </Field>
      </div>
      {amountValue.value !== null && installmentValue > 1 && !installmentError ? (
        <p className="finance-muted">Aylık pay ≈ {formatTry(amountValue.value / installmentValue)} × {installmentValue} ay</p>
      ) : null}
      <div className="home-form-actions">
        <button type="submit" className="primary-btn home-btn">{initial ? 'Kaydet' : 'Ekle'}</button>
        <button type="button" className="secondary-btn home-btn" onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  );
}

function PaymentForm({ initial, monthIndex, today, defaultDate, minimumLeft, remaining, onSave, onCancel }: {
  initial: DebtPayment | null;
  monthIndex: number;
  today: string;
  defaultDate: string;
  minimumLeft: number;
  remaining: number;
  onSave: (payment: DebtPayment) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [date, setDate] = useState(initial?.date || defaultDate);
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
  };

  return (
    <form className="finance-expense-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="finance-form-grid two">
        <Field label="Tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 5.000" autoFocus />
        </Field>
        <Field label="Ödeme tarihi" hint={isoDate && isoDate > today ? 'İleri tarih: planlanan ödeme olarak sayılır.' : undefined} error={submitted && !isoDate ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={80} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Maaştan" />
        </Field>
      </div>
      <div className="home-pill-row">
        <button type="button" className="home-pill" onClick={() => setAmount(amountText(minimumLeft))} disabled={minimumLeft <= 0}>Asgari</button>
        <button type="button" className="home-pill" onClick={() => setAmount(amountText(remaining))} disabled={remaining <= 0}>Kalanın tamamı</button>
      </div>
      <p className="finance-muted">{formatMonthIndexTr(forMonth)} ekstresine sayılır.</p>
      <div className="home-form-actions">
        <button type="submit" className="primary-btn home-btn">{initial ? 'Kaydet' : 'Ekle'}</button>
        <button type="button" className="secondary-btn home-btn" onClick={onCancel}>Vazgeç</button>
      </div>
    </form>
  );
}
