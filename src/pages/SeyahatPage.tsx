import { useEffect, useMemo, useRef, useState } from 'react';
import { copyText, loadJson, saveJson } from '../app/shared';
import { formatTry, parseLocaleNumber, formatNumberTr } from '../app/numberFormat';
import { isStoredArrayUnreadable, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { AmountInput } from '../components/AmountInput';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  PACK_CATEGORIES,
  PACK_TEMPLATES,
  TRAVEL_KEY,
  applyPackTemplate,
  countdownLabel,
  createTravelId,
  defaultTripId,
  formatDayMonthTr,
  formatTripRange,
  groupTrips,
  hasPackItem,
  isValidIsoDate,
  normalizeTrips,
  packingByCategory,
  packingListText,
  packingProgress,
  planByDay,
  todayIso,
  tripDayCount,
  tripPhase,
  weekdayTr,
  type PackCategory,
  type PackItem,
  type PlanItem,
  type Trip,
} from './life/travelCore';

// '@Travel:trips' (synced, shared with the mobile app). Model + logic: ./life/travelCore.ts.

const loadTrips = () => normalizeTrips(loadJson<unknown>(TRAVEL_KEY, []));

export function SeyahatPage() {
  const { showToast } = useToast();
  const [unreadable] = useState(() => isStoredArrayUnreadable(TRAVEL_KEY));
  const [trips, setTrips] = useState<Trip[]>(loadTrips);
  const today = todayIso();
  const [selectedId, setSelectedId] = useState(() => defaultTripId(loadTrips(), todayIso()));
  const [tripDialog, setTripDialog] = useState<{ trip: Trip | null } | null>(null);
  const [planDialog, setPlanDialog] = useState<{ item: PlanItem | null; date?: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Trip | null>(null);
  const [showPast, setShowPast] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Opening the page never writes; nothing is written over unreadable data.
  const markSaved = usePersistOnChange(TRAVEL_KEY, trips, unreadable);

  useStorageRestoreListener([TRAVEL_KEY], () => {
    const next = loadTrips();
    markSaved(next);
    setTrips(next);
  });

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyUpdate = (producer: (current: Trip[]) => Trip[]) => {
    if (mountedRef.current) {
      setTrips(producer);
      return;
    }
    if (isStoredArrayUnreadable(TRAVEL_KEY)) {
      showToast({ message: 'Kayıtlı seyahatler okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(TRAVEL_KEY, producer(loadTrips()));
    notifyStorageRestored(TRAVEL_KEY);
  };

  const groups = useMemo(() => groupTrips(trips, today), [trips, today]);
  const selected = trips.find((trip) => trip.id === selectedId) || null;
  const nextTrip = groups.upcoming.find((trip) => tripPhase(trip, today) !== 'undated') || null;

  const updateTrip = (id: string, producer: (trip: Trip) => Trip) =>
    setTrips((current) => current.map((trip) => (trip.id === id ? producer(trip) : trip)));

  const saveTrip = (trip: Trip, isNew: boolean) => {
    setTrips((current) => (current.some((item) => item.id === trip.id) ? current.map((item) => (item.id === trip.id ? trip : item)) : [...current, trip]));
    setTripDialog(null);
    if (isNew) setSelectedId(trip.id);
    showToast({ message: isNew ? `“${trip.name}” eklendi.` : 'Seyahat güncellendi.', tone: 'success' });
  };

  const deleteTrip = (trip: Trip) => {
    const index = trips.findIndex((item) => item.id === trip.id);
    if (index < 0) return;
    setTrips((current) => current.filter((item) => item.id !== trip.id));
    if (selectedId === trip.id) setSelectedId('');
    showToast({
      message: `“${trip.name}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => {
          applyUpdate((current) => {
            if (current.some((item) => item.id === trip.id)) return current;
            const next = [...current];
            next.splice(Math.min(index, next.length), 0, trip);
            return next;
          });
          if (mountedRef.current) setSelectedId(trip.id);
        },
      },
    });
  };

  /** Removes one sub-item of a trip with an undo that puts it back at its position. */
  const removeFromTrip = <K extends 'plan' | 'packing'>(tripId: string, field: K, itemId: string, message: string) => {
    const trip = trips.find((item) => item.id === tripId);
    const list = (trip?.[field] || []) as { id: string }[];
    const index = list.findIndex((item) => item.id === itemId);
    if (!trip || index < 0) return;
    const removed = list[index];
    setTrips((current) => current.map((item) => (item.id === tripId ? { ...item, [field]: (item[field] as { id: string }[]).filter((entry) => entry.id !== itemId) } : item)));
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () =>
          applyUpdate((current) =>
            current.map((item) => {
              if (item.id !== tripId) return item;
              const entries = item[field] as { id: string }[];
              if (entries.some((entry) => entry.id === itemId)) return item;
              const next = [...entries];
              next.splice(Math.min(index, next.length), 0, removed);
              return { ...item, [field]: next };
            })),
      },
    });
  };

  const savePlanItem = (item: PlanItem) => {
    if (!selected) return;
    updateTrip(selected.id, (trip) => ({
      ...trip,
      plan: trip.plan.some((entry) => entry.id === item.id) ? trip.plan.map((entry) => (entry.id === item.id ? item : entry)) : [...trip.plan, item],
    }));
    setPlanDialog(null);
  };

  const nextProgress = nextTrip ? packingProgress(nextTrip.packing) : null;

  return (
    <section className="finance-page life-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı seyahat verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <div className="finance-kpis wide">
        <Kpi
          label="Sıradaki seyahat"
          value={nextTrip ? countdownLabel(nextTrip, today) : '--'}
          tone={nextTrip ? 'accent' : undefined}
          sub={nextTrip ? `${nextTrip.name} · ${formatTripRange(nextTrip.startDate, nextTrip.endDate)}` : 'Planlanmış seyahat yok'}
        />
        <Kpi label="Valiz" value={nextProgress && nextProgress.total ? `%${nextProgress.percent}` : '--'} sub={nextProgress && nextProgress.total ? `${nextProgress.done}/${nextProgress.total} eşya hazır` : 'Sıradaki seyahatin valiz listesi'} />
        <Kpi label="Seyahatler" value={String(groups.upcoming.length)} sub={`yaklaşan · ${groups.past.length} geçmiş`} />
      </div>

      <FinanceCard
        title="Seyahatlerim"
        icon="plane"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setTripDialog({ trip: null })} disabled={unreadable}>+ Yeni seyahat</button>}
      >
        {trips.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz seyahat yok</strong>
            <span>Bir gezi ekle; geri sayımı, gün gün planı ve valiz listesini burada tut.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setTripDialog({ trip: null })} disabled={unreadable}>İlk seyahati ekle</button></div>
          </div>
        ) : (
          <>
            {groups.upcoming.length ? (
              <>
                <h3 className="finance-subtitle">Yaklaşan</h3>
                <TripList trips={groups.upcoming} today={today} selectedId={selected?.id || ''} onSelect={setSelectedId} />
              </>
            ) : <p className="home-empty-line">Yaklaşan seyahat yok.</p>}
            {groups.past.length ? (
              <>
                <button type="button" className="home-text-btn" onClick={() => setShowPast((value) => !value)} aria-expanded={showPast}>
                  {showPast ? 'Geçmiş seyahatleri gizle' : `Geçmiş seyahatler (${groups.past.length})`}
                </button>
                {showPast ? <TripList trips={groups.past} today={today} selectedId={selected?.id || ''} onSelect={setSelectedId} /> : null}
              </>
            ) : null}
          </>
        )}
      </FinanceCard>

      {selected ? (
        <>
          <FinanceCard
            title={selected.name}
            icon="pin"
            actions={(
              <>
                <button type="button" className="secondary-btn home-btn slim" onClick={() => setTripDialog({ trip: selected })} disabled={unreadable}>Düzenle</button>
                <button type="button" className="home-text-btn danger-text" onClick={() => setConfirmDelete(selected)} disabled={unreadable}>Sil</button>
              </>
            )}
          >
            <div className="finance-chip-row">
              <span className={`finance-chip ${tripPhase(selected, today) === 'past' ? 'info' : 'ok'}`}>{countdownLabel(selected, today)}</span>
              {selected.destination ? <span className="finance-chip info">{selected.destination}</span> : null}
              {selected.startDate ? <span className="finance-chip info">{formatTripRange(selected.startDate, selected.endDate)} · {tripDayCount(selected)} gün</span> : null}
              {selected.budget ? <span className="finance-chip info">Bütçe {formatTry(selected.budget)}</span> : null}
            </div>
            {selected.notes ? <p className="life-notes">{selected.notes}</p> : null}
          </FinanceCard>

          <div className="finance-layout life-layout">
            <PlanCard
              trip={selected}
              disabled={unreadable}
              onAdd={(date) => setPlanDialog({ item: null, date })}
              onEdit={(item) => setPlanDialog({ item })}
              onDelete={(item) => removeFromTrip(selected.id, 'plan', item.id, `“${item.title}” plandan silindi.`)}
            />
            <PackingCard
              trip={selected}
              disabled={unreadable}
              onChange={(producer) => updateTrip(selected.id, (trip) => ({ ...trip, packing: producer(trip.packing) }))}
              onDelete={(item) => removeFromTrip(selected.id, 'packing', item.id, `“${item.name}” listeden silindi.`)}
              onUncheckAll={() => {
                const before = selected.packing;
                updateTrip(selected.id, (trip) => ({ ...trip, packing: trip.packing.map((item) => (item.checked ? { ...item, checked: false } : item)) }));
                const checkedIds = new Set(before.filter((item) => item.checked).map((item) => item.id));
                showToast({
                  message: 'Tüm işaretler kaldırıldı.',
                  action: {
                    label: 'Geri al',
                    onAction: () => applyUpdate((current) => current.map((trip) => (trip.id === selected.id
                      ? { ...trip, packing: trip.packing.map((item) => (checkedIds.has(item.id) ? { ...item, checked: true } : item)) }
                      : trip))),
                  },
                });
              }}
              onTemplate={(templateId) => {
                const result = applyPackTemplate(selected.packing, templateId);
                if (result.added) updateTrip(selected.id, (trip) => ({ ...trip, packing: applyPackTemplate(trip.packing, templateId).items }));
                showToast({
                  message: result.added
                    ? `${result.added} eşya eklendi${result.skipped ? `, ${result.skipped} tanesi zaten listedeydi` : ''}.`
                    : 'Bu şablondaki her şey zaten listede.',
                  tone: result.added ? 'success' : 'info',
                });
              }}
              onCopy={async () => {
                try {
                  await copyText(packingListText(selected));
                  showToast({ message: 'Valiz listesi kopyalandı.', tone: 'success' });
                } catch {
                  showToast({ message: 'Kopyalanamadı.', tone: 'error' });
                }
              }}
            />
          </div>
        </>
      ) : trips.length ? <p className="finance-muted">Ayrıntılarını görmek için bir seyahat seç.</p> : null}

      <Modal
        open={confirmDelete !== null}
        title="Seyahat silinsin mi?"
        onClose={() => setConfirmDelete(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmDelete(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmDelete) deleteTrip(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>“{confirmDelete?.name}” planı ve valiz listesiyle birlikte silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>

      {tripDialog ? <TripDialog initial={tripDialog.trip} onClose={() => setTripDialog(null)} onSave={(trip) => saveTrip(trip, !tripDialog.trip)} /> : null}
      {planDialog && selected ? (
        <PlanDialog trip={selected} initial={planDialog.item} initialDate={planDialog.date} onClose={() => setPlanDialog(null)} onSave={savePlanItem} />
      ) : null}
    </section>
  );
}

function TripList({ trips, today, selectedId, onSelect }: { trips: Trip[]; today: string; selectedId: string; onSelect: (id: string) => void }) {
  return (
    <ul className="life-list">
      {trips.map((trip) => {
        const phase = tripPhase(trip, today);
        const progress = packingProgress(trip.packing);
        return (
          <li key={trip.id}>
            <button type="button" className={`life-row${trip.id === selectedId ? ' active' : ''}`} onClick={() => onSelect(trip.id)} aria-pressed={trip.id === selectedId}>
              <span className="life-row-main">
                <strong>{trip.name}</strong>
                <small>
                  {[trip.destination && trip.destination !== trip.name ? trip.destination : '', formatTripRange(trip.startDate, trip.endDate), progress.total ? `valiz ${progress.done}/${progress.total}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <span className={`finance-chip ${phase === 'ongoing' ? 'ok' : phase === 'past' ? 'info' : 'warn'}`}>{countdownLabel(trip, today)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PlanCard({ trip, disabled, onAdd, onEdit, onDelete }: {
  trip: Trip;
  disabled: boolean;
  onAdd: (date?: string) => void;
  onEdit: (item: PlanItem) => void;
  onDelete: (item: PlanItem) => void;
}) {
  const days = planByDay(trip);
  return (
    <FinanceCard
      title="Gün gün plan"
      icon="route"
      actions={<button type="button" className="secondary-btn home-btn slim" onClick={() => onAdd()} disabled={disabled}>+ Ekle</button>}
    >
      {days.length === 0 ? <p className="home-empty-line">Tarih ekleyince günler burada listelenir.</p> : null}
      <div className="life-days">
        {days.map((day) => (
          <div key={day.date || 'undated'} className="life-day">
            <div className="life-day-head">
              <strong>{day.date ? `${day.dayIndex !== null && day.dayIndex >= 1 && day.dayIndex <= tripDayCount(trip) ? `${day.dayIndex}. gün · ` : ''}${formatDayMonthTr(day.date)} ${weekdayTr(day.date)}` : 'Tarihsiz'}</strong>
              <button type="button" className="home-text-btn" onClick={() => onAdd(day.date)} disabled={disabled} aria-label={`${day.date ? formatDayMonthTr(day.date) : 'Tarihsiz'} için plan ekle`}>+ Ekle</button>
            </div>
            {day.items.length === 0 ? <p className="finance-muted">Plan yok.</p> : (
              <ul className="life-plan-items">
                {day.items.map((item) => (
                  <li key={item.id}>
                    <span className="life-plan-time">{item.time || '—'}</span>
                    <span className="life-row-main">
                      <strong>{item.title}</strong>
                      {item.place ? <small>{item.place}</small> : null}
                      {item.note ? <small>{item.note}</small> : null}
                    </span>
                    <span className="finance-line-actions">
                      <button type="button" className="home-text-btn" onClick={() => onEdit(item)} disabled={disabled}>Düzenle</button>
                      <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(item)} disabled={disabled}>Sil</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </FinanceCard>
  );
}

function PackingCard({ trip, disabled, onChange, onDelete, onUncheckAll, onTemplate, onCopy }: {
  trip: Trip;
  disabled: boolean;
  onChange: (producer: (items: PackItem[]) => PackItem[]) => void;
  onDelete: (item: PackItem) => void;
  onUncheckAll: () => void;
  onTemplate: (templateId: string) => void;
  onCopy: () => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PackCategory>('giyim');
  const [error, setError] = useState('');
  const progress = packingProgress(trip.packing);
  const groups = packingByCategory(trip.packing);

  const add = () => {
    const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!trimmed) return;
    if (hasPackItem(trip.packing, trimmed)) {
      setError('Bu eşya zaten listede.');
      return;
    }
    onChange((items) => [...items, { id: createTravelId('pack'), name: trimmed, category, checked: false }]);
    setName('');
    setError('');
  };

  return (
    <FinanceCard
      title="Valiz listesi"
      icon="check"
      actions={trip.packing.length ? <button type="button" className="secondary-btn home-btn slim" onClick={onCopy}>Kopyala</button> : undefined}
    >
      {progress.total ? (
        <div className="finance-usage">
          <div className="finance-usage-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} aria-label="Valiz ilerlemesi">
            <span style={{ width: `${progress.percent}%` }} />
          </div>
          <span className="finance-muted">{progress.done}/{progress.total} hazır · %{formatNumberTr(progress.percent, 0)}</span>
        </div>
      ) : null}

      <div>
        <span className="finance-field-label">Hızlı şablon</span>
        <div className="home-pill-row">
          {PACK_TEMPLATES.map((template) => (
            <button key={template.id} type="button" className="home-pill" onClick={() => onTemplate(template.id)} disabled={disabled}>+ {template.label}</button>
          ))}
        </div>
      </div>

      <form className="life-pack-form" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <input
          className="text-input home-input"
          value={name}
          maxLength={80}
          onChange={(event) => { setName(event.target.value); setError(''); }}
          placeholder="Eşya ekle (örn. Şarj aleti)"
          aria-label="Eşya adı"
          disabled={disabled}
        />
        <select className="text-input home-input" value={category} onChange={(event) => setCategory(event.target.value as PackCategory)} aria-label="Kategori" disabled={disabled}>
          {PACK_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <button type="submit" className="primary-btn home-btn slim" disabled={disabled || !name.trim()}>Ekle</button>
      </form>
      {error ? <span className="finance-field-error" role="alert">{error}</span> : null}

      {groups.length === 0 ? <p className="home-empty-line">Liste boş. Şablonla başla ya da eşya ekle.</p> : null}
      {groups.map((group) => {
        const done = group.items.filter((item) => item.checked).length;
        return (
          <div key={group.id} className="life-pack-group">
            <h3 className="finance-subtitle">{group.label} <small className="finance-muted">{done}/{group.items.length}</small></h3>
            <ul className="life-pack-items">
              {group.items.map((item) => (
                <li key={item.id} className={item.checked ? 'done' : undefined}>
                  <label>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      disabled={disabled}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        onChange((items) => items.map((entry) => (entry.id === item.id ? { ...entry, checked } : entry)));
                      }}
                    />
                    <span>{item.name}</span>
                  </label>
                  <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(item)} disabled={disabled} aria-label={`${item.name} sil`}>Sil</button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {progress.done ? <button type="button" className="home-text-btn" onClick={onUncheckAll} disabled={disabled}>İşaretleri kaldır</button> : null}
    </FinanceCard>
  );
}

function TripDialog({ initial, onClose, onSave }: { initial: Trip | null; onClose: () => void; onSave: (trip: Trip) => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [destination, setDestination] = useState(initial?.destination || '');
  const [startDate, setStartDate] = useState(initial?.startDate || '');
  const [endDate, setEndDate] = useState(initial?.endDate || '');
  const [budget, setBudget] = useState(initial?.budget ? formatNumberTr(initial.budget, 2).replace(/,00$/, '') : '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [submitted, setSubmitted] = useState(false);

  const nameError = !name.trim() && !destination.trim() ? 'Bir ad ya da yer gir.' : undefined;
  const startError = !startDate ? 'Başlangıç tarihi gerekli.' : !isValidIsoDate(startDate) ? 'Geçerli bir tarih seç.' : undefined;
  const endError = endDate && !isValidIsoDate(endDate) ? 'Geçerli bir tarih seç.' : endDate && startDate && endDate < startDate ? 'Dönüş, gidişten önce olamaz.' : undefined;
  const budgetValue = budget.trim() ? parseLocaleNumber(budget) : null;
  const budgetError = budgetValue !== null && (!Number.isFinite(budgetValue) || budgetValue <= 0 || budgetValue > 1e10) ? 'Geçerli bir tutar gir.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (nameError || startError || endError || budgetError) return;
    const trip: Trip & Record<string, unknown> = {
      ...(initial || { plan: [], packing: [] }),
      id: initial?.id || createTravelId('trip'),
      name: (name.trim() || destination.trim()).slice(0, 80),
      destination: destination.trim().slice(0, 80),
      startDate,
      endDate: endDate || startDate,
      createdAt: initial?.createdAt || Date.now(),
      plan: initial?.plan || [],
      packing: initial?.packing || [],
    };
    if (budgetValue !== null && !budgetError) trip.budget = Math.round(budgetValue * 100) / 100;
    else delete trip.budget;
    if (notes.trim()) trip.notes = notes.trim().slice(0, 1000);
    else delete trip.notes;
    onSave(trip);
  };

  return (
    <Modal
      open
      title={initial ? 'Seyahati düzenle' : 'Yeni seyahat'}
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
        <Field label="Seyahat adı" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Roma tatili" autoFocus />
        </Field>
        <Field label="Nereye?">
          <input className="text-input home-input" value={destination} maxLength={80} onChange={(event) => setDestination(event.target.value)} placeholder="Örn: Roma, İtalya" />
        </Field>
        <Field label="Gidiş" error={submitted || startDate ? startError : undefined}>
          <input className="text-input home-input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </Field>
        <Field label="Dönüş" error={endError} hint={!endDate ? 'Boş bırakırsan tek günlük sayılır.' : undefined}>
          <input className="text-input home-input" type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} />
        </Field>
        <Field label="Bütçe (TL, opsiyonel)" error={budgetError}>
          <AmountInput className="text-input home-input" maxDecimals={2} value={budget} onValueChange={setBudget} placeholder="Örn: 25.000" />
        </Field>
        <Field label="Notlar (opsiyonel)" wide>
          <textarea className="text-input home-input home-textarea" rows={3} value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} placeholder="Uçuş saati, otel adresi…" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function PlanDialog({ trip, initial, initialDate, onClose, onSave }: {
  trip: Trip;
  initial: PlanItem | null;
  initialDate?: string;
  onClose: () => void;
  onSave: (item: PlanItem) => void;
}) {
  const days = planByDay(trip).map((day) => day.date).filter(Boolean);
  const [date, setDate] = useState(initial ? initial.date : initialDate ?? (days[0] || ''));
  const [time, setTime] = useState(initial?.time || '');
  const [title, setTitle] = useState(initial?.title || '');
  const [place, setPlace] = useState(initial?.place || '');
  const [note, setNote] = useState(initial?.note || '');
  const [submitted, setSubmitted] = useState(false);
  const titleError = !title.trim() ? 'Ne yapılacağını yaz.' : undefined;
  const timeError = time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? 'Geçerli bir saat gir.' : undefined;
  const dateOptions = date && !days.includes(date) ? [...days, date].sort() : days;

  const submit = () => {
    setSubmitted(true);
    if (titleError || timeError) return;
    const item: PlanItem & Record<string, unknown> = { ...(initial || {}), id: initial?.id || createTravelId('plan'), date: isValidIsoDate(date) ? date : '', title: title.trim().slice(0, 120) };
    if (time) item.time = time;
    else delete item.time;
    if (place.trim()) item.place = place.trim().slice(0, 120);
    else delete item.place;
    if (note.trim()) item.note = note.trim().slice(0, 500);
    else delete item.note;
    onSave(item);
  };

  return (
    <Modal
      open
      title={initial ? 'Planı düzenle' : 'Plana ekle'}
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
        <Field label="Gün">
          <select className="text-input home-input" value={date} onChange={(event) => setDate(event.target.value)}>
            {dateOptions.map((value) => <option key={value} value={value}>{formatDayMonthTr(value)} {weekdayTr(value)}</option>)}
            <option value="">Tarihsiz</option>
          </select>
        </Field>
        <Field label="Saat (opsiyonel)" error={timeError}>
          <input className="text-input home-input" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
        </Field>
        <Field label="Ne yapılacak?" error={submitted ? titleError : undefined} wide>
          <input className="text-input home-input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Kolezyum turu" autoFocus />
        </Field>
        <Field label="Yer (opsiyonel)" wide>
          <input className="text-input home-input" value={place} maxLength={120} onChange={(event) => setPlace(event.target.value)} placeholder="Örn: Piazza del Colosseo" />
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Biletler e-postada" />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
