import { useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { loadJson, saveJson } from '../../app/shared';
import { useToast } from '../../components/Toast';
import { HABITS_KEY, countOn, normalizeHabitsState, setCount, tapHabit, todayItems, type Habit, type HabitsState } from '../habits/habitsCore';
import {
  MONEY_KEY, billDueDate, billRecordFor, isBillShownIn, isSubscriptionActive, monthKeyOfDate, addMonthsToKey,
  nextChargeDate, normalizeMoney, todayIsoLocal,
} from '../money/moneyCore';
import {
  REMINDERS_KEY, addWater, dosesOn, formatMl, normalizeRemindersState, nowMinutes, removeLastWater, setDoseStatus, timeToMinutes, waterTotal,
  type DoseItem, type RemindersState,
} from '../reminders/remindersCore';
import { getDayDifference } from './HomeUpcomingEventsCard';
import { HomeCard } from './HomeCard';

/** How far ahead "Yaklaşan ödemeler" looks. */
const PAYMENT_HORIZON_DAYS = 10;
const MAX_HABITS = 5;
const MAX_PAYMENTS = 4;

type UpcomingPayment = { id: string; name: string; date: string; amount: number | null; kind: 'Abonelik' | 'Fatura' };

const formatTry = (amount: number) => amount.toLocaleString('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });

const relativeDay = (today: string, date: string) => {
  const diff = getDayDifference(today, date);
  if (diff < 0) return 'Gecikti';
  if (diff === 0) return 'Bugün';
  if (diff === 1) return 'Yarın';
  return `${diff} gün`;
};

const addDaysIso = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

/** Something is stored but it is not a readable object: never overwrite it (same rule as the tool pages). */
const isStoredObjectUnreadable = (key: string) => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return true;
  }
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
};

const loadHabits = () => normalizeHabitsState(loadJson<unknown>(HABITS_KEY, {}));
const loadReminders = () => normalizeRemindersState(loadJson<unknown>(REMINDERS_KEY, {}));

/**
 * Applies `producer` to the freshly stored state (never a stale in-memory copy) and saves it.
 * Returns false — writing nothing — when the stored data cannot be read.
 */
const writeStored = <T,>(key: string, load: () => T, producer: (current: T) => T) => {
  if (isStoredObjectUnreadable(key)) return false;
  saveJson(key, producer(load()));
  return true;
};

type HomeDailySummaryCardProps = {
  /** Changes every minute so "today" and the next dose stay current. */
  clockTick: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

/**
 * Daily summary from the Alışkanlıklar, Su & İlaç and Para tools. Opening it never writes; the
 * quick actions (+1 bardak, alışkanlık işaretle, ilaç aldım) write only on a tap, always onto the
 * freshly stored state, never over unreadable data, and offer "Geri al". Payments stay read-only.
 * The page remounts when any of these keys change from another device (ROUTE_DATA_KEY_PREFIXES['/home']).
 */
export function HomeDailySummaryCard({ clockTick, collapsed, onToggleCollapsed }: HomeDailySummaryCardProps) {
  const today = todayIsoLocal();
  const { showToast } = useToast();
  // Bumped after each quick action so the summaries re-read storage.
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((value) => value + 1);

  const habitsLocked = useMemo(() => isStoredObjectUnreadable(HABITS_KEY), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const remindersLocked = useMemo(() => isStoredObjectUnreadable(REMINDERS_KEY), [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateHabits = (producer: (current: HabitsState) => HabitsState) => {
    const ok = writeStored(HABITS_KEY, loadHabits, producer);
    if (!ok) showToast({ message: 'Kayıtlı alışkanlıklar okunamadı; değişiklik yapılmadı.', tone: 'error' });
    refresh();
    return ok;
  };

  const updateReminders = (producer: (current: RemindersState) => RemindersState) => {
    const ok = writeStored(REMINDERS_KEY, loadReminders, producer);
    if (!ok) showToast({ message: 'Kayıtlı su/ilaç verileri okunamadı; değişiklik yapılmadı.', tone: 'error' });
    refresh();
    return ok;
  };

  const tap = (habit: Habit) => {
    const before = countOn(loadHabits(), habit.id, today);
    if (!updateHabits((current) => tapHabit(current, habit, today))) return;
    const after = countOn(loadHabits(), habit.id, today);
    showToast({
      message: after > before ? `“${habit.name}” işaretlendi.` : `“${habit.name}” işareti kaldırıldı.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => updateHabits((current) => setCount(current, habit.id, today, before)) },
    });
  };

  const drink = (glassMl: number) => {
    if (!updateReminders((current) => addWater(current, today, glassMl))) return;
    showToast({
      message: `${formatMl(glassMl)} su eklendi.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => updateReminders((current) => removeLastWater(current, today)) },
    });
  };

  const takeDose = (dose: DoseItem) => {
    if (!updateReminders((current) => setDoseStatus(current, today, dose.slot, 'taken'))) return;
    showToast({
      message: `${dose.medicine.name} (${dose.time}) alındı.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => updateReminders((current) => setDoseStatus(current, today, dose.slot, dose.status)) },
    });
  };

  const habits = useMemo(() => {
    const state = loadHabits();
    const due = todayItems(state, today).filter((item) => item.due);
    return { hasAny: state.habits.some((habit) => !habit.archived), due, done: due.filter((item) => item.done).length };
  }, [today, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const reminders = useMemo(() => {
    const state = loadReminders();
    const drunk = waterTotal(state, today);
    const goal = Math.max(1, state.water.goalMl);
    const doses = dosesOn(state, today);
    const now = nowMinutes();
    const nextDose = doses.find((dose) => dose.status === null && timeToMinutes(dose.time) >= now)
      || doses.find((dose) => dose.status === null)
      || null;
    return {
      drunk, goal, glassMl: state.water.glassMl,
      percent: Math.min(100, Math.round((drunk / goal) * 100)),
      doses, taken: doses.filter((dose) => dose.status === 'taken').length, nextDose,
    };
    // clockTick re-evaluates the next dose as time passes; version re-reads after a quick action.
  }, [today, clockTick, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const payments = useMemo((): UpcomingPayment[] => {
    const state = normalizeMoney(loadJson<unknown>(MONEY_KEY, {}));
    const horizon = addDaysIso(today, PAYMENT_HORIZON_DAYS);
    const list: UpcomingPayment[] = [];
    for (const sub of state.subscriptions) {
      if (!isSubscriptionActive(sub, today)) continue;
      const date = nextChargeDate(sub, today);
      if (date && date <= horizon) list.push({ id: `s-${sub.id}`, name: sub.name, date, amount: sub.amount, kind: 'Abonelik' });
    }
    const thisMonth = monthKeyOfDate(today);
    for (const period of [thisMonth, addMonthsToKey(thisMonth, 1)]) {
      for (const bill of state.bills) {
        if (!isBillShownIn(bill, period) || billRecordFor(bill, period)) continue;
        const date = billDueDate(bill, period);
        if (!date || date > horizon) continue;
        // Unpaid bills from this month stay listed (as "Gecikti") until marked paid.
        if (date < today && period !== thisMonth) continue;
        list.push({ id: `b-${bill.id}-${period}`, name: bill.name, date, amount: typeof bill.amount === 'number' ? bill.amount : null, kind: 'Fatura' });
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [today]);

  const visibleHabits = habits.due.slice(0, MAX_HABITS);
  const visiblePayments = payments.slice(0, MAX_PAYMENTS);
  const paymentTotal = payments.reduce((sum, item) => sum + (item.amount || 0), 0);

  return (
    <HomeCard title="Günün Özeti" icon="target" className="home-daily-card" collapsed={collapsed} onToggleCollapsed={onToggleCollapsed}>
      <section className="home-daily-section" style={{ '--g': 'var(--g-yasam)' } as CSSProperties} aria-label="Alışkanlıklar">
        <div className="home-daily-head">
          <Link to="/aliskanliklar" className="home-daily-title">Alışkanlıklar</Link>
          {habits.due.length > 0 ? <span className="home-daily-count">{habits.done}/{habits.due.length}</span> : null}
        </div>
        {!habits.hasAny ? (
          <p className="home-daily-empty">Henüz alışkanlık yok. <Link to="/aliskanliklar" className="home-link-btn">Ekle</Link></p>
        ) : habits.due.length === 0 ? (
          <p className="home-daily-empty">Bugün planlı alışkanlık yok.</p>
        ) : (
          <ul className="home-daily-habits">
            {visibleHabits.map((item) => (
              <li key={item.habit.id} className={item.done ? 'done' : undefined}>
                <button
                  type="button"
                  className="home-daily-check"
                  onClick={() => tap(item.habit)}
                  disabled={habitsLocked}
                  aria-pressed={item.goal > 1 ? undefined : item.done}
                  aria-label={item.goal > 1 ? `${item.habit.name}: bir ekle (${item.count}/${item.goal})` : `${item.habit.name}: ${item.done ? 'işareti kaldır' : 'tamamlandı olarak işaretle'}`}
                >
                  {item.done ? '✓' : item.goal > 1 ? '+' : ''}
                </button>
                <span className="home-daily-habit-name">{item.habit.emoji} {item.habit.name}</span>
                {item.goal > 1 ? <span className="home-daily-meta">{item.count}/{item.goal}</span> : null}
              </li>
            ))}
            {habits.due.length > MAX_HABITS ? <li className="home-daily-more">+{habits.due.length - MAX_HABITS} alışkanlık daha</li> : null}
          </ul>
        )}
      </section>

      <section className="home-daily-section" style={{ '--g': 'var(--g-dil)' } as CSSProperties} aria-label="Su ve ilaç">
        <div className="home-daily-head">
          <Link to="/hatirlaticilar" className="home-daily-title">Su & İlaç</Link>
          <span className="home-daily-count">{formatMl(reminders.drunk)} / {formatMl(reminders.goal)}</span>
        </div>
        <div className="home-daily-bar" role="progressbar" aria-label="Günlük su hedefi" aria-valuemin={0} aria-valuemax={100} aria-valuenow={reminders.percent}>
          <span style={{ width: `${reminders.percent}%` }} />
        </div>
        <div className="home-daily-actions">
          <button type="button" className="secondary-btn home-btn slim" onClick={() => drink(reminders.glassMl)} disabled={remindersLocked}>
            +1 bardak ({formatMl(reminders.glassMl)})
          </button>
        </div>
        {reminders.doses.length > 0 ? (
          <div className="home-daily-line">
            <span>İlaç {reminders.taken}/{reminders.doses.length}</span>
            {reminders.nextDose ? (
              <span className="home-daily-dose">
                <span className="home-daily-meta">{reminders.nextDose.medicine.name} · {reminders.nextDose.time}</span>
                <button
                  type="button"
                  className="home-text-btn"
                  onClick={() => reminders.nextDose && takeDose(reminders.nextDose)}
                  disabled={remindersLocked}
                  aria-label={`${reminders.nextDose.medicine.name} (${reminders.nextDose.time}) alındı olarak işaretle`}
                >
                  Aldım
                </button>
              </span>
            ) : <span className="home-daily-meta">Bugünkü dozlar tamam</span>}
          </div>
        ) : null}
      </section>

      <section className="home-daily-section" style={{ '--g': 'var(--g-hesap)' } as CSSProperties} aria-label="Yaklaşan ödemeler">
        <div className="home-daily-head">
          <Link to="/para" className="home-daily-title">Yaklaşan ödemeler</Link>
          {paymentTotal > 0 ? <span className="home-daily-count">{formatTry(paymentTotal)}</span> : null}
        </div>
        {payments.length === 0 ? (
          <p className="home-daily-empty">Önümüzdeki {PAYMENT_HORIZON_DAYS} günde ödeme yok.</p>
        ) : (
          <ul className="home-daily-payments">
            {visiblePayments.map((item) => {
              const rel = relativeDay(today, item.date);
              return (
                <li key={item.id}>
                  <span className="home-daily-pay-name">{item.name}</span>
                  <span className={rel === 'Gecikti' ? 'home-daily-when late' : 'home-daily-when'}>{rel}</span>
                  <span className="home-daily-amount">{item.amount !== null ? formatTry(item.amount) : '—'}</span>
                </li>
              );
            })}
            {payments.length > MAX_PAYMENTS ? <li className="home-daily-more">+{payments.length - MAX_PAYMENTS} ödeme daha</li> : null}
          </ul>
        )}
      </section>
    </HomeCard>
  );
}
