import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';
import { appendArchiveItems, createArchiveItem } from '../archive';

const averageNumeric = (values: Array<string | number | undefined>) => {
  const numbers = values.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
  if (numbers.length === 0) return '-';
  return (numbers.reduce((sum, value) => sum + value, 0) / numbers.length).toFixed(1);
};

const getTopToken = (tokens: string[]) => {
  const counts = new Map<string, number>();
  tokens.forEach((token) => counts.set(token, (counts.get(token) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '-';
};

export function SinemaPage() {
  type EntryFormMode = 'quick' | 'detail' | 'bulk';
  type CinemaSuggestion = { id: string; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi'; imdbRating?: string; imdbScore?: number; yearSort?: number };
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
  const [suggestionSort, setSuggestionSort] = useState<'relevance' | 'imdbDesc' | 'imdbAsc' | 'yearDesc' | 'yearAsc' | 'title'>('relevance');
  const [suggestionTypeFilter, setSuggestionTypeFilter] = useState<'Tümü' | CinemaItem['category']>('Tümü');
  const [suggestionMinImdb, setSuggestionMinImdb] = useState('');
  const [suggestionYearFrom, setSuggestionYearFrom] = useState('');
  const [suggestionYearTo, setSuggestionYearTo] = useState('');
  const [suggestionPosterOnly, setSuggestionPosterOnly] = useState(false);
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
    const nextStatusCounts: Record<string, number> = { Tümü: items.length };
    const nextCategoryCounts: Record<string, number> = { Tümü: items.length, Film: 0, Dizi: 0 };
    const nextGenreCounts: Record<string, number> = { Tümü: items.length };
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

  const averageImdb = averageNumeric(items.map((item) => item.imdbRating));
  const averagePersonalRating = averageNumeric(items.map((item) => item.personalRating));
  const topGenre = getTopToken(items.flatMap((item) => (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean)));
  const sortCinemaSuggestions = (rows: CinemaSuggestion[], mode = suggestionSort) => {
    const next = [...rows];
    if (mode === 'imdbDesc') return next.sort((a, b) => Number(b.imdbScore || 0) - Number(a.imdbScore || 0) || Number(b.yearSort || 0) - Number(a.yearSort || 0));
    if (mode === 'imdbAsc') return next.sort((a, b) => Number(a.imdbScore || 0) - Number(b.imdbScore || 0) || Number(b.yearSort || 0) - Number(a.yearSort || 0));
    if (mode === 'yearDesc') return next.sort((a, b) => Number(b.yearSort || 0) - Number(a.yearSort || 0) || Number(b.imdbScore || 0) - Number(a.imdbScore || 0));
    if (mode === 'yearAsc') return next.sort((a, b) => Number(a.yearSort || 0) - Number(b.yearSort || 0) || Number(b.imdbScore || 0) - Number(a.imdbScore || 0));
    if (mode === 'title') return next.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    return next;
  };

  const displayedSuggestions = useMemo(() => {
    const minImdb = Number(suggestionMinImdb);
    const fromYear = Number(suggestionYearFrom);
    const toYear = Number(suggestionYearTo);
    return sortCinemaSuggestions(
      suggestions.filter((item) => {
        if (suggestionTypeFilter !== 'Tümü' && item.type !== suggestionTypeFilter) return false;
        if (suggestionPosterOnly && !item.poster) return false;
        if (Number.isFinite(minImdb) && minImdb > 0 && Number(item.imdbScore || 0) < minImdb) return false;
        if (Number.isFinite(fromYear) && fromYear > 0 && Number(item.yearSort || 0) < fromYear) return false;
        if (Number.isFinite(toYear) && toYear > 0 && Number(item.yearSort || 0) > toYear) return false;
        return true;
      })
    );
  }, [suggestionMinImdb, suggestionPosterOnly, suggestionSort, suggestionTypeFilter, suggestionYearFrom, suggestionYearTo, suggestions]);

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
          return {
            ...item,
            year: detailYear || item.year,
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

  const applySuggestion = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setTitle(suggestion.title);
    setCategory(suggestion.type);
    setYear(suggestion.year || '');
    if (suggestion.poster) setCoverUrl(suggestion.poster);
    setEntryFormMode('detail');
    setSuggestionApplied(true);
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
    const query =
      search.trim() ||
      (genreFilter !== 'Tümü' ? genreFilter : '') ||
      (categoryFilter === 'Dizi' ? 'series' : categoryFilter === 'Film' ? 'movie' : '') ||
      'movie';
    setShowForm(true);
    setEntryFormMode('quick');
    setTitle(query);
    setSuggestionTypeFilter(categoryFilter);
    await loadSuggestions(query, categoryFilter);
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
        <div className="utility-summary-card">
          <span>Ortalama</span>
          <strong>{averagePersonalRating}</strong>
          <small>IMDb {averageImdb} • Baskın tür: {topGenre}</small>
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
          <button className="secondary-btn toolbar-btn-secondary" onClick={() => void discoverCinemaSuggestion()}>Keşfet</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleExport} disabled={filtered.length === 0}>Dışa Aktar</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0}>Filtredekileri Sil</button>
          <button className="danger-btn toolbar-btn-danger" onClick={handleBulkDeleteAll} disabled={items.length === 0}>Tümünü Sil</button>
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
            {entryFormMode !== 'bulk' && suggestions.length > 0 ? (
              <>
                <div className="suggestion-control-panel">
                  <div className="suggestion-control-grid">
                    <select className="text-input slim" value={suggestionSort} onChange={(event) => setSuggestionSort(event.target.value as typeof suggestionSort)}>
                      <option value="relevance">Öneri sırası</option>
                      <option value="imdbDesc">IMDb yüksek → düşük</option>
                      <option value="imdbAsc">IMDb düşük → yüksek</option>
                      <option value="yearDesc">Yeni çıkan → eski</option>
                      <option value="yearAsc">Eski → yeni</option>
                      <option value="title">Ada göre</option>
                    </select>
                    <select className="text-input slim" value={suggestionTypeFilter} onChange={(event) => setSuggestionTypeFilter(event.target.value as typeof suggestionTypeFilter)}>
                      <option value="Tümü">Tür: Tümü</option>
                      <option value="Film">Sadece Film</option>
                      <option value="Dizi">Sadece Dizi</option>
                    </select>
                    <input className="text-input slim" value={suggestionMinImdb} onChange={(event) => setSuggestionMinImdb(event.target.value)} placeholder="Min IMDb" inputMode="decimal" />
                    <input className="text-input slim" value={suggestionYearFrom} onChange={(event) => setSuggestionYearFrom(event.target.value)} placeholder="Yıl min" inputMode="numeric" />
                    <input className="text-input slim" value={suggestionYearTo} onChange={(event) => setSuggestionYearTo(event.target.value)} placeholder="Yıl max" inputMode="numeric" />
                    <button type="button" className={suggestionPosterOnly ? 'filter-chip active' : 'filter-chip'} onClick={() => setSuggestionPosterOnly((current) => !current)}>Kapaklı</button>
                  </div>
                  <div className="chips-row filter-chip-row suggestion-preset-row">
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionSort('imdbDesc'); setSuggestionMinImdb('7'); }}>IMDb 7+</button>
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionSort('imdbDesc'); setSuggestionMinImdb('8'); }}>IMDb 8+</button>
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionSort('yearDesc'); setSuggestionYearFrom('2020'); setSuggestionYearTo(''); }}>2020+</button>
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionTypeFilter('Film'); setSuggestionSort('yearDesc'); }}>Yeni filmler</button>
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionTypeFilter('Dizi'); setSuggestionSort('imdbDesc'); }}>Puanlı diziler</button>
                    <button type="button" className="filter-chip" onClick={() => { setSuggestionSort('relevance'); setSuggestionTypeFilter('Tümü'); setSuggestionMinImdb(''); setSuggestionYearFrom(''); setSuggestionYearTo(''); setSuggestionPosterOnly(false); }}>Sıfırla</button>
                  </div>
                  <div className="muted">Gösterilen öneri: {displayedSuggestions.length} / {suggestions.length}</div>
                </div>
                  <div className="suggestion-grid">
                    {displayedSuggestions.map((suggestion) => (
                      <button key={suggestion.id} className="suggestion-card" onClick={() => void applySuggestion(suggestion.id)}>
                        {suggestion.poster ? <img src={suggestion.poster} alt={suggestion.title} className="mini-cover" /> : <div className="mini-cover fallback-cover">?</div>}
                        <div>{suggestion.title}</div>
                        <small className="muted">{[suggestion.year || suggestion.type, suggestion.imdbRating ? `IMDb ${suggestion.imdbRating}` : ''].filter(Boolean).join(' • ')}</small>
                      </button>
                    ))}
                    {displayedSuggestions.length === 0 ? <div className="empty-state compact">Bu filtrelerle öneri kalmadı.</div> : null}
                  </div>
              </>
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
          <select className="text-input slim" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="newest">Eklenme: Yeni → Eski</option><option value="oldest">Eklenme: Eski → Yeni</option><option value="yearDesc">Yapım Yılı: Yeni → Eski</option><option value="yearAsc">Yapım Yılı: Eski → Yeni</option><option value="title">Ada Göre</option><option value="imdbDesc">IMDb Yüksek → Düşük</option><option value="imdbAsc">IMDb Düşük → Yüksek</option><option value="personalDesc">Benim Puanım Yüksek</option><option value="favoriteFirst">Favori Önce</option><option value="rewatchFirst">Tekrar İzlerim Önce</option></select>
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
