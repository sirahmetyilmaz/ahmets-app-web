import { memo, useEffect, useRef, useState } from 'react';
import { ToolIcon, formatTimestamp, type BookItem } from '../../app/shared';
import { BOOK_QUICK_PAGE_STEP, BOOK_STATUSES, getBookCategoryKeys, getBookReadingProgress, type BookStatus } from './bookCore';

const formatPace = (pagesPerDay: number) => pagesPerDay.toLocaleString('tr-TR', { maximumFractionDigits: pagesPerDay < 10 ? 1 : 0 });
const formatFinishDate = (value: number) => new Date(value).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

/** "Kaldığım sayfa" input: commits on blur / Enter (empty clears the page). */
function InlinePageInput({ value, max, onCommit }: { value?: number; max?: number; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : '');
  useEffect(() => { setDraft(value ? String(value) : ''); }, [value]);
  return (
    <input
      className="text-input kt-page-input"
      inputMode="numeric"
      placeholder={max ? `1–${max}` : 'Sayfa'}
      aria-label="Kaldığım sayfa"
      maxLength={6}
      value={draft}
      onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
      onBlur={() => { if (draft.trim() !== (value ? String(value) : '')) onCommit(draft); }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

const NOTE_AUTOSAVE_DELAY_MS = 1200;

export const statusClassName = (status: BookStatus) => (status === 'Okuyacağım' ? 'is-waiting' : status === 'Okuyorum' ? 'is-active' : 'is-done');

/** Note editor with local state: commits on blur (and after a short typing pause), not on every keystroke. */
function InlineNoteEditor({ value, placeholder, onCommit, onUnmountCommit }: { value: string; placeholder: string; onCommit: (next: string) => void; onUnmountCommit?: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const valueRef = useRef(value);
  const focusedRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  valueRef.current = value;

  useEffect(() => {
    if (focusedRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  const commit = () => {
    window.clearTimeout(timerRef.current);
    if (draftRef.current.trim() !== valueRef.current.trim()) onCommitRef.current(draftRef.current);
  };

  const onUnmountCommitRef = useRef(onUnmountCommit);
  onUnmountCommitRef.current = onUnmountCommit;
  // On unmount the parent page may be unmounting too, so its state update would be dropped;
  // the unmount handler writes the pending note straight to storage as well.
  useEffect(() => () => {
    const pendingNote = draftRef.current;
    const changed = pendingNote.trim() !== valueRef.current.trim();
    commit();
    if (changed) onUnmountCommitRef.current?.(pendingNote);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <textarea
      className="text-input kt-textarea"
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onFocus={() => { focusedRef.current = true; }}
      onChange={(event) => {
        draftRef.current = event.target.value;
        setDraft(event.target.value);
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(commit, NOTE_AUTOSAVE_DELAY_MS);
      }}
      onBlur={() => {
        focusedRef.current = false;
        commit();
      }}
    />
  );
}

function InlineRatingInput({ value, onCommit }: { value?: number; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : '');
  useEffect(() => { setDraft(value ? String(value) : ''); }, [value]);
  return (
    <input
      className="text-input kt-rating-input"
      inputMode="decimal"
      placeholder="Puan (8.1)"
      aria-label="Puanım (1–10, ör. 8.1)"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { if (draft.trim() !== (value ? String(value) : '')) onCommit(draft); }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export type BookCardHandlers = {
  onToggleExpand: (id: string) => void;
  onToggleMenu: (id: string) => void;
  onCycleStatus: (id: string) => void;
  onSetStatus: (id: string, status: BookStatus) => void;
  onEdit: (book: BookItem) => void;
  onOpenDate: (id: string, field: 'startedAt' | 'finishedAt') => void;
  onTogglePreference: (id: string, field: 'isFavorite' | 'wouldRevisit') => void;
  onCommitRating: (id: string, value: string) => void;
  /** "+10 sayfa". */
  onAddPages: (id: string, delta: number) => void;
  /** Page input text (validated by the page; empty clears). */
  onCommitPage: (id: string, value: string) => void;
  onCommitNote: (id: string, note: string) => void;
  onUnmountNote: (id: string, note: string) => void;
  onDelete: (book: BookItem) => void;
};

type BookCardProps = { book: BookItem; expanded: boolean; menuOpen: boolean; handlers: BookCardHandlers };

export const BookCard = memo(function BookCard({ book, expanded, menuOpen, handlers }: BookCardProps) {
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => setCoverFailed(false), [book.coverUrl]);
  const categories = getBookCategoryKeys(book.category).filter((key) => key !== 'Genel');
  const canRate = book.status !== 'Okuyacağım';
  const progress = getBookReadingProgress(book);
  const showProgress = book.status === 'Okuyorum';
  const progressText = progress.currentPage
    ? `${progress.currentPage}${progress.pageCount ? ` / ${progress.pageCount}` : ''} sayfa${progress.percent !== undefined ? ` · %${progress.percent}` : ''}`
    : progress.pageCount ? `${progress.pageCount} sayfa · henüz sayfa girilmedi` : 'Kaldığın sayfayı gir';
  const runMenu = (action: () => void) => {
    handlers.onToggleMenu(book.id);
    action();
  };
  return (
    <article className={`kt-card ${expanded ? 'is-expanded' : ''} ${menuOpen ? 'menu-open' : ''}`.trim()}>
      <div className="kt-card-main">
        <button type="button" className="kt-cover-btn" onClick={() => handlers.onToggleExpand(book.id)} aria-expanded={expanded} aria-label={`${book.title} ayrıntıları`}>
          {book.coverUrl && !coverFailed ? (
            <img src={book.coverUrl} alt="" className="kt-cover" loading="lazy" decoding="async" onError={() => setCoverFailed(true)} />
          ) : (
            <span className="kt-cover kt-cover-fallback" aria-hidden="true"><ToolIcon name="books" className="tool-icon" /></span>
          )}
        </button>
        <div className="kt-card-body">
          <div className="kt-card-head">
            <button type="button" className="kt-card-title" onClick={() => handlers.onToggleExpand(book.id)} aria-expanded={expanded}>
              {book.title}
            </button>
            <button
              type="button"
              className={menuOpen ? 'kt-icon-btn active' : 'kt-icon-btn'}
              aria-label={`${book.title} işlemleri`}
              aria-expanded={menuOpen}
              onClick={() => handlers.onToggleMenu(book.id)}
            >
              ⋯
            </button>
          </div>
          {book.author ? <div className="kt-card-author">{book.author}</div> : null}
          <div className="kt-card-meta">
            <button
              type="button"
              className={`kt-status-pill ${statusClassName(book.status)}`}
              title="Durumu değiştir (sıradaki duruma geç)"
              onClick={() => handlers.onCycleStatus(book.id)}
            >
              {book.status}
            </button>
            {canRate && book.personalRating ? <span className="kt-meta-chip kt-rating-chip" aria-label={`Puanım ${book.personalRating}`}>★ {book.personalRating}</span> : null}
            {book.isFavorite ? <span className="kt-meta-chip kt-fav-chip" aria-label="Favori">♥</span> : null}
            {canRate && book.wouldRevisit ? <span className="kt-meta-chip">Tekrar okurum</span> : null}
          </div>
          {showProgress ? (
            <div className="kt-progress">
              {progress.percent !== undefined ? (
                <div className="kt-progress-bar" role="progressbar" aria-label="Okuma ilerlemesi" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
                  <span style={{ width: `${progress.percent}%` }} />
                </div>
              ) : null}
              <div className="kt-progress-row">
                <span className="kt-progress-text">{progressText}</span>
                {!progress.reachedEnd ? (
                  <button type="button" className="kt-page-btn" onClick={() => handlers.onAddPages(book.id, BOOK_QUICK_PAGE_STEP)} aria-label={`${book.title}: ${BOOK_QUICK_PAGE_STEP} sayfa ekle`}>
                    +{BOOK_QUICK_PAGE_STEP} sayfa
                  </button>
                ) : null}
              </div>
              {progress.reachedEnd ? (
                <div className="kt-progress-done">
                  <span>Son sayfaya geldin.</span>
                  <button type="button" className="kt-page-btn" onClick={() => handlers.onSetStatus(book.id, 'Okudum')}>“Okudum” yap</button>
                </div>
              ) : null}
            </div>
          ) : null}
          {book.note && !expanded ? <p className="kt-card-note">{book.note}</p> : null}
        </div>
      </div>
      {menuOpen ? (
        <div className="kt-card-menu" role="group" aria-label={`"${book.title}" işlemleri`}>
          <div className="kt-menu-status" role="group" aria-label="Durum">
            {BOOK_STATUSES.map((status) => (
              <button
                key={status}
                type="button"
                className={book.status === status ? `kt-seg-btn active ${statusClassName(status)}` : 'kt-seg-btn'}
                aria-pressed={book.status === status}
                onClick={() => runMenu(() => handlers.onSetStatus(book.id, status))}
              >
                {status}
              </button>
            ))}
          </div>
          <button type="button" className="kt-menu-btn" onClick={() => runMenu(() => handlers.onEdit(book))}>Düzenle</button>
          <button type="button" className="kt-menu-btn" onClick={() => runMenu(() => handlers.onOpenDate(book.id, 'startedAt'))}>{book.startedAt ? 'Başlama tarihi…' : 'Başlama tarihi ekle'}</button>
          <button type="button" className="kt-menu-btn" onClick={() => runMenu(() => handlers.onOpenDate(book.id, 'finishedAt'))}>{book.finishedAt ? 'Bitiş tarihi…' : 'Bitiş tarihi ekle'}</button>
          <button type="button" className="kt-menu-btn" onClick={() => runMenu(() => handlers.onTogglePreference(book.id, 'isFavorite'))}>{book.isFavorite ? 'Favoriden çıkar' : 'Favori yap'}</button>
          {canRate ? <button type="button" className="kt-menu-btn" onClick={() => runMenu(() => handlers.onTogglePreference(book.id, 'wouldRevisit'))}>{book.wouldRevisit ? '“Tekrar okurum”u kaldır' : 'Tekrar okurum'}</button> : null}
          <button type="button" className="kt-menu-btn danger-text" onClick={() => runMenu(() => handlers.onDelete(book))}>Sil</button>
        </div>
      ) : null}
      {expanded ? (
        <div className="kt-card-detail">
          <dl className="kt-detail-grid">
            {book.startedAt ? <><dt>Başladı</dt><dd>{formatTimestamp(book.startedAt)}</dd></> : null}
            {book.finishedAt ? <><dt>Bitirdi</dt><dd>{formatTimestamp(book.finishedAt)}</dd></> : null}
            {book.publisher ? <><dt>Yayınevi</dt><dd>{book.publisher}</dd></> : null}
            {book.pageCount ? <><dt>Sayfa</dt><dd>{book.pageCount}</dd></> : null}
            {categories.length ? <><dt>Kategori</dt><dd>{book.category}</dd></> : null}
            <dt>Eklendi</dt><dd>{formatTimestamp(book.createdAt)}</dd>
          </dl>
          {showProgress || progress.currentPage ? (
            <div className="kt-page-field">
              <label className="kt-inline-field">
                <span>Kaldığım sayfa</span>
                <InlinePageInput value={progress.currentPage} max={progress.pageCount} onCommit={(value) => handlers.onCommitPage(book.id, value)} />
              </label>
              {progress.pagesPerDay ? (
                <span className="kt-progress-pace">
                  Günde ~{formatPace(progress.pagesPerDay)} sayfa
                  {progress.estimatedFinishAt ? ` · tahmini bitiş ${formatFinishDate(progress.estimatedFinishAt)}` : ''}
                </span>
              ) : null}
              {!progress.pageCount ? <span className="kt-progress-pace">Sayfa sayısını “Düzenle”den eklersen ilerleme yüzdesi ve tahmini bitiş görünür.</span> : null}
            </div>
          ) : null}
          {canRate ? (
            <label className="kt-inline-field">
              <span>Puanım</span>
              <InlineRatingInput value={book.personalRating} onCommit={(value) => handlers.onCommitRating(book.id, value)} />
            </label>
          ) : null}
          <InlineNoteEditor
            value={book.note || ''}
            placeholder="Not: kim önerdi, neden eklendi, nerede kaldım…"
            onCommit={(next) => handlers.onCommitNote(book.id, next)}
            onUnmountCommit={(next) => handlers.onUnmountNote(book.id, next)}
          />
        </div>
      ) : null}
    </article>
  );
});
