import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson, saveJson } from '../app/shared';
import { usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  REMINDERS_KEY,
  WEEKDAY_SHORT_TR,
  WEEK_ORDER,
  addWater,
  adherence,
  createMedicineId,
  describeDays,
  dosesOn,
  formatDateTr,
  formatDayMonth,
  formatWater,
  normalizeRemindersState,
  normalizeTimes,
  nowMinutes,
  removeLastWater,
  removeMedicine,
  restoreMedicine,
  setDoseStatus,
  todayKey,
  upsertMedicine,
  waterHistory,
  waterReminderTimes,
  isOvernightWindow,
  waterTotal,
  weekdayOf,
  type DoseItem,
  type DoseStatus,
  type Medicine,
  type RemindersState,
  type WaterSettings,
} from './reminders/remindersCore';

// Synced with the mobile app ('/tools/hatirlaticilar'), which also schedules the notifications.
// Model and logic in reminders/remindersCore.ts.

const loadReminders = () => normalizeRemindersState(loadJson<unknown>(REMINDERS_KEY, {}));

/** Something is stored but it is not a readable object: never overwrite it automatically. */
const isRemindersUnreadable = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(REMINDERS_KEY);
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

/** Local date + minute of day, refreshed every minute. */
function useClock() {
  const [clock, setClock] = useState(() => ({ today: todayKey(), minutes: nowMinutes() }));
  useEffect(() => {
    const tick = () => setClock((current) => {
      const next = { today: todayKey(), minutes: nowMinutes() };
      return next.today === current.today && next.minutes === current.minutes ? current : next;
    });
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);
  return clock;
}

const dayName = (date: string, today: string) => (date === today ? 'Bugün' : WEEKDAY_SHORT_TR[weekdayOf(date)]);

export function HatirlaticilarPage() {
  const { showToast } = useToast();
  const { today, minutes } = useClock();
  const [unreadable] = useState(isRemindersUnreadable);
  const [state, setState] = useState<RemindersState>(loadReminders);
  const [medicineDialog, setMedicineDialog] = useState<{ medicine: Medicine | null } | null>(null);
  const [waterDialog, setWaterDialog] = useState(false);
  const [customAmount, setCustomAmount] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(REMINDERS_KEY, state, unreadable);

  useStorageRestoreListener([REMINDERS_KEY], () => {
    const next = loadReminders();
    markSaved(next);
    setState(next);
  });

  const update = (producer: (current: RemindersState) => RemindersState) => {
    if (unreadable) return;
    setState(producer);
  };

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyLate = (producer: (current: RemindersState) => RemindersState) => {
    if (mountedRef.current) {
      update(producer);
      return;
    }
    if (isRemindersUnreadable()) {
      showToast({ message: 'Kayıtlı veriler okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(REMINDERS_KEY, producer(loadReminders()));
    notifyStorageRestored(REMINDERS_KEY);
  };

  const water = state.water;
  const total = waterTotal(state, today);
  const percent = water.goalMl > 0 ? Math.round((total / water.goalMl) * 100) : 0;
  const history = useMemo(() => waterHistory(state, today, 7), [state, today]);
  const historyMax = Math.max(water.goalMl, ...history.map((day) => day.total));
  const doses = useMemo(() => dosesOn(state, today), [state, today]);
  const week = useMemo(() => adherence(state, today, 7, minutes), [state, today, minutes]);
  const activeMeds = state.medicines.filter((medicine) => !medicine.archived && (!medicine.endDate || medicine.endDate >= today));
  const endedMeds = state.medicines.filter((medicine) => !activeMeds.includes(medicine));
  const takenToday = doses.filter((dose) => dose.status === 'taken').length;
  const weekWaterAvg = Math.round(history.reduce((sum, day) => sum + day.total, 0) / history.length);

  const drink = (amount: number) => {
    update((current) => addWater(current, today, amount));
    showToast({
      message: `${formatWater(amount, water)} eklendi.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => applyLate((current) => removeLastWater(current, today)) },
    });
  };

  const addCustom = () => {
    const amount = Number(customAmount.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast({ message: 'Geçerli bir miktar gir.', tone: 'error' });
      return;
    }
    const ml = water.unit === 'glass' ? amount * water.glassMl : amount;
    if (ml > 5000) {
      showToast({ message: 'Tek seferde en fazla 5 L eklenebilir.', tone: 'error' });
      return;
    }
    drink(ml);
    setCustomAmount('');
  };

  const undoLastDrink = () => {
    const list = state.waterLog[today] || [];
    const last = list[list.length - 1];
    if (!last) return;
    update((current) => removeLastWater(current, today));
    showToast({ message: `${formatWater(last, water)} geri alındı.`, action: { label: 'Geri al', onAction: () => applyLate((current) => addWater(current, today, last)) } });
  };

  const markDose = (dose: DoseItem, status: DoseStatus) => {
    const next = dose.status === status ? null : status;
    update((current) => setDoseStatus(current, today, dose.slot, next));
  };

  const saveMedicine = (medicine: Medicine, isNew: boolean) => {
    update((current) => upsertMedicine(current, medicine));
    setMedicineDialog(null);
    showToast({ message: isNew ? `“${medicine.name}” eklendi.` : 'İlaç güncellendi.', tone: 'success' });
  };

  const deleteMedicine = (medicine: Medicine) => {
    const removed = removeMedicine(state, medicine.id).removed;
    if (!removed) return;
    update((current) => removeMedicine(current, medicine.id).state);
    setMedicineDialog(null);
    showToast({ message: `“${medicine.name}” silindi.`, action: { label: 'Geri al', onAction: () => applyLate((current) => restoreMedicine(current, removed)) } });
  };

  return (
    <section className="finance-page reminders-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı su/ilaç verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}
      <Note>Bildirimler mobil uygulamada: hatırlatmaları telefonda açtığında ilaç saatlerinde ve su aralıklarında bildirim gelir. Burada takip ve düzenleme yapabilirsin; hepsi senkronlanır.</Note>

      <div className="finance-kpis wide">
        <Kpi label="Su (bugün)" value={formatWater(total, water)} tone={percent >= 100 ? 'good' : 'accent'} sub={`Hedef ${formatWater(water.goalMl, water)} · %${percent}`} />
        <Kpi label="İlaç (bugün)" value={doses.length ? `${takenToday} / ${doses.length}` : '--'} tone={doses.length && takenToday === doses.length ? 'good' : undefined} sub={doses.length ? 'alınan doz' : 'Bugün planlı doz yok'} />
        <Kpi label="İlaç uyumu (7 gün)" value={week.percent !== null ? `%${week.percent}` : '--'} tone={week.percent === null ? undefined : week.percent >= 80 ? 'good' : week.percent >= 50 ? 'warn' : 'bad'} sub={week.expected ? `${week.taken}/${week.expected} doz alındı` : 'Henüz doz yok'} />
        <Kpi label="Su ortalaması (7 gün)" value={formatWater(weekWaterAvg, water)} sub="günlük" />
      </div>

      <div className="finance-layout">
        <FinanceCard
          title="Su"
          icon="drop"
          actions={<button type="button" className="secondary-btn home-btn slim" onClick={() => setWaterDialog(true)} disabled={unreadable}>Ayarlar</button>}
        >
          <div className="rem-water-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} aria-label="Günlük su hedefi">
            <span style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          <p className="rem-water-total"><strong>{formatWater(total, water)}</strong> / {formatWater(water.goalMl, water)} {percent >= 100 ? '· hedef tamam 🎉' : `· ${formatWater(Math.max(0, water.goalMl - total), water)} kaldı`}</p>
          <div className="rem-water-actions">
            <button type="button" className="primary-btn home-btn" onClick={() => drink(water.glassMl)} disabled={unreadable}>+1 bardak ({water.glassMl} ml)</button>
            <button type="button" className="secondary-btn home-btn" onClick={undoLastDrink} disabled={unreadable || !(state.waterLog[today] || []).length}>Sonuncuyu geri al</button>
          </div>
          <form className="rem-water-custom" onSubmit={(event) => { event.preventDefault(); addCustom(); }}>
            <input
              className="text-input home-input"
              inputMode="decimal"
              value={customAmount}
              onChange={(event) => setCustomAmount(event.target.value.replace(/[^\d.,]/g, '').slice(0, 6))}
              placeholder={water.unit === 'glass' ? 'Bardak (örn. 1,5)' : 'Miktar (ml)'}
              aria-label={water.unit === 'glass' ? 'Bardak sayısı' : 'Miktar (ml)'}
              disabled={unreadable}
            />
            <button type="submit" className="secondary-btn home-btn" disabled={unreadable || !customAmount}>Ekle</button>
          </form>
          <div className="rem-bars" aria-label="Son 7 gün su">
            {history.map((day) => (
              <div key={day.date} className={`rem-bar${day.percent >= 100 ? ' met' : ''}${day.date === today ? ' today' : ''}`} title={`${formatDayMonth(day.date)}: ${formatWater(day.total, water)} (%${day.percent})`}>
                <span className="rem-bar-track"><span style={{ height: `${historyMax > 0 ? Math.round((day.total / historyMax) * 100) : 0}%` }} /></span>
                <small>{dayName(day.date, today)}</small>
              </div>
            ))}
          </div>
          <p className="finance-muted">
            {water.reminder.enabled
              ? `Su hatırlatması (mobil): ${water.reminder.start}–${water.reminder.end} arası ${water.reminder.everyHours} saatte bir (${waterReminderTimes(water).length} bildirim/gün).`
              : 'Su hatırlatması kapalı. Ayarlar’dan açabilirsin; bildirimler mobil uygulamada gelir.'}
          </p>
        </FinanceCard>

        <FinanceCard title="Bugünkü ilaçlar" icon="check">
          {doses.length === 0 ? (
            <p className="home-empty-line">{activeMeds.length ? 'Bugün için planlı doz yok.' : 'İlaç eklediğinde bugünkü dozlar burada listelenir.'}</p>
          ) : (
            <ul className="rem-doses">
              {doses.map((dose) => {
                const late = !dose.status && Number(dose.time.slice(0, 2)) * 60 + Number(dose.time.slice(3, 5)) < minutes;
                return (
                  <li key={dose.slot} className={`rem-dose${dose.status ? ` ${dose.status}` : ''}${late ? ' late' : ''}`}>
                    <span className="rem-dose-time">{dose.time}</span>
                    <span className="rem-dose-info">
                      <strong>{dose.medicine.name}</strong>
                      <small className="finance-muted">{[dose.medicine.dose, dose.status === 'taken' ? 'alındı' : dose.status === 'skipped' ? 'atlandı' : late ? 'saati geçti' : ''].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="rem-dose-actions">
                      <button type="button" className={`home-pill${dose.status === 'taken' ? ' active' : ''}`} aria-pressed={dose.status === 'taken'} onClick={() => markDose(dose, 'taken')} disabled={unreadable}>Aldım</button>
                      <button type="button" className={`home-pill${dose.status === 'skipped' ? ' active' : ''}`} aria-pressed={dose.status === 'skipped'} onClick={() => markDose(dose, 'skipped')} disabled={unreadable}>Atla</button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="rem-adherence" aria-label="Son 7 gün ilaç uyumu">
            {week.days.map((day) => (
              <div key={day.date} className={`rem-adh-day${day.expected === 0 ? ' none' : day.taken >= day.expected ? ' full' : day.taken > 0 ? ' part' : ' miss'}`} title={`${formatDayMonth(day.date)}: ${day.taken}/${day.expected}`}>
                <small>{dayName(day.date, today)}</small>
                <strong>{day.expected ? `${day.taken}/${day.expected}` : '–'}</strong>
              </div>
            ))}
          </div>
        </FinanceCard>
      </div>

      <FinanceCard
        title="İlaçlarım"
        icon="bell"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setMedicineDialog({ medicine: null })} disabled={unreadable}>+ İlaç</button>}
      >
        {state.medicines.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz ilaç yok</strong>
            <span>İlacın adını, dozunu ve saatlerini ekle; her gün dozları “Aldım” ile işaretle, son 7 günün uyumunu gör.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setMedicineDialog({ medicine: null })} disabled={unreadable}>İlk ilacı ekle</button></div>
          </div>
        ) : (
          <ul className="rem-meds">
            {[...activeMeds, ...endedMeds].map((medicine) => {
              const ended = endedMeds.includes(medicine);
              return (
                <li key={medicine.id} className={`rem-med${ended ? ' ended' : ''}`}>
                  <div className="rem-med-info">
                    <strong>{medicine.name}{medicine.dose ? <span className="finance-muted"> · {medicine.dose}</span> : null}</strong>
                    <span className="finance-muted">
                      {medicine.times.length ? medicine.times.join(', ') : 'Saat yok'} · {describeDays(medicine.days)}
                      {medicine.startDate || medicine.endDate ? ` · ${medicine.startDate ? formatDateTr(medicine.startDate) : '…'} – ${medicine.endDate ? formatDateTr(medicine.endDate) : '…'}` : ''}
                    </span>
                    {medicine.notes ? <span className="rem-med-notes">{medicine.notes}</span> : null}
                    <span className="finance-chip-row">
                      {ended ? <span className="finance-chip warn">{medicine.archived ? 'Arşivde' : 'Bitti'}</span> : null}
                      <span className={`finance-chip ${medicine.remind ? 'ok' : 'info'}`}>{medicine.remind ? 'Bildirim açık (mobil)' : 'Bildirim kapalı'}</span>
                    </span>
                  </div>
                  <div className="habit-actions">
                    <button type="button" className="home-text-btn" onClick={() => setMedicineDialog({ medicine })} disabled={unreadable}>Düzenle</button>
                    <button type="button" className="home-text-btn danger-text" onClick={() => deleteMedicine(medicine)} disabled={unreadable}>Sil</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="finance-disclaimer">Bu araç hatırlatma amaçlıdır; ilaç kullanımı için doktorunun ve prospektüsün talimatlarına uy.</p>
      </FinanceCard>

      {medicineDialog ? (
        <MedicineDialog
          initial={medicineDialog.medicine}
          today={today}
          onClose={() => setMedicineDialog(null)}
          onSave={(medicine) => saveMedicine(medicine, !medicineDialog.medicine)}
          onDelete={medicineDialog.medicine ? () => deleteMedicine(medicineDialog.medicine as Medicine) : undefined}
        />
      ) : null}
      {waterDialog ? (
        <WaterDialog
          initial={water}
          onClose={() => setWaterDialog(false)}
          onSave={(next) => {
            update((current) => ({ ...current, water: next }));
            setWaterDialog(false);
            showToast({ message: 'Su ayarları kaydedildi.', tone: 'success' });
          }}
        />
      ) : null}
    </section>
  );
}

function WaterDialog({ initial, onClose, onSave }: { initial: WaterSettings; onClose: () => void; onSave: (water: WaterSettings) => void }) {
  const [unit, setUnit] = useState<'ml' | 'glass'>(initial.unit);
  const [glass, setGlass] = useState(String(initial.glassMl));
  const [goal, setGoal] = useState(initial.unit === 'glass' ? String(Math.round((initial.goalMl / initial.glassMl) * 10) / 10).replace('.', ',') : String(initial.goalMl));
  const [enabled, setEnabled] = useState(initial.reminder.enabled);
  const [everyHours, setEveryHours] = useState(initial.reminder.everyHours);
  const [start, setStart] = useState(initial.reminder.start);
  const [end, setEnd] = useState(initial.reminder.end);
  const [submitted, setSubmitted] = useState(false);

  const glassValue = Number(glass);
  const glassError = !Number.isInteger(glassValue) || glassValue < 50 || glassValue > 2000 ? '50–2000 ml arası gir.' : undefined;
  const goalNumber = Number(goal.replace(',', '.'));
  const goalMl = unit === 'glass' ? Math.round(goalNumber * (glassError ? 250 : glassValue)) : Math.round(goalNumber);
  const goalError = !Number.isFinite(goalNumber) || goalNumber <= 0 || goalMl < 250 || goalMl > 10000 ? 'Hedef 250 ml ile 10 L arasında olmalı.' : undefined;
  // An end earlier than the start is fine: the window crosses midnight (e.g. 15:00 → 07:00).
  const timeError = !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)
    ? 'Saatleri SS:DD biçiminde gir.'
    : end === start ? 'Başlangıç ve bitiş aynı olamaz.' : undefined;
  const previewTimes = timeError ? [] : waterReminderTimes({ ...initial, reminder: { ...initial.reminder, everyHours, start, end } });
  const timeHint = timeError ? undefined : `${isOvernightWindow(start, end) ? 'Gece yarısını geçer · ' : ''}${previewTimes.join(', ')}`;

  const submit = () => {
    setSubmitted(true);
    if (glassError || goalError || (enabled && timeError)) return;
    onSave({
      ...initial,
      unit,
      glassMl: glassValue,
      goalMl,
      reminder: { ...initial.reminder, enabled, everyHours, start: timeError ? initial.reminder.start : start, end: timeError ? initial.reminder.end : end },
    });
  };

  return (
    <Modal
      open
      title="Su ayarları"
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Kaydet</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className="finance-field wide">
          <span className="finance-field-label">Gösterim</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Birim">
            <button type="button" role="radio" aria-checked={unit === 'ml'} className={`home-pill${unit === 'ml' ? ' active' : ''}`} onClick={() => { if (unit !== 'ml') { setUnit('ml'); setGoal(String(goalError ? initial.goalMl : goalMl)); } }}>Mililitre</button>
            <button type="button" role="radio" aria-checked={unit === 'glass'} className={`home-pill${unit === 'glass' ? ' active' : ''}`} onClick={() => { if (unit !== 'glass') { setUnit('glass'); setGoal(String(Math.round(((goalError ? initial.goalMl : goalMl) / (glassError ? 250 : glassValue)) * 10) / 10).replace('.', ',')); } }}>Bardak</button>
          </div>
        </div>
        <Field label="Bardak boyu (ml)" error={submitted || glass ? glassError : undefined}>
          <input className="text-input home-input" inputMode="numeric" value={glass} onChange={(event) => setGlass(event.target.value.replace(/[^\d]/g, '').slice(0, 4))} />
        </Field>
        <Field label={unit === 'glass' ? 'Günlük hedef (bardak)' : 'Günlük hedef (ml)'} error={submitted || goal ? goalError : undefined} hint={unit === 'glass' && !goalError ? `≈ ${goalMl} ml` : undefined}>
          <input className="text-input home-input" inputMode="decimal" value={goal} onChange={(event) => setGoal(event.target.value.replace(/[^\d.,]/g, '').slice(0, 6))} />
        </Field>
        <div className="finance-field wide">
          <label className="rem-check">
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <span>Su hatırlatması (bildirimler mobil uygulamada gelir)</span>
          </label>
        </div>
        {enabled ? (
          <>
            <div className="finance-field wide">
              <span className="finance-field-label">Ne sıklıkla?</span>
              <div className="home-pill-row" role="radiogroup" aria-label="Aralık">
                {[1, 2, 3, 4].map((hours) => (
                  <button key={hours} type="button" role="radio" aria-checked={everyHours === hours} className={`home-pill${everyHours === hours ? ' active' : ''}`} onClick={() => setEveryHours(hours)}>{hours} saatte bir</button>
                ))}
              </div>
            </div>
            <Field label="Başlangıç" error={submitted ? timeError : undefined}>
              <input className="text-input home-input" type="time" value={start} onChange={(event) => setStart(event.target.value)} />
            </Field>
            <Field label="Bitiş" hint={timeHint}>
              <input className="text-input home-input" type="time" value={end} onChange={(event) => setEnd(event.target.value)} />
            </Field>
          </>
        ) : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

const QUICK_TIMES = ['08:00', '09:00', '13:00', '18:00', '20:00', '22:00'];

function MedicineDialog({ initial, today, onClose, onSave, onDelete }: { initial: Medicine | null; today: string; onClose: () => void; onSave: (medicine: Medicine) => void; onDelete?: () => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [dose, setDose] = useState(initial?.dose || '');
  const [times, setTimes] = useState<string[]>(initial?.times || ['09:00']);
  const [newTime, setNewTime] = useState('');
  const [everyDay, setEveryDay] = useState(!initial || initial.days.length === 0);
  const [days, setDays] = useState<number[]>(initial?.days.length ? initial.days : [1, 2, 3, 4, 5]);
  const [startDate, setStartDate] = useState(initial?.startDate || (initial ? '' : today));
  const [endDate, setEndDate] = useState(initial?.endDate || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [archived, setArchived] = useState(Boolean(initial?.archived));
  const [submitted, setSubmitted] = useState(false);

  const nameError = !name.trim() ? 'İlacın adını yaz.' : undefined;
  const timesError = times.length === 0 ? 'En az bir saat ekle.' : undefined;
  const daysError = !everyDay && days.length === 0 ? 'En az bir gün seç.' : undefined;
  const dateError = startDate && endDate && endDate < startDate ? 'Bitiş tarihi başlangıçtan önce olamaz.' : undefined;

  const addTime = (time: string) => {
    if (!/^\d{2}:\d{2}$/.test(time)) return;
    setTimes((current) => normalizeTimes([...current, time]));
    setNewTime('');
  };

  const submit = () => {
    setSubmitted(true);
    if (nameError || timesError || daysError || dateError) return;
    const medicine = {
      ...(initial || {}),
      id: initial?.id || createMedicineId(),
      name: name.trim().slice(0, 80),
      times: normalizeTimes(times),
      days: everyDay || days.length === 7 ? [] : [...days].sort((a, b) => a - b),
      createdAt: initial?.createdAt || Date.now(),
    } as Medicine;
    const setOptional = (field: 'dose' | 'notes' | 'startDate' | 'endDate', value: string) => {
      if (value) medicine[field] = value;
      else delete medicine[field];
    };
    setOptional('dose', dose.trim().slice(0, 60));
    setOptional('notes', notes.trim().slice(0, 300));
    setOptional('startDate', startDate);
    setOptional('endDate', endDate);
    if (archived) medicine.archived = true;
    else delete medicine.archived;
    onSave(medicine);
  };

  const toggleDay = (day: number) => setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));

  return (
    <Modal
      open
      title={initial ? 'İlacı düzenle' : 'İlaç ekle'}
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
        <Field label="İlaç adı" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: D vitamini" autoFocus />
        </Field>
        <Field label="Doz (opsiyonel)">
          <input className="text-input home-input" value={dose} maxLength={60} onChange={(event) => setDose(event.target.value)} placeholder="Örn: 1 tablet, 5 ml" />
        </Field>
        <div className="finance-field wide">
          <span className="finance-field-label">Saatler</span>
          <div className="home-pill-row">
            {times.map((time) => (
              <button key={time} type="button" className="home-pill active" onClick={() => setTimes((current) => current.filter((item) => item !== time))} aria-label={`${time} saatini kaldır`}>{time} ×</button>
            ))}
          </div>
          <div className="rem-time-add">
            <input className="text-input home-input" type="time" value={newTime} onChange={(event) => setNewTime(event.target.value)} aria-label="Yeni saat" />
            <button type="button" className="secondary-btn home-btn" onClick={() => addTime(newTime)} disabled={!newTime}>Saat ekle</button>
          </div>
          <div className="home-pill-row" aria-label="Hızlı saatler">
            {QUICK_TIMES.filter((time) => !times.includes(time)).map((time) => (
              <button key={time} type="button" className="home-pill" onClick={() => addTime(time)}>+ {time}</button>
            ))}
          </div>
          {submitted && timesError ? <span className="finance-field-error" role="alert">{timesError}</span> : null}
        </div>
        <div className="finance-field wide">
          <span className="finance-field-label">Günler</span>
          <div className="home-pill-row">
            <button type="button" aria-pressed={everyDay} className={`home-pill${everyDay ? ' active' : ''}`} onClick={() => setEveryDay(true)}>Her gün</button>
            <button type="button" aria-pressed={!everyDay} className={`home-pill${!everyDay ? ' active' : ''}`} onClick={() => setEveryDay(false)}>Belirli günler</button>
          </div>
          {!everyDay ? (
            <div className="home-pill-row" role="group" aria-label="Günler">
              {WEEK_ORDER.map((day) => (
                <button key={day} type="button" aria-pressed={days.includes(day)} className={`home-pill${days.includes(day) ? ' active' : ''}`} onClick={() => toggleDay(day)}>{WEEKDAY_SHORT_TR[day]}</button>
              ))}
            </div>
          ) : null}
          {submitted && daysError ? <span className="finance-field-error" role="alert">{daysError}</span> : null}
        </div>
        <Field label="Başlangıç (opsiyonel)">
          <input className="text-input home-input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </Field>
        <Field label="Bitiş (opsiyonel)" error={dateError} hint="Örn. antibiyotik kürü bitince dozlar listeden kalkar.">
          <input className="text-input home-input" type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} />
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={notes} maxLength={300} onChange={(event) => setNotes(event.target.value)} placeholder="Örn: Tok karnına" />
        </Field>
        {initial ? (
          <div className="finance-field wide">
            <label className="rem-check">
              <input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />
              <span>Arşivle (artık kullanmıyorum; geçmiş saklanır)</span>
            </label>
          </div>
        ) : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
