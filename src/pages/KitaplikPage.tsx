import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KITAPLIK_BOOKS_KEY, copyText, downloadTextFile, loadJson, normalizeBook, normalizeBookPageCount, normalizePersonalRating, saveJson,
  type BookItem,
} from '../app/shared';
import { appendArchiveItems, createArchiveItem, loadArchiveItems, saveArchiveItems } from '../archive';
import { isStoredArrayUnreadable, mutateStoredArray, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import { HorizontalScroller } from '../components/HorizontalScroller';
import { Modal } from '../components/Modal';
import { BookCard, statusClassName, type BookCardHandlers } from './kitaplik/BookCard';
import { BookFormModal, clearFormDraft, inputValueToTimestamp, loadKitaplikDraft, timestampToInputValue, type BookFormTarget, type BookFormValues } from './kitaplik/BookFormModal';
import { BulkImportModal } from './kitaplik/BulkImportModal';
import { DiscoverModal } from './kitaplik/DiscoverModal';
import {
  BOOK_CATEGORY_PRESETS, BOOK_STATUSES, KITAPLIK_GOAL_KEY, KITAPLIK_UI_PREFS_KEY, applyBookStatus, bookDatesDropped, bookIdentityKey,
  bookMatchesCategory, bookMatchesSearch, buildBooksJsonExport, clearBookDate, computeBookStats, formatBooksAsText, getBookCategoryKeys,
  getGoalForYear, getGoalPace, getNextStatus, mergeImportedBooks, parseBookGoalState, parseBooksJson, parseBulkBookText, parseUiPrefs,
  setBookDate, sortBooks, withGoalForYear, BOOK_MAX_PAGE, addBookPages, applyBookCurrentPage, getBookReadingProgress,
  normalizeBookCurrentPage, readBookCurrentPage, type BookSortMode, type BookStatus, type BookSuggestion, type CoverLanguage, type KitaplikUiPrefs,
} from './kitaplik/bookCore';

const PAGE_SIZE = 40;

const SORT_LABELS: Record<BookSortMode, string> = {
  newest: 'Yeni eklenen',
  oldest: 'İlk eklenen',
  title: 'Ada göre',
  author: 'Yazara göre',
  personalDesc: 'Puanım (yüksek)',
  finishedDesc: 'Son bitirilen',
  favoriteFirst: 'Favoriler önce',
  rereadFirst: '“Tekrar okurum” önce',
};

const loadBooksFromStorage = () => {
  const raw = loadJson<unknown>(KITAPLIK_BOOKS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.map((book, index) => normalizeBook(book as Partial<BookItem>, index)).filter((book): book is BookItem => book !== null);
};

const loadUiPrefs = (): KitaplikUiPrefs => {
  try {
    return parseUiPrefs(JSON.parse(localStorage.getItem(KITAPLIK_UI_PREFS_KEY) || 'null'));
  } catch {
    return {};
  }
};

export function KitaplikPage() {
  const initialPrefs = useMemo(loadUiPrefs, []);
  const [books, setBooks] = useState<BookItem[]>(loadBooksFromStorage);
  const booksRef = useRef(books);
  booksRef.current = books;
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | BookStatus>(initialPrefs.statusFilter || 'Tümü');
  const [categoryFilter, setCategoryFilter] = useState(initialPrefs.categoryFilter || 'Tümü');
  const [sortBy, setSortBy] = useState<BookSortMode>(initialPrefs.sortBy || 'newest');
  const [coverLanguage, setCoverLanguage] = useState<CoverLanguage>(initialPrefs.coverLanguage || 'all');
  const [discoverSubject, setDiscoverSubject] = useState(initialPrefs.discoverSubject || '');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const formSessionRef = useRef(1);
  const [formTarget, setFormTarget] = useState<BookFormTarget | null>(() => {
    const draft = loadKitaplikDraft();
    // Reopen only a form that really had input (older builds left showForm on for an empty panel).
    if (!draft.showForm || !((typeof draft.title === 'string' && draft.title.trim()) || typeof draft.editingId === 'string')) return null;
    const editingId = typeof draft.editingId === 'string' && booksRef.current.some((book) => book.id === draft.editingId) ? draft.editingId : null;
    return { session: 1, editingId, fromDraft: true };
  });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const [dateModal, setDateModal] = useState<{ bookId: string; field: 'startedAt' | 'finishedAt'; value: string; hadValue: boolean } | null>(null);
  const [goalState, setGoalState] = useState(() => parseBookGoalState(loadJson<unknown>(KITAPLIK_GOAL_KEY, null)));
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInput, setGoalInput] = useState('');
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; confirmLabel: string; onConfirm: () => void } | null>(null);
  const { showToast } = useToast();

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Written only after a real change (never just because the page opened), and never over a
  // stored list that could not be read.
  const [booksUnreadable] = useState(() => isStoredArrayUnreadable(KITAPLIK_BOOKS_KEY));
  const markBooksSaved = usePersistOnChange(KITAPLIK_BOOKS_KEY, books, booksUnreadable);

  useEffect(() => {
    try {
      localStorage.setItem(KITAPLIK_UI_PREFS_KEY, JSON.stringify({ statusFilter, categoryFilter, sortBy, coverLanguage, discoverSubject }));
    } catch {
      // Remembering filters is a convenience only.
    }
  }, [categoryFilter, coverLanguage, discoverSubject, sortBy, statusFilter]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, statusFilter, categoryFilter, sortBy]);

  // A write made outside this page instance (late undo, note flushed by a replaced instance): reload.
  useStorageRestoreListener([KITAPLIK_BOOKS_KEY], () => {
    const next = loadBooksFromStorage();
    markBooksSaved(next);
    setBooks(next);
  });

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointer = (event: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  /** Applies a list update; when the page is gone (undo from a late toast) it goes straight to storage. */
  const applyBooksUpdate = useCallback((updater: (list: BookItem[]) => BookItem[]) => {
    if (mountedRef.current) {
      setBooks((prev) => updater(prev));
      return;
    }
    if (isStoredArrayUnreadable(KITAPLIK_BOOKS_KEY)) return;
    saveJson(KITAPLIK_BOOKS_KEY, updater(loadBooksFromStorage()));
    notifyStorageRestored(KITAPLIK_BOOKS_KEY);
  }, []);

  const restoreBookSnapshot = useCallback((snapshot: BookItem) => {
    applyBooksUpdate((list) => (list.some((book) => book.id === snapshot.id) ? list.map((book) => (book.id === snapshot.id ? snapshot : book)) : list));
  }, [applyBooksUpdate]);

  /** Changes one book; if the change removed a date, offers "Geri al". */
  const changeBook = (id: string, transform: (book: BookItem) => BookItem, message?: (before: BookItem, after: BookItem) => string | null) => {
    const current = booksRef.current.find((book) => book.id === id);
    if (!current) return;
    const next = normalizeBook(transform(current)) || current;
    setBooks((prev) => prev.map((book) => (book.id === id ? next : book)));
    const text = message ? message(current, next) : bookDatesDropped(current, next) ? `“${next.title}”: durum “${next.status}”, tarihler temizlendi.` : null;
    if (text) showToast({ message: text, action: { label: 'Geri al', onAction: () => restoreBookSnapshot(current) } });
  };

  const removeArchiveEntries = (archiveIds: string[]) => {
    if (archiveIds.length === 0) return;
    const ids = new Set(archiveIds);
    try {
      const current = loadArchiveItems();
      if (Array.isArray(current)) saveArchiveItems(current.filter((entry) => !ids.has(entry.id)));
    } catch {
      // Arşiv kaydı kalırsa sorun değil; kitap listeye yine geri yüklenir.
    }
  };

  /** Deletes books (moving them to the archive) and offers "Geri al" that restores them in place. */
  const deleteBooksWithUndo = (targetIds: Set<string>, message: string) => {
    const removed = booksRef.current
      .map((book, index) => ({ book, index }))
      .filter(({ book }) => targetIds.has(book.id));
    if (removed.length === 0) return;
    const archiveEntries = removed.map(({ book }) => createArchiveItem({
      source: 'book',
      reason: 'deleted',
      title: book.title,
      description: book.author,
      originalId: book.id,
      payload: book,
    }));
    appendArchiveItems(...archiveEntries);
    setBooks((prev) => prev.filter((book) => !targetIds.has(book.id)));
    setExpandedId((current) => (current && targetIds.has(current) ? null : current));
    setMenuOpenId(null);
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () => {
          const restoreInto = <T extends { id?: string }>(list: T[]) => {
            const existingIds = new Set(list.map((book) => book.id));
            const next = [...list];
            removed.forEach(({ book, index }) => {
              if (existingIds.has(book.id)) return;
              next.splice(Math.min(index, next.length), 0, book as unknown as T);
            });
            return next;
          };
          if (!mountedRef.current) {
            // The toast outlived the page: restore straight into storage and keep the archive
            // copy, so the book can never end up missing from both places.
            if (mutateStoredArray<Partial<BookItem>>(KITAPLIK_BOOKS_KEY, (stored) => restoreInto(stored))) {
              notifyStorageRestored(KITAPLIK_BOOKS_KEY);
            } else {
              showToast({ message: 'Kitap listesi okunamadı; silinenler Arşiv’de duruyor.', tone: 'error' });
            }
            return;
          }
          setBooks((prev) => restoreInto(prev));
          removeArchiveEntries(archiveEntries.map((entry) => entry.id));
        },
      },
    });
  };

  // Direct storage write for a note committed while the page itself is unmounting. If this page
  // instance is gone afterwards (e.g. replaced on a sync remount), the live instance — which read
  // storage before this write — is told to reload, so its next save keeps the note.
  const persistNoteToStorage = (id: string, note: string) => {
    let wrote = false;
    mutateStoredArray<Partial<BookItem>>(KITAPLIK_BOOKS_KEY, (stored) => stored.map((entry, index) => {
      if (normalizeBook(entry, index)?.id !== id) return entry;
      wrote = true;
      return normalizeBook({ ...entry, note }, index) || entry;
    }));
    if (!wrote) return;
    window.setTimeout(() => {
      if (!mountedRef.current) notifyStorageRestored(KITAPLIK_BOOKS_KEY);
    }, 0);
  };

  /* ---------------- Derived data ---------------- */

  const stats = useMemo(() => computeBookStats(books), [books]);
  const currentGoal = getGoalForYear(goalState, stats.currentYear);
  const goalPace = currentGoal ? getGoalPace(currentGoal, stats.readThisYear) : null;
  const libraryKeys = useMemo(() => new Set(books.map((book) => bookIdentityKey(book.title, book.author))), [books]);

  const liveCounts = useMemo(() => {
    const statusCounts: Record<string, number> = { 'Tümü': 0, 'Okuyacağım': 0, Okuyorum: 0, Okudum: 0 };
    const categoryCounts = new Map<string, number>();
    let categoryTotal = 0;
    books.forEach((book) => {
      if (!bookMatchesSearch(book, search)) return;
      if (categoryFilter === 'Tümü' || bookMatchesCategory(book, categoryFilter)) {
        statusCounts['Tümü'] += 1;
        statusCounts[book.status] = (statusCounts[book.status] || 0) + 1;
      }
      if (statusFilter === 'Tümü' || book.status === statusFilter) {
        categoryTotal += 1;
        getBookCategoryKeys(book.category).forEach((key) => categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1));
      }
    });
    return { statusCounts, categoryCounts, categoryTotal };
  }, [books, categoryFilter, search, statusFilter]);

  /** Presets first (only those with books), then custom categories; the active one always stays visible. */
  const categoryChips = useMemo(() => {
    const allKeys = new Set<string>();
    books.forEach((book) => getBookCategoryKeys(book.category).forEach((key) => allKeys.add(key)));
    const presets = BOOK_CATEGORY_PRESETS.filter((preset) => allKeys.has(preset));
    const custom = Array.from(allKeys).filter((key) => !(BOOK_CATEGORY_PRESETS as readonly string[]).includes(key)).sort((a, b) => a.localeCompare(b, 'tr'));
    const list: string[] = [...presets, ...custom];
    if (categoryFilter !== 'Tümü' && !list.some((key) => key.toLocaleLowerCase('tr-TR') === categoryFilter.toLocaleLowerCase('tr-TR'))) list.unshift(categoryFilter);
    return list;
  }, [books, categoryFilter]);

  const filtered = useMemo(() => sortBooks(
    books.filter((book) => (statusFilter === 'Tümü' || book.status === statusFilter)
      && (categoryFilter === 'Tümü' || bookMatchesCategory(book, categoryFilter))
      && bookMatchesSearch(book, search)),
    sortBy,
  ), [books, categoryFilter, search, sortBy, statusFilter]);
  const visibleBooks = filtered.slice(0, visibleCount);
  const filtersActive = statusFilter !== 'Tümü' || categoryFilter !== 'Tümü' || search.trim() !== '';

  const resetFilters = () => {
    setStatusFilter('Tümü');
    setCategoryFilter('Tümü');
    setSearch('');
  };

  /* ---------------- Card handlers ---------------- */

  const openForm = (target: Omit<BookFormTarget, 'session'>) => {
    formSessionRef.current += 1;
    setFormTarget({ ...target, session: formSessionRef.current });
  };

  const commitRating = (id: string, value: string) => {
    const book = booksRef.current.find((item) => item.id === id);
    if (!book) return;
    if (value.trim() && normalizePersonalRating(value) === undefined) {
      showToast({ message: 'Puan 0 ile 10 arasında olmalı (ör. 8.1).', tone: 'error' });
      return;
    }
    changeBook(id, (item) => ({ ...item, personalRating: normalizePersonalRating(value) }), (before, after) => (
      before.personalRating && !after.personalRating ? 'Puan kaldırıldı.' : null
    ));
  };

  /** Saves a new current page; offers (never forces) "Okudum" when the last page is reached. */
  const updateCurrentPage = (id: string, transform: (book: BookItem) => BookItem) => {
    const current = booksRef.current.find((book) => book.id === id);
    if (!current) return;
    const next = normalizeBook(transform(current)) || current;
    if (readBookCurrentPage(next) === readBookCurrentPage(current) && next.status === current.status) return;
    setBooks((prev) => prev.map((book) => (book.id === id ? next : book)));
    const before = getBookReadingProgress(current);
    const after = getBookReadingProgress(next);
    if (after.reachedEnd && !before.reachedEnd && next.status !== 'Okudum') {
      showToast({
        message: `“${next.title}”: son sayfaya geldin. “Okudum” olarak işaretlensin mi?`,
        tone: 'success',
        action: {
          label: 'Okudum yap',
          onAction: () => {
            const snapshot = mountedRef.current ? booksRef.current.find((book) => book.id === id) : undefined;
            applyBooksUpdate((list) => list.map((book) => (book.id === id ? normalizeBook(applyBookStatus(book, 'Okudum')) || book : book)));
            if (snapshot) {
              showToast({ message: `“${snapshot.title}” okundu olarak işaretlendi.`, tone: 'success', action: { label: 'Geri al', onAction: () => restoreBookSnapshot(snapshot) } });
            }
          },
        },
      });
    } else if (next.status !== current.status) {
      showToast({ message: `“${next.title}”: durum “${next.status}” yapıldı.`, action: { label: 'Geri al', onAction: () => restoreBookSnapshot(current) } });
    }
  };

  const commitPage = (id: string, value: string) => {
    const book = booksRef.current.find((item) => item.id === id);
    if (!book) return;
    const text = value.trim();
    if (!text) {
      if (readBookCurrentPage(book) !== undefined || (book as { currentPage?: unknown }).currentPage !== undefined) {
        updateCurrentPage(id, (item) => applyBookCurrentPage(item, undefined));
      }
      return;
    }
    const page = normalizeBookCurrentPage(text);
    if (!page) {
      showToast({ message: `Sayfa 1 ile ${BOOK_MAX_PAGE} arasında bir tam sayı olmalı.`, tone: 'error' });
      return;
    }
    if (book.pageCount && page > book.pageCount) {
      showToast({ message: `Bu kitap ${book.pageCount} sayfa; en fazla ${book.pageCount} girilebilir.`, tone: 'error' });
      return;
    }
    updateCurrentPage(id, (item) => applyBookCurrentPage(item, page));
  };

  const cardHandlersImpl: BookCardHandlers = {
    onAddPages: (id, delta) => updateCurrentPage(id, (book) => addBookPages(book, delta)),
    onCommitPage: commitPage,
    onToggleExpand: (id) => setExpandedId((current) => (current === id ? null : id)),
    onToggleMenu: (id) => setMenuOpenId((current) => (current === id ? null : id)),
    onCycleStatus: (id) => changeBook(id, (book) => applyBookStatus(book, getNextStatus(book.status))),
    onSetStatus: (id, status) => changeBook(id, (book) => applyBookStatus(book, status)),
    onEdit: (book) => openForm({ editingId: book.id }),
    onOpenDate: (id, field) => {
      const book = booksRef.current.find((item) => item.id === id);
      if (!book) return;
      setDateModal({ bookId: id, field, value: timestampToInputValue(book[field] || Date.now()), hadValue: Boolean(book[field]) });
    },
    onTogglePreference: (id, field) => changeBook(id, (book) => (field === 'isFavorite' ? { ...book, isFavorite: !book.isFavorite } : { ...book, wouldRevisit: !book.wouldRevisit })),
    onCommitRating: commitRating,
    onCommitNote: (id, note) => changeBook(id, (book) => ({ ...book, note }), () => null),
    onUnmountNote: persistNoteToStorage,
    onDelete: (book) => deleteBooksWithUndo(new Set([book.id]), `“${book.title}” silindi.`),
  };
  const cardHandlersRef = useRef(cardHandlersImpl);
  cardHandlersRef.current = cardHandlersImpl;
  const cardHandlers = useMemo<BookCardHandlers>(() => ({
    onToggleExpand: (id) => cardHandlersRef.current.onToggleExpand(id),
    onToggleMenu: (id) => cardHandlersRef.current.onToggleMenu(id),
    onCycleStatus: (id) => cardHandlersRef.current.onCycleStatus(id),
    onSetStatus: (id, status) => cardHandlersRef.current.onSetStatus(id, status),
    onEdit: (book) => cardHandlersRef.current.onEdit(book),
    onOpenDate: (id, field) => cardHandlersRef.current.onOpenDate(id, field),
    onTogglePreference: (id, field) => cardHandlersRef.current.onTogglePreference(id, field),
    onCommitRating: (id, value) => cardHandlersRef.current.onCommitRating(id, value),
    onAddPages: (id, delta) => cardHandlersRef.current.onAddPages(id, delta),
    onCommitPage: (id, value) => cardHandlersRef.current.onCommitPage(id, value),
    onCommitNote: (id, note) => cardHandlersRef.current.onCommitNote(id, note),
    onUnmountNote: (id, note) => cardHandlersRef.current.onUnmountNote(id, note),
    onDelete: (book) => cardHandlersRef.current.onDelete(book),
  }), []);

  /* ---------------- Dates ---------------- */

  const closeDateModal = () => setDateModal(null);

  const applyDateModal = () => {
    if (!dateModal) return;
    const picked = inputValueToTimestamp(dateModal.value);
    closeDateModal();
    if (!picked) return;
    changeBook(dateModal.bookId, (book) => setBookDate(book, dateModal.field, picked), (before, after) => (
      before.status !== after.status ? `Durum “${after.status}” yapıldı.` : null
    ));
  };

  const clearDateFromModal = () => {
    if (!dateModal) return;
    closeDateModal();
    changeBook(dateModal.bookId, (book) => clearBookDate(book, dateModal.field), (before, after) => (
      `${dateModal.field === 'startedAt' ? 'Başlama' : 'Bitiş'} tarihi silindi${before.status !== after.status ? `; durum “${after.status}”` : ''}.`
    ));
  };

  /* ---------------- Add / edit ---------------- */

  const editingBook = formTarget?.editingId ? books.find((book) => book.id === formTarget.editingId) || null : null;

  const closeForm = () => {
    setFormTarget(null);
    clearFormDraft();
  };

  const submitForm = (values: BookFormValues, baseValues: BookFormValues | null): string | null => {
    const previous = editingBook;
    const isEdit = Boolean(previous);
    const hideRatingForNew = !isEdit && values.status === 'Okuyacağım';
    if (!hideRatingForNew && values.rating.trim() && normalizePersonalRating(values.rating) === undefined) return 'Puan 0 ile 10 arasında olmalı (ör. 8.1).';
    const fromForm: Partial<BookItem> = {
      title: values.title,
      author: values.author,
      category: values.category.trim() || 'Genel',
      publisher: values.publisher,
      coverUrl: values.coverUrl,
      note: values.note,
      pageCount: normalizeBookPageCount(values.pageCount),
      status: values.status,
      personalRating: hideRatingForNew ? undefined : normalizePersonalRating(values.rating),
      isFavorite: values.isFavorite,
      wouldRevisit: hideRatingForNew ? false : values.wouldRevisit,
      startedAt: inputValueToTimestamp(values.startedAt),
      finishedAt: inputValueToTimestamp(values.finishedAt),
    };
    if (previous && baseValues) {
      // 3-way merge (like Sinema): a field the user did not change in the form keeps the latest
      // saved value, so a form restored after a remount never writes stale values over newer data.
      const FIELD_MAP: Array<[keyof BookFormValues, keyof BookItem]> = [
        ['title', 'title'], ['author', 'author'], ['category', 'category'], ['publisher', 'publisher'],
        ['coverUrl', 'coverUrl'], ['note', 'note'], ['pageCount', 'pageCount'], ['status', 'status'],
        ['rating', 'personalRating'], ['isFavorite', 'isFavorite'], ['wouldRevisit', 'wouldRevisit'],
        ['startedAt', 'startedAt'], ['finishedAt', 'finishedAt'],
      ];
      const target = fromForm as Record<string, unknown>;
      FIELD_MAP.forEach(([formField, bookField]) => {
        if (values[formField] === baseValues[formField]) target[bookField] = previous[bookField];
      });
    }
    const normalized = normalizeBook({
      ...(previous || {}),
      ...fromForm,
      id: previous?.id || `${Date.now()}`,
      createdAt: previous?.createdAt || Date.now(),
    });
    if (!normalized) return 'Lütfen kitap adını girin.';
    const key = bookIdentityKey(normalized.title, normalized.author);
    if (booksRef.current.some((book) => book.id !== normalized.id && bookIdentityKey(book.title, book.author) === key)) {
      return 'Aynı ad ve yazarla başka bir kayıt zaten var.';
    }
    setBooks((prev) => (previous && prev.some((book) => book.id === previous.id)
      ? prev.map((book) => (book.id === previous.id ? normalized : book))
      : [normalized, ...prev]));
    closeForm();
    if (previous) {
      showToast({
        message: bookDatesDropped(previous, normalized) ? 'Kayıt güncellendi; başlama/bitiş tarihi temizlendi.' : 'Kayıt güncellendi.',
        tone: 'success',
        action: { label: 'Geri al', onAction: () => restoreBookSnapshot(previous) },
      });
    } else {
      showToast({
        message: `“${normalized.title}” eklendi.`,
        tone: 'success',
        action: { label: 'Geri al', onAction: () => applyBooksUpdate((list) => list.filter((book) => book.id !== normalized.id)) },
      });
    }
    return null;
  };

  const suggestionToBook = (item: BookSuggestion, subject: string): Partial<BookItem> => ({
    title: item.title,
    author: item.author,
    publisher: item.publisher,
    category: item.category || subject || 'Genel',
    coverUrl: item.coverUrl,
    pageCount: item.pageCount,
    status: 'Okuyacağım',
  });

  const addFromDiscover = (item: BookSuggestion, subject: string) => {
    const now = Date.now();
    const book = normalizeBook({ ...suggestionToBook(item, subject), id: `${now}`, createdAt: now });
    if (!book) return;
    if (booksRef.current.some((entry) => bookIdentityKey(entry.title, entry.author) === bookIdentityKey(book.title, book.author))) {
      showToast({ message: 'Bu kitap zaten listede.', tone: 'info' });
      return;
    }
    setBooks((prev) => [book, ...prev]);
    showToast({
      message: `“${book.title}” Okuyacağım listesine eklendi.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => applyBooksUpdate((list) => list.filter((entry) => entry.id !== book.id)) },
    });
  };

  /* ---------------- Import / export / bulk delete ---------------- */

  const importBooks = (text: string, defaultStatus: BookStatus): string | null => {
    const json = parseBooksJson(text);
    let result;
    if (json) {
      if (!json.length) return 'JSON içinde kitap bulunamadı.';
      result = mergeImportedBooks(booksRef.current, json, { keepIds: true });
    } else {
      if (/^\s*[[{]/.test(text)) return 'JSON okunamadı. Dosyanın tamamını yapıştırın ya da dosyadan yükleyin.';
      const { items } = parseBulkBookText(text);
      if (!items.length) return 'İçe aktarılacak satır bulunamadı.';
      result = mergeImportedBooks(booksRef.current, items, { keepIds: false, defaultStatus });
    }
    if (!result.added && !result.merged) return `Yeni bir şey yok: ${result.skipped} kitap zaten listede.`;
    const snapshot = booksRef.current;
    const snapshotById = new Map(snapshot.map((book) => [book.id, book]));
    const addedIds = new Set(result.next.filter((book) => !snapshotById.has(book.id)).map((book) => book.id));
    const mergedIds = new Set(result.next.filter((book) => snapshotById.has(book.id) && snapshotById.get(book.id) !== book).map((book) => book.id));
    setBooks(result.next);
    showToast({
      message: `${result.added} kitap eklendi${result.merged ? `, ${result.merged} kayıt tamamlandı` : ''}${result.skipped ? `, ${result.skipped} atlandı` : ''}.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => applyBooksUpdate((list) => list
          .filter((book) => !addedIds.has(book.id))
          .map((book) => (mergedIds.has(book.id) ? snapshotById.get(book.id) || book : book))),
      },
    });
    return null;
  };

  const exportText = async () => {
    setMoreOpen(false);
    const payload = formatBooksAsText(filtered);
    let copied = true;
    try {
      await copyText(payload);
    } catch {
      copied = false;
    }
    downloadTextFile(`kitaplik-${new Date().toISOString().slice(0, 10)}.txt`, payload);
    showToast(copied
      ? { message: `${filtered.length} kitap panoya kopyalandı ve .txt indirildi.`, tone: 'success' }
      : { message: `${filtered.length} kitap .txt olarak indirildi.`, tone: 'info' });
  };

  const exportJson = () => {
    setMoreOpen(false);
    downloadTextFile(`kitaplik-yedek-${new Date().toISOString().slice(0, 10)}.json`, buildBooksJsonExport(books));
    showToast({ message: `${books.length} kitabın tüm alanlarıyla JSON yedeği indirildi.`, tone: 'success' });
  };

  const handleBulkDeleteFiltered = () => {
    setMoreOpen(false);
    if (filtered.length === 0) return;
    const targetIds = new Set(filtered.map((book) => book.id));
    const count = targetIds.size;
    setConfirmState({
      title: 'Filtredekileri sil',
      message: `Filtrede görünen ${count} kitap silinecek ve arşive taşınacak. Emin misiniz?`,
      confirmLabel: `${count} kitabı sil`,
      onConfirm: () => deleteBooksWithUndo(targetIds, `${count} kitap silindi.`),
    });
  };

  const handleDeleteAll = () => {
    setMoreOpen(false);
    if (books.length === 0) return;
    const targetIds = new Set(books.map((book) => book.id));
    const count = targetIds.size;
    setConfirmState({
      title: 'Tümünü sil',
      message: `Kitaplıktaki ${count} kaydın tamamı silinecek ve arşive taşınacak. Emin misiniz?`,
      confirmLabel: 'Tümünü sil',
      onConfirm: () => {
        deleteBooksWithUndo(targetIds, `${count} kitap silindi.`);
        resetFilters();
      },
    });
  };

  /* ---------------- Goal ---------------- */

  const openGoalModal = () => {
    setGoalInput(currentGoal ? String(currentGoal) : '');
    setGoalModalOpen(true);
  };

  const saveGoal = (value: number | undefined) => {
    // Re-read storage so a goal for another year set on the phone is never overwritten.
    const fresh = parseBookGoalState(loadJson<unknown>(KITAPLIK_GOAL_KEY, null));
    const next = withGoalForYear(fresh, stats.currentYear, value);
    saveJson(KITAPLIK_GOAL_KEY, next);
    setGoalState(next);
    setGoalModalOpen(false);
    showToast({ message: value ? `${stats.currentYear} hedefi: ${value} kitap.` : `${stats.currentYear} hedefi kaldırıldı.`, tone: 'success' });
  };

  const submitGoal = () => {
    const numeric = Number(goalInput.trim());
    if (!Number.isFinite(numeric) || numeric < 1 || numeric > 10000) {
      showToast({ message: 'Hedef 1 ile 10000 arasında bir sayı olmalı.', tone: 'error' });
      return;
    }
    saveGoal(Math.round(numeric));
  };

  const defaultDiscoverSubject = discoverSubject
    || stats.topCategories.find((name) => (BOOK_CATEGORY_PRESETS as readonly string[]).includes(name))
    || BOOK_CATEGORY_PRESETS[0];

  return (
    <section className="kt-page">
      {booksUnreadable ? (
        <div className="card kt-panel" role="alert">
          <strong>Kayıtlı kitap listesi okunamadı.</strong>
          <p className="kt-help">Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor. Senkronizasyonu bekle ya da Yedekler sayfasından geri yükle.</p>
        </div>
      ) : null}
      <div className="kt-stats" aria-label="Kitaplık istatistikleri">
        <div className="kt-stat">
          <span className="kt-stat-label">Toplam kitap</span>
          <strong className="kt-stat-value">{books.length}</strong>
          <small>{stats.byStatus['Okuyacağım']} okunacak • {stats.byStatus.Okuyorum} okunuyor • {stats.byStatus.Okudum} okundu</small>
        </div>
        <div className="kt-stat kt-stat-goal">
          <span className="kt-stat-label">{stats.currentYear} okuma hedefi</span>
          {currentGoal && goalPace ? (
            <>
              <strong className="kt-stat-value">{stats.readThisYear}<span className="kt-stat-of"> / {currentGoal}</span></strong>
              <div className="kt-progress" role="progressbar" aria-valuemin={0} aria-valuemax={currentGoal} aria-valuenow={stats.readThisYear} aria-label="Yıllık hedef ilerlemesi">
                <span style={{ width: `${goalPace.percent}%` }} />
              </div>
              <small>
                {goalPace.remaining ? `${goalPace.remaining} kitap kaldı` : 'Hedef tamamlandı 🎉'}
                {goalPace.remaining ? (goalPace.diff >= 0 ? ` • plana göre ${goalPace.diff ? `${goalPace.diff} önde` : 'tam zamanında'}` : ` • plana göre ${-goalPace.diff} geride`) : ''}
              </small>
            </>
          ) : (
            <>
              <strong className="kt-stat-value">{stats.readThisYear}</strong>
              <small>Bu yıl bitirilen • bu ay {stats.readThisMonth}</small>
            </>
          )}
          <button type="button" className="kt-link-btn" onClick={openGoalModal}>{currentGoal ? 'Hedefi düzenle' : 'Yıllık hedef belirle'}</button>
        </div>
        <div className="kt-stat">
          <span className="kt-stat-label">Ortalama puanım</span>
          <strong className="kt-stat-value">{stats.averageRating ?? '–'}</strong>
          <small>{stats.ratingCount} puanlı kitap</small>
        </div>
        <div className="kt-stat">
          <span className="kt-stat-label">En çok okunan türler</span>
          <strong className="kt-stat-value kt-stat-text">{stats.topCategories.length ? stats.topCategories.join(', ') : '–'}</strong>
          <small>Tüm kitaplara göre</small>
        </div>
      </div>

      <div className="card kt-panel">
        <div className="kt-toolbar">
          <button type="button" className="primary-btn kt-btn" onClick={() => openForm({ editingId: null })}>+ Kitap ekle</button>
          <button type="button" className="secondary-btn kt-btn" onClick={() => setDiscoverOpen(true)}>Keşfet</button>
          <div className="kt-more" ref={moreRef}>
            <button type="button" className={moreOpen ? 'secondary-btn kt-btn active' : 'secondary-btn kt-btn'} aria-haspopup="true" aria-expanded={moreOpen} onClick={() => setMoreOpen((current) => !current)}>⋯ Diğer</button>
            {moreOpen ? (
              <div className="kt-more-menu" role="menu">
                <button type="button" role="menuitem" className="kt-menu-btn" onClick={() => { setMoreOpen(false); setBulkOpen(true); }}>Toplu içe aktar (metin / JSON)…</button>
                <button type="button" role="menuitem" className="kt-menu-btn" onClick={() => void exportText()} disabled={filtered.length === 0}>Filtredekileri dışa aktar (.txt)</button>
                <button type="button" role="menuitem" className="kt-menu-btn" onClick={exportJson} disabled={books.length === 0}>JSON yedeği indir (tüm alanlar)</button>
                <button type="button" role="menuitem" className="kt-menu-btn danger-text" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0 || !filtersActive}>Filtredekileri sil…</button>
                <button type="button" role="menuitem" className="kt-menu-btn danger-text" onClick={handleDeleteAll} disabled={books.length === 0}>Tümünü sil…</button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="kt-filters">
          <input className="text-input kt-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ara: ad, yazar, kategori, not…" aria-label="Kitaplıkta ara" />
          <div className="kt-filter-row">
            <div className="kt-segmented" role="group" aria-label="Durum filtresi">
              {(['Tümü', ...BOOK_STATUSES] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={statusFilter === filter ? `kt-seg-btn active ${filter === 'Tümü' ? '' : statusClassName(filter)}`.trim() : 'kt-seg-btn'}
                  aria-pressed={statusFilter === filter}
                  onClick={() => setStatusFilter(filter)}
                >
                  {filter} <span className="kt-count">{liveCounts.statusCounts[filter] || 0}</span>
                </button>
              ))}
            </div>
            <label className="kt-sort">
              <span>Sırala</span>
              <select className="text-input" value={sortBy} onChange={(event) => setSortBy(event.target.value as BookSortMode)}>
                {(Object.keys(SORT_LABELS) as BookSortMode[]).map((mode) => <option key={mode} value={mode}>{SORT_LABELS[mode]}</option>)}
              </select>
            </label>
          </div>
          {categoryChips.length ? (
            <HorizontalScroller className="kt-chip-scroll" role="group" aria-label="Kategori filtresi">
              <button type="button" className={categoryFilter === 'Tümü' ? 'kt-chip active' : 'kt-chip'} aria-pressed={categoryFilter === 'Tümü'} onClick={() => setCategoryFilter('Tümü')}>
                Tüm türler <span className="kt-count">{liveCounts.categoryTotal}</span>
              </button>
              {categoryChips.map((chip) => {
                const active = categoryFilter.toLocaleLowerCase('tr-TR') === chip.toLocaleLowerCase('tr-TR');
                return (
                  <button key={chip} type="button" className={active ? 'kt-chip active' : 'kt-chip'} aria-pressed={active} onClick={() => setCategoryFilter(active ? 'Tümü' : chip)}>
                    {chip} <span className="kt-count">{liveCounts.categoryCounts.get(chip) || 0}</span>
                  </button>
                );
              })}
            </HorizontalScroller>
          ) : null}
          <div className="kt-result-row">
            <span className="kt-help" role="status">{filtered.length} kitap</span>
            {filtersActive ? <button type="button" className="kt-link-btn" onClick={resetFilters}>Filtreleri sıfırla</button> : null}
          </div>
        </div>

        {books.length === 0 ? (
          <div className="kt-empty">
            <strong>Kitaplığın boş.</strong>
            <span>Bir kitap ekle ya da Keşfet’ten öneri seç. Elindeki listeyi “⋯ Diğer → Toplu içe aktar” ile tek seferde aktarabilirsin.</span>
            <div className="kt-toolbar">
              <button type="button" className="primary-btn kt-btn" onClick={() => openForm({ editingId: null })}>+ Kitap ekle</button>
              <button type="button" className="secondary-btn kt-btn" onClick={() => setBulkOpen(true)}>Toplu içe aktar</button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="kt-empty">
            <strong>Bu filtrelere uyan kitap yok.</strong>
            <button type="button" className="kt-link-btn" onClick={resetFilters}>Filtreleri sıfırla</button>
          </div>
        ) : (
          <div className="kt-grid">
            {visibleBooks.map((book) => (
              <BookCard key={book.id} book={book} expanded={expandedId === book.id} menuOpen={menuOpenId === book.id} handlers={cardHandlers} />
            ))}
          </div>
        )}
        {filtered.length > visibleBooks.length ? (
          <button type="button" className="secondary-btn kt-load-more" onClick={() => setVisibleCount((current) => current + PAGE_SIZE)}>
            Daha fazla göster ({filtered.length - visibleBooks.length} kitap kaldı)
          </button>
        ) : null}
      </div>

      {formTarget ? (
        <BookFormModal
          key={formTarget.session}
          target={formTarget}
          editingBook={editingBook}
          coverLanguage={coverLanguage}
          onCoverLanguageChange={setCoverLanguage}
          onCancel={closeForm}
          onSubmit={submitForm}
        />
      ) : null}

      {bulkOpen ? <BulkImportModal onClose={() => setBulkOpen(false)} onImport={importBooks} /> : null}

      {discoverOpen ? (
        <DiscoverModal
          initialSubject={defaultDiscoverSubject}
          coverLanguage={coverLanguage}
          libraryKeys={libraryKeys}
          onCoverLanguageChange={setCoverLanguage}
          onSubjectChange={setDiscoverSubject}
          onAdd={addFromDiscover}
          onEditAndAdd={(item, subject) => {
            setDiscoverOpen(false);
            openForm({ editingId: null, prefill: suggestionToBook(item, subject) });
          }}
          onClose={() => setDiscoverOpen(false)}
        />
      ) : null}

      <Modal
        open={dateModal !== null}
        title={dateModal?.field === 'startedAt' ? 'Başlama tarihi' : 'Bitiş tarihi'}
        onClose={closeDateModal}
        actions={(
          <>
            {dateModal?.hadValue ? <button type="button" className="secondary-btn danger-text kt-push-left" onClick={clearDateFromModal}>Tarihi sil</button> : null}
            <button type="button" className="secondary-btn" onClick={closeDateModal}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={applyDateModal}>Kaydet</button>
          </>
        )}
      >
        <div className="kt-form">
          <input
            className="text-input"
            type="datetime-local"
            value={dateModal?.value || ''}
            onChange={(event) => setDateModal((current) => (current ? { ...current, value: event.target.value } : current))}
            aria-label={dateModal?.field === 'startedAt' ? 'Başlama tarihi' : 'Bitiş tarihi'}
          />
          <p className="kt-help">
            {dateModal?.field === 'startedAt' ? 'Okuyacağım listesindeki bir kitaba başlama tarihi eklemek onu “Okuyorum” yapar.' : 'Bitiş tarihi eklemek kitabı “Okudum” yapar ve yıllık hedefe sayılır.'}
          </p>
        </div>
      </Modal>

      <Modal
        open={goalModalOpen}
        title={`${stats.currentYear} okuma hedefi`}
        onClose={() => setGoalModalOpen(false)}
        actions={(
          <>
            {currentGoal ? <button type="button" className="secondary-btn danger-text kt-push-left" onClick={() => saveGoal(undefined)}>Hedefi kaldır</button> : null}
            <button type="button" className="secondary-btn" onClick={() => setGoalModalOpen(false)}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={submitGoal}>Kaydet</button>
          </>
        )}
      >
        <form className="kt-form" onSubmit={(event) => { event.preventDefault(); submitGoal(); }}>
          <label className="kt-field">
            <span>Bu yıl kaç kitap okumak istiyorsun?</span>
            <input className="text-input" inputMode="numeric" value={goalInput} onChange={(event) => setGoalInput(event.target.value.replace(/[^\d]/g, ''))} placeholder="ör. 24" aria-label="Yıllık kitap hedefi" />
          </label>
          <p className="kt-help">İlerleme, bitiş tarihi {stats.currentYear} olan “Okudum” kitaplardan hesaplanır (şu an {stats.readThisYear}). Hedef telefonla da eşitlenir.</p>
        </form>
      </Modal>

      <Modal
        open={confirmState !== null}
        title={confirmState?.title || ''}
        onClose={() => setConfirmState(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn" onClick={() => setConfirmState(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn"
              onClick={() => {
                const action = confirmState?.onConfirm;
                setConfirmState(null);
                action?.();
              }}
            >
              {confirmState?.confirmLabel || 'Sil'}
            </button>
          </>
        )}
      >
        <p className="kt-help">{confirmState?.message}</p>
      </Modal>
    </section>
  );
}
