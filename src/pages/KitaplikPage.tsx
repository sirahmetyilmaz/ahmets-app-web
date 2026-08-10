import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { auth, firebaseEnabled } from '../firebase';
import type { SyncStorageKey } from '../syncKeys';
import {
  tools, ToolIcon, WORKER_BASE_URL, OPENROUTER_MODEL, DEEPL_TRANSLATE_URL, AI_CHAT_API_URL, WEATHER_API_URL, GOOGLE_CALENDAR_API_URL,
  TURKISH_HOLIDAYS_CALENDAR_ID, OMDB_API_URL, CARD_RATES_API_URL, CHATS_STORAGE_KEY, CURRENT_CHAT_ID_KEY, LEARNED_WORDS_KEY, RECENT_SEARCHES_KEY, NOTES_ARRAY_KEY,
  NOTES_TRASH_KEY, NOTES_DRAFT_KEY, HOME_DRAFT_KEY, CALENDAR_DRAFT_KEY, SINEMA_DRAFT_KEY, KITAPLIK_DRAFT_KEY, CREDIT_CARD_MIN_DRAFT_KEY, CREDIT_CARD_DELAY_DRAFT_KEY,
  CASH_ADVANCE_DRAFT_KEY, NOTES_TRASH_RETENTION_MS, HIDDEN_ROLE_PROMPT, GOAL_KEY, WEEKLY_CHECKLIST_KEY, COUNTDOWNS_ARRAY_KEY, CUSTOM_EVENTS_KEY, FIXED_ANNUAL_EVENTS_KEY,
  ORTALAMA_VIZE_YUZDE_KEY, ORTALAMA_FINAL_YUZDE_KEY, ORTALAMA_PASSING_AVERAGE_KEY, ORTALAMA_MIN_FINAL_GRADE_KEY, TTS_TEXT_KEY, TTS_SETTINGS_KEY, CEKILIS_STATE_KEY, SINEMA_LIST_KEY,
  KITAPLIK_BOOKS_KEY, METIN_ANALIZ_TEXT_KEY, WEATHER_CITY_KEY, WEATHER_DISTRICT_KEY, WEATHER_NEIGHBORHOOD_KEY, HOME_USER_NAME_KEY, DEFAULT_CREDIT_CARD_RATES, loadJson,
  saveJson, getFixedEventTypeLabel, getFixedEventDisplayTitle, getFixedEventQuickLookTitle, getNextFixedAnnualEventDate, getSourceChipClassName, getFixedEventChipClassName, getSourceChipLabel,
  getTurkishPossessiveName, normalizeNote, loadNoteDraft, getTodayDateKey, downloadTextFile, copyText, chunkSpeechText, normalizeUrl,
  normalizeBookSuggestionToken, dedupeBookSuggestions, fetchWithWorkerAuth, normalizeCinemaStatus, normalizeCinemaCategory, formatMinutesLabel, normalizeDurationByCategory, formatTimestamp,
  normalizeCinemaItem, nextCinemaStatus, normalizeBookStatus, inferDatesByBookStatus, normalizeBook, getNextBookStatus, parseDurationToMinutes, getGreetingByHour, normalizePersonalRating,
  getSeasonInfo, getOutfitSuggestion, formatHourMinuteInput, isValidHourMinute, toMinuteValue, formatDateTurkish, formatDateRangeTurkish, formatDateTimeTurkish,
  getDailyStableIndex, pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates
} from '../app/shared';
import { appendArchiveItems, createArchiveItem } from '../archive';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';

export function KitaplikPage() {
  type EntryFormMode = 'quick' | 'detail' | 'bulk';
  const discoverQueries: Record<string, string> = {
    Genel: 'subject:fiction',
    Roman: 'subject:fiction',
    Kurgu: 'subject:fiction',
    'Bilim Kurgu': 'subject:science_fiction',
    Fantastik: 'subject:fantasy',
    Polisiye: 'subject:mystery',
    Tarih: 'subject:history',
    Felsefe: 'subject:philosophy',
    Psikoloji: 'subject:psychology',
    Bilim: 'subject:science',
    Biyografi: 'subject:biography',
    Klasik: 'subject:classic_literature',
    Şiir: 'subject:poetry',
    Sanat: 'subject:art',
    İş: 'subject:business',
    Girişimcilik: 'subject:entrepreneurship',
    Kişisel: 'subject:self_help',
  };
  const kitaplikDraft = useMemo(
    () =>
      loadJson<Partial<{
        title: string;
        author: string;
        category: string;
        publisher: string;
        coverUrl: string;
        noteInput: string;
        manualStartedAtInput: string;
        manualFinishedAtInput: string;
        statusInput: BookItem['status'];
        personalRatingInput: string;
        isFavoriteInput: boolean;
        wouldRevisitInput: boolean;
        bulkInput: string;
        coverLanguageFilter: 'all' | 'tur' | 'eng';
        showForm: boolean;
      }>>(KITAPLIK_DRAFT_KEY, {}),
    []
  );
  const [books, setBooks] = useState<BookItem[]>(() => {
    const raw = loadJson<Partial<BookItem>[]>(KITAPLIK_BOOKS_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.map((book) => normalizeBook(book)).filter((book): book is BookItem => book !== null);
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | BookItem['status']>('Tümü');
  const [categoryFilter, setCategoryFilter] = useState('Tümü');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'author' | 'personalDesc' | 'favoriteFirst' | 'rereadFirst'>('newest');
  const [showForm, setShowForm] = useState(() => Boolean(kitaplikDraft.showForm || kitaplikDraft.title || kitaplikDraft.bulkInput));
  const [entryFormMode, setEntryFormMode] = useState<EntryFormMode>('quick');
  const [title, setTitle] = useState(() => kitaplikDraft.title || '');
  const [author, setAuthor] = useState(() => kitaplikDraft.author || '');
  const [category, setCategory] = useState(() => kitaplikDraft.category || 'Genel');
  const [publisher, setPublisher] = useState(() => kitaplikDraft.publisher || '');
  const [coverUrl, setCoverUrl] = useState(() => kitaplikDraft.coverUrl || '');
  const [noteInput, setNoteInput] = useState(() => kitaplikDraft.noteInput || '');
  const [manualStartedAtInput, setManualStartedAtInput] = useState(() => kitaplikDraft.manualStartedAtInput || '');
  const [manualFinishedAtInput, setManualFinishedAtInput] = useState(() => kitaplikDraft.manualFinishedAtInput || '');
  const [statusInput, setStatusInput] = useState<BookItem['status']>(() => kitaplikDraft.statusInput || 'Okuyacağım');
  const [personalRatingInput, setPersonalRatingInput] = useState(() => kitaplikDraft.personalRatingInput || '');
  const [isFavoriteInput, setIsFavoriteInput] = useState(() => Boolean(kitaplikDraft.isFavoriteInput));
  const [wouldRevisitInput, setWouldRevisitInput] = useState(() => Boolean(kitaplikDraft.wouldRevisitInput));
  const [listRatingDrafts, setListRatingDrafts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bulkInput, setBulkInput] = useState(() => kitaplikDraft.bulkInput || '');
  const [bulkStatus, setBulkStatus] = useState('');
  const [coverSuggestions, setCoverSuggestions] = useState<BookCoverSuggestion[]>([]);
  const [suggestionApplied, setSuggestionApplied] = useState(false);
  const [formStatus, setFormStatus] = useState('');
  const [coverLanguageFilter, setCoverLanguageFilter] = useState<'all' | 'tur' | 'eng'>(() => kitaplikDraft.coverLanguageFilter || 'all');
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [dateModalMode, setDateModalMode] = useState<'start' | 'finish' | null>(null);
  const [dateModalBookId, setDateModalBookId] = useState<string | null>(null);
  const [dateModalValue, setDateModalValue] = useState('');

  useEffect(() => {
    saveJson(KITAPLIK_BOOKS_KEY, books);
  }, [books]);
  useEffect(() => {
    saveJson(KITAPLIK_DRAFT_KEY, {
      title,
      author,
      category,
      publisher,
      coverUrl,
      noteInput,
      manualStartedAtInput,
      manualFinishedAtInput,
      statusInput,
      personalRatingInput,
      isFavoriteInput,
      wouldRevisitInput,
      bulkInput,
      coverLanguageFilter,
      showForm,
    });
  }, [author, bulkInput, category, coverLanguageFilter, coverUrl, isFavoriteInput, manualFinishedAtInput, manualStartedAtInput, noteInput, personalRatingInput, publisher, showForm, statusInput, title, wouldRevisitInput]);

  const timestampToInputValue = (value?: number) => {
    if (!value) return '';
    const date = new Date(value);
    const pad = (num: number) => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const inputValueToTimestamp = (value: string) => {
    if (!value) return undefined;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const clearEntryForm = () => {
    setTitle('');
    setAuthor('');
    setCategory('Genel');
    setPublisher('');
    setCoverUrl('');
    setNoteInput('');
    setManualStartedAtInput('');
    setManualFinishedAtInput('');
    setStatusInput('Okuyacağım');
    setPersonalRatingInput('');
    setIsFavoriteInput(false);
    setWouldRevisitInput(false);
    setEditingId(null);
    setCoverSuggestions([]);
    setSuggestionApplied(false);
    setFormStatus('');
  };

  const resetForm = () => {
    clearEntryForm();
    setEntryFormMode('quick');
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { 'Tümü': books.length };
    books.forEach((book) => {
      book.category
        .split('/')
        .map((token) => token.trim())
        .filter(Boolean)
        .forEach((token) => {
          counts[token] = (counts[token] || 0) + 1;
        });
    });
    return counts;
  }, [books]);

  const categoryFilters = useMemo(() => ['Tümü', ...Object.keys(categoryCounts).filter((key) => key !== 'Tümü')], [categoryCounts]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { 'Tümü': books.length, 'Okuyacağım': 0, Okuyorum: 0, Okudum: 0 };
    books.forEach((book) => {
      counts[book.status] = (counts[book.status] || 0) + 1;
    });
    return counts;
  }, [books]);

  const liveBookCounts = useMemo(() => {
    const allFilterLabel = categoryFilters[0] || 'all';
    const searchMatches = (book: BookItem) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [book.title, book.author, book.category, book.publisher].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    };
    const statusMatches = (book: BookItem) => statusFilter === allFilterLabel || book.status === statusFilter;
    const categoryMatches = (book: BookItem) => {
      if (categoryFilter === allFilterLabel) return true;
      return book.category
        .split('/')
        .map((token) => token.trim().toLocaleLowerCase('tr-TR'))
        .includes(categoryFilter.toLocaleLowerCase('tr-TR'));
    };
    const nextStatusCounts: Record<string, number> = { [allFilterLabel]: 0 };
    Object.keys(statusCounts).forEach((key) => { nextStatusCounts[key] = nextStatusCounts[key] || 0; });
    const nextCategoryCounts: Record<string, number> = { [allFilterLabel]: 0 };

    books.filter((book) => searchMatches(book) && categoryMatches(book)).forEach((book) => {
      nextStatusCounts[allFilterLabel] += 1;
      nextStatusCounts[book.status] = (nextStatusCounts[book.status] || 0) + 1;
    });
    books.filter((book) => searchMatches(book) && statusMatches(book)).forEach((book) => {
      nextCategoryCounts[allFilterLabel] += 1;
      book.category.split('/').map((token) => token.trim()).filter(Boolean).forEach((token) => {
        nextCategoryCounts[token] = (nextCategoryCounts[token] || 0) + 1;
      });
    });

    return { statusCounts: nextStatusCounts, categoryCounts: nextCategoryCounts };
  }, [books, categoryFilter, categoryFilters, search, statusCounts, statusFilter]);

  const filtered = [...books]
    .filter((item) => (statusFilter === 'Tümü' ? true : item.status === statusFilter))
    .filter((item) => {
      if (categoryFilter === 'Tümü') return true;
      return item.category
        .split('/')
        .map((token) => token.trim().toLocaleLowerCase('tr-TR'))
        .includes(categoryFilter.toLocaleLowerCase('tr-TR'));
    })
    .filter((item) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [item.title, item.author, item.category, item.publisher].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'tr');
      if (sortBy === 'author') return (a.author || '').localeCompare(b.author || '', 'tr');
      if (sortBy === 'personalDesc') return Number(b.personalRating || 0) - Number(a.personalRating || 0) || (b.createdAt - a.createdAt);
      if (sortBy === 'favoriteFirst') return Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) || (b.createdAt - a.createdAt);
      if (sortBy === 'rereadFirst') return Number(Boolean(b.wouldRevisit)) - Number(Boolean(a.wouldRevisit)) || (b.createdAt - a.createdAt);
      return b.createdAt - a.createdAt;
    });

  const isDuplicateBook = (candidateTitle: string, candidateAuthor?: string) =>
    books.some(
      (book) =>
        book.id !== editingId &&
        book.title.toLocaleLowerCase('tr-TR') === candidateTitle.toLocaleLowerCase('tr-TR') &&
        (book.author || '').toLocaleLowerCase('tr-TR') === (candidateAuthor || '').toLocaleLowerCase('tr-TR')
    );

  const saveBook = () => {
    const normalized = normalizeBook({
      id: editingId || `${Date.now()}`,
      title,
      author,
      category,
      publisher,
      coverUrl,
      note: noteInput,
      status: statusInput,
      personalRating: normalizePersonalRating(personalRatingInput),
      isFavorite: isFavoriteInput,
      wouldRevisit: wouldRevisitInput,
      createdAt: editingId ? books.find((book) => book.id === editingId)?.createdAt || Date.now() : Date.now(),
      startedAt: inputValueToTimestamp(manualStartedAtInput),
      finishedAt: inputValueToTimestamp(manualFinishedAtInput),
    });
    if (!normalized) {
      setFormStatus('Lütfen kitap adını girin.');
      return;
    }
    if (isDuplicateBook(normalized.title, normalized.author)) {
      setFormStatus('Aynı kitap ve yazar ile başka bir kayıt zaten var.');
      return;
    }
    setBooks((prev) => (editingId ? prev.map((book) => (book.id === editingId ? normalized : book)) : [normalized, ...prev]));
    resetForm();
    setShowForm(false);
    setFormStatus('Kayıt güncellendi.');
  };

  const updateBookPreferences = (id: string, patch: Omit<Partial<BookItem>, 'personalRating'> & { personalRating?: string | number }) => {
    setBooks((prev) =>
      prev.map((book) => (book.id === id ? normalizeBook({ ...book, ...patch } as Partial<BookItem>) || book : book))
    );
  };

  const commitInlineRating = (id: string) => {
    const target = books.find((book) => book.id === id);
    if (!target) return;
    if (target.status === 'Okuyacağım') {
      setListRatingDrafts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const nextValue = listRatingDrafts[id] ?? (target.personalRating ? String(target.personalRating) : '');
    updateBookPreferences(id, { personalRating: nextValue });
    setListRatingDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const getInlineRatingValue = (book: BookItem) => listRatingDrafts[book.id] ?? (book.personalRating ? String(book.personalRating) : '');

  const suggestCover = async (forcedQuery?: string) => {
    const q = (forcedQuery || title).trim();
    if (q.length < 2) {
      setFormStatus('Öneri için en az 2 karakter yazın.');
      return;
    }
    try {
      const normalizedAuthor = author.trim();
      const language = coverLanguageFilter === 'all' ? '' : coverLanguageFilter;
      const isSubjectQuery = q.startsWith('subject:');
      const subjectQuery = isSubjectQuery ? q.slice('subject:'.length).replace(/_/g, ' ').trim() : '';
      const [googleResult, openLibraryResult] = await Promise.allSettled([
        (async () => {
          const params = new URLSearchParams({
            q: isSubjectQuery ? q : normalizedAuthor ? `intitle:${q} inauthor:${normalizedAuthor}` : `intitle:${q}`,
            maxResults: '12',
            printType: 'books',
          });
          if (language) params.append('langRestrict', language);
          const response = await fetch(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`);
          const payload = await response.json();
          const items = Array.isArray(payload?.items) ? payload.items : [];
          return items
            .map((item: { id?: string; volumeInfo?: { title?: string; authors?: string[]; categories?: string[]; publishedDate?: string; publisher?: string; imageLinks?: { thumbnail?: string; smallThumbnail?: string } } }) => {
              const info = item?.volumeInfo;
              const imageUrl = normalizeUrl(info?.imageLinks?.thumbnail || info?.imageLinks?.smallThumbnail);
              if (!info?.title || !imageUrl) return null;
              const authorName = Array.isArray(info.authors) ? info.authors[0] : undefined;
              const publisherName = typeof info.publisher === 'string' ? info.publisher : undefined;
              const categoryName = Array.isArray(info.categories) ? info.categories[0] : undefined;
              const publishedYear = typeof info.publishedDate === 'string' ? info.publishedDate.slice(0, 4) : undefined;
              return {
                id: String(item.id || imageUrl),
                url: imageUrl,
                title: String(info.title),
                subtitle: ['Google Books', authorName, publisherName, publishedYear].filter(Boolean).join(' • '),
                author: authorName,
                publisher: publisherName,
                category: categoryName,
              } satisfies BookCoverSuggestion;
            })
            .filter((item: BookCoverSuggestion | null): item is BookCoverSuggestion => item !== null);
        })(),
        (async () => {
          const params = isSubjectQuery
            ? new URLSearchParams({ subject: subjectQuery, limit: '12' })
            : new URLSearchParams({ title: q, limit: '12' });
          if (normalizedAuthor) params.append('author', normalizedAuthor);
          if (language) params.append('language', language);
          const response = await fetch(`https://openlibrary.org/search.json?${params.toString()}`);
          const payload = await response.json();
          const docs = Array.isArray(payload?.docs) ? payload.docs : [];
          return docs
            .map((doc: { key?: string; title?: string; author_name?: string[]; cover_i?: number; first_publish_year?: number; publisher?: string[]; subject?: string[] }) => {
              if (!doc?.cover_i) return null;
              const authorName = Array.isArray(doc.author_name) ? doc.author_name[0] : undefined;
              const publisherName = Array.isArray(doc.publisher) ? doc.publisher[0] : undefined;
              const categoryName = Array.isArray(doc.subject) ? doc.subject[0] : undefined;
              return {
                id: String(doc.key || doc.cover_i),
                url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`,
                title: String(doc.title || ''),
                subtitle: ['Open Library', authorName, publisherName, doc.first_publish_year].filter(Boolean).join(' • '),
                author: authorName,
                publisher: publisherName,
                category: categoryName,
              } satisfies BookCoverSuggestion;
            })
            .filter((item: BookCoverSuggestion | null): item is BookCoverSuggestion => item !== null);
        })(),
      ]);

      const googleRows = googleResult.status === 'fulfilled' ? googleResult.value : [];
      const openLibraryRows = openLibraryResult.status === 'fulfilled' ? openLibraryResult.value : [];
      const rows = dedupeBookSuggestions([...googleRows, ...openLibraryRows]);
      setCoverSuggestions(rows);
      setFormStatus(rows.length === 0 ? 'Kapak bulunamadı.' : `${rows.length} öneri bulundu. Google Books ve Open Library birlikte tarandı.`);
    } catch {
      setFormStatus('Kapak önerileri alınamadı.');
    }
  };

  const discoverBookSuggestion = async () => {
    const selectedCategory = categoryFilter !== 'Tümü' ? categoryFilter : '';
    const query = selectedCategory
      ? discoverQueries[selectedCategory] || `subject:${selectedCategory.toLocaleLowerCase('tr-TR').replace(/\s+/g, '_')}`
      : 'subject:fiction';
    setShowForm(true);
    setEntryFormMode('quick');
    setTitle('');
    await suggestCover(query);
  };

  const parseBulkBookLine = (line: string): Partial<BookItem> | null => {
    const trimmed = line.trim();
    if (!trimmed) return null;
    const parts = trimmed.split(/\s*[|\t;]\s*/).map((part) => part.trim());
    if (!parts[0]) return null;
    return { title: parts[0], author: parts[1] || undefined, category: parts[2] || 'Genel', publisher: parts[3] || undefined, status: parts[4] === 'Okuyorum' || parts[4] === 'Okudum' ? parts[4] : 'Okuyacağım', coverUrl: parts[5] || undefined, note: parts[6] || undefined };
  };

  const handleBulkImport = () => {
    const parsedItems = bulkInput.split('\n').map(parseBulkBookLine).filter((item): item is Partial<BookItem> => item !== null);
    if (parsedItems.length === 0) {
      setBulkStatus('İçe aktarılacak satır bulunamadı.');
      return;
    }
    const existingKeys = new Set(books.map((book) => `${book.title.toLocaleLowerCase('tr-TR')}|${(book.author || '').toLocaleLowerCase('tr-TR')}`));
    const nextBooks = parsedItems
      .map((item, index) =>
        normalizeBook({
          id: `${Date.now()}-${index}`,
          title: item.title,
          author: item.author,
          category: item.category,
          publisher: item.publisher,
          status: item.status,
          coverUrl: item.coverUrl,
          note: item.note,
          createdAt: Date.now() + index,
        })
      )
      .filter((item): item is BookItem => item !== null)
      .filter((item) => !existingKeys.has(`${item.title.toLocaleLowerCase('tr-TR')}|${(item.author || '').toLocaleLowerCase('tr-TR')}`));
    setBooks((prev) => [...nextBooks, ...prev]);
    setBulkInput('');
    setBulkStatus(`${nextBooks.length} kayıt eklendi.`);
  };

  const handleBulkDeleteFiltered = () => {
    if (filtered.length === 0) return;
    if (!window.confirm(`${filtered.length} kitabı silmek istediğinize emin misiniz?`)) return;
    appendArchiveItems(...filtered.map((book) => createArchiveItem({
      source: 'book',
      reason: 'deleted',
      title: book.title,
      description: book.author,
      originalId: book.id,
      payload: book,
    })));
    const ids = new Set(filtered.map((book) => book.id));
    setBooks((prev) => prev.filter((book) => !ids.has(book.id)));
  };

  const handleDeleteAll = () => {
    if (books.length === 0) return;
    if (!window.confirm(`Kitaplıktaki ${books.length} kaydı silmek istediğinize emin misiniz?`)) return;
    appendArchiveItems(...books.map((book) => createArchiveItem({
      source: 'book',
      reason: 'deleted',
      title: book.title,
      description: book.author,
      originalId: book.id,
      payload: book,
    })));
    setBooks([]);
    setStatusFilter('Tümü');
    setCategoryFilter('Tümü');
    setSearch('');
  };

  const handleExport = async () => {
    const payload = filtered.map((book) => [book.title, book.author || '', book.category, book.publisher || '', book.status, book.coverUrl || '', book.note || ''].join(' | ')).join('\n');
    await copyText(payload);
    downloadTextFile(`kitaplik-export-${Date.now()}.txt`, payload);
  };

  const openBookDateModal = (mode: 'start' | 'finish', id: string) => {
    const book = books.find((item) => item.id === id);
    if (mode === 'start' && book?.startedAt) {
      setBooks((prev) => prev.map((item) => item.id === id ? normalizeBook({ ...item, startedAt: undefined, finishedAt: undefined, status: 'Okuyacağım' }) || item : item));
      return;
    }
    if (mode === 'finish' && book?.finishedAt) {
      setBooks((prev) => prev.map((item) => item.id === id ? normalizeBook({ ...item, finishedAt: undefined, status: item.startedAt ? 'Okuyorum' : 'Okuyacağım' }) || item : item));
      return;
    }
    setDateModalMode(mode);
    setDateModalBookId(id);
    setDateModalValue(timestampToInputValue(mode === 'start' ? (book?.startedAt || Date.now()) : (book?.finishedAt || Date.now())));
    setDateModalOpen(true);
  };

  const applyPickedBookDate = () => {
    const pickedTimestamp = inputValueToTimestamp(dateModalValue);
    if (!dateModalBookId || !dateModalMode || !pickedTimestamp) {
      setDateModalOpen(false);
      return;
    }
    setBooks((prev) => prev.map((book) => {
      if (book.id !== dateModalBookId) return book;
      if (dateModalMode === 'start') {
        return normalizeBook({
          ...book,
          startedAt: pickedTimestamp,
          finishedAt: book.finishedAt && book.finishedAt < pickedTimestamp ? pickedTimestamp : book.finishedAt,
          status: book.status === 'Okuyacağım' ? 'Okuyorum' : book.status,
        }) || book;
      }
      return normalizeBook({
        ...book,
        startedAt: book.startedAt,
        finishedAt: pickedTimestamp,
        status: 'Okudum',
      }) || book;
    }));
    setDateModalOpen(false);
    setDateModalMode(null);
    setDateModalBookId(null);
  };

  const cycleBookStatus = (id: string) => {
    setBooks((prev) => prev.map((book) => (book.id === id ? normalizeBook({ ...book, status: getNextBookStatus(book.status) }) || book : book)));
  };

  const deleteBook = (book: BookItem) => {
    appendArchiveItems(createArchiveItem({
      source: 'book',
      reason: 'deleted',
      title: book.title,
      description: book.author,
      originalId: book.id,
      payload: book,
    }));
    setBooks((prev) => prev.filter((row) => row.id !== book.id));
  };

  const queuedBooksCount = books.filter((book) => book.status === 'Okuyacağım').length;
  const readingBooksCount = books.filter((book) => book.status === 'Okuyorum').length;
  const completedBooksCount = books.filter((book) => book.status === 'Okudum').length;

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Toplam kitap</span>
          <strong>{books.length}</strong>
          <small>Arşive eklenen tüm kayıtlar</small>
        </div>
        <div className="utility-summary-card">
          <span>Okuma sırası</span>
          <strong>{queuedBooksCount + readingBooksCount}</strong>
          <small>{readingBooksCount} tanesi aktif okunuyor</small>
        </div>
        <div className="utility-summary-card">
          <span>Tamamlanan</span>
          <strong>{completedBooksCount}</strong>
          <small>Okudum durumuna alınmış kayıtlar</small>
        </div>
      </div>
      <div className="card">
        <div className="media-toolbar">
          <button className="primary-btn toolbar-btn-primary" onClick={() => { if (showForm) { resetForm(); setShowForm(false); return; } setEntryFormMode('quick'); setShowForm(true); }}>{showForm ? 'Yeni Kayıt Bölümünü Kapat' : 'Yeni Kayıt'}</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={() => void discoverBookSuggestion()}>Keşfet</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleExport} disabled={filtered.length === 0}>Dışa Aktar</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0}>Filtredekileri Sil</button>
          <button className="danger-btn toolbar-btn-danger" onClick={handleDeleteAll} disabled={books.length === 0}>Tümünü Sil</button>
        </div>
        {showForm ? (
          <div className="list-wrap">
            <div className="chips-row filter-chip-row">
              <button type="button" className={entryFormMode === 'quick' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('quick')}>Hızlı Ekle</button>
              <button type="button" className={entryFormMode === 'detail' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('detail')}>Detaylı</button>
              <button type="button" className={entryFormMode === 'bulk' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('bulk')}>Toplu</button>
            </div>
            {entryFormMode === 'quick' ? (
              <div className="row wrap">
                <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Kitap adı" />
                <input className="text-input slim" value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Yazar" />
                <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as BookItem['status'])}><option value="Okuyacağım">Okuyacağım</option><option value="Okuyorum">Okuyorum</option><option value="Okudum">Okudum</option></select>
                <button type="button" className="secondary-btn" onClick={() => void suggestCover()}>Kitap Bul</button>
                <button type="button" className="primary-btn" onClick={saveBook}>{editingId ? 'Kaydet' : 'Ekle'}</button>
              </div>
            ) : null}
            {entryFormMode === 'detail' ? (
              <>
                <div className="row wrap">
                  <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Kitap adı" />
                  <input className="text-input slim" value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Yazar" />
                  <input className="text-input slim" value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Kategori" />
                  <input className="text-input slim" value={publisher} onChange={(event) => setPublisher(event.target.value)} placeholder="Yayınevi" />
                  <input className="text-input slim" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="Kapak URL" />
                  <textarea className="editor mini-editor" value={noteInput} onChange={(event) => setNoteInput(event.target.value)} placeholder="Not: kim önerdi, neden eklendi, nerede kaldım..." />
                  <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as BookItem['status'])}><option value="Okuyacağım">Okuyacağım</option><option value="Okuyorum">Okuyorum</option><option value="Okudum">Okudum</option></select>
                  <select className="text-input slim" value={coverLanguageFilter} onChange={(event) => setCoverLanguageFilter(event.target.value as 'all' | 'tur' | 'eng')}><option value="all">Kapak dili: Tümü</option><option value="tur">Kapak dili: TR</option><option value="eng">Kapak dili: EN</option></select>
                  <button type="button" className={isFavoriteInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setIsFavoriteInput((current) => !current)}>Favori</button>
                  {statusInput !== 'Okuyacağım' ? <input className="text-input slim" value={personalRatingInput} onChange={(event) => setPersonalRatingInput(event.target.value)} placeholder="Puan (8.1)" inputMode="decimal" /> : null}
                  {statusInput !== 'Okuyacağım' ? <button type="button" className={wouldRevisitInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setWouldRevisitInput((current) => !current)}>Tekrar Okurum</button> : null}
                  <input className="text-input slim" type="datetime-local" value={manualStartedAtInput} onChange={(event) => setManualStartedAtInput(event.target.value)} placeholder="Başlama" />
                  <input className="text-input slim" type="datetime-local" value={manualFinishedAtInput} onChange={(event) => setManualFinishedAtInput(event.target.value)} placeholder="Bitiş" />
                  <button type="button" className="secondary-btn" onClick={() => void suggestCover()}>Kitap Bul</button>
                  <button type="button" className="primary-btn" onClick={saveBook}>{editingId ? 'Kaydet' : 'Ekle'}</button>
                </div>
              </>
            ) : null}
            {entryFormMode !== 'bulk' && suggestionApplied ? (
              <div className="row wrap" style={{ gap: 8, alignItems: 'center', marginTop: 8 }}>
                <span className="muted">Öneriden dolduruldu.</span>
                <button type="button" className="secondary-btn" onClick={clearEntryForm}>Temizle</button>
              </div>
            ) : null}
            {entryFormMode !== 'bulk' && coverSuggestions.length > 0 ? (
                  <div className="suggestion-grid">
                    {coverSuggestions.map((item) => (
                      <button key={item.id} className="suggestion-card" onClick={() => { setSuggestionApplied(true); setEntryFormMode('detail'); setCoverUrl(item.url); setTitle((prev) => prev || item.title); setAuthor((prev) => prev || item.author || ''); setPublisher((prev) => prev || item.publisher || ''); setCategory((prev) => (prev && prev !== 'Genel') ? prev : item.category || 'Genel'); }}>
                        <img src={item.url} alt={item.title} className="mini-cover" />
                        <div>{item.title}</div>
                        <small className="muted">{item.subtitle || item.author || '-'}</small>
                      </button>
                    ))}
                  </div>
                ) : null}
            {entryFormMode === 'bulk' ? (
              <>
                <div className="panel-title">PC’den Toplu Ekle</div>
                <textarea className="editor short-editor" value={bulkInput} onChange={(event) => setBulkInput(event.target.value)} placeholder="Kitap | Yazar | Kategori | Yayınevi | Durum | KapakURL | Not" />
                <div className="row wrap">
                  <button className="primary-btn" onClick={handleBulkImport}>Toplu Ekle</button>
                  {bulkStatus ? <span className="muted">{bulkStatus}</span> : null}
                </div>
              </>
            ) : null}
            {formStatus ? <div className="muted">{formStatus}</div> : null}
          </div>
        ) : null}
      </div>
      <div className="card">
        <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ara..." />
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'Okuyacağım', 'Okuyorum', 'Okudum'] as const).map((filter) => (
            <button key={filter} className={statusFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setStatusFilter(filter)}>{filter} ({liveBookCounts.statusCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {categoryFilters.map((filter) => (
            <button key={filter} className={categoryFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCategoryFilter(filter)}>{filter} ({liveBookCounts.categoryCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="row wrap filter-sort-row">
          <select className="text-input slim" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
            <option value="newest">Yeni → Eski</option>
            <option value="oldest">Eski → Yeni</option>
            <option value="title">Ada Göre</option>
            <option value="author">Yazara Göre</option>
            <option value="personalDesc">Benim Puanım Yüksek</option>
            <option value="favoriteFirst">Favori Önce</option>
            <option value="rereadFirst">Tekrar Okurum Önce</option>
          </select>
        </div>
        <div className="list-wrap media-list">
          {filtered.map((book) => (
            <div key={book.id} className="list-item vertical book-card-item">
              <div className="row media-card-main">
                {book.coverUrl ? <img src={book.coverUrl} alt={book.title} className="cover-img" /> : <div className="cover-img fallback-cover typed-fallback"><ToolIcon name="books" className="tool-icon" /><span>Kitap</span></div>}
                <div className="meta-stack">
                  <strong>{book.title}</strong>
                  <div className="muted">{book.author || '-'} • {book.category}</div>
                  <div className="muted">{book.publisher || '-'} • {book.status}</div>
                  <div className="row wrap" style={{ gap: 8 }}>
                    {book.personalRating ? <span className="chip">{book.personalRating}/10</span> : null}
                    {book.isFavorite ? <span className="chip">Favori</span> : null}
                    {book.status !== 'Okuyacağım' && book.wouldRevisit ? <span className="chip">Tekrar Okurum</span> : null}
                  </div>
                  <div className="row wrap" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                    {book.status === 'Okuyacağım' ? (
                      <span className="muted">Puan için durum: Okuyorum / Okudum</span>
                    ) : (
                      <input
                        className="text-input slim"
                        style={{ maxWidth: 120 }}
                        inputMode="decimal"
                        placeholder="Puan (8.1)"
                        value={getInlineRatingValue(book)}
                        onChange={(event) => setListRatingDrafts((prev) => ({ ...prev, [book.id]: event.target.value }))}
                        onBlur={() => commitInlineRating(book.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    )}
                    <button type="button" className={book.isFavorite ? 'filter-chip active' : 'filter-chip'} onClick={() => updateBookPreferences(book.id, { isFavorite: !book.isFavorite })}>Favori</button>
                    {book.status !== 'Okuyacağım' ? <button type="button" className={book.wouldRevisit ? 'filter-chip active' : 'filter-chip'} onClick={() => updateBookPreferences(book.id, { wouldRevisit: !book.wouldRevisit })}>Tekrar Okurum</button> : null}
                  </div>
                  <div className="muted">Eklenme: {formatTimestamp(book.createdAt)}</div>
                  <div className="muted">Başlama: {formatTimestamp(book.startedAt)} • Bitiş: {formatTimestamp(book.finishedAt)}</div>
                  {book.note ? <div className="media-note-preview">{book.note}</div> : null}
                </div>
              </div>
              <div className="row wrap media-card-actions">
                <button className="secondary-btn action-btn-meta" onClick={() => setExpandedId((current) => current === book.id ? null : book.id)}>{expandedId === book.id ? 'Detayı Kapat' : 'Detay'}</button>
                <button className="secondary-btn action-btn-meta" onClick={() => { setSuggestionApplied(false); setEditingId(book.id); setEntryFormMode('detail'); setShowForm(true); setTitle(book.title); setAuthor(book.author || ''); setCategory(book.category); setPublisher(book.publisher || ''); setCoverUrl(book.coverUrl || ''); setNoteInput(book.note || ''); setStatusInput(book.status); setPersonalRatingInput(book.personalRating ? String(book.personalRating) : ''); setIsFavoriteInput(Boolean(book.isFavorite)); setWouldRevisitInput(Boolean(book.wouldRevisit)); setManualStartedAtInput(timestampToInputValue(book.startedAt)); setManualFinishedAtInput(timestampToInputValue(book.finishedAt)); }}>Düzenle</button>
                <button className={`secondary-btn action-btn-main status-cycle-btn ${book.status === 'Okuyacağım' ? 'is-waiting' : book.status === 'Okuyorum' ? 'is-active' : 'is-done'}`} onClick={() => cycleBookStatus(book.id)}>{book.status}</button>
                <button className={`${book.startedAt ? 'chip-action watching' : 'chip-action waiting'} action-btn-state`} onClick={() => openBookDateModal('start', book.id)}>{book.startedAt ? 'Başlamayı Sil' : 'Başlama'}</button>
                <button className={`${book.finishedAt ? 'chip-action watched' : 'chip-action waiting'} action-btn-state`} onClick={() => openBookDateModal('finish', book.id)}>{book.finishedAt ? 'Bitişi Sil' : 'Bitiş'}</button>
                <button className="danger-btn action-btn-danger" onClick={() => { if (!window.confirm('Bu kitabı silmek istediğinize emin misiniz?')) return; deleteBook(book); }}>Sil</button>
              </div>
              {expandedId === book.id ? (
                <div className="media-detail-panel">
                  <textarea className="editor mini-editor" value={book.note || ''} onChange={(event) => updateBookPreferences(book.id, { note: event.target.value })} placeholder="Bu kitapla ilgili not..." />
                  <div className="media-detail-grid">
                    <span>Eklenme: {formatTimestamp(book.createdAt)}</span>
                    <span>Yazar: {book.author || '-'}</span>
                    <span>Kategori: {book.category || '-'}</span>
                    <span>Yayınevi: {book.publisher || '-'}</span>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
          {filtered.length === 0 ? <div className="empty-state compact">Seçili filtrelerde kitap bulunamadı.</div> : null}
        </div>
      </div>
      {dateModalOpen ? (
        <div className="inline-modal-overlay" onClick={() => setDateModalOpen(false)}>
          <div className="inline-modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>{dateModalMode === 'start' ? 'Başlama tarihini seç' : 'Bitiş tarihini seç'}</h3>
            <input className="text-input" type="datetime-local" value={dateModalValue} onChange={(event) => setDateModalValue(event.target.value)} />
            <div className="row wrap">
              <button className="secondary-btn" onClick={() => setDateModalOpen(false)}>Vazgeç</button>
              <button className="primary-btn" onClick={applyPickedBookDate}>Kaydet</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
