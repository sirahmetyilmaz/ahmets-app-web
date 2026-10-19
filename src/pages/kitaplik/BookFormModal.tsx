import { useEffect, useRef, useState } from 'react';
import { KITAPLIK_DRAFT_KEY, ToolIcon, loadJson, saveJson, type BookItem } from '../../app/shared';
import { Modal } from '../../components/Modal';
import {
  BOOK_CATEGORY_PRESETS, BOOK_STATUSES, categoryHasToken, searchBookSuggestions, toggleCategoryToken,
  type BookStatus, type BookSuggestion, type CoverLanguage,
} from './bookCore';
import { statusClassName } from './BookCard';

export type BookFormValues = {
  title: string;
  author: string;
  category: string;
  publisher: string;
  coverUrl: string;
  pageCount: string;
  note: string;
  status: BookStatus;
  startedAt: string;
  finishedAt: string;
  rating: string;
  isFavorite: boolean;
  wouldRevisit: boolean;
};

export type BookFormTarget = {
  session: number;
  editingId: string | null;
  prefill?: Partial<BookItem>;
  fromDraft?: boolean;
};

/** Draft field names are the ones older web builds wrote, so an open form survives a reload / remount. */
type StoredDraft = Partial<{
  title: string;
  author: string;
  category: string;
  publisher: string;
  coverUrl: string;
  noteInput: string;
  pageCountInput: string;
  manualStartedAtInput: string;
  manualFinishedAtInput: string;
  statusInput: BookStatus;
  personalRatingInput: string;
  isFavoriteInput: boolean;
  wouldRevisitInput: boolean;
  showForm: boolean;
  editingId: string | null;
}> & Record<string, unknown>;

export const loadKitaplikDraft = () => {
  const raw = loadJson<unknown>(KITAPLIK_DRAFT_KEY, {});
  return (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as StoredDraft;
};

const writeDraft = (patch: StoredDraft) => saveJson(KITAPLIK_DRAFT_KEY, { ...loadKitaplikDraft(), ...patch });

/**
 * Device-local copy of the edited book's form values when the edit started. A form restored from
 * the draft after a remount uses it for a 3-way merge, so fields the user did not touch never
 * overwrite newer values saved meanwhile (e.g. on the phone).
 */
const EDIT_BASE_LOCAL_KEY = '@KitaplikLocal:editBase';

const saveEditBase = (editingId: string, values: BookFormValues) => {
  try {
    localStorage.setItem(EDIT_BASE_LOCAL_KEY, JSON.stringify({ editingId, values }));
  } catch {
    // Optional: without it a restored form simply keeps its own values.
  }
};

const loadEditBase = (editingId: string): BookFormValues | null => {
  try {
    const raw = JSON.parse(localStorage.getItem(EDIT_BASE_LOCAL_KEY) || 'null') as { editingId?: unknown; values?: unknown } | null;
    if (!raw || raw.editingId !== editingId || !raw.values || typeof raw.values !== 'object') return null;
    return { ...emptyValues(), ...(raw.values as Partial<BookFormValues>) };
  } catch {
    return null;
  }
};

const clearEditBase = () => {
  try {
    localStorage.removeItem(EDIT_BASE_LOCAL_KEY);
  } catch {
    // Optional.
  }
};

export const clearFormDraft = () => {
  clearEditBase();
  writeDraft({
    title: '', author: '', category: 'Genel', publisher: '', coverUrl: '', noteInput: '', pageCountInput: '',
    manualStartedAtInput: '', manualFinishedAtInput: '', statusInput: 'Okuyacağım', personalRatingInput: '',
    isFavoriteInput: false, wouldRevisitInput: false, showForm: false, editingId: null,
  });
};

export const timestampToInputValue = (value?: number) => {
  if (!value) return '';
  const date = new Date(value);
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const inputValueToTimestamp = (value: string) => {
  if (!value) return undefined;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

const emptyValues = (): BookFormValues => ({
  title: '', author: '', category: '', publisher: '', coverUrl: '', pageCount: '', note: '', status: 'Okuyacağım',
  startedAt: '', finishedAt: '', rating: '', isFavorite: false, wouldRevisit: false,
});

const valuesFromBook = (book: Partial<BookItem>): BookFormValues => ({
  title: book.title || '',
  author: book.author || '',
  category: book.category && book.category !== 'Genel' ? book.category : '',
  publisher: book.publisher || '',
  coverUrl: book.coverUrl || '',
  pageCount: book.pageCount ? String(book.pageCount) : '',
  note: book.note || '',
  status: book.status || 'Okuyacağım',
  startedAt: timestampToInputValue(book.startedAt),
  finishedAt: timestampToInputValue(book.finishedAt),
  rating: book.personalRating ? String(book.personalRating) : '',
  isFavorite: Boolean(book.isFavorite),
  wouldRevisit: Boolean(book.wouldRevisit),
});

const valuesFromDraft = (draft: StoredDraft): BookFormValues => ({
  title: draft.title || '',
  author: draft.author || '',
  category: draft.category && draft.category !== 'Genel' ? draft.category : '',
  publisher: draft.publisher || '',
  coverUrl: draft.coverUrl || '',
  pageCount: draft.pageCountInput || '',
  note: draft.noteInput || '',
  status: BOOK_STATUSES.includes(draft.statusInput as BookStatus) ? (draft.statusInput as BookStatus) : 'Okuyacağım',
  startedAt: draft.manualStartedAtInput || '',
  finishedAt: draft.manualFinishedAtInput || '',
  rating: draft.personalRatingInput || '',
  isFavorite: Boolean(draft.isFavoriteInput),
  wouldRevisit: Boolean(draft.wouldRevisitInput),
});

/** The same status/date rules as the cards: explicit changes only, visible in the form. */
const applyStatusToValues = (values: BookFormValues, status: BookStatus): BookFormValues => {
  const now = timestampToInputValue(Date.now());
  if (status === values.status) return values;
  if (status === 'Okuyacağım') return { ...values, status, startedAt: '', finishedAt: '' };
  if (status === 'Okuyorum') return { ...values, status, startedAt: values.startedAt || now, finishedAt: '' };
  return { ...values, status, finishedAt: values.finishedAt || now };
};

const applyDateToValues = (values: BookFormValues, field: 'startedAt' | 'finishedAt', value: string): BookFormValues => {
  if (field === 'startedAt') {
    if (!value) return { ...values, startedAt: '', status: values.status === 'Okuyorum' ? 'Okuyacağım' : values.status };
    return { ...values, startedAt: value, status: values.status === 'Okuyacağım' ? 'Okuyorum' : values.status };
  }
  if (!value) return { ...values, finishedAt: '', status: values.status === 'Okudum' ? (values.startedAt ? 'Okuyorum' : 'Okuyacağım') : values.status };
  return { ...values, finishedAt: value, status: 'Okudum' };
};

type BookFormModalProps = {
  target: BookFormTarget;
  editingBook: BookItem | null;
  coverLanguage: CoverLanguage;
  onCoverLanguageChange: (value: CoverLanguage) => void;
  onCancel: () => void;
  /**
   * Returns an error message, or null when the book was saved. `baseValues`: the edited book's
   * values when the edit started (null when unknown), for a 3-way merge with newer data.
   */
  onSubmit: (values: BookFormValues, baseValues: BookFormValues | null) => string | null;
};

export function BookFormModal({ target, editingBook, coverLanguage, onCoverLanguageChange, onCancel, onSubmit }: BookFormModalProps) {
  const isEdit = Boolean(editingBook);
  const [values, setValues] = useState<BookFormValues>(() => {
    if (target.fromDraft) return valuesFromDraft(loadKitaplikDraft());
    if (editingBook) return valuesFromBook(editingBook);
    if (target.prefill) return { ...emptyValues(), ...valuesFromBook(target.prefill) };
    return emptyValues();
  });
  const [initialValues] = useState(values);
  const [baseValues] = useState<BookFormValues | null>(() => {
    if (!editingBook) return null;
    if (target.fromDraft) return loadEditBase(editingBook.id);
    const base = valuesFromBook(editingBook);
    saveEditBase(editingBook.id, base);
    return base;
  });
  const requestClose = () => {
    const dirty = JSON.stringify(values) !== JSON.stringify(initialValues);
    if (dirty && !window.confirm('Kaydedilmemiş değişiklikler silinsin mi?')) return;
    onCancel();
  };
  const [query, setQuery] = useState(() => (isEdit ? '' : values.title));
  const [results, setResults] = useState<BookSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchStatus, setSearchStatus] = useState('');
  const [searchOpen, setSearchOpen] = useState(!isEdit && !target.prefill && !values.title);
  const [appliedSnapshot, setAppliedSnapshot] = useState<BookFormValues | null>(null);
  const [error, setError] = useState('');
  const requestRef = useRef<AbortController | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    writeDraft({
      title: values.title,
      author: values.author,
      category: values.category,
      publisher: values.publisher,
      coverUrl: values.coverUrl,
      noteInput: values.note,
      pageCountInput: values.pageCount,
      manualStartedAtInput: values.startedAt,
      manualFinishedAtInput: values.finishedAt,
      statusInput: values.status,
      personalRatingInput: values.rating,
      isFavoriteInput: values.isFavorite,
      wouldRevisitInput: values.wouldRevisit,
      showForm: true,
      editingId: target.editingId,
    });
  }, [target.editingId, values]);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    window.setTimeout(() => (searchOpen ? searchRef.current : titleRef.current)?.focus(), 0);
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (patch: Partial<BookFormValues>) => {
    setError('');
    setValues((current) => ({ ...current, ...patch }));
  };

  const runSearch = async () => {
    const q = query.trim() || values.title.trim();
    if (q.length < 2) {
      setSearchStatus('Aramak için en az 2 karakter yazın.');
      return;
    }
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setSearching(true);
    setSearchStatus('');
    try {
      const rows = await searchBookSuggestions({ query: q, language: coverLanguage, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResults(rows);
      setSearchStatus(rows.length ? '' : 'Sonuç bulunamadı. Bilgileri elle girebilirsiniz.');
    } catch {
      if (controller.signal.aborted) return;
      setSearchStatus('Arama yapılamadı (bağlantı?). Bilgileri elle girebilirsiniz.');
    } finally {
      if (requestRef.current === controller) setSearching(false);
    }
  };

  const applySuggestion = (item: BookSuggestion) => {
    setAppliedSnapshot(values);
    setValues((current) => {
      // New book: take the suggestion's data. Edit: never overwrite what is already there, except the cover.
      const take = (existing: string, incoming?: string) => (isEdit ? existing || incoming || '' : incoming || existing);
      return {
        ...current,
        title: take(current.title, item.title),
        author: take(current.author, item.author),
        publisher: take(current.publisher, item.publisher),
        category: current.category || item.category || '',
        coverUrl: item.coverUrl || current.coverUrl,
        pageCount: isEdit ? current.pageCount || (item.pageCount ? String(item.pageCount) : '') : item.pageCount ? String(item.pageCount) : current.pageCount,
      };
    });
    setSearchOpen(false);
    window.setTimeout(() => titleRef.current?.focus(), 0);
  };

  const submit = () => {
    if (!values.title.trim()) {
      setError('Kitap adı gerekli.');
      titleRef.current?.focus();
      return;
    }
    if (values.coverUrl.trim() && !/^https?:\/\//i.test(values.coverUrl.trim())) {
      setError('Kapak için http/https ile başlayan bir bağlantı girin.');
      return;
    }
    const result = onSubmit(values, baseValues);
    if (result) setError(result);
  };

  const canRate = values.status !== 'Okuyacağım';

  return (
    <Modal
      open
      title={isEdit ? 'Kitabı düzenle' : 'Kitap ekle'}
      onClose={requestClose}
      disableBackdropClose
      className="kt-form-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn" onClick={requestClose}>Vazgeç</button>
          <button type="button" className="primary-btn" onClick={submit}>{isEdit ? 'Kaydet' : 'Ekle'}</button>
        </>
      )}
    >
      <form className="kt-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <section className="kt-form-search" aria-label="Kitap ara">
          <button type="button" className="kt-disclosure" aria-expanded={searchOpen} onClick={() => setSearchOpen((current) => !current)}>
            <ToolIcon name="books" className="tool-icon" />
            <span>{isEdit ? 'Kapak / bilgi ara' : 'Önce ara: Google Books ve Open Library'}</span>
            <span className="kt-disclosure-chevron" aria-hidden="true">{searchOpen ? '▴' : '▾'}</span>
          </button>
          {searchOpen ? (
            <>
              <div className="kt-search-row">
                <input
                  ref={searchRef}
                  className="text-input"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void runSearch();
                    }
                  }}
                  placeholder="Kitap adı, yazar veya ISBN"
                  aria-label="Kitap adı, yazar veya ISBN ile ara"
                />
                <select className="text-input kt-lang-select" value={coverLanguage} onChange={(event) => onCoverLanguageChange(event.target.value as CoverLanguage)} aria-label="Sonuç dili">
                  <option value="all">Tüm diller</option>
                  <option value="tur">Türkçe</option>
                  <option value="eng">İngilizce</option>
                </select>
                <button type="button" className="primary-btn" onClick={() => void runSearch()} disabled={searching} aria-busy={searching}>{searching ? 'Aranıyor…' : 'Ara'}</button>
              </div>
              {searchStatus ? <p className="kt-help" role="status">{searchStatus}</p> : null}
              {results.length ? (
                <div className="kt-suggestion-grid" role="list" aria-label="Arama sonuçları">
                  {results.map((item) => (
                    <button key={item.id} type="button" role="listitem" className="kt-suggestion" onClick={() => applySuggestion(item)} title="Bu kitabın bilgilerini forma doldur">
                      {item.coverUrl ? <img src={item.coverUrl} alt="" className="kt-suggestion-cover" loading="lazy" decoding="async" /> : <span className="kt-suggestion-cover kt-cover-fallback" aria-hidden="true"><ToolIcon name="books" className="tool-icon" /></span>}
                      <span className="kt-suggestion-title">{item.title}</span>
                      <span className="kt-suggestion-sub">{[item.author, item.year, item.pageCount ? `${item.pageCount} s.` : ''].filter(Boolean).join(' • ') || item.source}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
          {appliedSnapshot ? (
            <p className="kt-applied-row">
              <span>Seçilen sonuçla dolduruldu.</span>
              <button type="button" className="kt-link-btn" onClick={() => { setValues(appliedSnapshot); setAppliedSnapshot(null); }}>Geri al</button>
              <button type="button" className="kt-link-btn" onClick={() => setSearchOpen(true)}>Başka sonuç seç</button>
            </p>
          ) : null}
        </section>

        <div className="kt-form-grid">
          <label className="kt-field kt-field-wide">
            <span>Kitap adı *</span>
            <input ref={titleRef} className="text-input" value={values.title} onChange={(event) => update({ title: event.target.value })} placeholder="ör. Kürk Mantolu Madonna" />
          </label>
          <label className="kt-field">
            <span>Yazar</span>
            <input className="text-input" value={values.author} onChange={(event) => update({ author: event.target.value })} placeholder="ör. Sabahattin Ali" />
          </label>
          <label className="kt-field">
            <span>Yayınevi</span>
            <input className="text-input" value={values.publisher} onChange={(event) => update({ publisher: event.target.value })} />
          </label>
          <div className="kt-field kt-field-wide">
            <label className="kt-field">
              <span>Kategori <small>(birden çok için “/”)</small></span>
              <input className="text-input" value={values.category} onChange={(event) => update({ category: event.target.value })} placeholder="Genel" />
            </label>
            <div className="kt-chip-wrap" role="group" aria-label="Hazır kategoriler">
              {BOOK_CATEGORY_PRESETS.map((preset) => {
                const active = categoryHasToken(values.category, preset);
                return (
                  <button key={preset} type="button" className={active ? 'kt-chip active' : 'kt-chip'} aria-pressed={active} onClick={() => update({ category: toggleCategoryToken(values.category, preset) })}>
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="kt-field">
            <span>Kapak görseli (URL)</span>
            <input className="text-input" value={values.coverUrl} onChange={(event) => update({ coverUrl: event.target.value })} placeholder="https://…" inputMode="url" />
          </label>
          <label className="kt-field">
            <span>Sayfa sayısı</span>
            <input className="text-input" value={values.pageCount} onChange={(event) => update({ pageCount: event.target.value.replace(/[^\d]/g, '') })} inputMode="numeric" placeholder="ör. 320" />
          </label>

          <div className="kt-field kt-field-wide">
            <span className="kt-field-label">Durum</span>
            <div className="kt-segmented" role="group" aria-label="Durum">
              {BOOK_STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={values.status === status ? `kt-seg-btn active ${statusClassName(status)}` : 'kt-seg-btn'}
                  aria-pressed={values.status === status}
                  onClick={() => { setError(''); setValues((current) => applyStatusToValues(current, status)); }}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
          <label className="kt-field">
            <span>Başlama</span>
            <span className="kt-date-row">
              <input className="text-input" type="datetime-local" value={values.startedAt} onChange={(event) => setValues((current) => applyDateToValues(current, 'startedAt', event.target.value))} />
              {values.startedAt ? <button type="button" className="kt-icon-btn" aria-label="Başlama tarihini temizle" onClick={() => setValues((current) => applyDateToValues(current, 'startedAt', ''))}>×</button> : null}
            </span>
          </label>
          <label className="kt-field">
            <span>Bitiş</span>
            <span className="kt-date-row">
              <input className="text-input" type="datetime-local" value={values.finishedAt} onChange={(event) => setValues((current) => applyDateToValues(current, 'finishedAt', event.target.value))} />
              {values.finishedAt ? <button type="button" className="kt-icon-btn" aria-label="Bitiş tarihini temizle" onClick={() => setValues((current) => applyDateToValues(current, 'finishedAt', ''))}>×</button> : null}
            </span>
          </label>
          {canRate ? (
            <label className="kt-field">
              <span>Puanım (1–10)</span>
              <input className="text-input" value={values.rating} onChange={(event) => update({ rating: event.target.value })} inputMode="decimal" placeholder="ör. 8.1" />
            </label>
          ) : null}
          <div className="kt-field kt-toggle-row">
            <button type="button" className={values.isFavorite ? 'kt-chip active' : 'kt-chip'} aria-pressed={values.isFavorite} onClick={() => update({ isFavorite: !values.isFavorite })}>♥ Favori</button>
            {canRate ? <button type="button" className={values.wouldRevisit ? 'kt-chip active' : 'kt-chip'} aria-pressed={values.wouldRevisit} onClick={() => update({ wouldRevisit: !values.wouldRevisit })}>Tekrar okurum</button> : null}
          </div>
          <label className="kt-field kt-field-wide">
            <span>Not</span>
            <textarea className="text-input kt-textarea" value={values.note} onChange={(event) => update({ note: event.target.value })} placeholder="Kim önerdi, neden eklendi, nerede kaldım…" />
          </label>
        </div>
        {error ? <p className="kt-form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  );
}
