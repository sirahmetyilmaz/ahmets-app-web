import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { SINEMA_DRAFT_KEY, loadJson, normalizeCinemaItem, normalizeCinemaRating, saveJson } from '../../app/shared';
import type { CinemaItem } from '../../app/shared';
import {
  CINEMA_STATUSES,
  CinemaServiceError,
  dateInputToTimestamp,
  fetchOmdbDetail,
  isDisplayableCover,
  searchOmdb,
  timestampToDateInput,
  type CinemaSuggestion,
} from './cinemaModel';

type FormState = {
  title: string;
  category: CinemaItem['category'];
  status: CinemaItem['status'];
  year: string;
  duration: string;
  genre: string;
  imdbRating: string;
  coverUrl: string;
  note: string;
  rating: string;
  isFavorite: boolean;
  wouldRevisit: boolean;
  startDate: string;
  finishDate: string;
  imdbId?: string;
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
};

type DraftShape = Partial<{
  title: string;
  category: CinemaItem['category'];
  year: string;
  duration: string;
  genre: string;
  imdbRating: string;
  coverUrl: string;
  noteInput: string;
  statusInput: CinemaItem['status'];
  personalRatingInput: string;
  isFavoriteInput: boolean;
  wouldRevisitInput: boolean;
  bulkInput: string;
  showForm: boolean;
}>;

const todayInput = () => timestampToDateInput(Date.now());

const emptyForm = (): FormState => ({
  title: '', category: 'Film', status: 'İzleyeceğim', year: '', duration: '', genre: '', imdbRating: '', coverUrl: '', note: '',
  rating: '', isFavorite: false, wouldRevisit: false, startDate: '', finishDate: '',
});

const formFromItem = (item: Partial<CinemaItem>): FormState => ({
  ...emptyForm(),
  title: item.title || '',
  category: item.category === 'Dizi' ? 'Dizi' : 'Film',
  status: item.status && CINEMA_STATUSES.includes(item.status) ? item.status : 'İzleyeceğim',
  year: item.year || '',
  duration: item.duration || '',
  genre: item.genre || '',
  imdbRating: item.imdbRating || '',
  coverUrl: item.coverUrl || '',
  note: item.note || '',
  rating: typeof item.personalRating === 'number' ? String(item.personalRating) : '',
  isFavorite: Boolean(item.isFavorite),
  wouldRevisit: Boolean(item.wouldRevisit),
  startDate: timestampToDateInput(item.startedAt),
  finishDate: timestampToDateInput(item.finishedAt),
  imdbId: item.imdbId,
  tmdbId: item.tmdbId,
  tmdbType: item.tmdbType,
});

const formFromDraft = (draft: DraftShape): FormState => ({
  ...emptyForm(),
  title: draft.title || '',
  category: draft.category === 'Dizi' ? 'Dizi' : 'Film',
  status: draft.statusInput && CINEMA_STATUSES.includes(draft.statusInput) ? draft.statusInput : 'İzleyeceğim',
  year: draft.year || '',
  duration: draft.duration || '',
  genre: draft.genre || '',
  imdbRating: draft.imdbRating || '',
  coverUrl: draft.coverUrl || '',
  note: draft.noteInput || '',
  rating: draft.personalRatingInput || '',
  isFavorite: Boolean(draft.isFavoriteInput),
  wouldRevisit: Boolean(draft.wouldRevisitInput),
});

/** Draft key is shared with older web builds; keep their field names and any bulk text. */
const writeDraft = (form: FormState | null) => {
  const current = loadJson<DraftShape>(SINEMA_DRAFT_KEY, {});
  const bulkInput = current && typeof current === 'object' ? current.bulkInput : undefined;
  if (!form) {
    saveJson(SINEMA_DRAFT_KEY, bulkInput ? { bulkInput } : {});
    return;
  }
  saveJson(SINEMA_DRAFT_KEY, {
    title: form.title, category: form.category, year: form.year, duration: form.duration, genre: form.genre, imdbRating: form.imdbRating,
    coverUrl: form.coverUrl, noteInput: form.note, statusInput: form.status, personalRatingInput: form.rating,
    isFavoriteInput: form.isFavorite, wouldRevisitInput: form.wouldRevisit, bulkInput, showForm: false,
  });
};

const hasDraftContent = (form: FormState) => Boolean(form.title.trim() || form.note.trim() || form.year.trim() || form.coverUrl.trim());

export type CinemaEntryModalProps = {
  open: boolean;
  /** Item being edited; null = add. */
  editing: CinemaItem | null;
  /** Fields to prefill a new item with (e.g. from Keşfet). */
  prefill: Partial<CinemaItem> | null;
  items: CinemaItem[];
  onClose: () => void;
  onSubmit: (item: CinemaItem, previous: CinemaItem | null) => void;
};

export function CinemaEntryModal({ open, editing, prefill, items, onClose, onSubmit }: CinemaEntryModalProps) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState('');
  const [searchState, setSearchState] = useState<{ loading: boolean; message: string; results: CinemaSuggestion[] }>({ loading: false, message: '', results: [] });
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const requestRef = useRef(0);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const isEdit = Boolean(editing);
  // Each open (and each change of the edited / prefilled item) is a new form session. The add-form
  // draft is written only once the form shows this session's values, never the previous session's
  // (e.g. the values of the item edited before "+ Ekle").
  const sessionRef = useRef(0);
  const [hydratedSession, setHydratedSession] = useState(-1);

  useEffect(() => {
    if (!open) return;
    sessionRef.current += 1;
    setHydratedSession(sessionRef.current);
    requestRef.current += 1;
    setError('');
    setPickedKey(null);
    setSearchState({ loading: false, message: '', results: [] });
    if (editing) {
      setForm(formFromItem(editing));
      setDetailsOpen(true);
    } else if (prefill) {
      setForm(formFromItem(prefill));
      setDetailsOpen(Boolean(prefill.year || prefill.genre));
    } else {
      const draft = loadJson<DraftShape>(SINEMA_DRAFT_KEY, {});
      const fromDraft = draft && typeof draft === 'object' ? formFromDraft(draft) : emptyForm();
      setForm(fromDraft);
      setDetailsOpen(Boolean(fromDraft.year || fromDraft.genre || fromDraft.duration));
    }
    window.setTimeout(() => titleRef.current?.focus(), 0);
  }, [open, editing, prefill]);

  // Keep an add-form draft so a reload / accidental close does not lose typed text.
  useEffect(() => {
    if (!open || isEdit) return;
    if (hydratedSession !== sessionRef.current) return;
    if (hasDraftContent(form)) writeDraft(form);
  }, [form, hydratedSession, isEdit, open]);

  const update = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }));

  const setStatus = (status: FormState['status']) => setForm((current) => {
    if (current.status === status) return current;
    return {
      ...current,
      status,
      // Visible defaults the user can change or clear; nothing is stored until "Kaydet".
      startDate: status === 'İzliyorum' && !current.startDate ? todayInput() : current.startDate,
      finishDate: status === 'İzledim' && !current.finishDate ? todayInput() : current.finishDate,
    };
  });

  const runSearch = async () => {
    const query = form.title.trim();
    if (query.length < 2) {
      setSearchState({ loading: false, message: 'Aramak için en az 2 karakter yaz.', results: [] });
      return;
    }
    const requestId = ++requestRef.current;
    setSearchState({ loading: true, message: '', results: [] });
    try {
      const results = await searchOmdb(query);
      if (requestId !== requestRef.current) return;
      setSearchState({ loading: false, message: results.length ? '' : 'Sonuç bulunamadı. Bilgileri elle girebilirsin.', results });
    } catch (searchError) {
      if (requestId !== requestRef.current) return;
      setSearchState({ loading: false, message: searchError instanceof CinemaServiceError ? searchError.message : 'Arama yapılamadı.', results: [] });
    }
  };

  const pickResult = async (result: CinemaSuggestion) => {
    setPickedKey(result.key);
    const fillEmptyOnly = isEdit;
    setForm((current) => {
      const take = (field: keyof FormState, value: string | undefined) => (value && (!fillEmptyOnly || !String(current[field] || '').trim()) ? value : current[field]);
      return {
        ...current,
        title: fillEmptyOnly ? current.title : result.title,
        category: fillEmptyOnly ? current.category : result.category,
        year: take('year', result.year) as string,
        coverUrl: take('coverUrl', result.poster) as string,
        imdbId: result.imdbId || current.imdbId,
      };
    });
    setDetailsOpen(true);
    if (!result.imdbId) return;
    const requestId = ++requestRef.current;
    setSearchState((current) => ({ ...current, loading: true, message: 'Ayrıntılar alınıyor…' }));
    try {
      const fill = await fetchOmdbDetail(result.imdbId, result.category);
      if (requestId !== requestRef.current) return;
      setForm((current) => {
        const take = (field: keyof FormState, value: string | undefined) => (value && (!fillEmptyOnly || !String(current[field] || '').trim()) ? value : current[field]);
        return {
          ...current,
          year: take('year', fill.year) as string,
          duration: take('duration', fill.duration) as string,
          genre: take('genre', fill.genre) as string,
          imdbRating: take('imdbRating', fill.imdbRating) as string,
          coverUrl: take('coverUrl', fill.coverUrl) as string,
        };
      });
      setSearchState((current) => ({ ...current, loading: false, message: 'Bilgiler forma işlendi. Kontrol edip kaydet.' }));
    } catch {
      if (requestId !== requestRef.current) return;
      setSearchState((current) => ({ ...current, loading: false, message: 'Ayrıntılar alınamadı; bilgileri elle tamamlayabilirsin.' }));
    }
  };

  const ratingVisible = form.status !== 'İzleyeceğim';

  const submit = () => {
    const title = form.title.trim();
    if (!title) {
      setError('Film veya dizi adını yaz.');
      titleRef.current?.focus();
      return;
    }
    const ratingText = form.rating.trim();
    // Hidden rating (to-watch) is ignored for new items but kept for existing ones.
    const useRating = ratingVisible || isEdit;
    const rating = useRating && ratingText ? normalizeCinemaRating(ratingText) : undefined;
    if (useRating && ratingText && rating === undefined) {
      setError('Puan 0 ile 10 arasında bir sayı olmalı (ör. 8 veya 7,5).');
      return;
    }
    const startedAt = form.status === 'İzleyeceğim' ? undefined : dateInputToTimestamp(form.startDate, editing?.startedAt);
    const finishedAt = form.status === 'İzledim' ? dateInputToTimestamp(form.finishDate, editing?.finishedAt) : undefined;
    if (startedAt && finishedAt && finishedAt < startedAt && timestampToDateInput(finishedAt) !== timestampToDateInput(startedAt)) {
      setError('Bitiş tarihi başlama tarihinden önce olamaz.');
      return;
    }
    const base: Partial<CinemaItem> = editing ? { ...editing } : { id: `${Date.now()}`, createdAt: Date.now() };
    const next = normalizeCinemaItem({
      ...base,
      title,
      category: form.category,
      status: form.status,
      year: form.year,
      duration: form.duration,
      genre: form.genre,
      imdbRating: form.imdbRating,
      coverUrl: form.coverUrl,
      note: form.note,
      personalRating: rating,
      isFavorite: form.isFavorite,
      wouldRevisit: ratingVisible || isEdit ? form.wouldRevisit : false,
      startedAt,
      finishedAt,
      imdbId: form.imdbId,
      tmdbId: form.tmdbId,
      tmdbType: form.tmdbType,
    });
    if (!next) {
      setError('Film veya dizi adını yaz.');
      return;
    }
    const duplicate = items.some((item) => item.id !== next.id
      && item.title.toLocaleLowerCase('tr-TR') === next.title.toLocaleLowerCase('tr-TR')
      && (item.year || '') === (next.year || '')
      && item.category === next.category);
    if (duplicate) {
      setError('Aynı ad, yıl ve formatta bir kayıt zaten var.');
      return;
    }
    if (!isEdit) writeDraft(null);
    onSubmit(next, editing);
  };

  const cancel = () => {
    requestRef.current += 1;
    if (!isEdit) writeDraft(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      title={isEdit ? 'Kaydı düzenle' : 'Film / dizi ekle'}
      onClose={cancel}
      disableBackdropClose
      className="sn-modal sn-entry-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn sn-btn" onClick={cancel}>Vazgeç</button>
          <button type="button" className="primary-btn sn-btn" onClick={submit}>{isEdit ? 'Kaydet' : 'Ekle'}</button>
        </>
      )}
    >
      <form
        className="sn-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="sn-field">
          <span className="sn-label">Ad</span>
          <div className="sn-search-row">
            <input
              ref={titleRef}
              className="text-input sn-input"
              value={form.title}
              onChange={(event) => update({ title: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !isEdit && !pickedKey) {
                  event.preventDefault();
                  void runSearch();
                }
              }}
              placeholder="Film veya dizi adı (ör. Interstellar)"
              autoComplete="off"
            />
            <button type="button" className="secondary-btn sn-btn" onClick={() => void runSearch()} disabled={searchState.loading} aria-busy={searchState.loading}>
              {searchState.loading && !pickedKey ? 'Aranıyor…' : 'Ara'}
            </button>
          </div>
          <span className="sn-hint">{isEdit ? 'Ara: eşleşen kaydı seçersen yalnızca boş alanlar doldurulur.' : 'Önce ara ve listeden seç; bilgiler otomatik dolar. Bulamazsan elle doldur.'}</span>
        </label>

        {searchState.results.length > 0 ? (
          <ul className="sn-results" aria-label="Arama sonuçları">
            {searchState.results.map((result) => (
              <li key={result.key}>
                <button type="button" className={`sn-result${pickedKey === result.key ? ' active' : ''}`} onClick={() => void pickResult(result)} aria-pressed={pickedKey === result.key}>
                  {isDisplayableCover(result.poster) ? <img src={result.poster} alt="" loading="lazy" /> : <span className="sn-result-fallback" aria-hidden="true">?</span>}
                  <span className="sn-result-text">
                    <strong>{result.title}</strong>
                    <small>{[result.year, result.category].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {searchState.message ? <div className="sn-hint" role="status">{searchState.message}</div> : null}

        <div className="sn-form-grid">
          <div className="sn-field">
            <span className="sn-label">Format</span>
            <div className="sn-seg" role="group" aria-label="Format">
              {(['Film', 'Dizi'] as const).map((value) => (
                <button key={value} type="button" className={form.category === value ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={form.category === value} onClick={() => update({ category: value })}>{value}</button>
              ))}
            </div>
          </div>
          <div className="sn-field">
            <span className="sn-label">Durum</span>
            <div className="sn-seg" role="group" aria-label="Durum">
              {CINEMA_STATUSES.map((value) => (
                <button key={value} type="button" className={form.status === value ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={form.status === value} onClick={() => setStatus(value)}>{value}</button>
              ))}
            </div>
          </div>
        </div>

        {form.status !== 'İzleyeceğim' ? (
          <div className="sn-form-grid">
            <label className="sn-field">
              <span className="sn-label">Başlama tarihi</span>
              <input className="text-input sn-input" type="date" value={form.startDate} max={form.finishDate || undefined} onChange={(event) => update({ startDate: event.target.value })} />
            </label>
            {form.status === 'İzledim' ? (
              <label className="sn-field">
                <span className="sn-label">Bitiş tarihi</span>
                <input className="text-input sn-input" type="date" value={form.finishDate} min={form.startDate || undefined} onChange={(event) => update({ finishDate: event.target.value })} />
              </label>
            ) : null}
          </div>
        ) : null}

        {ratingVisible ? (
          <div className="sn-form-grid">
            <label className="sn-field">
              <span className="sn-label">Puanım (0–10)</span>
              <input className="text-input sn-input" value={form.rating} onChange={(event) => update({ rating: event.target.value })} placeholder="ör. 8,5" inputMode="decimal" />
            </label>
            <div className="sn-field">
              <span className="sn-label">İşaretler</span>
              <div className="sn-toggle-row">
                <button type="button" className={form.isFavorite ? 'sn-toggle active' : 'sn-toggle'} aria-pressed={form.isFavorite} onClick={() => update({ isFavorite: !form.isFavorite })}>♥ Favori</button>
                <button type="button" className={form.wouldRevisit ? 'sn-toggle active' : 'sn-toggle'} aria-pressed={form.wouldRevisit} onClick={() => update({ wouldRevisit: !form.wouldRevisit })}>↻ Tekrar izlerim</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="sn-toggle-row">
            <button type="button" className={form.isFavorite ? 'sn-toggle active' : 'sn-toggle'} aria-pressed={form.isFavorite} onClick={() => update({ isFavorite: !form.isFavorite })}>♥ Favori</button>
          </div>
        )}

        <div className="sn-disclosure">
          <button type="button" className="sn-disclosure-btn" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((current) => !current)}>
            {detailsOpen ? '▾' : '▸'} Ayrıntılar <span className="sn-dim">(yıl, süre, tür, IMDb, kapak)</span>
          </button>
          {detailsOpen ? (
            <div className="sn-form-grid">
              <label className="sn-field">
                <span className="sn-label">{form.category === 'Dizi' ? 'Yayın yılı / aralığı' : 'Yıl'}</span>
                <input className="text-input sn-input" value={form.year} onChange={(event) => update({ year: event.target.value })} placeholder={form.category === 'Dizi' ? '2017–2020' : '2014'} />
              </label>
              <label className="sn-field">
                <span className="sn-label">{form.category === 'Dizi' ? 'Sezon' : 'Süre'}</span>
                <input className="text-input sn-input" value={form.duration} onChange={(event) => update({ duration: event.target.value })} placeholder={form.category === 'Dizi' ? '3 sezon' : '2h 49min'} />
              </label>
              <label className="sn-field">
                <span className="sn-label">Tür</span>
                <input className="text-input sn-input" value={form.genre} onChange={(event) => update({ genre: event.target.value })} placeholder="Drama, Sci-Fi" />
              </label>
              <label className="sn-field">
                <span className="sn-label">IMDb puanı</span>
                <input className="text-input sn-input" value={form.imdbRating} onChange={(event) => update({ imdbRating: event.target.value })} placeholder="8.7" inputMode="decimal" />
              </label>
              <label className="sn-field sn-field-wide">
                <span className="sn-label">Kapak görseli (URL)</span>
                <input className="text-input sn-input" value={form.coverUrl} onChange={(event) => update({ coverUrl: event.target.value })} placeholder="https://…" />
              </label>
            </div>
          ) : null}
        </div>

        <label className="sn-field">
          <span className="sn-label">Not</span>
          <textarea className="editor sn-textarea" value={form.note} onChange={(event) => update({ note: event.target.value })} placeholder="Kim önerdi, neden eklendi, aklında kalanlar…" />
        </label>

        {error ? <div className="sn-error" role="alert">{error}</div> : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
