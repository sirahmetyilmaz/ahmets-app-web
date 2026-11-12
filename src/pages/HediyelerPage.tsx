import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadJson, saveJson } from '../app/shared';
import { formatNumberTr, formatTry, parseLocaleNumber } from '../app/numberFormat';
import { isStoredArrayUnreadable, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useAuth } from '../authContext';
import { transactManagedJsonValue } from '../cloudSync';
import { firebaseEnabled } from '../firebase';
import { AmountInput } from '../components/AmountInput';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import { TAKVIM_EXTERNAL_CHANGE_EVENT } from './takvim/events';
import {
  FIXED_EVENTS_KEY,
  GIFTS_KEY,
  GIFT_STATUSES,
  activeIdeas,
  buildBirthdayEvent,
  createGiftId,
  daysLeftLabel,
  findDuplicateBirthday,
  formatMonthDay,
  giftCounts,
  giftHistory,
  isValidMonthDay,
  listBirthdayPeople,
  normalizeGiftLink,
  normalizeGiftsState,
  orphanedPeople,
  parseFixedEventsRaw,
  removeIdea,
  restoreIdea,
  todayIsoLocal,
  updateIdea,
  upsertIdea,
  withStatus,
  type BirthdayPerson,
  type CalendarFixedEvent,
  type GiftIdea,
  type GiftPerson,
  type GiftStatus,
  type GiftsState,
} from './life/giftsCore';

// People = the calendar's birthdays ('@TakvimScreen:fixedAnnualEvents', read-only here except "Doğum günü ekle").
// Gifts = '@Gifts:state' keyed by the calendar event id. Model + logic: ./life/giftsCore.ts.

const loadGifts = () => normalizeGiftsState(loadJson<unknown>(GIFTS_KEY, {}));
const loadCalendar = () => loadJson<unknown>(FIXED_EVENTS_KEY, []);

/** Something is stored but it is not a readable gifts object: never overwrite it automatically. */
const isGiftsUnreadable = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(GIFTS_KEY);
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

const MONTH_NAMES = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const personName = (person: Pick<BirthdayPerson, 'title' | 'isMine'>) => (person.isMine ? 'Benim doğum günüm' : person.title || 'İsimsiz');

type IdeaDialogState = { personId: string; person: BirthdayPerson | null; name: string; idea: GiftIdea | null };

export function HediyelerPage() {
  const { showToast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [giftsUnreadable] = useState(isGiftsUnreadable);
  const [gifts, setGifts] = useState<GiftsState>(loadGifts);
  const [calendarRaw, setCalendarRaw] = useState<unknown>(loadCalendar);
  const [calendarUnreadable, setCalendarUnreadable] = useState(() => isStoredArrayUnreadable(FIXED_EVENTS_KEY));
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [ideaDialog, setIdeaDialog] = useState<IdeaDialogState | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const mountedRef = useRef(true);
  const today = todayIsoLocal();
  const currentYear = Number(today.slice(0, 4));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reloadCalendar = () => {
    setCalendarRaw(loadCalendar());
    setCalendarUnreadable(isStoredArrayUnreadable(FIXED_EVENTS_KEY));
  };

  // Calendar edits made elsewhere (a toast undo, the calendar page in another flow) refresh the list.
  useEffect(() => {
    const handler = () => reloadCalendar();
    window.addEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, handler);
    return () => window.removeEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, handler);
  }, []);

  // Only user changes are written (opening the page never syncs) and never over unreadable data.
  const markSaved = usePersistOnChange(GIFTS_KEY, gifts, giftsUnreadable);

  useStorageRestoreListener([GIFTS_KEY, FIXED_EVENTS_KEY], (keys) => {
    if (keys.includes(GIFTS_KEY)) {
      const next = loadGifts();
      markSaved(next);
      setGifts(next);
    }
    if (keys.includes(FIXED_EVENTS_KEY)) reloadCalendar();
  });

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyUpdate = (producer: (current: GiftsState) => GiftsState) => {
    if (mountedRef.current) {
      setGifts(producer);
      return;
    }
    if (isGiftsUnreadable()) {
      showToast({ message: 'Kayıtlı hediye verisi okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(GIFTS_KEY, producer(loadGifts()));
    notifyStorageRestored(GIFTS_KEY);
  };

  const people = useMemo(() => listBirthdayPeople(calendarRaw, today), [calendarRaw, today]);
  const orphans = useMemo(() => orphanedPeople(gifts, people), [gifts, people]);
  const next = people.find((person) => !person.isMine) || people[0] || null;
  const within30 = people.filter((person) => person.daysLeft <= 30).length;
  const totals = Object.values(gifts.people).reduce(
    (sum, person) => {
      const counts = giftCounts(person);
      return { ideas: sum.ideas + counts.ideas, bought: sum.bought + counts.bought };
    },
    { ideas: 0, bought: 0 },
  );

  const toggle = (id: string) =>
    setExpanded((current) => {
      const nextSet = new Set(current);
      if (nextSet.has(id)) nextSet.delete(id);
      else nextSet.add(id);
      return nextSet;
    });

  const saveIdea = (state: IdeaDialogState, idea: GiftIdea) => {
    setGifts((current) => (state.person ? upsertIdea(current, state.person, idea) : updateIdea(current, state.personId, idea.id, () => idea)));
    setExpanded((current) => new Set(current).add(state.personId));
    setIdeaDialog(null);
    showToast({ message: state.idea ? 'Hediye güncellendi.' : `“${idea.title}” eklendi.`, tone: 'success' });
  };

  const setStatus = (personId: string, idea: GiftIdea, status: GiftStatus) =>
    setGifts((current) => updateIdea(current, personId, idea.id, (item) => withStatus(item, status, currentYear)));

  const deleteIdea = (personId: string, idea: GiftIdea) => {
    const snapshot = gifts.people[personId];
    const result = removeIdea(gifts, personId, idea.id);
    if (!result.removed) return;
    const { index } = result;
    setGifts((current) => removeIdea(current, personId, idea.id).state);
    showToast({
      message: `“${idea.title}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => applyUpdate((current) => restoreIdea(current, personId, idea, index, snapshot ? { name: snapshot.name, month: snapshot.month, day: snapshot.day } : undefined)),
      },
    });
  };

  /**
   * Appends a birthday to the calendar's own list in its exact format. Read-modify-write on the stored
   * value; anything that is not a readable array is refused (never overwritten). Signed in: the same
   * Firestore transaction the calendar uses, so the cloud copy is extended, not replaced.
   */
  const addBirthday = async (input: { title: string; month: number; day: number; birthYear: number | null }) => {
    let raw: string | null;
    try {
      raw = localStorage.getItem(FIXED_EVENTS_KEY);
    } catch {
      showToast({ message: 'Takvim verisi okunamadı; hiçbir şey yazılmadı.', tone: 'error' });
      return false;
    }
    const parsed = parseFixedEventsRaw(raw);
    if (!parsed.ok) {
      setCalendarUnreadable(true);
      showToast({ message: 'Kayıtlı takvim verisi okunamadı. Verini korumak için doğum günü eklenmedi.', tone: 'error' });
      return false;
    }
    if (findDuplicateBirthday(parsed.list, input.title, input.month, input.day)) {
      showToast({ message: 'Bu kişi bu tarihle zaten takvimde.', tone: 'error' });
      return false;
    }
    let added: CalendarFixedEvent | null = null;
    const append = (list: unknown[]) => {
      added = buildBirthdayEvent(list, input);
      return [...list, added];
    };
    setAdding(true);
    try {
      let nextList: unknown[];
      if (user?.uid && firebaseEnabled) {
        nextList = await transactManagedJsonValue<unknown[]>(user.uid, FIXED_EVENTS_KEY, parsed.list, (current) => {
          if (!Array.isArray(current)) throw new Error('fixed-events-unreadable');
          return append(current);
        });
      } else {
        nextList = append(parsed.list);
      }
      saveJson(FIXED_EVENTS_KEY, nextList);
      window.dispatchEvent(new Event(TAKVIM_EXTERNAL_CHANGE_EVENT));
      notifyStorageRestored(FIXED_EVENTS_KEY);
      reloadCalendar();
      showToast({ message: `${input.title} takvime eklendi.`, tone: 'success' });
      if (added) {
        const id = (added as CalendarFixedEvent).id;
        setExpanded((current) => new Set(current).add(id));
      }
      return true;
    } catch (error) {
      const unreadableCloud = error instanceof Error && error.message === 'fixed-events-unreadable';
      showToast({
        message: unreadableCloud ? 'Buluttaki takvim verisi okunamadı; doğum günü eklenmedi.' : 'Doğum günü takvime eklenemedi. Bağlantını kontrol edip tekrar dene.',
        tone: 'error',
      });
      return false;
    } finally {
      if (mountedRef.current) setAdding(false);
    }
  };

  const openCalendar = (date: string) => navigate(`/takvim?date=${date}`);

  return (
    <section className="finance-page life-page">
      {giftsUnreadable ? (
        <Note tone="bad">Kayıtlı hediye verisi okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}
      {calendarUnreadable ? (
        <Note tone="bad">Takvimdeki yıllık tarihler okunamadı; doğum günleri gösterilemiyor ve yeni doğum günü eklenmiyor. Takvim sayfasını ya da Yedekler’i kontrol et.</Note>
      ) : null}

      <div className="finance-kpis wide">
        <Kpi
          label="Sıradaki doğum günü"
          value={next ? daysLeftLabel(next.daysLeft) : '--'}
          tone={next ? 'accent' : undefined}
          sub={next ? `${personName(next)} · ${formatMonthDay(next.month, next.day)}` : 'Takvimde doğum günü yok'}
        />
        <Kpi label="30 gün içinde" value={String(within30)} sub="doğum günü" />
        <Kpi label="Hediye fikri" value={String(totals.ideas)} sub={`${totals.bought} hediye alındı, verilmeyi bekliyor`} />
      </div>

      <FinanceCard
        title="Doğum günleri"
        icon="gift"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setAddOpen(true)} disabled={calendarUnreadable || adding}>+ Doğum günü ekle</button>}
      >
        <p className="finance-muted">Liste takvimdeki doğum günlerinden gelir. İsim ya da tarihi değiştirmek veya kişiyi silmek için takvimde aç.</p>
        {people.length === 0 && !calendarUnreadable ? (
          <div className="home-empty-state">
            <strong>Takvimde doğum günü yok</strong>
            <span>Buradan ya da Takvim’den “Doğum günü” türünde yıllık tarih ekle; hediye fikirlerini burada tutarsın.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setAddOpen(true)} disabled={adding}>Doğum günü ekle</button></div>
          </div>
        ) : null}
        <ul className="life-list">
          {people.map((person) => (
            <PersonRow
              key={person.id}
              title={personName(person)}
              meta={[
                `${formatMonthDay(person.month, person.day)}`,
                person.turningAge !== null ? `${person.turningAge} yaşına giriyor` : '',
              ].filter(Boolean).join(' · ')}
              badge={daysLeftLabel(person.daysLeft)}
              badgeTone={person.daysLeft <= 7 ? 'warn' : 'info'}
              gift={gifts.people[person.id]}
              open={expanded.has(person.id)}
              disabled={giftsUnreadable}
              onToggle={() => toggle(person.id)}
              onAdd={() => setIdeaDialog({ personId: person.id, person, name: personName(person), idea: null })}
              onEdit={(idea) => setIdeaDialog({ personId: person.id, person, name: personName(person), idea })}
              onStatus={(idea, status) => setStatus(person.id, idea, status)}
              onDelete={(idea) => deleteIdea(person.id, idea)}
              onCalendar={() => openCalendar(person.nextDate)}
            />
          ))}
        </ul>
      </FinanceCard>

      {orphans.length ? (
        <FinanceCard title="Takvimden silinenler" icon="archive">
          <p className="finance-muted">Bu kişilerin doğum günü takvimden silinmiş; hediye kayıtları kaybolmasın diye burada duruyor.</p>
          <ul className="life-list">
            {orphans.map(({ id, person }) => {
              const md = person.month && person.day && isValidMonthDay(Number(person.month), Number(person.day)) ? formatMonthDay(Number(person.month), Number(person.day)) : '';
              const name = person.name || 'İsimsiz';
              return (
                <PersonRow
                  key={id}
                  title={name}
                  meta={md ? `Eski tarih: ${md}` : 'Takvimde yok'}
                  gift={person}
                  open={expanded.has(id)}
                  disabled={giftsUnreadable}
                  onToggle={() => toggle(id)}
                  onEdit={(idea) => setIdeaDialog({ personId: id, person: null, name, idea })}
                  onStatus={(idea, status) => setStatus(id, idea, status)}
                  onDelete={(idea) => deleteIdea(id, idea)}
                />
              );
            })}
          </ul>
        </FinanceCard>
      ) : null}

      {ideaDialog ? (
        <IdeaDialog
          name={ideaDialog.name}
          initial={ideaDialog.idea}
          currentYear={currentYear}
          onClose={() => setIdeaDialog(null)}
          onSave={(idea) => saveIdea(ideaDialog, idea)}
        />
      ) : null}
      {addOpen ? (
        <AddBirthdayDialog
          currentYear={currentYear}
          busy={adding}
          onClose={() => setAddOpen(false)}
          onSave={async (input) => {
            if (await addBirthday(input)) setAddOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}

function PersonRow({ title, meta, badge, badgeTone, gift, open, disabled, onToggle, onAdd, onEdit, onStatus, onDelete, onCalendar }: {
  title: string;
  meta: string;
  badge?: string;
  badgeTone?: 'warn' | 'info';
  gift: GiftPerson | undefined;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  onEdit: (idea: GiftIdea) => void;
  onStatus: (idea: GiftIdea, status: GiftStatus) => void;
  onDelete: (idea: GiftIdea) => void;
  onCalendar?: () => void;
}) {
  const counts = giftCounts(gift);
  const ideas = activeIdeas(gift);
  const history = giftHistory(gift);
  const summary = [counts.ideas ? `${counts.ideas} fikir` : '', counts.bought ? `${counts.bought} alındı` : '', history[0] ? `son: ${history[0].label}` : ''].filter(Boolean).join(' · ');
  return (
    <li className="life-person">
      <button type="button" className={`life-row${open ? ' active' : ''}`} onClick={onToggle} aria-expanded={open}>
        <span className="life-row-main">
          <strong>{title}</strong>
          <small>{meta}</small>
          {summary ? <small>{summary}</small> : null}
        </span>
        {badge ? <span className={`finance-chip ${badgeTone || 'info'}`}>{badge}</span> : null}
      </button>
      {open ? (
        <div className="life-person-body">
          {ideas.length === 0 ? <p className="finance-muted">Henüz hediye fikri yok.</p> : (
            <ul className="life-ideas">
              {ideas.map((idea) => <IdeaItem key={idea.id} idea={idea} disabled={disabled} onEdit={onEdit} onStatus={onStatus} onDelete={onDelete} />)}
            </ul>
          )}
          {history.length ? (
            <div>
              <h3 className="finance-subtitle">Geçmiş hediyeler</h3>
              <ul className="life-ideas">
                {history.map(({ idea, label }) => (
                  <li key={idea.id}>
                    <span className="life-row-main">
                      <strong>{label}</strong>
                      {idea.note ? <small>{idea.note}</small> : null}
                    </span>
                    <span className="finance-line-actions">
                      <button type="button" className="home-text-btn" onClick={() => onEdit(idea)} disabled={disabled}>Düzenle</button>
                      <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(idea)} disabled={disabled}>Sil</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="finance-line-actions life-person-actions">
            {onAdd ? <button type="button" className="secondary-btn home-btn slim" onClick={onAdd} disabled={disabled}>+ Hediye fikri</button> : null}
            {onCalendar ? <button type="button" className="home-text-btn" onClick={onCalendar}>Takvimde aç (düzenle / sil)</button> : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

function IdeaItem({ idea, disabled, onEdit, onStatus, onDelete }: {
  idea: GiftIdea;
  disabled: boolean;
  onEdit: (idea: GiftIdea) => void;
  onStatus: (idea: GiftIdea, status: GiftStatus) => void;
  onDelete: (idea: GiftIdea) => void;
}) {
  return (
    <li>
      <span className="life-row-main">
        <strong>
          {idea.title}
          {idea.status === 'bought' ? <span className="finance-chip ok life-inline-chip">Alındı</span> : null}
        </strong>
        <small>
          {[idea.price ? `≈ ${formatTry(idea.price)}` : '', idea.note || ''].filter(Boolean).join(' · ')}
        </small>
        {idea.link ? <a className="life-link" href={idea.link} target="_blank" rel="noopener noreferrer">{idea.link.replace(/^https:\/\/(www\.)?/, '')}</a> : null}
      </span>
      <span className="finance-line-actions">
        {idea.status === 'idea' ? <button type="button" className="home-text-btn" onClick={() => onStatus(idea, 'bought')} disabled={disabled}>Alındı</button> : null}
        <button type="button" className="home-text-btn" onClick={() => onStatus(idea, 'given')} disabled={disabled}>Verildi</button>
        <button type="button" className="home-text-btn" onClick={() => onEdit(idea)} disabled={disabled}>Düzenle</button>
        <button type="button" className="home-text-btn danger-text" onClick={() => onDelete(idea)} disabled={disabled}>Sil</button>
      </span>
    </li>
  );
}

function IdeaDialog({ name, initial, currentYear, onClose, onSave }: {
  name: string;
  initial: GiftIdea | null;
  currentYear: number;
  onClose: () => void;
  onSave: (idea: GiftIdea) => void;
}) {
  const [title, setTitle] = useState(initial?.title || '');
  const [price, setPrice] = useState(initial?.price ? formatNumberTr(initial.price, 2).replace(/,00$/, '') : '');
  const [link, setLink] = useState(initial?.link || '');
  const [note, setNote] = useState(initial?.note || '');
  const [status, setStatus] = useState<GiftStatus>(initial?.status || 'idea');
  const [year, setYear] = useState(String(initial?.year || currentYear));
  const [submitted, setSubmitted] = useState(false);

  const titleError = !title.trim() ? 'Hediyeyi yaz.' : undefined;
  const priceValue = price.trim() ? parseLocaleNumber(price) : null;
  const priceError = priceValue !== null && (!Number.isFinite(priceValue) || priceValue <= 0 || priceValue > 1e9) ? 'Geçerli bir tutar gir.' : undefined;
  const normalizedLink = link.trim() ? normalizeGiftLink(link) : null;
  const linkError = link.trim() && !normalizedLink ? 'Yalnızca https:// ile başlayan bağlantılar kaydedilir.' : undefined;
  const yearValue = Number(year);
  const yearError = status === 'given' && (!/^\d{4}$/.test(year.trim()) || yearValue < 1900 || yearValue > currentYear + 1) ? 'Geçerli bir yıl gir.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (titleError || priceError || linkError || yearError) return;
    const idea: GiftIdea & Record<string, unknown> = {
      ...(initial || {}),
      id: initial?.id || createGiftId(),
      title: title.trim().slice(0, 120),
      status,
      createdAt: initial?.createdAt || Date.now(),
    };
    if (priceValue !== null) idea.price = Math.round(priceValue * 100) / 100;
    else delete idea.price;
    if (normalizedLink) idea.link = normalizedLink;
    else delete idea.link;
    if (note.trim()) idea.note = note.trim().slice(0, 300);
    else delete idea.note;
    if (status === 'given') idea.year = yearValue;
    else delete idea.year;
    onSave(idea);
  };

  return (
    <Modal
      open
      title={`${initial ? 'Hediyeyi düzenle' : 'Hediye fikri'} · ${name}`}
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
        <Field label="Hediye" error={submitted ? titleError : undefined} wide>
          <input className="text-input home-input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Kitap, parfüm, konser bileti" autoFocus />
        </Field>
        <Field label="Yaklaşık fiyat (TL)" error={priceError}>
          <AmountInput className="text-input home-input" maxDecimals={2} value={price} onValueChange={setPrice} placeholder="Örn: 750" />
        </Field>
        <Field label="Bağlantı (opsiyonel)" error={linkError}>
          <input className="text-input home-input" type="url" inputMode="url" value={link} maxLength={500} onChange={(event) => setLink(event.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} placeholder="Örn: Mavi rengini sever" />
        </Field>
        <div className="finance-field wide">
          <span className="finance-field-label">Durum</span>
          <div className="home-pill-row" role="radiogroup" aria-label="Durum">
            {GIFT_STATUSES.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={status === item.id} className={`home-pill${status === item.id ? ' active' : ''}`} onClick={() => setStatus(item.id)}>{item.label}</button>
            ))}
          </div>
        </div>
        {status === 'given' ? (
          <Field label="Verildiği yıl" error={yearError}>
            <input className="text-input home-input" inputMode="numeric" value={year} maxLength={4} onChange={(event) => setYear(event.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function AddBirthdayDialog({ currentYear, busy, onClose, onSave }: {
  currentYear: number;
  busy: boolean;
  onClose: () => void;
  onSave: (input: { title: string; month: number; day: number; birthYear: number | null }) => void;
}) {
  const [title, setTitle] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const titleError = !title.trim() ? 'İsim gerekli.' : undefined;
  const dateError = !day || !month ? 'Gün ve ayı seç.' : !isValidMonthDay(Number(month), Number(day)) ? 'Bu ayda bu gün yok.' : undefined;
  const yearValue = birthYear.trim() ? Number(birthYear) : null;
  const yearError = yearValue !== null && (!/^\d{4}$/.test(birthYear.trim()) || yearValue < 1900 || yearValue > currentYear) ? 'Geçerli bir yıl gir (opsiyonel).' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (titleError || dateError || yearError || busy) return;
    onSave({ title: title.trim().slice(0, 80), month: Number(month), day: Number(day), birthYear: yearValue });
  };

  return (
    <Modal
      open
      title="Doğum günü ekle"
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit} disabled={busy} aria-busy={busy}>{busy ? 'Ekleniyor…' : 'Takvime ekle'}</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Kimin?" error={submitted ? titleError : undefined} wide>
          <input className="text-input home-input" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Ayşe" autoFocus />
        </Field>
        <Field label="Gün" error={submitted ? dateError : undefined}>
          <select className="text-input home-input" value={day} onChange={(event) => setDay(event.target.value)}>
            <option value="">Gün</option>
            {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
          </select>
        </Field>
        <Field label="Ay">
          <select className="text-input home-input" value={month} onChange={(event) => setMonth(event.target.value)}>
            <option value="">Ay</option>
            {MONTH_NAMES.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
          </select>
        </Field>
        <Field label="Doğum yılı (opsiyonel)" error={yearError} hint="Girersen kaç yaşına gireceği gösterilir." wide>
          <input className="text-input home-input" inputMode="numeric" value={birthYear} maxLength={4} onChange={(event) => setBirthYear(event.target.value.replace(/\D/g, ''))} placeholder="Örn: 1990" />
        </Field>
        <p className="finance-muted wide">Takvime yıllık “Doğum günü” olarak eklenir; takvimde de görünür.</p>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
