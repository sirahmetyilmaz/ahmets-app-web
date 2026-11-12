import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson } from '../app/shared';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  HABITS_KEY,
  HABIT_COLORS,
  HABIT_EMOJIS,
  WEEKDAY_LETTER_TR,
  WEEKDAY_SHORT_TR,
  WEEK_ORDER,
  countOn,
  createHabitId,
  currentWeekDays,
  describeFrequency,
  describeStreak,
  formatDayMonth,
  habitCompletion,
  habitGoal,
  habitHeatmap,
  habitStreak,
  isCounterHabit,
  isScheduledOn,
  moveHabit,
  normalizeHabitsState,
  removeHabit,
  restoreHabit,
  setCount,
  tapHabit,
  todayItems,
  todayKey,
  todaySummary,
  upsertHabit,
  weekdayOf,
  type Habit,
  type HabitFrequency,
  type HabitsState,
  type HeatCell,
} from './habits/habitsCore';

// Synced with the mobile app ('/tools/aliskanliklar'); model and logic in habits/habitsCore.ts.

const loadHabits = () => normalizeHabitsState(loadJson<unknown>(HABITS_KEY, {}));

/** Something is stored but it is not a readable object: never overwrite it automatically. */
const isHabitsUnreadable = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(HABITS_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
};

/** Local date, refreshed every minute (so the page rolls over at midnight). */
function useToday() {
  const [today, setToday] = useState(todayKey);
  useEffect(() => {
    const tick = () => setToday((current) => (current === todayKey() ? current : todayKey()));
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);
  return today;
}

const withArchived = (habit: Habit, archived: boolean): Habit => {
  const next = { ...habit };
  if (archived) next.archived = true;
  else delete next.archived;
  return next;
};

const dayLabel =(date: string, today: string) => (date === today ? 'Bugün' : `${WEEKDAY_SHORT_TR[weekdayOf(date)]} ${formatDayMonth(date)}`);

export function AliskanliklarPage() {
  const { showToast } = useToast();
  const today = useToday();
  const [unreadable] = useState(isHabitsUnreadable);
  const [state, setState] = useState<HabitsState>(loadHabits);
  const [dialog, setDialog] = useState<{ habit: Habit | null } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(HABITS_KEY, state, unreadable);

  useStorageRestoreListener([HABITS_KEY], () => {
    const next = loadHabits();
    markSaved(next);
    setState(next);
  });

  const update = (producer: (current: HabitsState) => HabitsState) => {
    if (unreadable) return;
    setState(producer);
  };

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyLate = (producer: (current: HabitsState) => HabitsState) => {
    if (mountedRef.current) {
      update(producer);
      return;
    }
    if (isHabitsUnreadable()) {
      showToast({ message: 'Kayıtlı alışkanlıklar okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(HABITS_KEY, producer(loadHabits()));
    notifyStorageRestored(HABITS_KEY);
  };

  const active = useMemo(() => state.habits.filter((habit) => !habit.archived), [state.habits]);
  const archived = state.habits.filter((habit) => habit.archived);
  const items = useMemo(() => todayItems(state, today), [state, today]);
  const summary = useMemo(() => todaySummary(state, today), [state, today]);
  const stats = useMemo(() => {
    const map = new Map<string, { streak: ReturnType<typeof habitStreak>; completion: ReturnType<typeof habitCompletion> }>();
    active.forEach((habit) => map.set(habit.id, { streak: habitStreak(habit, state, today), completion: habitCompletion(habit, state, today) }));
    return map;
  }, [active, state, today]);

  const bestActive = active.reduce<{ habit: Habit; value: number; unit: 'day' | 'week' } | null>((best, habit) => {
    const streak = stats.get(habit.id)?.streak;
    if (!streak || streak.current <= 0) return best;
    return !best || streak.current > best.value ? { habit, value: streak.current, unit: streak.unit } : best;
  }, null);
  const percents = active.map((habit) => stats.get(habit.id)?.completion.percent).filter((value): value is number => value !== null && value !== undefined);
  const averagePercent = percents.length ? Math.round(percents.reduce((sum, value) => sum + value, 0) / percents.length) : null;

  const tap = (habit: Habit, date: string) => update((current) => tapHabit(current, habit, date));
  const decrement = (habit: Habit, date: string) => update((current) => setCount(current, habit.id, date, countOn(current, habit.id, date) - 1));
  const toggleDay = (habit: Habit, date: string) =>
    update((current) => setCount(current, habit.id, date, countOn(current, habit.id, date) >= habitGoal(habit) ? 0 : habitGoal(habit)));

  const saveHabit = (habit: Habit, isNew: boolean) => {
    update((current) => upsertHabit(current, habit));
    setDialog(null);
    showToast({ message: isNew ? `“${habit.name}” eklendi.` : 'Alışkanlık güncellendi.', tone: 'success' });
  };

  const setArchived = (habit: Habit, value: boolean) => {
    const apply = (current: HabitsState, archive: boolean) => ({
      ...current,
      habits: current.habits.map((item) => (item.id === habit.id ? withArchived(item, archive) : item)),
    });
    update((current) => apply(current, value));
    showToast({
      message: value ? `“${habit.name}” arşivlendi.` : `“${habit.name}” arşivden çıkarıldı.`,
      action: { label: 'Geri al', onAction: () => applyLate((current) => apply(current, !value)) },
    });
  };

  const deleteHabit = (habit: Habit) => {
    const result = removeHabit(state, habit.id);
    const removed = result.removed;
    if (!removed) return;
    update((current) => removeHabit(current, habit.id).state);
    setDialog(null);
    showToast({
      message: `“${habit.name}” ve kayıtları silindi.`,
      action: { label: 'Geri al', onAction: () => applyLate((current) => restoreHabit(current, removed)) },
    });
  };

  return (
    <section className="finance-page habits-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı alışkanlık verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <div className="finance-kpis wide">
        <Kpi label="Bugün" value={summary.total ? `${summary.done} / ${summary.total}` : '--'} tone={summary.total && summary.done === summary.total ? 'good' : 'accent'} sub={summary.total ? (summary.done === summary.total ? 'Bugünün hepsi tamam 🎉' : `${summary.total - summary.done} alışkanlık kaldı`) : 'Bugün planlı alışkanlık yok'} />
        <Kpi label="En uzun aktif seri" value={bestActive ? describeStreak(bestActive.value, bestActive.unit) : '--'} sub={bestActive ? `${bestActive.habit.emoji} ${bestActive.habit.name}` : 'Seri, işaretledikçe başlar'} />
        <Kpi label="Son 30 gün" value={averagePercent !== null ? `%${averagePercent}` : '--'} sub="Ortalama tamamlama" />
        <Kpi label="Alışkanlık" value={String(active.length)} sub={archived.length ? `${archived.length} arşivde` : 'Aktif'} />
      </div>

      <FinanceCard
        title="Bugün"
        icon="check"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setDialog({ habit: null })} disabled={unreadable}>+ Alışkanlık</button>}
      >
        {active.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz alışkanlık yok</strong>
            <span>Su içmek, yürüyüş, kitap okumak… Takip etmek istediğin alışkanlığı ekle; her gün tek dokunuşla işaretle, serini ve haftalık tablonu gör.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setDialog({ habit: null })} disabled={unreadable}>İlk alışkanlığı ekle</button></div>
          </div>
        ) : (
          <ul className="habit-today-list">
            {items.map((item) => {
              const { habit } = item;
              const streak = stats.get(habit.id)?.streak;
              const counter = isCounterHabit(habit);
              const sub = [
                item.weekDone !== undefined && habit.frequency.type === 'weekly' ? `Bu hafta ${item.weekDone}/${habit.frequency.times}` : describeFrequency(habit),
                streak && streak.current > 0 ? `🔥 ${describeStreak(streak.current, streak.unit)}` : '',
                !item.due && !item.done ? (habit.frequency.type === 'weekly' ? 'haftalık hedef tamam' : 'bugün plan dışı') : '',
              ].filter(Boolean).join(' · ');
              return (
                <li key={habit.id} className={`habit-today${item.done ? ' done' : ''}${item.due ? '' : ' off'}`} style={{ ['--habit-color' as string]: habit.color }}>
                  <button
                    type="button"
                    className="habit-check"
                    onClick={() => tap(habit, today)}
                    disabled={unreadable}
                    aria-pressed={counter ? undefined : item.done}
                    aria-label={counter ? `${habit.name}: bir ekle (${item.count}/${item.goal})` : `${habit.name}: ${item.done ? 'işareti kaldır' : 'tamamlandı olarak işaretle'}`}
                  >
                    <span className="habit-emoji" aria-hidden="true">{item.done ? '✓' : habit.emoji}</span>
                  </button>
                  <div className="habit-today-info">
                    <strong>{habit.emoji} {habit.name}</strong>
                    <span className="finance-muted">{sub}</span>
                    {counter ? (
                      <div className="habit-progress" aria-hidden="true"><span style={{ width: `${Math.min(100, (item.count / item.goal) * 100)}%` }} /></div>
                    ) : null}
                  </div>
                  {counter ? (
                    <div className="habit-counter">
                      <button type="button" className="secondary-btn home-btn slim" onClick={() => decrement(habit, today)} disabled={unreadable || item.count === 0} aria-label={`${habit.name}: bir azalt`}>−</button>
                      <span className="habit-count">{item.count}/{item.goal}{habit.unit ? <small> {habit.unit}</small> : null}</span>
                      <button type="button" className="secondary-btn home-btn slim" onClick={() => tap(habit, today)} disabled={unreadable} aria-label={`${habit.name}: bir ekle`}>+</button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </FinanceCard>

      {active.length ? (
        <FinanceCard title="Alışkanlıklarım" icon="habit">
          <ul className="habit-cards">
            {active.map((habit, index) => (
              <HabitCard
                key={habit.id}
                habit={habit}
                state={state}
                today={today}
                stats={stats.get(habit.id)}
                disabled={unreadable}
                isFirst={index === 0}
                isLast={index === active.length - 1}
                onToggleDay={(date) => toggleDay(habit, date)}
                onEdit={() => setDialog({ habit })}
                onMove={(direction) => update((current) => moveHabit(current, habit.id, direction))}
                onArchive={() => setArchived(habit, true)}
              />
            ))}
          </ul>
        </FinanceCard>
      ) : null}

      {archived.length ? (
        <FinanceCard title={`Arşiv (${archived.length})`} icon="archive" actions={<button type="button" className="home-text-btn" onClick={() => setShowArchived((value) => !value)} aria-expanded={showArchived}>{showArchived ? 'Gizle' : 'Göster'}</button>}>
          {showArchived ? (
            <ul className="habit-archived">
              {archived.map((habit) => (
                <li key={habit.id}>
                  <span>{habit.emoji} {habit.name}<small className="finance-muted"> · {describeFrequency(habit)}</small></span>
                  <div className="habit-actions">
                    <button type="button" className="home-text-btn" onClick={() => setArchived(habit, false)} disabled={unreadable}>Arşivden çıkar</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => deleteHabit(habit)} disabled={unreadable}>Sil</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="finance-muted">Arşivdeki alışkanlıklar bugün listesinde görünmez; kayıtları saklanır.</p>}
        </FinanceCard>
      ) : null}

      {dialog ? (
        <HabitDialog
          initial={dialog.habit}
          onClose={() => setDialog(null)}
          onSave={(habit) => saveHabit(habit, !dialog.habit)}
          onDelete={dialog.habit ? () => deleteHabit(dialog.habit as Habit) : undefined}
        />
      ) : null}
    </section>
  );
}

type HabitStats = { streak: ReturnType<typeof habitStreak>; completion: ReturnType<typeof habitCompletion> } | undefined;

function HabitCard({ habit, state, today, stats, disabled, isFirst, isLast, onToggleDay, onEdit, onMove, onArchive }: {
  habit: Habit;
  state: HabitsState;
  today: string;
  stats: HabitStats;
  disabled: boolean;
  isFirst: boolean;
  isLast: boolean;
  onToggleDay: (date: string) => void;
  onEdit: () => void;
  onMove: (direction: -1 | 1) => void;
  onArchive: () => void;
}) {
  const week = currentWeekDays(today);
  const heatmap = useMemo(() => habitHeatmap(habit, state, today, 12), [habit, state, today]);
  const goal = habitGoal(habit);
  return (
    <li className="habit-card" style={{ ['--habit-color' as string]: habit.color }}>
      <div className="habit-card-head">
        <span className="habit-badge" aria-hidden="true">{habit.emoji}</span>
        <div className="habit-card-title">
          <strong>{habit.name}</strong>
          <span className="finance-muted">{describeFrequency(habit)}{goal > 1 ? ` · günde ${goal}${habit.unit ? ` ${habit.unit}` : ''}` : ''}</span>
        </div>
      </div>
      <div className="habit-stats">
        <span><strong>{stats ? describeStreak(stats.streak.current, stats.streak.unit) : '--'}</strong><small>Seri</small></span>
        <span><strong>{stats ? describeStreak(stats.streak.best, stats.streak.unit) : '--'}</strong><small>En iyi</small></span>
        <span><strong>{stats?.completion.percent !== null && stats?.completion.percent !== undefined ? `%${stats.completion.percent}` : '--'}</strong><small>30 gün</small></span>
      </div>
      <div className="habit-week" role="group" aria-label="Bu hafta">
        {week.map((date) => {
          const count = countOn(state, habit.id, date);
          const done = count >= goal;
          const future = date > today;
          const planned = isScheduledOn(habit, date);
          return (
            <button
              key={date}
              type="button"
              className={`habit-day${done ? ' done' : count > 0 ? ' partial' : ''}${date === today ? ' today' : ''}${planned ? '' : ' unplanned'}`}
              onClick={() => onToggleDay(date)}
              disabled={disabled || future}
              aria-pressed={done}
              aria-label={`${dayLabel(date, today)}: ${done ? 'tamamlandı' : count > 0 ? `${count}/${goal}` : 'yapılmadı'}`}
              title={dayLabel(date, today)}
            >
              <small>{WEEKDAY_SHORT_TR[weekdayOf(date)]}</small>
              <span>{done ? '✓' : count > 0 ? count : date.slice(8, 10)}</span>
            </button>
          );
        })}
      </div>
      <Heatmap columns={heatmap} today={today} />
      <div className="habit-actions">
        <button type="button" className="home-text-btn" onClick={onEdit} disabled={disabled}>Düzenle</button>
        <button type="button" className="home-text-btn" onClick={() => onMove(-1)} disabled={disabled || isFirst} aria-label={`${habit.name}: yukarı taşı`}>↑</button>
        <button type="button" className="home-text-btn" onClick={() => onMove(1)} disabled={disabled || isLast} aria-label={`${habit.name}: aşağı taşı`}>↓</button>
        <button type="button" className="home-text-btn" onClick={onArchive} disabled={disabled}>Arşivle</button>
      </div>
    </li>
  );
}

const HEAT_LABEL: Record<HeatCell['state'], string> = { done: 'tamam', partial: 'kısmen', missed: 'kaçırıldı', off: 'plan dışı', future: '', before: 'başlamadan önce' };

function Heatmap({ columns, today }: { columns: HeatCell[][]; today: string }) {
  return (
    <div className="habit-heatmap" aria-label="Son 12 hafta">
      <div className="habit-heat-days" aria-hidden="true">
        {WEEK_ORDER.map((day, index) => <span key={day}>{index % 2 === 0 ? WEEKDAY_LETTER_TR[day] : ''}</span>)}
      </div>
      <div className="habit-heat-grid">
        {columns.map((column) => (
          <div key={column[0].date} className="habit-heat-col">
            {column.map((cell) => (
              <span
                key={cell.date}
                className={`habit-heat-cell ${cell.state}${cell.date === today ? ' today' : ''}`}
                title={cell.state === 'future' ? undefined : `${formatDayMonth(cell.date)}: ${HEAT_LABEL[cell.state]}${cell.count > 1 ? ` (${cell.count})` : ''}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

type FrequencyType = HabitFrequency['type'];

function HabitDialog({ initial, onClose, onSave, onDelete }: { initial: Habit | null; onClose: () => void; onSave: (habit: Habit) => void; onDelete?: () => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [emoji, setEmoji] = useState(initial?.emoji || HABIT_EMOJIS[0]);
  const [color, setColor] = useState(initial?.color || HABIT_COLORS[0]);
  const [type, setType] = useState<FrequencyType>(initial?.frequency.type || 'daily');
  const [days, setDays] = useState<number[]>(initial?.frequency.type === 'weekdays' ? initial.frequency.days : [1, 2, 3, 4, 5]);
  const [times, setTimes] = useState(initial?.frequency.type === 'weekly' ? initial.frequency.times : 3);
  const [target, setTarget] = useState(initial?.target ? String(initial.target) : '');
  const [unit, setUnit] = useState(initial?.unit || '');
  const [submitted, setSubmitted] = useState(false);

  const nameError = !name.trim() ? 'Bir ad yaz.' : undefined;
  const daysError = type === 'weekdays' && days.length === 0 ? 'En az bir gün seç.' : undefined;
  const targetValue = target.trim() ? Number(target.trim()) : null;
  const targetError = targetValue !== null && (!Number.isInteger(targetValue) || targetValue < 1 || targetValue > 999) ? '1 ile 999 arasında tam sayı gir.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (nameError || daysError || targetError) return;
    const base: Record<string, unknown> = { ...(initial || {}) };
    const frequency: HabitFrequency = type === 'weekdays'
      ? (days.length === 7 ? { type: 'daily' } : { type: 'weekdays', days: [...days].sort((a, b) => a - b) })
      : type === 'weekly' ? { type: 'weekly', times } : { type: 'daily' };
    const habit = {
      ...base,
      id: initial?.id || createHabitId(),
      name: name.trim().slice(0, 80),
      emoji: emoji.trim().slice(0, 16) || '✅',
      color,
      frequency,
      createdAt: initial?.createdAt || Date.now(),
    } as Habit;
    if (!initial) habit.startDate = todayKey();
    if (targetValue !== null && targetValue >= 2) habit.target = targetValue;
    else delete habit.target;
    const trimmedUnit = unit.trim().slice(0, 20);
    if (trimmedUnit && habit.target) habit.unit = trimmedUnit;
    else delete habit.unit;
    onSave(habit);
  };

  const toggleDay = (day: number) => setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));

  return (
    <Modal
      open
      title={initial ? 'Alışkanlığı düzenle' : 'Yeni alışkanlık'}
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          {onDelete ? <button type="button" className="danger-btn home-btn" onClick={onDelete}>Sil</button> : null}
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>{initial ? 'Kaydet' : 'Ekle'}</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Ad" wide error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Su iç, 20 dk yürü" autoFocus />
        </Field>
        <div className="finance-field wide">
          <span className="finance-field-label">Simge</span>
          <div className="habit-emoji-row">
            <input className="text-input home-input habit-emoji-input" value={emoji} maxLength={16} onChange={(event) => setEmoji(event.target.value)} aria-label="Simge (emoji)" />
            {HABIT_EMOJIS.map((item) => (
              <button key={item} type="button" className={`habit-emoji-pick${emoji === item ? ' active' : ''}`} onClick={() => setEmoji(item)} aria-label={`Simge ${item}`} aria-pressed={emoji === item}>{item}</button>
            ))}
          </div>
        </div>
        <div className="finance-field wide">
          <span className="finance-field-label">Renk</span>
          <div className="habit-color-row" role="radiogroup" aria-label="Renk">
            {HABIT_COLORS.map((item) => (
              <button key={item} type="button" role="radio" aria-checked={color === item} aria-label={`Renk ${item}`} className={`habit-color-pick${color === item ? ' active' : ''}`} style={{ background: item }} onClick={() => setColor(item)} />
            ))}
          </div>
        </div>
        <div className="finance-field wide">
          <span className="finance-field-label">Sıklık</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Sıklık">
            {([['daily', 'Her gün'], ['weekdays', 'Belirli günler'], ['weekly', 'Haftada N kez']] as Array<[FrequencyType, string]>).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={type === value} className={`home-pill${type === value ? ' active' : ''}`} onClick={() => setType(value)}>{label}</button>
            ))}
          </div>
          {type === 'weekdays' ? (
            <div className="home-pill-row" role="group" aria-label="Günler">
              {WEEK_ORDER.map((day) => (
                <button key={day} type="button" aria-pressed={days.includes(day)} className={`home-pill${days.includes(day) ? ' active' : ''}`} onClick={() => toggleDay(day)}>{WEEKDAY_SHORT_TR[day]}</button>
              ))}
            </div>
          ) : null}
          {type === 'weekly' ? (
            <div className="home-pill-row" role="radiogroup" aria-label="Haftada kaç kez">
              {[1, 2, 3, 4, 5, 6].map((value) => (
                <button key={value} type="button" role="radio" aria-checked={times === value} className={`home-pill${times === value ? ' active' : ''}`} onClick={() => setTimes(value)}>{value} kez</button>
              ))}
            </div>
          ) : null}
          {submitted && daysError ? <span className="finance-field-error" role="alert">{daysError}</span> : null}
        </div>
        <Field label="Günlük hedef (opsiyonel)" error={targetError} hint="Örn. 8 bardak: gün, sayı 8’e ulaşınca tamamlanır. Boş = tek dokunuş.">
          <input className="text-input home-input" inputMode="numeric" value={target} onChange={(event) => setTarget(event.target.value.replace(/[^\d]/g, '').slice(0, 3))} placeholder="Örn: 8" />
        </Field>
        <Field label="Birim (opsiyonel)">
          <input className="text-input home-input" value={unit} maxLength={20} onChange={(event) => setUnit(event.target.value)} placeholder="Örn: bardak, sayfa" disabled={!targetValue || targetValue < 2} />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
