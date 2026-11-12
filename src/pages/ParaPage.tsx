import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveJson, ToolIcon } from '../app/shared';
import { formatNumberTr, formatTry, parseIntegerStrict, parseLocaleNumber } from '../app/numberFormat';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { AmountInput } from '../components/AmountInput';
import { useToast } from '../components/Toast';
import { createId, formatIsoDateTr, type DebtCard, type DebtExpense, type DebtPlannerState } from './finance/financeMath';
import { Explain, Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  addCategory,
  addMonthsToKey,
  applyBillPayment,
  billDueDate,
  billRecordFor,
  buildBudgetMonth,
  cardMethod,
  categoryName,
  categoryUsage,
  createMoneyId,
  deleteCategory,
  isBillShownIn,
  isIsoDate,
  isOwnerCard,
  isProtectedCategory,
  isSubscriptionActive,
  methodCardId,
  monthKeyLabel,
  monthKeyOfDate,
  nextChargeDate,
  removeBillPayment,
  renameCategory,
  resolveCategory,
  restoreCategory,
  roundMoney,
  subscriptionTotals,
  todayIsoLocal,
  unreadableCount,
  type BillRecord,
  type BudgetEntry,
  type MoneyBill,
  type MoneyCategory,
  type MoneyKind,
  type MoneyState,
  type MoneySubscription,
  type MoneyTransaction,
  type PayMethod,
} from './money/moneyCore';
import { DEBT_PLANNER_KEY, isStoredObjectUnreadable, loadMoney, loadPlanner, methodLabel, MONEY_KEY } from './money/moneyStorage';

type Both = { money: MoneyState; planner: DebtPlannerState };
type Tab = 'budget' | 'subs' | 'bills';

const TAB_KEY = 'ahmetWeb:paraTab';
const amountText = (value: number | undefined | null) => (value === undefined || value === null ? '' : formatNumberTr(value));
const signedTry = (value: number) => `${value > 0.004 ? '+' : value < -0.004 ? '−' : ''}${formatTry(Math.abs(value))}`;

function readMoneyInput(text: string): { value: number | null; error?: string } {
  if (!text.trim()) return { value: null, error: 'Tutar gerekli.' };
  const value = parseLocaleNumber(text);
  if (!Number.isFinite(value) || value <= 0 || value > 1e10) return { value: null, error: 'Geçerli bir tutar girin (örn. 1.250,90).' };
  return { value: roundMoney(value) };
}

function readDayInput(text: string, required = false): { value: number | null; error?: string } {
  if (!text.trim()) return required ? { value: null, error: 'Gün gerekli.' } : { value: null };
  const value = parseIntegerStrict(text);
  if (!Number.isFinite(value) || value < 1 || value > 31) return { value: null, error: '1–31 arası bir gün girin.' };
  return { value };
}

const readTab = (): Tab => {
  try {
    const stored = localStorage.getItem(TAB_KEY);
    return stored === 'subs' || stored === 'bills' ? stored : 'budget';
  } catch {
    return 'budget';
  }
};

export function ParaPage() {
  const { showToast } = useToast();
  const today = todayIsoLocal();
  const currentMonth = monthKeyOfDate(today);
  const [moneyUnreadable, setMoneyUnreadable] = useState(() => isStoredObjectUnreadable(MONEY_KEY));
  const [plannerUnreadable, setPlannerUnreadable] = useState(() => isStoredObjectUnreadable(DEBT_PLANNER_KEY));
  const [initial] = useState<Both>(() => ({ money: loadMoney(), planner: loadPlanner() }));
  const [money, setMoney] = useState(initial.money);
  const [planner, setPlanner] = useState(initial.planner);
  const stateRef = useRef<Both>(initial);
  const mountedRef = useRef(true);
  const [tab, setTab] = useState<Tab>(readTab);
  const [monthKey, setMonthKey] = useState(currentMonth);
  const [txDialog, setTxDialog] = useState<{ item: MoneyTransaction | null; kind: MoneyKind } | null>(null);
  const [subDialog, setSubDialog] = useState<{ item: MoneySubscription | null } | null>(null);
  const [billDialog, setBillDialog] = useState<{ item: MoneyBill | null } | null>(null);
  const [payDialog, setPayDialog] = useState<{ bill: MoneyBill; record: BillRecord | null } | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written; never over data that could not be read.
  const markMoney = usePersistOnChange(MONEY_KEY, money, moneyUnreadable);
  const markPlanner = usePersistOnChange(DEBT_PLANNER_KEY, planner, plannerUnreadable);

  useStorageRestoreListener([MONEY_KEY, DEBT_PLANNER_KEY], (keys) => {
    const next = { ...stateRef.current };
    if (keys.includes(MONEY_KEY)) {
      next.money = loadMoney();
      markMoney(next.money);
      setMoney(next.money);
      setMoneyUnreadable(isStoredObjectUnreadable(MONEY_KEY));
    }
    if (keys.includes(DEBT_PLANNER_KEY)) {
      next.planner = loadPlanner();
      markPlanner(next.planner);
      setPlanner(next.planner);
      setPlannerUnreadable(isStoredObjectUnreadable(DEBT_PLANNER_KEY));
    }
    stateRef.current = next;
  });

  /**
   * One change to Para and (optionally) the debt planner. Live state while mounted; a late "Geri al"
   * whose page is gone edits storage instead (read current value, apply, never over unreadable data).
   * Returns false when nothing could be written.
   */
  const update = (producer: (current: Both) => Both | null): boolean => {
    if (mountedRef.current) {
      const current = stateRef.current;
      const next = producer(current);
      if (!next) return false;
      if (next.money !== current.money && moneyUnreadable) {
        showToast({ message: 'Kayıtlı Para verisi okunamadı; değişiklik kaydedilmedi.', tone: 'error' });
        return false;
      }
      if (next.planner !== current.planner && plannerUnreadable) {
        showToast({ message: 'Kayıtlı borç planı okunamadı; kart değişikliği yapılmadı.', tone: 'error' });
        return false;
      }
      stateRef.current = next;
      if (next.money !== current.money) setMoney(next.money);
      if (next.planner !== current.planner) setPlanner(next.planner);
      return true;
    }
    if (isStoredObjectUnreadable(MONEY_KEY) || isStoredObjectUnreadable(DEBT_PLANNER_KEY)) {
      showToast({ message: 'Kayıtlı veri okunamadı; geri alınamadı.', tone: 'error' });
      return false;
    }
    const stored = { money: loadMoney(), planner: loadPlanner() };
    const next = producer(stored);
    if (!next) return false;
    const changed: string[] = [];
    if (next.money !== stored.money) {
      saveJson(MONEY_KEY, next.money);
      changed.push(MONEY_KEY);
    }
    if (next.planner !== stored.planner) {
      saveJson(DEBT_PLANNER_KEY, next.planner);
      changed.push(DEBT_PLANNER_KEY);
    }
    if (changed.length) notifyStorageRestored(changed);
    return true;
  };
  const updateMoney = (producer: (current: MoneyState) => MoneyState) => update((both) => ({ ...both, money: producer(both.money) }));

  const ownerCards = planner.cards.filter(isOwnerCard);
  const budget = useMemo(() => buildBudgetMonth(money, planner, monthKey, today), [money, planner, monthKey, today]);
  const subTotals = subscriptionTotals(money.subscriptions, today);
  const lostCount = unreadableCount(money);
  const disabled = moneyUnreadable;

  const selectTab = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Not critical.
    }
  };

  // ---- transactions -------------------------------------------------------------------------

  const saveTransaction = (values: TxValues) => {
    const editing = txDialog?.item || null;
    const cardId = values.kind === 'expense' ? methodCardId(values.method) : null;
    const ok = update(({ money: m, planner: p }) => {
      const transactions = editing ? m.transactions.filter((item) => item.id !== editing.id) : m.transactions;
      if (cardId) {
        // Card spending lives on the card (Borç Hesaplayıcı), so it is never counted twice.
        if (!p.cards.some((card) => card.id === cardId)) return null;
        const expense: DebtExpense = {
          id: createId('exp'),
          title: values.note || categoryName(m.categories, values.categoryId, 'expense'),
          amount: values.amount,
          date: values.date,
          categoryId: values.categoryId,
          source: { kind: 'para' },
        };
        return {
          money: editing ? { ...m, transactions } : m,
          planner: { ...p, cards: p.cards.map((card) => (card.id === cardId ? { ...card, expenses: [...card.expenses, expense] } : card)) },
        };
      }
      const saved: MoneyTransaction = {
        ...(editing || {}),
        id: editing?.id || createMoneyId('tx'),
        kind: values.kind,
        amount: values.amount,
        date: values.date,
        categoryId: values.categoryId,
        method: values.method,
        createdAt: editing?.createdAt || Date.now(),
      };
      if (values.note) saved.note = values.note;
      else delete saved.note;
      const list = editing ? m.transactions.map((item) => (item.id === editing.id ? saved : item)) : [...m.transactions, saved];
      return { money: { ...m, transactions: list }, planner: p };
    });
    if (!ok) {
      if (cardId && !plannerUnreadable) showToast({ message: 'Kart bulunamadı.', tone: 'error' });
      return;
    }
    setTxDialog(null);
    if (cardId) {
      const card = planner.cards.find((item) => item.id === cardId);
      showToast({ message: `${formatTry(values.amount)} “${card?.name || 'kart'}” kartına harcama olarak eklendi.`, tone: 'success' });
    }
    if (values.date.slice(0, 7) !== monthKey) setMonthKey(values.date.slice(0, 7));
  };

  const deleteTransaction = (item: MoneyTransaction) => {
    const index = money.transactions.findIndex((entry) => entry.id === item.id);
    updateMoney((m) => ({ ...m, transactions: m.transactions.filter((entry) => entry.id !== item.id) }));
    showToast({
      message: `${formatTry(item.amount)} ${item.kind === 'income' ? 'gelir' : 'gider'} silindi.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          updateMoney((m) => {
            if (m.transactions.some((entry) => entry.id === item.id)) return m;
            const list = [...m.transactions];
            list.splice(Math.min(Math.max(index, 0), list.length), 0, item);
            return { ...m, transactions: list };
          }),
      },
    });
  };

  // ---- subscriptions ------------------------------------------------------------------------

  const saveSubscription = (saved: MoneySubscription) => {
    updateMoney((m) => ({
      ...m,
      subscriptions: m.subscriptions.some((item) => item.id === saved.id) ? m.subscriptions.map((item) => (item.id === saved.id ? saved : item)) : [...m.subscriptions, saved],
    }));
    setSubDialog(null);
  };

  const setSubscriptionEnd = (sub: MoneySubscription, endDate: string | undefined, message: string) => {
    const previous = sub.endDate;
    const apply = (value: string | undefined) =>
      updateMoney((m) => ({
        ...m,
        subscriptions: m.subscriptions.map((item) => {
          if (item.id !== sub.id) return item;
          const next = { ...item };
          if (value) next.endDate = value;
          else delete next.endDate;
          return next;
        }),
      }));
    apply(endDate);
    showToast({ message, action: { label: 'Geri al', onAction: () => apply(previous) } });
  };

  const deleteSubscription = (sub: MoneySubscription) => {
    const index = money.subscriptions.findIndex((item) => item.id === sub.id);
    updateMoney((m) => ({ ...m, subscriptions: m.subscriptions.filter((item) => item.id !== sub.id) }));
    showToast({
      message: `“${sub.name}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          updateMoney((m) => {
            if (m.subscriptions.some((item) => item.id === sub.id)) return m;
            const list = [...m.subscriptions];
            list.splice(Math.min(Math.max(index, 0), list.length), 0, sub);
            return { ...m, subscriptions: list };
          }),
      },
    });
  };

  // ---- bills --------------------------------------------------------------------------------

  const saveBill = (saved: MoneyBill) => {
    updateMoney((m) => ({ ...m, bills: m.bills.some((item) => item.id === saved.id) ? m.bills.map((item) => (item.id === saved.id ? saved : item)) : [...m.bills, saved] }));
    setBillDialog(null);
  };

  const payBill = (bill: MoneyBill, record: BillRecord) => {
    let error: string | null = null;
    const ok = update(({ money: m, planner: p }) => {
      const result = applyBillPayment(m, p, bill.id, record);
      if (!result.ok) {
        error = result.error === 'card-missing' ? 'Seçilen kart Borç Hesaplayıcı’da bulunamadı.' : 'Fatura bulunamadı.';
        return null;
      }
      return { money: result.money, planner: result.planner };
    });
    if (!ok) {
      if (error) showToast({ message: error, tone: 'error' });
      return;
    }
    setPayDialog(null);
    const cardId = methodCardId(record.method);
    showToast({
      message: cardId
        ? `${bill.name} ödendi; ${formatTry(record.amount)} kart ekstresine eklendi.`
        : `${bill.name} ödendi (${formatTry(record.amount)}).`,
      tone: 'success',
    });
  };

  const unpayBill = (bill: MoneyBill, period: string) => {
    const record = billRecordFor(bill, period);
    if (!record) return;
    const ok = update(({ money: m, planner: p }) => {
      const result = removeBillPayment(m, p, bill.id, period);
      return { money: result.money, planner: result.planner };
    });
    if (!ok) return;
    showToast({
      message: `${bill.name} · ${monthKeyLabel(period)} ödemesi geri alındı.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          update(({ money: m, planner: p }) => {
            const result = applyBillPayment(m, p, bill.id, record);
            return result.ok ? { money: result.money, planner: result.planner } : null;
          }),
      },
    });
  };

  const deleteBill = (bill: MoneyBill) => {
    const index = money.bills.findIndex((item) => item.id === bill.id);
    updateMoney((m) => ({ ...m, bills: m.bills.filter((item) => item.id !== bill.id) }));
    const cardPaid = bill.records.some((record) => methodCardId(record.method));
    showToast({
      message: `“${bill.name}” silindi.${cardPaid ? ' Kartla ödenenler kart harcaması olarak kalır.' : ''}`,
      action: {
        label: 'Geri al',
        onAction: () =>
          updateMoney((m) => {
            if (m.bills.some((item) => item.id === bill.id)) return m;
            const list = [...m.bills];
            list.splice(Math.min(Math.max(index, 0), list.length), 0, bill);
            return { ...m, bills: list };
          }),
      },
    });
  };

  // ---- categories ---------------------------------------------------------------------------

  const removeCategory = (category: MoneyCategory) => {
    const result = deleteCategory(money, category.id);
    if (!result.removed) return;
    const removed = result.removed;
    updateMoney((m) => deleteCategory(m, category.id).state);
    showToast({
      message: `“${category.name}” silindi; kayıtları “${category.kind === 'income' ? 'Diğer gelir' : 'Diğer'}” altında görünür.`,
      action: { label: 'Geri al', onAction: () => updateMoney((m) => restoreCategory(m, removed, result.index)) },
    });
  };

  const monthNav = (
    <div className="finance-period-nav" role="group" aria-label="Ay">
      <button type="button" className="home-icon-btn" onClick={() => setMonthKey(addMonthsToKey(monthKey, -1))} aria-label="Önceki ay">‹</button>
      <strong>{monthKeyLabel(monthKey)}</strong>
      <button type="button" className="home-icon-btn" onClick={() => setMonthKey(addMonthsToKey(monthKey, 1))} aria-label="Sonraki ay">›</button>
      {monthKey !== currentMonth ? <button type="button" className="home-text-btn" onClick={() => setMonthKey(currentMonth)}>Bu aya dön</button> : <span className="finance-chip info">Bu ay</span>}
    </div>
  );

  return (
    <section className="finance-page money-page">
      {moneyUnreadable ? <Note tone="bad">Kayıtlı Para verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note> : null}
      {plannerUnreadable ? <Note tone="warn">Borç Hesaplayıcı verisi okunamadı; kart harcamaları sayılmıyor ve karta yazılan işlemler kapalı.</Note> : null}
      {lostCount > 0 ? <Note tone="warn">{lostCount} kayıt okunamadı; silinmedi, verinde saklanıyor.</Note> : null}

      <div className="money-top">
        <div className="home-pill-row" role="tablist" aria-label="Bölüm">
          <button type="button" role="tab" aria-selected={tab === 'budget'} className={`home-pill${tab === 'budget' ? ' active' : ''}`} onClick={() => selectTab('budget')}>Bütçe</button>
          <button type="button" role="tab" aria-selected={tab === 'subs'} className={`home-pill${tab === 'subs' ? ' active' : ''}`} onClick={() => selectTab('subs')}>
            Abonelikler <span className="debt-people-count">{subTotals.activeCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'bills'} className={`home-pill${tab === 'bills' ? ' active' : ''}`} onClick={() => selectTab('bills')}>
            Faturalar <span className="debt-people-count">{money.bills.length}</span>
          </button>
        </div>
        <Link to="/borc-hesaplayici" className="secondary-btn home-btn slim money-link-btn">
          <ToolIcon name="card" className="tool-icon" /> Borç Hesaplayıcı
        </Link>
      </div>

      {tab === 'budget' ? (
        <>
          {monthNav}
          <div className="finance-kpis wide">
            <Kpi label="Gelir" value={formatTry(budget.income)} tone="good" sub={`${budget.entries.filter((entry) => entry.kind === 'income').length} kayıt`} />
            <Kpi label="Gider" value={formatTry(budget.expense)} tone="bad" sub={budget.upcomingTotal > 0 ? `${formatTry(budget.upcomingTotal)} yaklaşan abonelik dahil` : `${budget.entries.filter((entry) => entry.kind === 'expense').length} kayıt`} />
            <Kpi label="Net" value={signedTry(budget.net)} tone={budget.net < -0.004 ? 'bad' : budget.net > 0.004 ? 'good' : 'accent'} sub="Gelir − gider" />
            <Kpi label="Kartla harcama" value={formatTry(budget.bySource.card)} sub={`Abonelik ${formatTry(budget.bySource.subscription)} · fatura ${formatTry(budget.bySource.bill)}`} />
          </div>

          <FinanceCard title="Kategorilere göre gider" icon="target" actions={<button type="button" className="secondary-btn home-btn slim" onClick={() => setCategoriesOpen(true)} disabled={disabled}>Kategoriler</button>}>
            {budget.byCategory.length === 0 ? <p className="home-empty-line">Bu ay gider yok.</p> : (
              <ul className="money-bars">
                {budget.byCategory.map((row) => (
                  <li key={row.categoryId}>
                    <div className="money-bar-head">
                      <span>{row.name} <small>{row.count} kayıt</small></span>
                      <strong>{formatTry(row.amount)} <small>%{formatNumberTr(row.percent, 0)}</small></strong>
                    </div>
                    <div className="money-bar"><span style={{ width: `${Math.max(1, Math.min(100, row.percent))}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            {budget.incomeByCategory.length > 1 ? (
              <p className="finance-muted">Gelir: {budget.incomeByCategory.map((row) => `${row.name} ${formatTry(row.amount)}`).join(' · ')}</p>
            ) : null}
          </FinanceCard>

          <FinanceCard
            title="Hareketler"
            icon="wallet"
            actions={(
              <>
                <button type="button" className="secondary-btn home-btn slim" onClick={() => setTxDialog({ item: null, kind: 'income' })} disabled={disabled}>+ Gelir</button>
                <button type="button" className="primary-btn home-btn slim" onClick={() => setTxDialog({ item: null, kind: 'expense' })} disabled={disabled}>+ Gider</button>
              </>
            )}
          >
            {budget.entries.length === 0 ? (
              <div className="home-empty-state">
                <strong>{monthKeyLabel(monthKey)} için kayıt yok</strong>
                <span>Gelir ve giderlerini ekle. Borç Hesaplayıcı’daki kart harcamaların, aboneliklerin ve ödenen faturaların buraya kendiliğinden gelir.</span>
              </div>
            ) : (
              <ul className="finance-line-list money-entries">
                {budget.entries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    money={money}
                    cards={planner.cards}
                    disabled={disabled}
                    onEdit={() => {
                      const item = money.transactions.find((tx) => tx.id === entry.refId);
                      if (item) setTxDialog({ item, kind: item.kind });
                    }}
                    onDelete={() => {
                      const item = money.transactions.find((tx) => tx.id === entry.refId);
                      if (item) deleteTransaction(item);
                    }}
                    onOpenTab={selectTab}
                  />
                ))}
              </ul>
            )}
            <Explain title="Bütçe nasıl hesaplanıyor?">
              <p className="finance-muted">
                Elle girdiğin gelir/giderler, Borç Hesaplayıcı’daki kendi kartlarının harcamaları (alış tarihine göre; taksitliler her ay bir taksit), abonelik çekimleri ve ödendi işaretlediğin faturalar sayılır. Kart borcu ödemeleri gider sayılmaz (harcama zaten karta yazıldığında sayıldı). Kartla ödenen fatura bir kez, fatura olarak sayılır. Kartla gider eklersen kayıt o kartın ekstresine yazılır.
              </p>
            </Explain>
          </FinanceCard>
        </>
      ) : null}

      {tab === 'subs' ? (
        <SubscriptionsTab
          money={money}
          cards={planner.cards}
          today={today}
          totals={subTotals}
          disabled={disabled}
          onAdd={() => setSubDialog({ item: null })}
          onEdit={(item) => setSubDialog({ item })}
          onCancel={(item) => setSubscriptionEnd(item, today, `“${item.name}” iptal edildi; bugünden sonra çekim yok.`)}
          onResume={(item) => setSubscriptionEnd(item, undefined, `“${item.name}” yeniden başlatıldı.`)}
          onDelete={deleteSubscription}
        />
      ) : null}

      {tab === 'bills' ? (
        <>
          {monthNav}
          <BillsTab
            money={money}
            cards={planner.cards}
            monthKey={monthKey}
            today={today}
            disabled={disabled}
            onAdd={() => setBillDialog({ item: null })}
            onEdit={(item) => setBillDialog({ item })}
            onDelete={deleteBill}
            onPay={(bill) => setPayDialog({ bill, record: billRecordFor(bill, monthKey) })}
            onUnpay={(bill) => unpayBill(bill, monthKey)}
          />
        </>
      ) : null}

      {txDialog ? (
        <TransactionDialog
          initial={txDialog.item}
          initialKind={txDialog.kind}
          categories={money.categories}
          cards={plannerUnreadable ? [] : ownerCards}
          defaultDate={monthKey === currentMonth ? today : `${monthKey}-01`}
          onClose={() => setTxDialog(null)}
          onSave={saveTransaction}
        />
      ) : null}
      {subDialog ? (
        <SubscriptionDialog initial={subDialog.item} categories={money.categories} cards={ownerCards} today={today} onClose={() => setSubDialog(null)} onSave={saveSubscription} />
      ) : null}
      {billDialog ? (
        <BillDialog initial={billDialog.item} categories={money.categories} cards={ownerCards} monthKey={monthKey} onClose={() => setBillDialog(null)} onSave={saveBill} />
      ) : null}
      {payDialog ? (
        <PayBillDialog
          bill={payDialog.bill}
          record={payDialog.record}
          period={monthKey}
          today={today}
          cards={plannerUnreadable ? [] : ownerCards}
          onClose={() => setPayDialog(null)}
          onSave={(record) => payBill(payDialog.bill, record)}
        />
      ) : null}
      {categoriesOpen ? (
        <CategoriesDialog
          money={money}
          planner={planner}
          onClose={() => setCategoriesOpen(false)}
          onAdd={(name, kind) => updateMoney((m) => addCategory(m, name, kind).state)}
          onRename={(id, name) => updateMoney((m) => renameCategory(m, id, name))}
          onDelete={removeCategory}
        />
      ) : null}
    </section>
  );
}

function EntryRow({ entry, money, cards, disabled, onEdit, onDelete, onOpenTab }: {
  entry: BudgetEntry;
  money: MoneyState;
  cards: DebtCard[];
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onOpenTab: (tab: Tab) => void;
}) {
  const category = categoryName(money.categories, entry.categoryId, entry.kind);
  const sourceChip = entry.source === 'card' ? 'Kartla harcama' : entry.source === 'subscription' ? 'Abonelik' : entry.source === 'bill' ? 'Fatura' : null;
  return (
    <li className={entry.upcoming ? 'money-upcoming' : undefined}>
      <span>
        {entry.title}
        <small>
          {formatIsoDateTr(entry.date)} · {category} · {methodLabel(entry.method, cards)}
          {entry.installmentCount ? ` · ${entry.installmentNo}/${entry.installmentCount}. taksit` : ''}
          {entry.upcoming ? ' · yaklaşan' : ''}
        </small>
        {sourceChip ? <span className="finance-chip info money-chip">{sourceChip}</span> : null}
      </span>
      <strong className={entry.kind === 'income' ? 'finance-tone-good' : undefined}>{entry.kind === 'income' ? '+' : '−'}{formatTry(entry.amount)}</strong>
      <span className="finance-line-actions">
        {entry.source === 'manual' ? (
          <>
            <button type="button" className="home-text-btn" onClick={onEdit} disabled={disabled}>Düzenle</button>
            <button type="button" className="home-text-btn danger-text" onClick={onDelete} disabled={disabled}>Sil</button>
          </>
        ) : entry.source === 'card' ? (
          <Link to="/borc-hesaplayici" className="home-text-btn">Kartta gör</Link>
        ) : (
          <button type="button" className="home-text-btn" onClick={() => onOpenTab(entry.source === 'subscription' ? 'subs' : 'bills')}>Aç</button>
        )}
      </span>
    </li>
  );
}

function SubscriptionsTab({ money, cards, today, totals, disabled, onAdd, onEdit, onCancel, onResume, onDelete }: {
  money: MoneyState;
  cards: DebtCard[];
  today: string;
  totals: { activeCount: number; monthly: number; yearly: number };
  disabled: boolean;
  onAdd: () => void;
  onEdit: (item: MoneySubscription) => void;
  onCancel: (item: MoneySubscription) => void;
  onResume: (item: MoneySubscription) => void;
  onDelete: (item: MoneySubscription) => void;
}) {
  const active = money.subscriptions
    .filter((sub) => isSubscriptionActive(sub, today))
    .map((sub) => ({ sub, next: nextChargeDate(sub, today) }))
    .sort((a, b) => (a.next || '9999') .localeCompare(b.next || '9999'));
  const ended = money.subscriptions.filter((sub) => !isSubscriptionActive(sub, today));
  return (
    <>
      <div className="finance-kpis">
        <Kpi label="Aylık toplam" value={formatTry(totals.monthly)} tone="accent" sub="Yıllıklar 12’ye bölünür" />
        <Kpi label="Yıllık toplam" value={formatTry(totals.yearly)} sub={`${totals.activeCount} aktif abonelik`} />
      </div>
      <FinanceCard title="Aboneliklerim" icon="refresh" actions={<button type="button" className="primary-btn home-btn slim" onClick={onAdd} disabled={disabled}>+ Abonelik</button>}>
        {active.length === 0 ? (
          <div className="home-empty-state">
            <strong>Aktif abonelik yok</strong>
            <span>Netflix, Spotify, telefon paketi… Kartla ödenenler Borç Hesaplayıcı’da o kartın ekstresinde kendiliğinden görünür.</span>
          </div>
        ) : (
          <ul className="finance-line-list">
            {active.map(({ sub, next }) => (
              <li key={sub.id}>
                <span>
                  {sub.name}
                  <small>
                    {sub.cycle === 'yearly' ? 'Yıllık' : 'Aylık'} · sonraki {next ? formatIsoDateTr(next) : '—'} · {methodLabel(sub.method, cards)} · {categoryName(money.categories, sub.categoryId)}
                    {sub.endDate ? ` · ${formatIsoDateTr(sub.endDate)} tarihinde bitiyor` : ''}
                  </small>
                </span>
                <strong>{formatTry(sub.amount)}</strong>
                <span className="finance-line-actions">
                  <button type="button" className="home-text-btn" onClick={() => onEdit(sub)} disabled={disabled}>Düzenle</button>
                  <button type="button" className="home-text-btn danger-text" onClick={() => onCancel(sub)} disabled={disabled}>İptal et</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {ended.length ? (
          <Explain title={`İptal edilen / biten (${ended.length})`}>
            <ul className="finance-line-list">
              {ended.map((sub) => (
                <li key={sub.id}>
                  <span>
                    {sub.name}
                    <small>{sub.endDate ? `${formatIsoDateTr(sub.endDate)} tarihinde bitti` : ''} · {methodLabel(sub.method, cards)}</small>
                  </span>
                  <strong>{formatTry(sub.amount)}</strong>
                  <span className="finance-line-actions">
                    <button type="button" className="home-text-btn" onClick={() => onResume(sub)} disabled={disabled}>Yeniden başlat</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(sub)} disabled={disabled}>Sil</button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="finance-muted">Silersen geçmiş çekimleri de bütçeden ve kart ekstresinden kalkar; iptal etmek geçmişi korur.</p>
          </Explain>
        ) : null}
      </FinanceCard>
    </>
  );
}

function BillsTab({ money, cards, monthKey, today, disabled, onAdd, onEdit, onDelete, onPay, onUnpay }: {
  money: MoneyState;
  cards: DebtCard[];
  monthKey: string;
  today: string;
  disabled: boolean;
  onAdd: () => void;
  onEdit: (bill: MoneyBill) => void;
  onDelete: (bill: MoneyBill) => void;
  onPay: (bill: MoneyBill) => void;
  onUnpay: (bill: MoneyBill) => void;
}) {
  const shown = money.bills.filter((bill) => isBillShownIn(bill, monthKey));
  const paid = shown.filter((bill) => billRecordFor(bill, monthKey));
  const unpaid = shown.filter((bill) => !billRecordFor(bill, monthKey));
  const paidTotal = roundMoney(paid.reduce((total, bill) => total + (billRecordFor(bill, monthKey)?.amount || 0), 0));
  const sorted = [...unpaid.sort((a, b) => (a.dueDay || 32) - (b.dueDay || 32)), ...paid];
  return (
    <>
      <div className="finance-kpis">
        <Kpi label="Ödenen" value={formatTry(paidTotal)} tone="good" sub={`${paid.length} fatura`} />
        <Kpi label="Ödenmeyen" value={String(unpaid.length)} tone={unpaid.length ? 'warn' : undefined} sub={`${shown.length} faturadan`} />
      </div>
      <FinanceCard title={`Faturalar · ${monthKeyLabel(monthKey)}`} icon="bell" actions={<button type="button" className="primary-btn home-btn slim" onClick={onAdd} disabled={disabled}>+ Fatura</button>}>
        {shown.length === 0 ? (
          <div className="home-empty-state">
            <strong>Bu ay için fatura yok</strong>
            <span>Elektrik, su, doğalgaz, internet… Ekle, her ay “Ödendi” ile işaretle. Kartla ödersen o kartın ekstresine yazılır.</span>
          </div>
        ) : (
          <ul className="finance-line-list">
            {sorted.map((bill) => {
              const record = billRecordFor(bill, monthKey);
              const due = billDueDate(bill, monthKey);
              const late = !record && due !== null && due < today;
              return (
                <li key={bill.id}>
                  <span>
                    {bill.name}
                    <small>
                      {categoryName(money.categories, bill.categoryId)}
                      {due ? ` · son ödeme ${formatIsoDateTr(due)}` : ''}
                      {record ? ` · ${formatIsoDateTr(record.paidDate)} · ${methodLabel(record.method, cards)}` : ` · ${methodLabel(bill.method, cards)}`}
                    </small>
                    <span className={`finance-chip ${record ? 'ok' : late ? 'warn' : 'info'} money-chip`}>{record ? 'Ödendi ✓' : late ? 'Gecikti' : 'Ödenmedi'}</span>
                  </span>
                  <strong>{record ? formatTry(record.amount) : bill.amount ? `≈ ${formatTry(bill.amount)}` : '—'}</strong>
                  <span className="finance-line-actions">
                    {record ? (
                      <>
                        <button type="button" className="home-text-btn" onClick={() => onPay(bill)} disabled={disabled}>Ödemeyi düzenle</button>
                        <button type="button" className="home-text-btn danger-text" onClick={() => onUnpay(bill)} disabled={disabled}>Ödenmedi yap</button>
                      </>
                    ) : (
                      <button type="button" className="primary-btn home-btn slim" onClick={() => onPay(bill)} disabled={disabled}>Ödendi</button>
                    )}
                    <button type="button" className="home-text-btn" onClick={() => onEdit(bill)} disabled={disabled}>Düzenle</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(bill)} disabled={disabled}>Sil</button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </FinanceCard>
    </>
  );
}

// ---- dialogs ----------------------------------------------------------------------------------

function CategorySelect({ categories, kind, value, onChange }: { categories: MoneyCategory[]; kind: MoneyKind; value: string; onChange: (id: string) => void }) {
  const list = categories.filter((category) => category.kind === kind);
  const resolved = resolveCategory(categories, value, kind).id;
  return (
    <select className="text-input home-input" value={resolved} onChange={(event) => onChange(event.target.value)}>
      {list.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
    </select>
  );
}

function MethodSelect({ value, cards, onChange, allowCards = true }: { value: PayMethod; cards: DebtCard[]; onChange: (method: PayMethod) => void; allowCards?: boolean }) {
  const cardId = methodCardId(value);
  const known = !cardId || cards.some((card) => card.id === cardId);
  return (
    <select className="text-input home-input" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="cash">Nakit</option>
      <option value="bank">Banka / havale</option>
      {allowCards ? cards.map((card) => <option key={card.id} value={cardMethod(card.id)}>Kart · {card.name}</option>) : null}
      {!known ? <option value={value}>Kart (silinmiş)</option> : null}
    </select>
  );
}

type TxValues = { kind: MoneyKind; amount: number; date: string; categoryId: string; method: PayMethod; note: string };

function TransactionDialog({ initial, initialKind, categories, cards, defaultDate, onClose, onSave }: {
  initial: MoneyTransaction | null;
  initialKind: MoneyKind;
  categories: MoneyCategory[];
  cards: DebtCard[];
  defaultDate: string;
  onClose: () => void;
  onSave: (values: TxValues) => void;
}) {
  const [kind, setKind] = useState<MoneyKind>(initial?.kind || initialKind);
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [date, setDate] = useState(initial?.date || defaultDate);
  const [categoryId, setCategoryId] = useState(initial?.categoryId || (initialKind === 'income' ? 'maas' : 'market'));
  const [method, setMethod] = useState<PayMethod>(initial?.method || 'cash');
  const [note, setNote] = useState(initial?.note || '');
  const [submitted, setSubmitted] = useState(false);
  const amountValue = readMoneyInput(amount);
  const dateOk = isIsoDate(date);
  const cardSelected = kind === 'expense' && methodCardId(method) !== null;

  const submit = () => {
    setSubmitted(true);
    if (amountValue.value === null || !dateOk) return;
    onSave({
      kind,
      amount: amountValue.value,
      date,
      categoryId: resolveCategory(categories, categoryId, kind).id,
      method: kind === 'income' && methodCardId(method) ? 'bank' : method,
      note: note.trim().replace(/\s+/g, ' ').slice(0, 200),
    });
  };

  return (
    <Modal
      open
      title={initial ? 'Kaydı düzenle' : kind === 'income' ? 'Gelir ekle' : 'Gider ekle'}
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
        <div className="finance-field wide">
          <div className="home-pill-row" role="radiogroup" aria-label="Tür">
            <button type="button" role="radio" aria-checked={kind === 'expense'} className={`home-pill${kind === 'expense' ? ' active' : ''}`} onClick={() => { setKind('expense'); setCategoryId('market'); }}>Gider</button>
            <button type="button" role="radio" aria-checked={kind === 'income'} className={`home-pill${kind === 'income' ? ' active' : ''}`} onClick={() => { setKind('income'); setCategoryId('maas'); if (methodCardId(method)) setMethod('bank'); }}>Gelir</button>
          </div>
        </div>
        <Field label="Tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 1.250,90" autoFocus />
        </Field>
        <Field label="Tarih" error={submitted && !dateOk ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Kategori">
          <CategorySelect categories={categories} kind={kind} value={categoryId} onChange={setCategoryId} />
        </Field>
        <Field label={kind === 'income' ? 'Nereye' : 'Ödeme şekli'} hint={cardSelected ? 'Kartla gider, o kartın ekstresine harcama olarak yazılır (Borç Hesaplayıcı).' : undefined}>
          <MethodSelect value={method} cards={cards} onChange={setMethod} allowCards={kind === 'expense'} />
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder={kind === 'income' ? 'Örn: Kasım maaşı' : 'Örn: Pazar alışverişi'} />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function SubscriptionDialog({ initial, categories, cards, today, onClose, onSave }: {
  initial: MoneySubscription | null;
  categories: MoneyCategory[];
  cards: DebtCard[];
  today: string;
  onClose: () => void;
  onSave: (sub: MoneySubscription) => void;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [cycle, setCycle] = useState(initial?.cycle || 'monthly');
  const [startDate, setStartDate] = useState(initial?.startDate || today);
  const [day, setDay] = useState(String(initial?.billingDay || Number(today.slice(8, 10))));
  const [endDate, setEndDate] = useState(initial?.endDate || '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId || 'abonelik');
  const [method, setMethod] = useState<PayMethod>(initial?.method || (cards[0] ? cardMethod(cards[0].id) : 'cash'));
  const [submitted, setSubmitted] = useState(false);
  const amountValue = readMoneyInput(amount);
  const dayValue = readDayInput(day, true);
  const nameError = name.trim() ? undefined : 'Ad gerekli.';
  const startOk = isIsoDate(startDate);
  const endError = endDate && (!isIsoDate(endDate) || endDate < startDate) ? 'Bitiş, başlangıçtan önce olamaz.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (nameError || amountValue.value === null || dayValue.value === null || !startOk || endError) return;
    const saved: MoneySubscription = {
      ...(initial || {}),
      id: initial?.id || createMoneyId('sub'),
      name: name.trim().replace(/\s+/g, ' ').slice(0, 80),
      amount: amountValue.value,
      cycle,
      billingDay: dayValue.value,
      startDate,
      categoryId: resolveCategory(categories, categoryId, 'expense').id,
      method,
    };
    if (endDate) saved.endDate = endDate;
    else delete saved.endDate;
    onSave(saved);
  };

  return (
    <Modal
      open
      title={initial ? 'Aboneliği düzenle' : 'Abonelik ekle'}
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
        <Field label="Ad" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Netflix" autoFocus />
        </Field>
        <Field label="Tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 229,99" />
        </Field>
        <div className="finance-field wide">
          <span className="finance-field-label">Ödeme sıklığı</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Ödeme sıklığı">
            <button type="button" role="radio" aria-checked={cycle === 'monthly'} className={`home-pill${cycle === 'monthly' ? ' active' : ''}`} onClick={() => setCycle('monthly')}>Aylık</button>
            <button type="button" role="radio" aria-checked={cycle === 'yearly'} className={`home-pill${cycle === 'yearly' ? ' active' : ''}`} onClick={() => setCycle('yearly')}>Yıllık</button>
          </div>
        </div>
        <Field label="Başlangıç (ilk çekim)" hint={cycle === 'yearly' ? 'Her yıl bu ayda çekilir.' : undefined} error={submitted && !startOk ? 'Geçerli bir tarih seçin.' : undefined}>
          <input
            className="text-input home-input"
            type="date"
            value={startDate}
            onChange={(event) => {
              setStartDate(event.target.value);
              if (isIsoDate(event.target.value)) setDay(String(Number(event.target.value.slice(8, 10))));
            }}
          />
        </Field>
        <Field label="Çekim günü" hint="Kısa aylarda ayın son günü." error={day ? dayValue.error : submitted ? dayValue.error : undefined}>
          <input className="text-input home-input" inputMode="numeric" value={day} onChange={(event) => setDay(event.target.value)} placeholder="Örn: 20" />
        </Field>
        <Field label="Kategori">
          <CategorySelect categories={categories} kind="expense" value={categoryId} onChange={setCategoryId} />
        </Field>
        <Field label="Ödeme şekli" hint={methodCardId(method) ? 'Kart ekstresinde salt okunur “Abonelik” olarak görünür.' : undefined}>
          <MethodSelect value={method} cards={cards} onChange={setMethod} />
        </Field>
        {initial ? (
          <Field label="Bitiş / iptal tarihi (opsiyonel)" error={endError} wide>
            <input className="text-input home-input" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </Field>
        ) : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function BillDialog({ initial, categories, cards, monthKey, onClose, onSave }: {
  initial: MoneyBill | null;
  categories: MoneyCategory[];
  cards: DebtCard[];
  monthKey: string;
  onClose: () => void;
  onSave: (bill: MoneyBill) => void;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId || 'fatura');
  const [dueDay, setDueDay] = useState(initial?.dueDay ? String(initial.dueDay) : '');
  const [amount, setAmount] = useState(amountText(initial?.amount));
  const [method, setMethod] = useState<PayMethod>(initial?.method || 'bank');
  const [submitted, setSubmitted] = useState(false);
  const nameError = name.trim() ? undefined : 'Ad gerekli.';
  const dayValue = readDayInput(dueDay);
  const amountValue = amount.trim() ? readMoneyInput(amount) : { value: null };

  const submit = () => {
    setSubmitted(true);
    if (nameError || dayValue.error || amountValue.error) return;
    const saved: MoneyBill = {
      ...(initial || {}),
      id: initial?.id || createMoneyId('bill'),
      name: name.trim().replace(/\s+/g, ' ').slice(0, 80),
      categoryId: resolveCategory(categories, categoryId, 'expense').id,
      method,
      records: initial?.records || [],
    };
    if (dayValue.value) saved.dueDay = dayValue.value;
    else delete saved.dueDay;
    if (amountValue.value) saved.amount = amountValue.value;
    else delete saved.amount;
    if (!initial) saved.startMonth = monthKey;
    onSave(saved);
  };

  return (
    <Modal
      open
      title={initial ? 'Faturayı düzenle' : 'Fatura ekle'}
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
        <Field label="Ad" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Elektrik" autoFocus />
        </Field>
        <Field label="Kategori">
          <CategorySelect categories={categories} kind="expense" value={categoryId} onChange={setCategoryId} />
        </Field>
        <Field label="Son ödeme günü (opsiyonel)" error={dayValue.error}>
          <input className="text-input home-input" inputMode="numeric" value={dueDay} onChange={(event) => setDueDay(event.target.value)} placeholder="Örn: 18" />
        </Field>
        <Field label="Ortalama tutar (opsiyonel)" hint="“Ödendi” derken öneri olarak gelir." error={amountValue.error}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 850" />
        </Field>
        <Field label="Genelde nasıl ödüyorsun?" wide>
          <MethodSelect value={method} cards={cards} onChange={setMethod} />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function PayBillDialog({ bill, record, period, today, cards, onClose, onSave }: {
  bill: MoneyBill;
  record: BillRecord | null;
  period: string;
  today: string;
  cards: DebtCard[];
  onClose: () => void;
  onSave: (record: BillRecord) => void;
}) {
  const lastAmount = [...bill.records].reverse().find((item) => item.period < period)?.amount;
  const defaultDate = period === today.slice(0, 7) ? today : billDueDate(bill, period) || `${period}-01`;
  const [amount, setAmount] = useState(amountText(record?.amount ?? bill.amount ?? lastAmount));
  const [date, setDate] = useState(record?.paidDate || defaultDate);
  const [method, setMethod] = useState<PayMethod>(record?.method || bill.method);
  const [submitted, setSubmitted] = useState(false);
  const amountValue = readMoneyInput(amount);
  const dateOk = isIsoDate(date);
  const cardId = methodCardId(method);
  const cardMissing = cardId !== null && !cards.some((card) => card.id === cardId);

  const submit = () => {
    setSubmitted(true);
    if (amountValue.value === null || !dateOk || cardMissing) return;
    onSave({ ...(record || {}), period, amount: amountValue.value, paidDate: date, method });
  };

  return (
    <Modal
      open
      title={`${bill.name} · ${monthKeyLabel(period)}`}
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Ödendi</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Tutar (TL)" error={submitted || amount ? amountValue.error : undefined}>
          <AmountInput className="text-input home-input" value={amount} onValueChange={setAmount} placeholder="Örn: 850,40" autoFocus />
        </Field>
        <Field label="Ödeme tarihi" error={submitted && !dateOk ? 'Geçerli bir tarih seçin.' : undefined}>
          <input className="text-input home-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Nasıl ödendi?" wide error={cardMissing ? 'Bu kart Borç Hesaplayıcı’da yok; başka bir yöntem seç.' : undefined} hint={cardId ? 'Kartın ekstresine harcama olarak yazılır; “Ödenmedi yap” ile kalkar.' : 'Bütçeye gider olarak yazılır.'}>
          <MethodSelect value={method} cards={cards} onChange={setMethod} />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function CategoriesDialog({ money, planner, onClose, onAdd, onRename, onDelete }: {
  money: MoneyState;
  planner: DebtPlannerState;
  onClose: () => void;
  onAdd: (name: string, kind: MoneyKind) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (category: MoneyCategory) => void;
}) {
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<MoneyKind>('expense');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<MoneyCategory | null>(null);

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    onAdd(name, newKind);
    setNewName('');
  };

  const renderList = (kind: MoneyKind) => (
    <ul className="finance-line-list money-categories">
      {money.categories.filter((category) => category.kind === kind).map((category) => (
        <li key={category.id}>
          {editing?.id === category.id ? (
            <form className="money-inline-edit" onSubmit={(event) => { event.preventDefault(); if (editing.name.trim()) onRename(category.id, editing.name); setEditing(null); }}>
              <input className="text-input home-input" value={editing.name} maxLength={40} onChange={(event) => setEditing({ id: category.id, name: event.target.value })} autoFocus aria-label="Kategori adı" />
              <button type="submit" className="home-text-btn">Kaydet</button>
              <button type="button" className="home-text-btn" onClick={() => setEditing(null)}>Vazgeç</button>
            </form>
          ) : (
            <>
              <span>{category.name}<small>{categoryUsage(money, planner, category.id)} kayıt</small></span>
              <span className="finance-line-actions">
                <button type="button" className="home-text-btn" onClick={() => setEditing({ id: category.id, name: category.name })}>Adını değiştir</button>
                {!isProtectedCategory(category.id) ? (
                  <button type="button" className="home-text-btn danger-text" onClick={() => (categoryUsage(money, planner, category.id) ? setConfirm(category) : onDelete(category))}>Sil</button>
                ) : null}
              </span>
            </>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <Modal open title="Kategoriler" onClose={onClose} className="money-categories-modal" actions={<button type="button" className="primary-btn home-btn" onClick={onClose}>Tamam</button>}>
      <p className="finance-muted">Kategoriler Para ve Borç Hesaplayıcı’da ortaktır. Kullanılan bir kategoriyi silersen kayıtları “Diğer” altında görünür; hiçbir kayıt silinmez.</p>
      <form className="money-inline-edit" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <input className="text-input home-input" value={newName} maxLength={40} onChange={(event) => setNewName(event.target.value)} placeholder="Yeni kategori" aria-label="Yeni kategori adı" />
        <select className="text-input home-input" value={newKind} onChange={(event) => setNewKind(event.target.value === 'income' ? 'income' : 'expense')} aria-label="Tür">
          <option value="expense">Gider</option>
          <option value="income">Gelir</option>
        </select>
        <button type="submit" className="primary-btn home-btn slim" disabled={!newName.trim()}>Ekle</button>
      </form>
      <h3 className="finance-subtitle">Gider</h3>
      {renderList('expense')}
      <h3 className="finance-subtitle">Gelir</h3>
      {renderList('income')}
      {confirm ? (
        <Note tone="warn">
          “{confirm.name}” {categoryUsage(money, planner, confirm.id)} kayıtta kullanılıyor; silersen bunlar “{confirm.kind === 'income' ? 'Diğer gelir' : 'Diğer'}” altında görünür.{' '}
          <button type="button" className="home-text-btn danger-text" onClick={() => { onDelete(confirm); setConfirm(null); }}>Yine de sil</button>{' '}
          <button type="button" className="home-text-btn" onClick={() => setConfirm(null)}>Vazgeç</button>
        </Note>
      ) : null}
    </Modal>
  );
}
