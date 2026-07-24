import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { auth, firebaseEnabled } from '../firebase';
import type { SyncStorageKey } from '../syncKeys';
import {
  tools, ToolIcon, WORKER_BASE_URL, OPENROUTER_MODEL, DEEPL_TRANSLATE_URL, AI_CHAT_API_URL, WEATHER_API_URL, GOOGLE_CALENDAR_API_URL,
  TURKISH_HOLIDAYS_CALENDAR_ID, OMDB_API_URL, TMDB_DISCOVER_API_URL, CARD_RATES_API_URL, CHATS_STORAGE_KEY, CURRENT_CHAT_ID_KEY, LEARNED_WORDS_KEY, RECENT_SEARCHES_KEY, NOTES_ARRAY_KEY,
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
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';
import { appendArchiveItems, createArchiveItem } from '../archive';

export function SinemaPage() {
  type EntryFormMode = 'quick' | 'detail' | 'bulk';
  type CinemaSuggestionSort = 'relevance' | 'trending' | 'imdbDesc' | 'imdbAsc' | 'yearDesc' | 'yearAsc' | 'title';
  type CinemaSuggestion = { id: string; source?: 'omdb' | 'tmdb'; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi'; genre?: string; imdbRating?: string; imdbScore?: number; yearSort?: number };
  const suggestionSortLabels: Record<CinemaSuggestionSort, string> = {
    relevance: 'Öneri sırası',
    trending: 'Gündemdekiler',
    imdbDesc: 'TMDb yüksek → düşük',
    imdbAsc: 'TMDb düşük → yüksek',
    yearDesc: 'Yeni çıkan → eski',
    yearAsc: 'Eski → yeni',
    title: 'Ada göre',
  };
  const tmdbMovieGenreIds: Record<string, number> = {
    Action: 28,
    Adventure: 12,
    Animation: 16,
    Comedy: 35,
    Crime: 80,
    Documentary: 99,
    Drama: 18,
    Family: 10751,
    Fantasy: 14,
    History: 36,
    Horror: 27,
    Music: 10402,
    Mystery: 9648,
    Romance: 10749,
    'Sci-Fi': 878,
    Sport: 99,
    Thriller: 53,
    War: 10752,
    Western: 37,
  };
  const tmdbTvGenreIds: Record<string, number> = {
    Action: 10759,
    Adventure: 10759,
    Animation: 16,
    Comedy: 35,
    Crime: 80,
    Documentary: 99,
    Drama: 18,
    Family: 10751,
    Fantasy: 10765,
    History: 99,
    Horror: 9648,
    Music: 10766,
    Mystery: 9648,
    Romance: 18,
    'Sci-Fi': 10765,
    Sport: 99,
    Thriller: 9648,
    War: 10768,
    Western: 37,
  };
  const discoverPools: Record<string, string[]> = {
    'Sci-Fi': ['tt0083658', 'tt0133093', 'tt0816692', 'tt0088247', 'tt0119177', 'tt0062622', 'tt0088763', 'tt0083866', 'tt1182345', 'tt0470752', 'tt2543164', 'tt1392190'],
    Action: ['tt0468569', 'tt0137523', 'tt2911666', 'tt4154756', 'tt0113277', 'tt0095016', 'tt0110912', 'tt0361748', 'tt0103064', 'tt1392190'],
    Thriller: ['tt0114369', 'tt0167404', 'tt0482571', 'tt1130884', 'tt2267998', 'tt0209144', 'tt0102926', 'tt0407887', 'tt1392214', 'tt6751668'],
    Crime: ['tt0110912', 'tt0068646', 'tt0108052', 'tt0407887', 'tt0114814', 'tt0099685', 'tt0113277', 'tt1853728', 'tt0209144', 'tt0116282'],
    Drama: ['tt0111161', 'tt0109830', 'tt0120815', 'tt0167260', 'tt0050083', 'tt2582802', 'tt6751668', 'tt0097165', 'tt10272386', 'tt0469494'],
    Comedy: ['tt0118799', 'tt0107048', 'tt0365748', 'tt0093779', 'tt0357413', 'tt0266543', 'tt0118715', 'tt0449059', 'tt0120735', 'tt2096673'],
    Horror: ['tt0070047', 'tt0081505', 'tt0078748', 'tt0084787', 'tt0185937', 'tt5052448', 'tt0084516', 'tt1457767', 'tt0077651', 'tt7784604'],
    Romance: ['tt0118799', 'tt0338013', 'tt0120338', 'tt0109830', 'tt0112471', 'tt1045658', 'tt2194499', 'tt0099487', 'tt0332280', 'tt3783958'],
    Mystery: ['tt0482571', 'tt1130884', 'tt0209144', 'tt0167404', 'tt2267998', 'tt0114369', 'tt0364569', 'tt1375666', 'tt6751668', 'tt0102926'],
    Adventure: ['tt0082971', 'tt0120737', 'tt0167260', 'tt0361748', 'tt0088763', 'tt0266543', 'tt1392190', 'tt1201607', 'tt0369610', 'tt0110357'],
    Animation: ['tt0114709', 'tt0266543', 'tt2096673', 'tt0910970', 'tt0435761', 'tt2380307', 'tt5311514', 'tt2948356', 'tt4633694', 'tt1979376'],
    Film: ['tt0111161', 'tt0068646', 'tt0468569', 'tt0109830', 'tt0137523', 'tt1375666', 'tt0816692', 'tt6751668', 'tt2582802', 'tt0110912', 'tt0120815', 'tt0167260'],
    Dizi: ['tt0903747', 'tt0944947', 'tt1475582', 'tt7366338', 'tt2861424', 'tt2085059', 'tt4574334', 'tt0386676', 'tt0108778', 'tt5753856'],
    RecentFilm: ['tt15398776', 'tt6710474', 'tt1160419', 'tt1745960', 'tt1877830', 'tt17009710', 'tt13238346', 'tt14849194', 'tt14230458', 'tt5537002', 'tt9362722', 'tt15239678'],
    RecentSeries: ['tt4574334', 'tt13668894', 'tt11198330', 'tt9140554', 'tt11280740', 'tt7660850', 'tt10986410', 'tt14452776', 'tt3581920', 'tt11212276'],
  };
  const cinemaDraft = useMemo(
    () =>
      loadJson<Partial<{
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
      }>>(SINEMA_DRAFT_KEY, {}),
    []
  );
  const [items, setItems] = useState<CinemaItem[]>(() => loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, []).map(normalizeCinemaItem).filter((item): item is CinemaItem => item !== null));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | CinemaItem['status']>('Tümü');
  const [categoryFilter, setCategoryFilter] = useState<'Tümü' | CinemaItem['category']>('Tümü');
  const [genreFilter, setGenreFilter] = useState('Tümü');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [suggestionSort, setSuggestionSort] = useState<CinemaSuggestionSort>('relevance');
  const [suggestionSortStack, setSuggestionSortStack] = useState<CinemaSuggestionSort[]>([]);
  const [suggestionTypeFilter, setSuggestionTypeFilter] = useState<'Tümü' | CinemaItem['category']>('Tümü');
  const [suggestionGenreFilter, setSuggestionGenreFilter] = useState('Tümü');
  const [suggestionMinImdb, setSuggestionMinImdb] = useState('');
  const [suggestionYearFrom, setSuggestionYearFrom] = useState('');
  const [suggestionYearTo, setSuggestionYearTo] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'imdbDesc' | 'imdbAsc' | 'yearDesc' | 'yearAsc' | 'personalDesc' | 'favoriteFirst' | 'rewatchFirst'>('newest');
  const [showForm, setShowForm] = useState(() => Boolean(cinemaDraft.showForm || cinemaDraft.title || cinemaDraft.bulkInput));
  const [entryFormMode, setEntryFormMode] = useState<EntryFormMode>('quick');
  const [title, setTitle] = useState(() => cinemaDraft.title || '');
  const [category, setCategory] = useState<CinemaItem['category']>(() => cinemaDraft.category || 'Film');
  const [year, setYear] = useState(() => cinemaDraft.year || '');
  const [duration, setDuration] = useState(() => cinemaDraft.duration || '');
  const [genre, setGenre] = useState(() => cinemaDraft.genre || '');
  const [imdbRating, setImdbRating] = useState(() => cinemaDraft.imdbRating || '');
  const [coverUrl, setCoverUrl] = useState(() => cinemaDraft.coverUrl || '');
  const [noteInput, setNoteInput] = useState(() => cinemaDraft.noteInput || '');
  const [statusInput, setStatusInput] = useState<CinemaItem['status']>(() => cinemaDraft.statusInput || 'İzleyeceğim');
  const [personalRatingInput, setPersonalRatingInput] = useState(() => cinemaDraft.personalRatingInput || '');
  const [isFavoriteInput, setIsFavoriteInput] = useState(() => Boolean(cinemaDraft.isFavoriteInput));
  const [wouldRevisitInput, setWouldRevisitInput] = useState(() => Boolean(cinemaDraft.wouldRevisitInput));
  const [listRatingDrafts, setListRatingDrafts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bulkInput, setBulkInput] = useState(() => cinemaDraft.bulkInput || '');
  const [bulkStatus, setBulkStatus] = useState('');
  const [suggestions, setSuggestions] = useState<CinemaSuggestion[]>([]);
  const [suggestionApplied, setSuggestionApplied] = useState(false);
  const [formStatus, setFormStatus] = useState('');
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [dateModalMode, setDateModalMode] = useState<'start' | 'finish' | null>(null);
  const [dateModalItemId, setDateModalItemId] = useState<string | null>(null);
  const [dateModalValue, setDateModalValue] = useState('');
  useEffect(() => {
    saveJson(SINEMA_LIST_KEY, items);
  }, [items]);
  useEffect(() => {
    saveJson(SINEMA_DRAFT_KEY, { title, category, year, duration, genre, imdbRating, coverUrl, noteInput, statusInput, personalRatingInput, isFavoriteInput, wouldRevisitInput, bulkInput, showForm });
  }, [bulkInput, category, coverUrl, duration, genre, imdbRating, isFavoriteInput, noteInput, personalRatingInput, showForm, statusInput, title, wouldRevisitInput, year]);

  const genreFilters = useMemo(() => {
    const tokens = new Set<string>(['Tümü']);
    items.forEach((item) => {
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => tokens.add(token));
    });
    return Array.from(tokens);
  }, [items]);

  const { statusCounts, categoryCounts, genreCounts } = useMemo(() => {
    const nextStatusCounts: Record<string, number> = { 'Tümü': items.length };
    const nextCategoryCounts: Record<string, number> = { 'Tümü': items.length, Film: 0, Dizi: 0 };
    const nextGenreCounts: Record<string, number> = { 'Tümü': items.length };
    ['İzleyeceğim', 'İzliyorum', 'İzledim'].forEach((status) => { nextStatusCounts[status] = 0; });
    items.forEach((item) => {
      nextStatusCounts[item.status] = (nextStatusCounts[item.status] || 0) + 1;
      nextCategoryCounts[item.category] = (nextCategoryCounts[item.category] || 0) + 1;
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => {
        nextGenreCounts[token] = (nextGenreCounts[token] || 0) + 1;
      });
    });
    return { statusCounts: nextStatusCounts, categoryCounts: nextCategoryCounts, genreCounts: nextGenreCounts };
  }, [items]);

  const liveCinemaCounts = useMemo(() => {
    const allFilterLabel = genreFilters[0] || 'all';
    const searchMatches = (item: CinemaItem) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [item.title, item.year, item.genre, item.duration, item.imdbRating].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    };
    const statusMatches = (item: CinemaItem) => statusFilter === allFilterLabel || item.status === statusFilter;
    const categoryMatches = (item: CinemaItem) => categoryFilter === allFilterLabel || item.category === categoryFilter;
    const genreMatches = (item: CinemaItem) => genreFilter === allFilterLabel || (item.genre || '').toLocaleLowerCase('tr-TR').includes(genreFilter.toLocaleLowerCase('tr-TR'));
    const nextStatusCounts: Record<string, number> = { [allFilterLabel]: 0 };
    Object.keys(statusCounts).forEach((key) => { nextStatusCounts[key] = nextStatusCounts[key] || 0; });
    const nextCategoryCounts: Record<string, number> = { [allFilterLabel]: 0, Film: 0, Dizi: 0 };
    const nextGenreCounts: Record<string, number> = { [allFilterLabel]: 0 };

    items.filter((item) => searchMatches(item) && categoryMatches(item) && genreMatches(item)).forEach((item) => {
      nextStatusCounts[allFilterLabel] += 1;
      nextStatusCounts[item.status] = (nextStatusCounts[item.status] || 0) + 1;
    });
    items.filter((item) => searchMatches(item) && statusMatches(item) && genreMatches(item)).forEach((item) => {
      nextCategoryCounts[allFilterLabel] += 1;
      nextCategoryCounts[item.category] = (nextCategoryCounts[item.category] || 0) + 1;
    });
    items.filter((item) => searchMatches(item) && statusMatches(item) && categoryMatches(item)).forEach((item) => {
      nextGenreCounts[allFilterLabel] += 1;
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => {
        nextGenreCounts[token] = (nextGenreCounts[token] || 0) + 1;
      });
    });

    return { statusCounts: nextStatusCounts, categoryCounts: nextCategoryCounts, genreCounts: nextGenreCounts };
  }, [categoryFilter, genreFilter, genreFilters, items, search, statusCounts, statusFilter]);

  const filtered = [...items]
    .filter((item) => (statusFilter === 'Tümü' ? true : item.status === statusFilter))
    .filter((item) => (categoryFilter === 'Tümü' ? true : item.category === categoryFilter))
    .filter((item) => (genreFilter === 'Tümü' ? true : (item.genre || '').toLocaleLowerCase('tr-TR').includes(genreFilter.toLocaleLowerCase('tr-TR'))))
    .filter((item) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [item.title, item.year, item.genre, item.duration, item.imdbRating].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'tr');
      if (sortBy === 'imdbDesc') return Number(b.imdbRating || 0) - Number(a.imdbRating || 0);
      if (sortBy === 'imdbAsc') return Number(a.imdbRating || 0) - Number(b.imdbRating || 0);
      if (sortBy === 'yearDesc') return Number((b.year || '').match(/\d{4}/)?.[0] || 0) - Number((a.year || '').match(/\d{4}/)?.[0] || 0);
      if (sortBy === 'yearAsc') return Number((a.year || '').match(/\d{4}/)?.[0] || 0) - Number((b.year || '').match(/\d{4}/)?.[0] || 0);
      if (sortBy === 'personalDesc') return Number(b.personalRating || 0) - Number(a.personalRating || 0) || (b.createdAt - a.createdAt);
      if (sortBy === 'favoriteFirst') return Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) || (b.createdAt - a.createdAt);
      if (sortBy === 'rewatchFirst') return Number(Boolean(b.wouldRevisit)) - Number(Boolean(a.wouldRevisit)) || (b.createdAt - a.createdAt);
      return b.createdAt - a.createdAt;
    });

  const clearEntryForm = () => {
    setTitle('');
    setCategory('Film');
    setYear('');
    setDuration('');
    setGenre('');
    setImdbRating('');
    setCoverUrl('');
    setNoteInput('');
    setStatusInput('İzleyeceğim');
    setPersonalRatingInput('');
    setIsFavoriteInput(false);
    setWouldRevisitInput(false);
    setEditingId(null);
    setSuggestions([]);
    setSuggestionApplied(false);
    setFormStatus('');
  };

  const resetForm = () => {
    clearEntryForm();
    setEntryFormMode('quick');
  };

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

  const isDuplicate = (candidateTitle: string, candidateYear?: string, candidateCategory?: CinemaItem['category']) =>
    items.some((item) => item.id !== editingId && item.title.toLocaleLowerCase('tr-TR') === candidateTitle.toLocaleLowerCase('tr-TR') && (item.year || '') === (candidateYear || '') && item.category === candidateCategory);

  const saveItem = () => {
    const normalized = normalizeCinemaItem({
      id: editingId || `${Date.now()}`,
      title,
      category,
      year,
      duration,
      genre,
      imdbRating,
      coverUrl,
      note: noteInput,
      status: statusInput,
      personalRating: normalizePersonalRating(personalRatingInput),
      isFavorite: isFavoriteInput,
      wouldRevisit: wouldRevisitInput,
      createdAt: editingId ? items.find((item) => item.id === editingId)?.createdAt || Date.now() : Date.now(),
      startedAt: editingId ? items.find((item) => item.id === editingId)?.startedAt : undefined,
      finishedAt: editingId ? items.find((item) => item.id === editingId)?.finishedAt : undefined,
    });
    if (!normalized) {
      setFormStatus('Lütfen film veya dizi adını girin.');
      return;
    }
    if (isDuplicate(normalized.title, normalized.year, normalized.category)) {
      setFormStatus('Aynı isim, yıl ve kategori ile başka bir kayıt zaten var.');
      return;
    }
    setItems((prev) => editingId ? prev.map((item) => item.id === editingId ? normalized : item) : [normalized, ...prev]);
    resetForm();
    setShowForm(false);
    setFormStatus('Kayıt güncellendi.');
  };

  const updateItemPreferences = (id: string, patch: Omit<Partial<CinemaItem>, 'personalRating'> & { personalRating?: string | number }) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? normalizeCinemaItem({ ...item, ...patch } as Partial<CinemaItem>) || item : item))
    );
  };

  const commitInlineRating = (id: string) => {
    const target = items.find((item) => item.id === id);
    if (!target) return;
    if (target.status === 'İzleyeceğim') {
      setListRatingDrafts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const nextValue = listRatingDrafts[id] ?? (target.personalRating ? String(target.personalRating) : '');
    updateItemPreferences(id, { personalRating: nextValue });
    setListRatingDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const getInlineRatingValue = (item: CinemaItem) => listRatingDrafts[item.id] ?? (item.personalRating ? String(item.personalRating) : '');

  const compareCinemaSuggestionBySort = (a: CinemaSuggestion, b: CinemaSuggestion, mode: CinemaSuggestionSort) => {
    if (mode === 'imdbDesc') return Number(b.imdbScore || 0) - Number(a.imdbScore || 0);
    if (mode === 'imdbAsc') return Number(a.imdbScore || 0) - Number(b.imdbScore || 0);
    if (mode === 'yearDesc') return Number(b.yearSort || 0) - Number(a.yearSort || 0);
    if (mode === 'yearAsc') return Number(a.yearSort || 0) - Number(b.yearSort || 0);
    if (mode === 'title') return a.title.localeCompare(b.title, 'tr');
    return 0;
  };

  const sortCinemaSuggestions = (rows: CinemaSuggestion[], mode = suggestionSort, stack = suggestionSortStack) => {
    const next = [...rows];
    const activeSorts = stack.length ? stack : [mode];
    return next.sort((a, b) => {
      for (const sortMode of activeSorts) {
        const result = compareCinemaSuggestionBySort(a, b, sortMode);
        if (result !== 0) return result;
      }
      return Number(b.imdbScore || 0) - Number(a.imdbScore || 0) || Number(b.yearSort || 0) - Number(a.yearSort || 0);
    });
  };

  const displayedSuggestions = useMemo(() => sortCinemaSuggestions(suggestions), [suggestionSort, suggestionSortStack, suggestions]);

  const cinemaDiscoverGenreOptions = useMemo(() => {
    const baseGenres = ['Tümü', 'Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Drama', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War'];
    const fromSuggestions = suggestions.flatMap((item) => (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean));
    return Array.from(new Set([...baseGenres, ...fromSuggestions]));
  }, [suggestions]);

  const loadSuggestions = async (forcedQuery?: string, forcedCategory?: 'Tümü' | CinemaItem['category']) => {
    const q = (forcedQuery || title).trim();
    if (q.length < 2) {
      setFormStatus('Öneri için en az 2 karakter yazın.');
      return;
    }
    if (!OMDB_API_URL) {
      setFormStatus('Film önerileri bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    try {
      setFormStatus('');
      const response = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ s: q }).toString()}`);
      const payload = await response.json();
      const rows = Array.isArray(payload?.Search) ? payload.Search : [];
      const mapped: CinemaSuggestion[] = rows.slice(0, 12).map((row: { imdbID: string; Title: string; Year?: string; Poster?: string; Type?: string }) => ({
        id: row.imdbID,
        title: row.Title,
        year: row.Year,
        poster: normalizeUrl(row.Poster === 'N/A' ? undefined : row.Poster),
        type: row.Type === 'series' ? 'Dizi' : 'Film',
        yearSort: Number(String(row.Year || '').match(/\d{4}/)?.[0] || 0),
      })).filter((item: CinemaSuggestion) => !forcedCategory || forcedCategory === 'Tümü' || item.type === forcedCategory);
      const enriched = await Promise.all(mapped.map(async (item) => {
        try {
          const detailResponse = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ i: item.id }).toString()}`);
          const detail = await detailResponse.json();
          const imdbRatingValue = typeof detail?.imdbRating === 'string' && detail.imdbRating !== 'N/A' ? detail.imdbRating : undefined;
          const detailYear = typeof detail?.Year === 'string' ? detail.Year : item.year;
          const detailGenre = typeof detail?.Genre === 'string' && detail.Genre !== 'N/A' ? detail.Genre : undefined;
          return {
            ...item,
            year: detailYear || item.year,
            genre: detailGenre,
            poster: item.poster || normalizeUrl(detail?.Poster === 'N/A' ? undefined : detail?.Poster),
            imdbRating: imdbRatingValue,
            imdbScore: Number(imdbRatingValue || 0),
            yearSort: Number(String(detailYear || item.year || '').match(/\d{4}/)?.[0] || item.yearSort || 0),
          };
        } catch {
          return item;
        }
      }));
      const dedupedSuggestions: CinemaSuggestion[] = [];
      const seenSuggestionIds = new Set<string>();
      enriched.forEach((item: CinemaSuggestion) => {
        if (seenSuggestionIds.has(item.id)) return;
        seenSuggestionIds.add(item.id);
        dedupedSuggestions.push(item);
      });
      setSuggestions(sortCinemaSuggestions(dedupedSuggestions));
      setFormStatus(mapped.length === 0 ? 'Sonuç bulunamadı.' : `${dedupedSuggestions.length} öneri listelendi.`);
    } catch {
      setFormStatus('Öneriler alınamadı. API veya bağlantıyı kontrol edin.');
    }
  };

  const loadDiscoverSuggestions = async (ids: string[], forcedCategory?: 'Tümü' | CinemaItem['category']) => {
    if (!OMDB_API_URL) {
      setFormStatus('Film önerileri bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    try {
      setFormStatus('');
      const uniqueIds = Array.from(new Set(ids)).slice(0, 12);
      const enriched: Array<CinemaSuggestion | null> = await Promise.all(uniqueIds.map(async (id) => {
        try {
          const detailResponse = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ i: id }).toString()}`);
          const detail = await detailResponse.json();
          const type = detail?.Type === 'series' ? 'Dizi' : 'Film';
          if (forcedCategory && forcedCategory !== 'Tümü' && type !== forcedCategory) return null;
          const imdbRatingValue = typeof detail?.imdbRating === 'string' && detail.imdbRating !== 'N/A' ? detail.imdbRating : undefined;
          const yearValue = typeof detail?.Year === 'string' ? detail.Year : undefined;
          const genreValue = typeof detail?.Genre === 'string' && detail.Genre !== 'N/A' ? detail.Genre : undefined;
          return {
            id,
            title: String(detail?.Title || id),
            year: yearValue,
            genre: genreValue,
            poster: normalizeUrl(detail?.Poster === 'N/A' ? undefined : detail?.Poster),
            type,
            imdbRating: imdbRatingValue,
            imdbScore: Number(imdbRatingValue || 0),
            yearSort: Number(String(yearValue || '').match(/\d{4}/)?.[0] || 0),
          } satisfies CinemaSuggestion;
        } catch {
          return null;
        }
      }));
      const rows = enriched.filter((item): item is CinemaSuggestion => item !== null);
      setSuggestions(sortCinemaSuggestions(rows));
      setFormStatus(rows.length === 0 ? 'Keşif için sonuç bulunamadı.' : `${rows.length} kaliteli öneri listelendi.`);
    } catch {
      setFormStatus('Keşif önerileri alınamadı. API veya bağlantıyı kontrol edin.');
    }
  };

  const loadTmdbDiscoverSuggestions = async (overrides: Partial<{
    type: 'Tümü' | CinemaItem['category'];
    genre: string;
    sort: CinemaSuggestionSort;
    sortStack: CinemaSuggestionSort[];
    minImdb: string;
    yearFrom: string;
    yearTo: string;
  }> = {}) => {
    if (!TMDB_DISCOVER_API_URL) {
      setFormStatus('Keşfet için TMDb endpoint tanımlı değil.');
      return;
    }
    const typeValue = overrides.type || suggestionTypeFilter;
    const genreValue = overrides.genre || suggestionGenreFilter;
    const sortValue = overrides.sort || suggestionSort;
    const sortStackValue = overrides.sortStack ?? suggestionSortStack;
    const apiSortValue = sortStackValue[0] || sortValue;
    const useTrending = sortStackValue.includes('trending') || apiSortValue === 'trending';
    const minImdbValue = overrides.minImdb ?? suggestionMinImdb;
    const yearFromValue = overrides.yearFrom ?? suggestionYearFrom;
    const yearToValue = overrides.yearTo ?? suggestionYearTo;
    const mediaTypes: Array<'movie' | 'tv'> = typeValue === 'Tümü' ? ['movie', 'tv'] : [typeValue === 'Dizi' ? 'tv' : 'movie'];
    const getSortParam = (mediaType: 'movie' | 'tv') => {
      const sortMap: Record<CinemaSuggestionSort, string> = {
        relevance: 'popularity.desc',
        trending: 'popularity.desc',
        imdbDesc: 'vote_average.desc',
        imdbAsc: 'vote_average.asc',
        yearDesc: mediaType === 'tv' ? 'first_air_date.desc' : 'primary_release_date.desc',
        yearAsc: mediaType === 'tv' ? 'first_air_date.asc' : 'primary_release_date.asc',
        title: mediaType === 'tv' ? 'name.asc' : 'title.asc',
      };
      return sortMap[apiSortValue];
    };
    const getGenreMap = (mediaType: 'movie' | 'tv') => mediaType === 'tv' ? tmdbTvGenreIds : tmdbMovieGenreIds;
    const getGenreName = (mediaType: 'movie' | 'tv', id: number) =>
      Object.entries(getGenreMap(mediaType)).find(([, genreId]) => genreId === id)?.[0];

    const buildParams = (mediaType: 'movie' | 'tv', page: number) => {
      const params = new URLSearchParams({
        mediaType,
        language: 'en-US',
        sortBy: getSortParam(mediaType),
        minVotes: apiSortValue === 'yearDesc' || yearFromValue ? '40' : mediaType === 'tv' ? '100' : '300',
        page: String(page),
      });
      if (useTrending) params.set('mode', 'trending');
      const genreIds = getGenreMap(mediaType);
      if (genreValue !== 'Tümü' && genreIds[genreValue]) params.set('genreId', String(genreIds[genreValue]));
      if (minImdbValue.trim()) params.set('minVote', minImdbValue.trim());
      if (yearFromValue.trim()) params.set('yearFrom', yearFromValue.trim());
      if (yearToValue.trim()) params.set('yearTo', yearToValue.trim());
      return params;
    };

    try {
      setFormStatus('');
      const responses = await Promise.all(mediaTypes.flatMap((mediaType) => [1, 2].map(async (page) => {
        const response = await fetchWithWorkerAuth(`${TMDB_DISCOVER_API_URL}?${buildParams(mediaType, page).toString()}`);
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.message || `TMDb keşif isteği başarısız (${response.status}).`);
        }
        return { mediaType, rows: Array.isArray(payload?.results) ? payload.results : [] };
      })));
      const mapped = responses.flatMap(({ mediaType, rows }) => rows.map((row: { id?: number; title?: string; name?: string; original_title?: string; original_name?: string; release_date?: string; first_air_date?: string; poster_path?: string; vote_average?: number; genre_ids?: number[] }) => {
        const yearValue = String(row.release_date || row.first_air_date || '').slice(0, 4);
        const genreNames = Array.isArray(row.genre_ids)
          ? Array.from(new Set(row.genre_ids.map((id) => getGenreName(mediaType, id)).filter(Boolean)))
          : [];
        return {
          id: `tmdb-${mediaType}-${row.id}`,
          source: 'tmdb',
          title: String(row.title || row.name || row.original_title || row.original_name || ''),
          year: yearValue || undefined,
          poster: row.poster_path ? `https://image.tmdb.org/t/p/w342${row.poster_path}` : undefined,
          type: mediaType === 'tv' ? 'Dizi' : 'Film',
          genre: genreNames.join(', '),
          imdbRating: typeof row.vote_average === 'number' ? row.vote_average.toFixed(1) : undefined,
          imdbScore: typeof row.vote_average === 'number' ? row.vote_average : 0,
          yearSort: Number(yearValue || 0),
        } satisfies CinemaSuggestion;
      })).filter((item: CinemaSuggestion) => {
        if (!item.title) return false;
        if (!useTrending) return true;
        const minImdb = Number(minImdbValue);
        const fromYear = Number(yearFromValue);
        const toYear = Number(yearToValue);
        if (genreValue !== 'Tümü' && !(item.genre || '').split(',').map((token) => token.trim()).includes(genreValue)) return false;
        if (Number.isFinite(minImdb) && minImdb > 0 && Number(item.imdbScore || 0) < minImdb) return false;
        if (Number.isFinite(fromYear) && fromYear > 0 && Number(item.yearSort || 0) < fromYear) return false;
        if (Number.isFinite(toYear) && toYear > 0 && Number(item.yearSort || 0) > toYear) return false;
        return true;
      });
      const deduped = Array.from(new Map(mapped.map((item) => [item.id, item])).values());
      const nextSuggestions = sortCinemaSuggestions(deduped, apiSortValue, sortStackValue).slice(0, 40);
      setSuggestions(nextSuggestions);
      setFormStatus(nextSuggestions.length === 0 ? 'Bu filtrelerle keşif sonucu bulunamadı.' : `${nextSuggestions.length} TMDb önerisi listelendi.`);
    } catch (error) {
      setSuggestions([]);
      setFormStatus(error instanceof Error ? error.message : 'TMDb keşif sonuçları alınamadı. API veya bağlantıyı kontrol edin.');
    }
  };

  type CinemaDiscoverControls = Partial<{
    type: 'Tümü' | CinemaItem['category'];
    genre: string;
    sort: CinemaSuggestionSort;
    sortStack: CinemaSuggestionSort[];
    minImdb: string;
    yearFrom: string;
    yearTo: string;
  }>;

  const applyCinemaDiscoverControls = (overrides: CinemaDiscoverControls = {}) => {
    const next = {
      type: overrides.type ?? suggestionTypeFilter,
      genre: overrides.genre ?? suggestionGenreFilter,
      sort: overrides.sort ?? suggestionSort,
      sortStack: overrides.sortStack ?? suggestionSortStack,
      minImdb: overrides.minImdb ?? suggestionMinImdb,
      yearFrom: overrides.yearFrom ?? suggestionYearFrom,
      yearTo: overrides.yearTo ?? suggestionYearTo,
    };
    setSuggestionTypeFilter(next.type);
    setSuggestionGenreFilter(next.genre);
    setSuggestionSort(next.sort);
    setSuggestionSortStack(next.sortStack);
    setSuggestionMinImdb(next.minImdb);
    setSuggestionYearFrom(next.yearFrom);
    setSuggestionYearTo(next.yearTo);
    void loadTmdbDiscoverSuggestions(next);
  };

  const addCinemaSuggestionSort = (sort: CinemaSuggestionSort) => {
    if (sort === 'relevance') return;
    const nextStack = [sort, ...suggestionSortStack.filter((item) => item !== sort)];
    applyCinemaDiscoverControls({ sort, sortStack: nextStack });
  };

  const removeCinemaSuggestionSort = (sort: CinemaSuggestionSort) => {
    const nextStack = suggestionSortStack.filter((item) => item !== sort);
    applyCinemaDiscoverControls({ sort: nextStack[0] || 'relevance', sortStack: nextStack });
  };

  const applySuggestion = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setShowForm(true);
    setTitle(suggestion.title);
    setCategory(suggestion.type);
    setYear(suggestion.year || '');
    if (suggestion.genre) setGenre(suggestion.genre);
    if (suggestion.imdbRating) setImdbRating(suggestion.imdbRating);
    if (suggestion.poster) setCoverUrl(suggestion.poster);
    setEntryFormMode('detail');
    setSuggestionApplied(true);
    if (suggestion.source === 'tmdb') return;
    try {
      if (!OMDB_API_URL) return;
      const detailResponse = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ i: id }).toString()}`);
      const detail = await detailResponse.json();
      if (typeof detail?.Genre === 'string' && detail.Genre !== 'N/A') setGenre(detail.Genre);
      if (suggestion.type === 'Dizi') {
        if (typeof detail?.totalSeasons === 'string' && detail.totalSeasons !== 'N/A') {
          setDuration(normalizeDurationByCategory(detail.totalSeasons, 'Dizi') || `${detail.totalSeasons} sezon`);
        }
      } else if (typeof detail?.Runtime === 'string' && detail.Runtime !== 'N/A') {
        setDuration(normalizeDurationByCategory(detail.Runtime, suggestion.type) || detail.Runtime);
      }
      if (typeof detail?.imdbRating === 'string' && detail.imdbRating !== 'N/A') setImdbRating(detail.imdbRating);
      if (typeof detail?.Poster === 'string' && detail.Poster !== 'N/A') setCoverUrl(normalizeUrl(detail.Poster) || '');
      setFormStatus('Detaylar forma işlendi.');
    } catch {
      setFormStatus('Kapak geldi ama detaylar alınamadı.');
    }
  };

  const parseBulkLine = (line: string): CinemaItem | null => normalizeCinemaItem({
    id: `${Date.now()}-${Math.random()}`,
    ...(() => {
      const parts = line.split(/\s*[|\t;]\s*/).map((part) => part.trim());
      const normalizedCategory = parts[1] === 'Dizi' ? 'Dizi' : 'Film';
      const normalizedStatus = parts[6] === 'İzliyorum' || parts[6] === 'İzledim' ? parts[6] : 'İzleyeceğim';
      return {
        title: parts[0],
        category: normalizedCategory,
        year: parts[2],
        duration: parts[3],
        genre: parts[4],
        imdbRating: parts[5],
        status: normalizedStatus,
        coverUrl: parts[7],
        note: parts[8],
        createdAt: Date.now(),
      };
    })(),
  });

  const handleBulkImport = () => {
    const parsedItems = bulkInput.split('\n').map((line) => parseBulkLine(line)).filter((item): item is CinemaItem => item !== null);
    if (parsedItems.length === 0) {
      setBulkStatus('İçe aktarılacak satır bulunamadı.');
      return;
    }
    const existingKeys = new Set(items.map((item) => `${item.title.toLocaleLowerCase('tr-TR')}|${item.year || ''}|${item.category}`));
    const uniqueItems = parsedItems.filter((item) => !existingKeys.has(`${item.title.toLocaleLowerCase('tr-TR')}|${item.year || ''}|${item.category}`));
    setItems((prev) => [...uniqueItems, ...prev]);
    setBulkInput('');
    setBulkStatus(`${uniqueItems.length} kayıt eklendi.`);
  };

  const handleBulkDeleteFiltered = () => {
    if (filtered.length === 0) return;
    if (!window.confirm(`${filtered.length} kaydı silmek istediğinize emin misiniz?`)) return;
    appendArchiveItems(...filtered.map((item) => createArchiveItem({
      source: 'cinema',
      reason: 'deleted',
      title: item.title,
      description: `${item.category}${item.year ? ` • ${item.year}` : ''}`,
      originalId: item.id,
      payload: item,
    })));
    const filteredIds = new Set(filtered.map((item) => item.id));
    setItems((prev) => prev.filter((item) => !filteredIds.has(item.id)));
  };

  const handleBulkDeleteAll = () => {
    if (items.length === 0) return;
    if (!window.confirm(`Listedeki ${items.length} kaydı silmek istediğinize emin misiniz?`)) return;
    appendArchiveItems(...items.map((item) => createArchiveItem({
      source: 'cinema',
      reason: 'deleted',
      title: item.title,
      description: `${item.category}${item.year ? ` • ${item.year}` : ''}`,
      originalId: item.id,
      payload: item,
    })));
    setItems([]);
    setGenreFilter('Tümü');
    setStatusFilter('Tümü');
    setCategoryFilter('Tümü');
    setSearch('');
  };

  const handleExport = async () => {
    const payload = filtered.map((item) => [item.title, item.category, item.year || '', item.duration || '', item.genre || '', item.imdbRating || '', item.status, item.coverUrl || '', item.note || ''].join(' | ')).join('\n');
    await copyText(payload);
    downloadTextFile(`sinema-export-${Date.now()}.txt`, payload);
  };
  const handleMarkStarted = (id: string) => {
    const item = items.find((entry) => entry.id === id);
    if (item?.startedAt) {
      setItems((prev) => prev.map((entry) => entry.id === id ? normalizeCinemaItem({ ...entry, startedAt: undefined, finishedAt: undefined, status: 'İzleyeceğim' }) || entry : entry));
      return;
    }
    setDateModalMode('start');
    setDateModalItemId(id);
    setDateModalValue(timestampToInputValue(item?.startedAt || Date.now()));
    setDateModalOpen(true);
  };

  const handleMarkFinished = (id: string) => {
    const item = items.find((entry) => entry.id === id);
    if (item?.finishedAt) {
      setItems((prev) => prev.map((entry) => entry.id === id ? normalizeCinemaItem({ ...entry, finishedAt: undefined, status: entry.startedAt ? 'İzliyorum' : 'İzleyeceğim' }) || entry : entry));
      return;
    }
    setDateModalMode('finish');
    setDateModalItemId(id);
    setDateModalValue(timestampToInputValue(item?.finishedAt || Date.now()));
    setDateModalOpen(true);
  };

  const applyPickedCinemaDate = () => {
    const pickedTimestamp = inputValueToTimestamp(dateModalValue);
    if (!dateModalItemId || !dateModalMode || !pickedTimestamp) {
      setDateModalOpen(false);
      return;
    }
    setItems((prev) => prev.map((item) => {
      if (item.id !== dateModalItemId) return item;
      if (dateModalMode === 'start') {
        return normalizeCinemaItem({
          ...item,
          startedAt: pickedTimestamp,
          finishedAt: item.finishedAt && item.finishedAt < pickedTimestamp ? pickedTimestamp : item.finishedAt,
          status: item.status === 'İzleyeceğim' ? 'İzliyorum' : item.status,
        }) || item;
      }
      return normalizeCinemaItem({
        ...item,
        startedAt: item.startedAt,
        finishedAt: pickedTimestamp,
        status: 'İzledim',
      }) || item;
    }));
    setDateModalOpen(false);
    setDateModalMode(null);
    setDateModalItemId(null);
  };

  const watchLaterCount = items.filter((item) => item.status === 'İzleyeceğim').length;
  const watchingCount = items.filter((item) => item.status === 'İzliyorum').length;
  const watchedCount = items.filter((item) => item.status === 'İzledim').length;

  const cycleCinemaStatus = (id: string) => {
    setItems((prev) => prev.map((item) => {
      if (item.id !== id) return item;
      return normalizeCinemaItem({ ...item, status: nextCinemaStatus(item.status) }) || item;
    }));
  };

  const discoverCinemaSuggestion = async () => {
    if (suggestions.length > 0) {
      setSuggestions([]);
      setFormStatus('');
      return;
    }
    setTitle('');
    setSuggestionTypeFilter(categoryFilter);
    setSuggestionGenreFilter(genreFilter !== 'Tümü' ? genreFilter : 'Tümü');
    await loadTmdbDiscoverSuggestions({ type: categoryFilter, genre: genreFilter !== 'Tümü' ? genreFilter : 'Tümü' });
  };

  const deleteCinemaItem = (item: CinemaItem) => {
    appendArchiveItems(createArchiveItem({
      source: 'cinema',
      reason: 'deleted',
      title: item.title,
      description: `${item.category}${item.year ? ` • ${item.year}` : ''}`,
      originalId: item.id,
      payload: item,
    }));
    setItems((prev) => prev.filter((row) => row.id !== item.id));
  };

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Toplam kayıt</span>
          <strong>{items.length}</strong>
          <small>Film ve dizi arşivi birlikte sayılır</small>
        </div>
        <div className="utility-summary-card">
          <span>İzlenecek</span>
          <strong>{watchLaterCount + watchingCount}</strong>
          <small>{watchingCount} tanesi aktif takipte</small>
        </div>
        <div className="utility-summary-card">
          <span>Tamamlanan</span>
          <strong>{watchedCount}</strong>
          <small>İzledim durumuna alınmış kayıtlar</small>
        </div>
      </div>
      <div className="card">
        <div className="media-toolbar">
          <button className="primary-btn toolbar-btn-primary" onClick={() => {
            if (showForm) {
              resetForm();
              setShowForm(false);
              return;
            }
            setEntryFormMode('quick');
            setShowForm(true);
          }}>
            {showForm ? 'Yeni Kayıt Bölümünü Kapat' : 'Yeni Kayıt'}
          </button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={() => void discoverCinemaSuggestion()}>{suggestions.length > 0 ? 'Keşfi Kapat' : 'Keşfet'}</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleExport} disabled={filtered.length === 0}>Dışa Aktar</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0}>Filtredekileri Sil</button>
          <button className="danger-btn toolbar-btn-danger" onClick={handleBulkDeleteAll} disabled={items.length === 0}>Tümünü Sil</button>
        </div>
        {!showForm && suggestions.length === 0 && formStatus ? <div className="muted">{formStatus}</div> : null}
        {showForm ? (
          <div className="list-wrap">
            <div className="chips-row filter-chip-row">
              <button type="button" className={entryFormMode === 'quick' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('quick')}>Hızlı Ekle</button>
              <button type="button" className={entryFormMode === 'detail' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('detail')}>Detaylı</button>
              <button type="button" className={entryFormMode === 'bulk' ? 'filter-chip active' : 'filter-chip'} onClick={() => setEntryFormMode('bulk')}>Toplu</button>
            </div>
            {entryFormMode === 'quick' ? (
              <div className="row wrap">
                <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Film/Dizi adı" />
                <select className="text-input slim" value={category} onChange={(event) => setCategory(event.target.value as CinemaItem['category'])}><option value="Film">Film</option><option value="Dizi">Dizi</option></select>
                <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as CinemaItem['status'])}><option value="İzleyeceğim">İzleyeceğim</option><option value="İzliyorum">İzliyorum</option><option value="İzledim">İzledim</option></select>
                <button type="button" className={isFavoriteInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setIsFavoriteInput((current) => !current)}>Favori</button>
                {statusInput !== 'İzleyeceğim' ? <button type="button" className={wouldRevisitInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setWouldRevisitInput((current) => !current)}>Tekrar İzlerim</button> : null}
                {statusInput !== 'İzleyeceğim' ? <input className="text-input slim" value={personalRatingInput} onChange={(event) => setPersonalRatingInput(event.target.value)} placeholder="Puan (8.1)" inputMode="decimal" /> : null}
                <button type="button" className="secondary-btn" onClick={() => void loadSuggestions()}>Film Bul</button>
                <button type="button" className="primary-btn" onClick={saveItem}>{editingId ? 'Kaydet' : 'Ekle'}</button>
              </div>
            ) : null}
            {entryFormMode === 'detail' ? (
              <>
                <div className="row wrap">
                  <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Film/Dizi adı" />
                  <select className="text-input slim" value={category} onChange={(event) => setCategory(event.target.value as CinemaItem['category'])}><option value="Film">Film</option><option value="Dizi">Dizi</option></select>
                  <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as CinemaItem['status'])}><option value="İzleyeceğim">İzleyeceğim</option><option value="İzliyorum">İzliyorum</option><option value="İzledim">İzledim</option></select>
                  <input className="text-input slim" value={year} onChange={(event) => setYear(event.target.value)} placeholder={category === 'Dizi' ? 'Yayın aralığı' : 'Yıl'} />
                  <input className="text-input slim" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder={category === 'Dizi' ? 'Sezon (3 sezon)' : 'Süre (1h 30min)'} />
                  <input className="text-input slim" value={genre} onChange={(event) => setGenre(event.target.value)} placeholder="Tür" />
                  <input className="text-input slim" value={imdbRating} onChange={(event) => setImdbRating(event.target.value)} placeholder="IMDb" />
                  <input className="text-input slim" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="Kapak URL" />
                  <textarea className="editor mini-editor" value={noteInput} onChange={(event) => setNoteInput(event.target.value)} placeholder="Not: kim önerdi, neden eklendi, aklında kalan..." />
                  <button type="button" className={isFavoriteInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setIsFavoriteInput((current) => !current)}>Favori</button>
                  {statusInput !== 'İzleyeceğim' ? <button type="button" className={wouldRevisitInput ? 'filter-chip active' : 'filter-chip'} onClick={() => setWouldRevisitInput((current) => !current)}>Tekrar İzlerim</button> : null}
                  {statusInput !== 'İzleyeceğim' ? <input className="text-input slim" value={personalRatingInput} onChange={(event) => setPersonalRatingInput(event.target.value)} placeholder="Puan (8.1)" inputMode="decimal" /> : null}
                  <button type="button" className="secondary-btn" onClick={() => void loadSuggestions()}>Film Bul</button>
                  <button type="button" className="primary-btn" onClick={saveItem}>{editingId ? 'Kaydet' : 'Ekle'}</button>
                </div>
              </>
            ) : null}
            {entryFormMode !== 'bulk' && suggestionApplied ? (
              <div className="row wrap" style={{ gap: 8, alignItems: 'center', marginTop: 8 }}>
                <span className="muted">Öneriden dolduruldu.</span>
                <button type="button" className="secondary-btn" onClick={clearEntryForm}>Temizle</button>
              </div>
            ) : null}
            {entryFormMode === 'bulk' ? (
              <>
                <div className="panel-title">PC’den Toplu Ekle</div>
                <textarea className="editor short-editor" value={bulkInput} onChange={(event) => setBulkInput(event.target.value)} placeholder="Ad | Film/Dizi | Yıl | Süre | Tür | IMDb | Durum | KapakURL | Not" />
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
      {suggestions.length > 0 ? (
        <div className="card discover-card">
          <div className="panel-title">Keşfet</div>
          <div className="suggestion-control-panel">
            <div className="suggestion-control-grid">
              <select className="text-input slim" value={suggestionSort} onChange={(event) => addCinemaSuggestionSort(event.target.value as CinemaSuggestionSort)}>
                <option value="relevance">Öneri sırası</option>
                <option value="trending">Gündemdekiler</option>
                <option value="imdbDesc">TMDb yüksek → düşük</option>
                <option value="imdbAsc">TMDb düşük → yüksek</option>
                <option value="yearDesc">Yeni çıkan → eski</option>
                <option value="yearAsc">Eski → yeni</option>
                <option value="title">Ada göre</option>
              </select>
              <select className="text-input slim" value={suggestionTypeFilter} onChange={(event) => applyCinemaDiscoverControls({ type: event.target.value as typeof suggestionTypeFilter })}>
                <option value="Tümü">Format: Tümü</option>
                <option value="Film">Sadece Film</option>
                <option value="Dizi">Sadece Dizi</option>
              </select>
              <select className="text-input slim" value={suggestionGenreFilter} onChange={(event) => applyCinemaDiscoverControls({ genre: event.target.value })}>
                {cinemaDiscoverGenreOptions.map((option) => <option key={option} value={option}>Tür: {option}</option>)}
              </select>
              <input className="text-input slim" value={suggestionMinImdb} onChange={(event) => setSuggestionMinImdb(event.target.value)} placeholder="Min TMDb" inputMode="decimal" />
              <input className="text-input slim" value={suggestionYearFrom} onChange={(event) => setSuggestionYearFrom(event.target.value)} placeholder="Yıl min" inputMode="numeric" />
              <input className="text-input slim" value={suggestionYearTo} onChange={(event) => setSuggestionYearTo(event.target.value)} placeholder="Yıl max" inputMode="numeric" />
              <button type="button" className="secondary-btn" onClick={() => applyCinemaDiscoverControls()}>Sonuçları getir</button>
            </div>
            <div className="row wrap suggestion-action-row">
              <button type="button" className="filter-chip" onClick={() => applyCinemaDiscoverControls({ sort: 'relevance', sortStack: [], type: 'Tümü', genre: 'Tümü', minImdb: '', yearFrom: '', yearTo: '' })}>Filtreleri sıfırla</button>
              <span className="muted">Sıralama chiplerinde soldaki önceliklidir; son seçtiğin sıralama başa geçer.</span>
            </div>
            {suggestionSortStack.length > 0 ? (
              <div className="chips-row filter-chip-row suggestion-sort-stack">
                {suggestionSortStack.map((sortMode) => (
                  <button key={sortMode} type="button" className="filter-chip active" onClick={() => removeCinemaSuggestionSort(sortMode)}>
                    {suggestionSortLabels[sortMode]} ×
                  </button>
                ))}
              </div>
            ) : null}
            <div className="muted">Listelenen öneri: {displayedSuggestions.length}</div>
          </div>
          <div className="suggestion-grid">
            {displayedSuggestions.map((suggestion) => (
              <button key={suggestion.id} className="suggestion-card" onClick={() => void applySuggestion(suggestion.id)}>
                {suggestion.poster ? <img src={suggestion.poster} alt={suggestion.title} className="mini-cover" /> : <div className="mini-cover fallback-cover">?</div>}
                <div>{suggestion.title}</div>
                <small className="muted">{[suggestion.year || suggestion.type, suggestion.genre, suggestion.imdbRating ? `${suggestion.source === 'tmdb' ? 'TMDb' : 'IMDb'} ${suggestion.imdbRating}` : ''].filter(Boolean).join(' • ')}</small>
              </button>
            ))}
            {displayedSuggestions.length === 0 ? <div className="empty-state compact">Bu filtrelerle öneri kalmadı.</div> : null}
          </div>
          {formStatus ? <div className="muted">{formStatus}</div> : null}
        </div>
      ) : null}
      <div className="card">
        <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ara..." />
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'İzleyeceğim', 'İzliyorum', 'İzledim'] as const).map((filter) => (
            <button key={filter} className={statusFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setStatusFilter(filter)}>{filter} ({liveCinemaCounts.statusCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'Film', 'Dizi'] as const).map((filter) => (
            <button key={filter} className={categoryFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCategoryFilter(filter)}>{filter} ({liveCinemaCounts.categoryCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {genreFilters.map((filter) => (
            <button key={filter} className={genreFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setGenreFilter(filter)}>{filter} ({liveCinemaCounts.genreCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="row wrap filter-sort-row">
          <select className="text-input slim" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
            <option value="newest">Eklenme: Yeni → Eski</option>
            <option value="oldest">Eklenme: Eski → Yeni</option>
            <option value="yearDesc">Yapım Yılı: Yeni → Eski</option>
            <option value="yearAsc">Yapım Yılı: Eski → Yeni</option>
            <option value="title">Ada Göre</option>
            <option value="imdbDesc">IMDb Yüksek → Düşük</option>
            <option value="imdbAsc">IMDb Düşük → Yüksek</option>
            <option value="personalDesc">Benim Puanım Yüksek</option>
            <option value="favoriteFirst">Favori Önce</option>
            <option value="rewatchFirst">Tekrar İzlerim Önce</option>
          </select>
        </div>
        <div className="list-wrap media-list">
          {filtered.map((item) => (
            <div key={item.id} className="list-item vertical cinema-card-item">
              <div className="row media-card-main">
                {item.coverUrl ? <img src={item.coverUrl} alt={item.title} className="cover-img" /> : <div className="cover-img fallback-cover typed-fallback"><ToolIcon name="movie" className="tool-icon" /><span>{item.category}</span></div>}
                <div className="meta-stack">
                  <strong>{item.title}</strong>
                  <div className="muted">{item.category} • {item.status} • {item.year || '-'}</div>
                  {item.personalRating || item.isFavorite || item.wouldRevisit ? (
                    <div className="chips-row" style={{ gap: 6, marginTop: 6 }}>
                      {item.personalRating ? <span className="chip">{item.personalRating}/10</span> : null}
                      {item.isFavorite ? <span className="chip">Favori</span> : null}
                      {item.status !== 'İzleyeceğim' && item.wouldRevisit ? <span className="chip">Tekrar İzlerim</span> : null}
                    </div>
                  ) : null}
                  <div className="row wrap" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                    {item.status === 'İzleyeceğim' ? (
                      <span className="muted">Puan için durum: İzliyorum / İzledim</span>
                    ) : (
                      <input
                        className="text-input slim"
                        style={{ maxWidth: 120 }}
                        inputMode="decimal"
                        placeholder="Puan (8.1)"
                        value={getInlineRatingValue(item)}
                        onChange={(event) => setListRatingDrafts((prev) => ({ ...prev, [item.id]: event.target.value }))}
                        onBlur={() => commitInlineRating(item.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    )}
                    <button type="button" className={item.isFavorite ? 'filter-chip active' : 'filter-chip'} onClick={() => updateItemPreferences(item.id, { isFavorite: !item.isFavorite })}>Favori</button>
                    {item.status !== 'İzleyeceğim' ? <button type="button" className={item.wouldRevisit ? 'filter-chip active' : 'filter-chip'} onClick={() => updateItemPreferences(item.id, { wouldRevisit: !item.wouldRevisit })}>Tekrar İzlerim</button> : null}
                  </div>
                  <div className="muted">{item.genre || '-'} • {item.duration || '-'} • IMDb {item.imdbRating || '-'}</div>
                  <div className="muted">Başlama: {formatTimestamp(item.startedAt)} • Bitiş: {formatTimestamp(item.finishedAt)}</div>
                  {item.note ? <div className="media-note-preview">{item.note}</div> : null}
                </div>
              </div>
              <div className="row wrap media-card-actions">
                <button className="secondary-btn action-btn-meta" onClick={() => setExpandedId((current) => current === item.id ? null : item.id)}>{expandedId === item.id ? 'Detayı Kapat' : 'Detay'}</button>
                <button className="secondary-btn action-btn-meta" onClick={() => { setSuggestionApplied(false); setEditingId(item.id); setEntryFormMode('detail'); setShowForm(true); setTitle(item.title); setCategory(item.category); setYear(item.year || ''); setDuration(item.duration || ''); setGenre(item.genre || ''); setImdbRating(item.imdbRating || ''); setCoverUrl(item.coverUrl || ''); setNoteInput(item.note || ''); setStatusInput(item.status); setPersonalRatingInput(item.personalRating ? String(item.personalRating) : ''); setIsFavoriteInput(Boolean(item.isFavorite)); setWouldRevisitInput(Boolean(item.wouldRevisit)); }}>Düzenle</button>
                <button className={`secondary-btn action-btn-main status-cycle-btn ${item.status === 'İzleyeceğim' ? 'is-waiting' : item.status === 'İzliyorum' ? 'is-active' : 'is-done'}`} onClick={() => cycleCinemaStatus(item.id)}>{item.status}</button>
                <button className={`${item.startedAt ? 'chip-action watching' : 'chip-action waiting'} action-btn-state`} onClick={() => handleMarkStarted(item.id)}>{item.startedAt ? 'Başlamayı Sil' : 'Başlama'}</button>
                <button className={`${item.finishedAt ? 'chip-action watched' : 'chip-action waiting'} action-btn-state`} onClick={() => handleMarkFinished(item.id)}>{item.finishedAt ? 'Bitişi Sil' : 'Bitiş'}</button>
                <button className="danger-btn action-btn-danger" onClick={() => { if (!window.confirm('Bu kaydı silmek istediğinize emin misiniz?')) return; deleteCinemaItem(item); }}>Sil</button>
              </div>
              {expandedId === item.id ? (
                <div className="media-detail-panel">
                  <textarea className="editor mini-editor" value={item.note || ''} onChange={(event) => updateItemPreferences(item.id, { note: event.target.value })} placeholder="Bu kayıtla ilgili not..." />
                  <div className="media-detail-grid">
                    <span>Eklenme: {formatTimestamp(item.createdAt)}</span>
                    <span>Yıl: {item.year || '-'}</span>
                    <span>Tür: {item.genre || '-'}</span>
                    <span>IMDb: {item.imdbRating || '-'}</span>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
          {filtered.length === 0 ? <div className="empty-state compact">Seçili filtrelerde kayıt bulunamadı.</div> : null}
        </div>
      </div>
      {dateModalOpen ? (
        <div className="inline-modal-overlay" onClick={() => setDateModalOpen(false)}>
          <div className="inline-modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>{dateModalMode === 'start' ? 'Başlama tarihini seç' : 'Bitiş tarihini seç'}</h3>
            <input className="text-input" type="datetime-local" value={dateModalValue} onChange={(event) => setDateModalValue(event.target.value)} />
            <div className="row wrap">
              <button className="secondary-btn" onClick={() => setDateModalOpen(false)}>Vazgeç</button>
              <button className="primary-btn" onClick={applyPickedCinemaDate}>Kaydet</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
