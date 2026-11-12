import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ToolIcon, WEATHER_API_URL, GOOGLE_CALENDAR_API_URL, TURKISH_HOLIDAYS_CALENDAR_ID, HOME_DRAFT_KEY, GOAL_KEY, WEEKLY_CHECKLIST_KEY,
  COUNTDOWNS_ARRAY_KEY, CUSTOM_EVENTS_KEY, FIXED_ANNUAL_EVENTS_KEY, SINEMA_LIST_KEY, KITAPLIK_BOOKS_KEY, WEATHER_CITY_KEY,
  WEATHER_DISTRICT_KEY, WEATHER_NEIGHBORHOOD_KEY, HOME_USER_NAME_KEY, loadJson, saveJson, getFixedEventTypeLabel,
  getFixedEventDisplayTitle, getNextFixedAnnualEventDate, getSourceChipClassName, getSourceChipLabel, getTurkishPossessiveName,
  getTodayDateKey, fetchWithWorkerAuth, normalizeCinemaItem, applyCinemaStatusChange, normalizeBook, getGreetingByHour, getSeasonInfo, getOutfitSuggestion,
  isValidHourMinute, toMinuteValue, pickDailyStableItem, normalizeLocationText, buildLocationLabel, getCurrentWeekDateKey,
} from '../app/shared';
import type {
  GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CinemaItem, BookItem, HomeWeather,
  HomeHourlyForecastItem, UpcomingMonthlyEvent,
} from '../app/shared';
import { appendArchiveItems, createArchiveItem, loadArchiveItems, saveArchiveItems } from '../archive';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';

import {
  addDaysToDateKey, isHomeCalendarCollectionId, getHomeCalendarCollectionMeta, getHomeEditableBuiltInSpecialEvents,
  isDateRangeActiveOn, isDateRangeWithin, getNextHomeRecurringOccurrenceDate, formatHomeCustomEventTime, HomeDraftState,
  normalizeChecklistCategory, normalizeChecklistNote, CHECKLIST_DURATION_PRESETS, getChecklistDurationPresetMinutes,
  formatChecklistDuration, formatChecklistRemainingTime, ChecklistScope, getChecklistCategoryTone, getTomorrowStart,
  isChecklistItemDeferred, clearChecklistDateOverride, applyChecklistDateOverride, formatChecklistHistoryTime, normalizeGoalItem,
  normalizeChecklistItem, sortChecklistByCompletion, toggleChecklistItemWithRestore, mergeGoalsIntoChecklist,
  reorderChecklistItems, isChecklistItemOverdue, CHECKLIST_DURATION_KEEP_PRESET, isChecklistDurationPresetId,
  getChecklistEditDurationPreset, applyChecklistEdit, toggleChecklistItemToday, toggleChecklistItemDeferred, getChecklistDueAt, compareDailyPickCandidates,
} from './HomePageModel';
import { normalizeCalendarEvent } from './takvim/normalize';
import { HomeCard } from './home/HomeCard';
import { HomeChecklistRow } from './home/HomeChecklistRow';
import { HomeDailySummaryCard } from './home/HomeDailySummaryCard';
import { HorizontalScroller } from '../components/HorizontalScroller';
import { HomeCountdownsCard, formatCountdownRemaining, formatCountdownTarget } from './home/HomeCountdownsCard';
import { HomeRecommendationsCard } from './home/HomeRecommendationsCard';
import { HomeUpcomingEventsCard } from './home/HomeUpcomingEventsCard';
import { HomeWeatherCard } from './home/HomeWeatherCard';
import {
  HOME_LIBRARY_CHANGED_EVENT, getLiveHomeSetters, loadHomeUiState, registerLiveHomeSetters, saveHomeUiState,
  type HomeEditingSnapshot, type HomeSectionId, type HomeUiState,
} from './home/homeUiState';

const WEATHER_AUTO_REFRESH_MS = 15 * 60 * 1000;
const WEATHER_STALE_ON_VISIBLE_MS = 10 * 60 * 1000;
const WEATHER_REFRESH_CHECK_MS = 60 * 1000;
const HOME_DRAFT_SAVE_DELAY_MS = 500;
const HOME_CLOCK_TICK_MS = 30 * 1000;
const CHECKLIST_COLLAPSED_PREVIEW_COUNT = 4;
/** Overdue rows shown in the Bugün card before "Tümünü göster". */
const OVERDUE_PREVIEW_COUNT = 3;

const weatherCodeToDescription = (code: number) => {
  if ([0].includes(code)) return 'Açık';
  if ([1, 2, 3].includes(code)) return 'Parçalı bulutlu';
  if ([45, 48].includes(code)) return 'Sisli';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Çisenti';
  if ([61, 63, 65, 66, 67].includes(code)) return 'Yağmurlu';
  if ([71, 73, 75, 77].includes(code)) return 'Karlı';
  if ([80, 81, 82].includes(code)) return 'Sağanak';
  if ([95, 96, 99].includes(code)) return 'Fırtına';
  return 'Bulutlu';
};

const weatherCodeToIcon = (code: number) => {
  if ([0].includes(code)) return '01d';
  if ([1, 2].includes(code)) return '02d';
  if ([3].includes(code)) return '03d';
  if ([45, 48].includes(code)) return '50d';
  if ([61, 63, 65, 80, 81, 82].includes(code)) return '10d';
  if ([71, 73, 75, 77].includes(code)) return '13d';
  if ([95, 96, 99].includes(code)) return '11d';
  return '04d';
};

/** Returns a finite number for numeric (or numeric-string) values, otherwise null. */
const toFiniteNumberOrNull = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

type ChecklistRestoreEntry = { item: WeeklyChecklistItem; index: number };
type CountdownRestoreEntry = { item: CountdownItem; index: number };

const insertChecklistEntries = (list: WeeklyChecklistItem[], entries: ChecklistRestoreEntry[]) => {
  const next = [...list];
  [...entries].sort((left, right) => left.index - right.index).forEach(({ item, index }) => {
    if (next.some((check) => check?.id === item.id)) return;
    next.splice(index < 0 ? 0 : Math.min(index, next.length), 0, item);
  });
  return next.every((check) => check && typeof check === 'object') ? sortChecklistByCompletion(next) : next;
};

/**
 * Undo for removed checklist items. Restores into the Anasayfa on screen (and drops the archive
 * copies), or — when no Anasayfa is mounted — straight into storage, keeping the archive copies.
 */
const restoreChecklistEntries = (entries: ChecklistRestoreEntry[], archiveIds: string[]) => {
  const live = getLiveHomeSetters();
  if (live) {
    live.setChecklist((prev) => insertChecklistEntries(prev, entries));
    if (archiveIds.length > 0) {
      const ids = new Set(archiveIds);
      saveArchiveItems(loadArchiveItems().filter((entry) => !ids.has(entry.id)));
    }
    return;
  }
  const stored = loadJson<WeeklyChecklistItem[]>(WEEKLY_CHECKLIST_KEY, []);
  saveJson(WEEKLY_CHECKLIST_KEY, insertChecklistEntries(Array.isArray(stored) ? stored : [], entries));
};

const insertCountdownEntries = (list: CountdownItem[], entries: CountdownRestoreEntry[]) => {
  const next = [...list];
  [...entries].sort((left, right) => left.index - right.index).forEach(({ item, index }) => {
    if (next.some((countdown) => countdown?.id === item.id)) return;
    next.splice(index < 0 ? 0 : Math.min(index, next.length), 0, item);
  });
  return next;
};

const restoreCountdownEntries = (entries: CountdownRestoreEntry[], archiveIds: string[]) => {
  const live = getLiveHomeSetters();
  if (live) {
    live.setCountdowns((prev) => insertCountdownEntries(prev, entries));
    if (archiveIds.length > 0) {
      const ids = new Set(archiveIds);
      saveArchiveItems(loadArchiveItems().filter((entry) => !ids.has(entry.id)));
    }
    return;
  }
  const stored = loadJson<CountdownItem[]>(COUNTDOWNS_ARRAY_KEY, []);
  saveJson(COUNTDOWNS_ARRAY_KEY, insertCountdownEntries(Array.isArray(stored) ? stored : [], entries));
};

/** Puts a previous library entry (film/book) back by id; used by the "İzledim" / "Okumaya başladım" undo. */
const restoreLibraryEntry = (key: string, previous: { id?: unknown }) => {
  const stored = loadJson<unknown[]>(key, []);
  if (!Array.isArray(stored)) return;
  const index = stored.findIndex((entry) => (entry as { id?: unknown } | null)?.id === previous.id);
  if (index < 0) return;
  const next = [...stored];
  next[index] = previous;
  saveJson(key, next);
  window.dispatchEvent(new Event(HOME_LIBRARY_CHANGED_EVENT));
};

type HomeTodayEvent = {
  id: string;
  title: string;
  timeLabel: string;
  /** Start minute of the day for timed events; null for all-day / untimed entries. */
  sortMinutes: number | null;
  source: string;
  chipLabel: string;
  chipClassName: string;
  celebrationText: string;
  recurring?: boolean;
};

const getCustomEventSortMinutes = (event: CustomEvent) => {
  if (event.allDay) return null;
  const start = (event.time || '').trim().slice(0, 5);
  return isValidHourMinute(start) ? toMinuteValue(start) : null;
};

/** "1 gün 6 saat", "1 saat 30 dk" — exact, for durations that are not one of the presets. */
const formatExactDuration = (totalMinutes: number) => {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '';
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = Math.round(totalMinutes % 60);
  return [days ? `${days} gün` : '', hours ? `${hours} saat` : '', minutes ? `${minutes} dk` : ''].filter(Boolean).join(' ');
};

const isTypingTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  if (element.isContentEditable) return true;
  if (element.tagName === 'INPUT') {
    const type = (element as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
  }
  return element.tagName === 'TEXTAREA' || element.tagName === 'SELECT';
};

export function HomePage() {
  const { showToast } = useToast();
  const checklistDragClientYRef = useRef<number | null>(null);
  const checklistDragFrameRef = useRef<number | null>(null);
  const composerRef = useRef<HTMLFormElement | null>(null);
  const quickAddInputRef = useRef<HTMLInputElement | null>(null);
  const categoryListId = useId();
  const composerDetailsId = useId();
  const durationLabelId = useId();
  const homeDraft = useMemo(() => loadJson<HomeDraftState>(HOME_DRAFT_KEY, {}), []);
  const initialHomeUi = useMemo(() => loadHomeUiState(), []);
  const [userName, setUserName] = useState(() => localStorage.getItem(HOME_USER_NAME_KEY) || 'Ahmet');
  const initialChecklistState = useMemo(() => {
    const rawGoals = loadJson<unknown[]>(GOAL_KEY, []);
    const goals = Array.isArray(rawGoals)
      ? rawGoals.map((item, index) => normalizeGoalItem(item, index)).filter((item): item is GoalItem => item !== null)
      : [];
    const rawChecklist = loadJson<Partial<WeeklyChecklistItem>[]>(WEEKLY_CHECKLIST_KEY, []);
    const checklist = Array.isArray(rawChecklist)
      ? sortChecklistByCompletion(rawChecklist.map((item, index) => normalizeChecklistItem(item, index)).filter(Boolean) as WeeklyChecklistItem[])
      : [];
    const mergedChecklist = sortChecklistByCompletion(mergeGoalsIntoChecklist(checklist, goals));
    return {
      checklist: mergedChecklist,
      shouldPersistChecklist:
        goals.length > 0 ||
        mergedChecklist.length !== checklist.length ||
        checklist.some((item, index) => JSON.stringify(item) !== JSON.stringify(mergedChecklist[index])),
      shouldClearGoals: goals.length > 0,
    };
  }, []);
  // An edit that was in progress before a remount resumes on the same item (never as a new item).
  const initialEditing = useMemo((): HomeEditingSnapshot | null => {
    const snapshot = initialHomeUi.editing;
    if (!snapshot) return null;
    const item = initialChecklistState.checklist.find((check) => check.id === snapshot.id);
    if (!item) return null;
    // An unrecognised preset must never silently clear the item's duration on save.
    const presetIsValid = snapshot.durationPreset === ''
      || snapshot.durationPreset === CHECKLIST_DURATION_KEEP_PRESET
      || isChecklistDurationPresetId(snapshot.durationPreset);
    return presetIsValid ? snapshot : { ...snapshot, durationPreset: getChecklistEditDurationPreset(item.durationMinutes) };
  }, [initialChecklistState, initialHomeUi]);
  const draftChecklistText = typeof homeDraft.checklistInput === 'string' ? homeDraft.checklistInput : '';
  const [checklistInput, setChecklistInput] = useState(() => (initialEditing ? initialEditing.text : draftChecklistText));
  const [checklistCategoryInput, setChecklistCategoryInput] = useState(() => (initialEditing ? initialEditing.category : homeDraft.checklistCategoryInput || ''));
  const [checklistNoteInput, setChecklistNoteInput] = useState(() => (initialEditing ? initialEditing.note : homeDraft.checklistNoteInput || ''));
  // New items default to no duration. Older builds saved '1-week' into the draft even with an empty
  // composer, so a stored preset is only honoured while the draft still has text.
  const [checklistDurationPreset, setChecklistDurationPreset] = useState(() => {
    if (initialEditing) return initialEditing.durationPreset;
    const preset = homeDraft.checklistDurationPreset;
    return draftChecklistText.trim() && isChecklistDurationPresetId(preset) ? preset : '';
  });
  const [checklistFocusToday, setChecklistFocusToday] = useState(() => (initialEditing ? initialEditing.focusToday : Boolean(homeDraft.checklistFocusToday)));
  const [weeklyChecklist, setWeeklyChecklist] = useState<WeeklyChecklistItem[]>(() => sortChecklistByCompletion(initialChecklistState.checklist));
  const [draggedChecklistId, setDraggedChecklistId] = useState<string | null>(null);
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(() => initialEditing?.id ?? null);
  const [activeChecklistScope, setActiveChecklistScope] = useState<ChecklistScope>('open');
  const [activeChecklistCategoryFilter, setActiveChecklistCategoryFilter] = useState<'all' | string>('all');
  const [openChecklistMenuId, setOpenChecklistMenuId] = useState<string | null>(null);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [countdownTitle, setCountdownTitle] = useState(() => homeDraft.countdownTitle || '');
  const [countdownDateTime, setCountdownDateTime] = useState(() => homeDraft.countdownDateTime || '');
  const [countdowns, setCountdowns] = useState<CountdownItem[]>(() => loadJson<CountdownItem[]>(COUNTDOWNS_ARRAY_KEY, []));
  const [weatherCity, setWeatherCity] = useState(() => localStorage.getItem(WEATHER_CITY_KEY) || 'Istanbul');
  const [weatherDistrict, setWeatherDistrict] = useState(() => localStorage.getItem(WEATHER_DISTRICT_KEY) || '');
  const [weatherNeighborhood, setWeatherNeighborhood] = useState(() => localStorage.getItem(WEATHER_NEIGHBORHOOD_KEY) || '');
  const [weatherInput, setWeatherInput] = useState(() => (homeDraft.weatherInput ?? localStorage.getItem(WEATHER_CITY_KEY)) || 'Istanbul');
  const [districtInput, setDistrictInput] = useState(() => (homeDraft.districtInput ?? localStorage.getItem(WEATHER_DISTRICT_KEY)) || '');
  const [neighborhoodInput, setNeighborhoodInput] = useState(() => (homeDraft.neighborhoodInput ?? localStorage.getItem(WEATHER_NEIGHBORHOOD_KEY)) || '');
  const [weather, setWeather] = useState<HomeWeather | null>(null);
  const [hourlyForecast, setHourlyForecast] = useState<HomeHourlyForecastItem[]>([]);
  const [weatherError, setWeatherError] = useState('');
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [showWeatherSettings, setShowWeatherSettings] = useState(false);
  const [greeting, setGreeting] = useState(getGreetingByHour(userName));
  const [googleEvents, setGoogleEvents] = useState<Array<{ id: string; date: string; title: string }>>([]);
  const [isChecklistExpanded, setIsChecklistExpanded] = useState(() => homeDraft.isChecklistExpanded ?? true);
  const [isChecklistDetailsOpen, setIsChecklistDetailsOpen] = useState(() => Boolean(initialEditing));
  const [showChecklistHistory, setShowChecklistHistory] = useState(false);
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  // Web-only UI preferences (@WebUi:home, not synced): collapsed sections, outing hours, reroll offsets.
  const [homeUi, setHomeUi] = useState<HomeUiState>(() => ({ ...initialHomeUi, editing: null }));
  // Re-render every 30s so countdowns / "kalan süre" / overdue states stay current.
  const [clockTick, setClockTick] = useState(0);
  /** Items ticked done on this visit, with the lists they were in (UI only, never stored). */
  const [lingeringDone, setLingeringDone] = useState<Record<string, { focus: boolean; overdue: boolean }>>({});
  const [showAllOverdue, setShowAllOverdue] = useState(false);
  // Bumped when the tab becomes visible again so the film/book lists are re-read.
  const [libraryReadKey, setLibraryReadKey] = useState(0);
  const [weatherUpdatedAt, setWeatherUpdatedAt] = useState<number | null>(null);
  const [isCoarsePointer] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  const weatherRequestIdRef = useRef(0);
  const weatherLastSuccessAtRef = useRef(0);
  const weatherLastAttemptAtRef = useRef(0);
  const weatherInFlightRef = useRef(false);
  const weatherLocationRef = useRef({ city: weatherCity, district: weatherDistrict, neighborhood: weatherNeighborhood });
  const weatherLastRequestRef = useRef<{ city: string; district: string; neighborhood: string; background: boolean } | null>(null);
  const pendingHomeDraftRef = useRef<HomeDraftState | null>(null);
  const homeUiRef = useRef(homeUi);
  homeUiRef.current = homeUi;
  const editingSnapshotRef = useRef<HomeEditingSnapshot | null>(initialEditing);

  /** Writes @WebUi:home from refs, so it is safe to call from any closure (timers, unmount, toasts). */
  const writeHomeUiNow = () => saveHomeUiState({ ...homeUiRef.current, editing: editingSnapshotRef.current });

  useEffect(() => {
    if (initialChecklistState.shouldPersistChecklist) {
      saveJson(WEEKLY_CHECKLIST_KEY, initialChecklistState.checklist);
    }
    if (initialChecklistState.shouldClearGoals) {
      saveJson(GOAL_KEY, []);
    }
  }, [initialChecklistState]);
  useEffect(() => saveJson(WEEKLY_CHECKLIST_KEY, weeklyChecklist), [weeklyChecklist]);
  useEffect(() => saveJson(COUNTDOWNS_ARRAY_KEY, countdowns), [countdowns]);
  // Draft writes are debounced so typing doesn't hit localStorage on every keystroke.
  useEffect(() => {
    const draft: HomeDraftState = {
      checklistInput,
      checklistCategoryInput,
      checklistNoteInput,
      // The "keep current duration" marker is web-only; the synced draft only ever holds preset ids.
      checklistDurationPreset: checklistDurationPreset === CHECKLIST_DURATION_KEEP_PRESET ? '' : checklistDurationPreset,
      checklistFocusToday,
      isChecklistExpanded,
      countdownTitle,
      countdownDateTime,
      weatherInput,
      districtInput,
      neighborhoodInput,
    };
    pendingHomeDraftRef.current = draft;
    const timer = window.setTimeout(() => {
      saveJson(HOME_DRAFT_KEY, draft);
      if (pendingHomeDraftRef.current === draft) pendingHomeDraftRef.current = null;
    }, HOME_DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [checklistCategoryInput, checklistDurationPreset, checklistFocusToday, checklistInput, checklistNoteInput, countdownDateTime, countdownTitle, districtInput, isChecklistExpanded, neighborhoodInput, weatherInput]);
  // UI preferences are tiny and change rarely: write immediately.
  useEffect(() => {
    writeHomeUiNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeUi]);
  // While an edit is in progress, its composer state follows into @WebUi:home (debounced like the draft).
  useEffect(() => {
    if (!editingChecklistId) return;
    editingSnapshotRef.current = {
      id: editingChecklistId,
      text: checklistInput,
      category: checklistCategoryInput,
      note: checklistNoteInput,
      durationPreset: checklistDurationPreset,
      focusToday: checklistFocusToday,
    };
    const timer = window.setTimeout(writeHomeUiNow, HOME_DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingChecklistId, checklistInput, checklistCategoryInput, checklistNoteInput, checklistDurationPreset, checklistFocusToday]);
  // Flush a pending draft on unmount and when the page is being hidden/closed.
  useEffect(() => {
    const flushDraft = () => {
      writeHomeUiNow();
      if (!pendingHomeDraftRef.current) return;
      saveJson(HOME_DRAFT_KEY, pendingHomeDraftRef.current);
      pendingHomeDraftRef.current = null;
    };
    window.addEventListener('pagehide', flushDraft);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      flushDraft();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Undo toasts restore into whichever Anasayfa instance is on screen (see homeUiState.ts).
  useEffect(() => registerLiveHomeSetters({ owner: Symbol('home'), setChecklist: setWeeklyChecklist, setCountdowns }), []);
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((current) => current + 1), HOME_CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const handleLibraryChanged = () => setLibraryReadKey((current) => current + 1);
    window.addEventListener(HOME_LIBRARY_CHANGED_EVENT, handleLibraryChanged);
    return () => window.removeEventListener(HOME_LIBRARY_CHANGED_EVENT, handleLibraryChanged);
  }, []);
  useEffect(() => {
    localStorage.setItem(WEATHER_CITY_KEY, weatherCity);
  }, [weatherCity]);
  useEffect(() => {
    localStorage.setItem(WEATHER_DISTRICT_KEY, weatherDistrict);
  }, [weatherDistrict]);
  useEffect(() => {
    localStorage.setItem(WEATHER_NEIGHBORHOOD_KEY, weatherNeighborhood);
  }, [weatherNeighborhood]);
  useEffect(() => {
    weatherLocationRef.current = { city: weatherCity, district: weatherDistrict, neighborhood: weatherNeighborhood };
  }, [weatherCity, weatherDistrict, weatherNeighborhood]);

  useEffect(() => {
    const refreshUserName = () => setUserName(localStorage.getItem(HOME_USER_NAME_KEY) || 'Ahmet');
    window.addEventListener('storage', refreshUserName);
    window.addEventListener('recto:user-name-changed', refreshUserName);
    refreshUserName();
    return () => {
      window.removeEventListener('storage', refreshUserName);
      window.removeEventListener('recto:user-name-changed', refreshUserName);
    };
  }, []);

  useEffect(() => {
    setGreeting(getGreetingByHour(userName));
    const timer = window.setInterval(() => setGreeting(getGreetingByHour(userName)), 60000);
    return () => window.clearInterval(timer);
  }, [userName]);

  const fetchWeather = async (city: string, district?: string, neighborhood?: string, options?: { background?: boolean }) => {
    const isBackground = Boolean(options?.background);
    const normalizedCity = city.trim();
    const normalizedDistrict = (district || '').trim();
    const normalizedNeighborhood = (neighborhood || '').trim();
    if (!normalizedCity) return;
    if (!WEATHER_API_URL) {
      setWeatherError('Hava durumu bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    // Background refreshes never interrupt a request that is already running.
    if (isBackground && weatherInFlightRef.current) return;
    // Only the latest request may update state (manual change vs. background refresh races).
    const requestId = ++weatherRequestIdRef.current;
    weatherLastRequestRef.current = { city: normalizedCity, district: normalizedDistrict, neighborhood: normalizedNeighborhood, background: isBackground };
    weatherInFlightRef.current = true;
    weatherLastAttemptAtRef.current = Date.now();
    setWeatherLoading(true);
    if (!isBackground) setWeatherError('');
    try {
      const params = new URLSearchParams({ city: normalizedCity });
      if (normalizedDistrict) params.set('district', normalizedDistrict);
      if (normalizedNeighborhood) params.set('neighborhood', normalizedNeighborhood);
      const response = await fetchWithWorkerAuth(`${WEATHER_API_URL}?${params.toString()}`);
      const payload = await response.json().catch(() => null);
      const openMeteoPayload = payload?.openMeteoPayload;
      const currentPayload = openMeteoPayload?.current && typeof openMeteoPayload.current === 'object' ? openMeteoPayload.current : null;
      const currentTemp = toFiniteNumberOrNull(currentPayload?.temperature_2m);
      const hasCurrent = currentTemp !== null;
      if (!response.ok || !openMeteoPayload || (!payload?.weatherPayload && !hasCurrent)) {
        throw new Error(String(payload?.message || 'Hava durumu alınamadı.'));
      }
      if (requestId !== weatherRequestIdRef.current) return;
      const weatherPayload = payload.weatherPayload;
      const cityName = normalizeLocationText(String(payload.cityName || normalizedCity));
      const districtName = normalizeLocationText(String(payload.districtName || normalizedDistrict));
      const neighborhoodName = normalizeLocationText(String(payload.neighborhoodName || normalizedNeighborhood));
      const times: string[] = Array.isArray(openMeteoPayload?.hourly?.time) ? openMeteoPayload.hourly.time : [];
      const temperatures: number[] = Array.isArray(openMeteoPayload?.hourly?.temperature_2m) ? openMeteoPayload.hourly.temperature_2m : [];
      const feelsArray: number[] = Array.isArray(openMeteoPayload?.hourly?.apparent_temperature) ? openMeteoPayload.hourly.apparent_temperature : [];
      const humidityArray: number[] = Array.isArray(openMeteoPayload?.hourly?.relative_humidity_2m) ? openMeteoPayload.hourly.relative_humidity_2m : [];
      const rainArray: number[] = Array.isArray(openMeteoPayload?.hourly?.precipitation_probability) ? openMeteoPayload.hourly.precipitation_probability : [];
      const windArray: number[] = Array.isArray(openMeteoPayload?.hourly?.wind_speed_10m) ? openMeteoPayload.hourly.wind_speed_10m : [];
      const codeArray: number[] = Array.isArray(openMeteoPayload?.hourly?.weather_code) ? openMeteoPayload.hourly.weather_code : [];
      const currentHourStart = new Date();
      currentHourStart.setMinutes(0, 0, 0);
      const windowStart = currentHourStart.getTime();
      const windowEnd = windowStart + 24 * 60 * 60 * 1000;
      const hourly = times
        .map((time, index) => ({ time, index }))
        .filter((row) => {
          const ts = new Date(row.time).getTime();
          return ts >= windowStart && ts < windowEnd;
        })
        .map(({ time, index }) => {
          const temp = Number(temperatures[index] || 0);
          const feels = Number(feelsArray[index] || temp);
          const humidity = Number(humidityArray[index] || 0);
          const wind = Number(windArray[index] || 0) / 3.6;
          const rain = Number(rainArray[index] || 0) / 100;
          const code = Number(codeArray[index] || 0);
          const description = weatherCodeToDescription(code);
          return {
            dt: new Date(time).getTime(),
            time: new Date(time).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
            temp: `${Math.round(temp)}°C`,
            description,
            icon: weatherCodeToIcon(code),
            feelsLike: feels,
            windSpeed: wind,
            humidity,
            rainProbability: rain,
            outfitSuggestion: getOutfitSuggestion(`${Math.round(temp)}°C`, description, feels, wind, humidity, rain),
          } as HomeHourlyForecastItem;
        });

      // Prefer Open-Meteo "current" (new Worker format); fall back to the OpenWeather payload (old format).
      const legacyTemp = Number(weatherPayload?.main?.temp || 0);
      const temp = currentTemp ?? legacyTemp;
      const currentFeels = toFiniteNumberOrNull(currentPayload?.apparent_temperature);
      const currentHumidity = toFiniteNumberOrNull(currentPayload?.relative_humidity_2m);
      const currentWindKmh = toFiniteNumberOrNull(currentPayload?.wind_speed_10m);
      const currentRain = toFiniteNumberOrNull(currentPayload?.precipitation_probability);
      const currentCode = toFiniteNumberOrNull(currentPayload?.weather_code);
      const legacyFeels = toFiniteNumberOrNull(weatherPayload?.main?.feels_like);
      const fallbackRainProbability = hourly.length > 0
        ? hourly[0].rainProbability
        : Number(openMeteoPayload?.hourly?.precipitation_probability?.[0] || 0) / 100;
      setWeather({
        city: cityName,
        temp,
        description: hasCurrent && currentCode !== null
          ? weatherCodeToDescription(currentCode)
          : String(weatherPayload?.weather?.[0]?.description || (currentCode !== null ? weatherCodeToDescription(currentCode) : '')),
        humidity: hasCurrent && currentHumidity !== null ? currentHumidity : Number(weatherPayload?.main?.humidity || 0),
        windSpeed: hasCurrent && currentWindKmh !== null ? currentWindKmh / 3.6 : Number(weatherPayload?.wind?.speed || 0),
        feelsLike: hasCurrent && currentFeels !== null ? currentFeels : (legacyFeels ?? temp),
        icon: hasCurrent && currentCode !== null ? weatherCodeToIcon(currentCode) : String(weatherPayload?.weather?.[0]?.icon || ''),
        rainProbability: hasCurrent && currentRain !== null ? currentRain / 100 : fallbackRainProbability,
      });
      setHourlyForecast(hourly);
      setWeatherCity(cityName);
      setWeatherDistrict(districtName);
      setWeatherNeighborhood(neighborhoodName);
      if (!isBackground) {
        setWeatherInput(cityName);
        setDistrictInput(districtName);
        setNeighborhoodInput(neighborhoodName);
        setShowWeatherSettings(false);
      }
      const now = Date.now();
      weatherLastSuccessAtRef.current = now;
      setWeatherUpdatedAt(now);
      setWeatherError('');
    } catch (error) {
      if (requestId !== weatherRequestIdRef.current) return;
      const message = (error as { message?: string }).message || 'Hava durumu alınamadı.';
      setWeatherError(isBackground ? `Hava durumu güncellenemedi: ${message}` : message);
    } finally {
      if (requestId === weatherRequestIdRef.current) {
        weatherInFlightRef.current = false;
        setWeatherLoading(false);
      }
    }
  };
  const fetchWeatherRef = useRef(fetchWeather);
  fetchWeatherRef.current = fetchWeather;

  const refreshWeatherNow = () => {
    const location = weatherLocationRef.current;
    void fetchWeather(location.city, location.district, location.neighborhood, { background: true });
  };

  /** "Tekrar dene": repeats the last request the same way it was made (manual or background). */
  const retryWeather = () => {
    const last = weatherLastRequestRef.current;
    if (!last) {
      refreshWeatherNow();
      return;
    }
    void fetchWeather(last.city, last.district, last.neighborhood, { background: last.background });
  };

  useEffect(() => {
    void fetchWeatherRef.current(weatherCity, weatherDistrict, weatherNeighborhood);
    const runBackgroundRefresh = () => {
      const location = weatherLocationRef.current;
      void fetchWeatherRef.current(location.city, location.district, location.neighborhood, { background: true });
    };
    // Auto refresh every 15 minutes while the tab is visible.
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - weatherLastAttemptAtRef.current >= WEATHER_AUTO_REFRESH_MS) runBackgroundRefresh();
    }, WEATHER_REFRESH_CHECK_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      setLibraryReadKey((current) => current + 1);
      setClockTick((current) => current + 1);
      const isStale = Date.now() - weatherLastSuccessAtRef.current > WEATHER_STALE_ON_VISIBLE_MS;
      const recentlyAttempted = Date.now() - weatherLastAttemptAtRef.current < 30 * 1000;
      if (isStale && !recentlyAttempted) runBackgroundRefresh();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const loadGoogleEvents = async () => {
      if (!GOOGLE_CALENDAR_API_URL) return;
      const now = new Date();
      const oneMonthLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const params = new URLSearchParams({ calendarId: TURKISH_HOLIDAYS_CALENDAR_ID, timeMin: now.toISOString(), timeMax: oneMonthLater.toISOString() });
      const response = await fetchWithWorkerAuth(`${GOOGLE_CALENDAR_API_URL}?${params.toString()}`);
      if (!response.ok) return;
      const payload = await response.json();
      const items = (Array.isArray(payload?.items) ? payload.items : [])
        .map((item: { id?: string; summary?: string; start?: { date?: string; dateTime?: string } }) => ({
          id: String(item.id || ''),
          title: String(item.summary || ''),
          date: String(item.start?.date || item.start?.dateTime || '').slice(0, 10),
        }))
        .filter((item: { id: string; title: string; date: string }) => item.id && item.title && item.date);
      setGoogleEvents(items);
    };
    void loadGoogleEvents();
  }, []);

  // Scroll the composer into view and focus it (after "Düzenle", the "n" shortcut, empty-state buttons).
  useEffect(() => {
    if (!composerFocusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      const prefersReducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      composerRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
      const input = quickAddInputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      const end = input.value.length;
      input.setSelectionRange(end, end);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [composerFocusRequest]);
  const requestComposerFocus = () => setComposerFocusRequest((current) => current + 1);

  // "n" (while not typing) jumps to the quick-add field.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'n' && event.key !== 'N') return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || event.repeat) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('.ui-modal-backdrop, .inline-modal-overlay')) return;
      event.preventDefault();
      requestComposerFocus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const resetComposer = () => {
    setEditingChecklistId(null);
    setChecklistInput('');
    setChecklistCategoryInput('');
    setChecklistNoteInput('');
    setChecklistFocusToday(false);
    setChecklistDurationPreset('');
    setIsChecklistDetailsOpen(false);
    editingSnapshotRef.current = null;
    writeHomeUiNow();
  };

  const addChecklist = () => {
    const text = checklistInput.trim();
    if (!text) return;
    const note = normalizeChecklistNote(checklistNoteInput);
    const category = normalizeChecklistCategory(checklistCategoryInput);
    const editingId = editingChecklistId;
    if (editingId && weeklyChecklist.some((item) => item.id === editingId)) {
      const edit = { text, category, note, durationPreset: checklistDurationPreset, focusToday: checklistFocusToday };
      setWeeklyChecklist((prev) => sortChecklistByCompletion(prev.map((item) => (item.id === editingId ? applyChecklistEdit(item, edit) : item))));
      // The current filter stays as it is.
      resetComposer();
      return;
    }
    // (An edited item that disappeared meanwhile is saved as a new item instead of being lost.)
    const durationMinutes = checklistDurationPreset === CHECKLIST_DURATION_KEEP_PRESET
      ? null
      : getChecklistDurationPresetMinutes(checklistDurationPreset);
    setWeeklyChecklist((prev) => sortChecklistByCompletion([
      {
        id: `checklist-${Date.now()}`,
        text,
        done: false,
        category,
        note,
        focusToday: checklistFocusToday,
        durationMinutes,
        createdAt: Date.now(),
      },
      ...prev,
    ]));
    // Keep the current filter unless it would hide the new item.
    if (
      activeChecklistScope === 'done' ||
      activeChecklistScope === 'overdue' ||
      activeChecklistScope === 'deferred' ||
      (activeChecklistScope === 'today' && !checklistFocusToday)
    ) {
      setActiveChecklistScope('open');
    }
    if (activeChecklistCategoryFilter !== 'all' && activeChecklistCategoryFilter !== category) {
      setActiveChecklistCategoryFilter('all');
    }
    resetComposer();
  };

  const submitChecklistForm = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addChecklist();
  };

  const toggleChecklistItem = (id: string, options?: { focusOpenAfterRestore?: boolean }) => {
    const currentItem = weeklyChecklist.find((item) => item.id === id);
    // Ticked items stay in their list (struck through) until the page is left, so a tap gives
    // visible feedback and can be undone in place; unticking removes the marker.
    if (currentItem) {
      setLingeringDone((prev) => {
        const next = { ...prev };
        if (currentItem.done) delete next[id];
        else next[id] = { focus: Boolean(currentItem.focusToday) && !isChecklistItemDeferred(currentItem), overdue: isChecklistItemOverdue(currentItem) };
        return next;
      });
    }
    setWeeklyChecklist((prev) => toggleChecklistItemWithRestore(prev, id));
    if (currentItem?.done && options?.focusOpenAfterRestore !== false) {
      setActiveChecklistScope('open');
      setActiveChecklistCategoryFilter('all');
    }
  };

  const toggleChecklistTodayFocus = (id: string) => {
    setWeeklyChecklist((prev) => prev.map((item) => (item.id === id ? toggleChecklistItemToday(item) : item)));
  };

  const deferChecklistItemToTomorrow = (id: string) => {
    setWeeklyChecklist((prev) => prev.map((item) => (item.id === id ? toggleChecklistItemDeferred(item) : item)));
  };

  const deleteChecklistItem = (item: WeeklyChecklistItem) => {
    const archiveItem = createArchiveItem({
      source: 'checklist',
      reason: item.done ? 'completed' : 'deleted',
      title: item.text,
      originalId: item.id,
      payload: item,
    });
    appendArchiveItems(archiveItem);
    const previousIndex = weeklyChecklist.findIndex((check) => check.id === item.id);
    setWeeklyChecklist((prev) => prev.filter((check) => check.id !== item.id));
    setOpenChecklistMenuId((current) => (current === item.id ? null : current));
    showToast({
      message: `"${item.text}" silindi ve arşive taşındı.`,
      action: {
        label: 'Geri al',
        onAction: () => restoreChecklistEntries([{ item, index: previousIndex }], [archiveItem.id]),
      },
    });
    if (editingChecklistId === item.id) resetComposer();
  };

  const archiveCompletedChecklistItems = () => {
    const completed = weeklyChecklist
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.done);
    if (completed.length === 0) return;
    const archiveItems = completed.map(({ item }) => createArchiveItem({
      source: 'checklist',
      reason: 'completed',
      title: item.text,
      originalId: item.id,
      payload: item,
    }));
    appendArchiveItems(...archiveItems);
    const completedIds = new Set(completed.map(({ item }) => item.id));
    setWeeklyChecklist((prev) => prev.filter((item) => !completedIds.has(item.id)));
    if (editingChecklistId && completedIds.has(editingChecklistId)) resetComposer();
    if (activeChecklistScope === 'done') setActiveChecklistScope('open');
    setShowChecklistHistory(false);
    showToast({
      message: `${completed.length} tamamlanan madde arşive taşındı.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => restoreChecklistEntries(completed, archiveItems.map((entry) => entry.id)),
      },
    });
  };

  const handleChecklistDrop = (targetId: string) => {
    if (!draggedChecklistId || draggedChecklistId === targetId) return;
    setWeeklyChecklist((prev) => reorderChecklistItems(prev, draggedChecklistId, targetId));
    setDraggedChecklistId(null);
  };

  const startEditingChecklistItem = (item: WeeklyChecklistItem) => {
    const durationPreset = getChecklistEditDurationPreset(item.durationMinutes);
    setEditingChecklistId(item.id);
    setChecklistInput(item.text);
    setChecklistCategoryInput(item.category || '');
    setChecklistNoteInput(item.note || '');
    setChecklistFocusToday(Boolean(item.focusToday));
    setChecklistDurationPreset(durationPreset);
    setIsChecklistDetailsOpen(true);
    setIsChecklistExpanded(true);
    setOpenChecklistMenuId(null);
    // Persist the edit right away so a remount within the debounce window resumes it.
    editingSnapshotRef.current = {
      id: item.id,
      text: item.text,
      category: item.category || '',
      note: item.note || '',
      durationPreset,
      focusToday: Boolean(item.focusToday),
    };
    writeHomeUiNow();
    requestComposerFocus();
  };

  const cancelEditingChecklistItem = () => {
    resetComposer();
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    if (editingChecklistId) {
      event.preventDefault();
      event.stopPropagation();
      cancelEditingChecklistItem();
      return;
    }
    if (isChecklistDetailsOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsChecklistDetailsOpen(false);
      quickAddInputRef.current?.focus();
    }
  };

  const deleteChecklistCategory = (category: string) => {
    const normalized = normalizeChecklistCategory(category);
    if (!normalized) return;
    // Remember each affected item's original category so the change can be undone.
    const previousCategories = new Map<string, string | undefined>();
    weeklyChecklist.forEach((item) => {
      if (normalizeChecklistCategory(item.category) === normalized) previousCategories.set(item.id, item.category);
    });
    setWeeklyChecklist((prev) => prev.map((item) => (
      normalizeChecklistCategory(item.category) === normalized
        ? { ...item, category: '' }
        : item
    )));
    if (normalizeChecklistCategory(checklistCategoryInput) === normalized) {
      setChecklistCategoryInput('');
    }
    if (activeChecklistCategoryFilter === normalized) {
      setActiveChecklistCategoryFilter('all');
    }
    const restore = (list: WeeklyChecklistItem[]) => list.map((item) => (
      item && previousCategories.has(item.id) && !normalizeChecklistCategory(item.category)
        ? { ...item, category: previousCategories.get(item.id) || '' }
        : item
    ));
    showToast({
      message: `"${normalized}" kategorisi ${previousCategories.size} maddeden kaldırıldı.`,
      action: {
        label: 'Geri al',
        onAction: () => {
          const live = getLiveHomeSetters();
          if (live) {
            live.setChecklist((prev) => restore(prev));
            return;
          }
          const stored = loadJson<WeeklyChecklistItem[]>(WEEKLY_CHECKLIST_KEY, []);
          if (Array.isArray(stored)) saveJson(WEEKLY_CHECKLIST_KEY, restore(stored));
        },
      },
    });
  };

  const addCountdown = (countdown: CountdownItem) => {
    setCountdowns((prev) => [countdown, ...prev]);
  };

  const removeCountdownWithUndo = (countdown: CountdownItem, reason: 'deleted' | 'expired') => {
    const archiveItem = createArchiveItem({
      source: 'countdown',
      reason,
      title: countdown.title,
      originalId: countdown.id,
      date: countdown.targetDate.slice(0, 10),
      payload: countdown,
    });
    appendArchiveItems(archiveItem);
    const previousIndex = countdowns.findIndex((item) => item.id === countdown.id);
    setCountdowns((prev) => prev.filter((item) => item.id !== countdown.id));
    showToast({
      message: reason === 'expired' ? `"${countdown.title}" arşive taşındı.` : `"${countdown.title}" silindi ve arşive taşındı.`,
      action: {
        label: 'Geri al',
        onAction: () => restoreCountdownEntries([{ item: countdown, index: previousIndex }], [archiveItem.id]),
      },
    });
  };

  const toggleSection = (id: HomeSectionId) => {
    setHomeUi((prev) => ({ ...prev, collapsed: { ...prev.collapsed, [id]: !prev.collapsed[id] } }));
  };

  const toggleWeatherSettings = () => {
    setShowWeatherSettings((current) => !current);
    if (!showWeatherSettings && homeUi.collapsed.weather) toggleSection('weather');
  };

  const todayMin = getTodayDateKey();
  const after30 = addDaysToDateKey(todayMin, 30);

  const upcomingMonthlyEvents = useMemo(() => {
    const customEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []);
    const fixedEvents = loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []);
    const currentYear = new Date().getFullYear();
    const fixedMapped = fixedEvents.map((event) => {
      const source = getFixedEventTypeLabel(event.type);
      return {
        id: `fixed-${event.id}`,
        date: getNextFixedAnnualEventDate(event.month, event.day, todayMin),
        endDate: undefined,
        title: getFixedEventDisplayTitle(event.title, event.type),
        source,
        chipLabel: source,
        chipClassName: getSourceChipClassName(source),
      };
    });
    const builtInMapped = getHomeEditableBuiltInSpecialEvents([currentYear, currentYear + 1])
      .filter((event) => event.date <= after30 && (event.endDate || event.date) >= todayMin)
      .map((event) => ({
        id: event.id,
        date: event.date,
        endDate: event.endDate,
        title: event.title,
        source: event.source,
        chipLabel: event.source,
        chipClassName: getSourceChipClassName(event.source),
      }));
    // On a recurring event endDate is the length of EVERY occurrence (same rule as the Takvim page):
    // an ongoing multi-day occurrence counts, and each occurrence ends `span` days after it starts.
    const shiftIsoDays = (isoDate: string, days: number) => {
      const shifted = new Date(`${isoDate}T12:00:00`);
      shifted.setDate(shifted.getDate() + days);
      return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}-${String(shifted.getDate()).padStart(2, '0')}`;
    };
    const getOccurrenceSpanDays = (event: CustomEvent) => {
      if (!event.recurrence?.json || !event.endDate || event.endDate <= event.date) return 0;
      const toUtcDay = (isoDate: string) => {
        const [year, month, day] = isoDate.split('-').map(Number);
        return Date.UTC(year, (month || 1) - 1, day || 1) / 86400000;
      };
      const days = Math.round(toUtcDay(event.endDate) - toUtcDay(event.date));
      return Number.isFinite(days) ? Math.min(366, Math.max(0, days)) : 0;
    };
    const customMapped = (Array.isArray(customEvents) ? customEvents : []).flatMap((rawEvent) => {
      if (!rawEvent || typeof rawEvent !== 'object') return [];
      // Canonical shape, read-only here (e.g. an old build's recurring endDate = series end -> UNTIL).
      const event = normalizeCalendarEvent(rawEvent);
      const spanDays = getOccurrenceSpanDays(event);
      const occurrenceDate = event.recurrence?.json
        ? getNextHomeRecurringOccurrenceDate(event, spanDays ? shiftIsoDays(todayMin, -spanDays) : todayMin)
        : event.date;
      if (!occurrenceDate) return [];
      if (!event.recurrence?.json && !isDateRangeWithin(event.date, event.endDate, todayMin, after30)) return [];
      const collectionMeta = getHomeCalendarCollectionMeta(event.collectionId);
      return [{
        id: event.id,
        date: occurrenceDate,
        endDate: event.recurrence?.json ? (spanDays ? shiftIsoDays(occurrenceDate, spanDays) : undefined) : event.endDate,
        title: event.title,
        source: 'Normal',
        collectionId: isHomeCalendarCollectionId(event.collectionId) ? event.collectionId : 'personal',
        recurring: Boolean(event.recurrence?.json),
        chipLabel: collectionMeta.label,
        chipClassName: collectionMeta.chipClassName,
      } satisfies UpcomingMonthlyEvent];
    });
    const googleMapped = googleEvents.map((event) => ({
      id: event.id,
      date: event.date,
      endDate: undefined,
      title: event.title,
      source: 'Google' as const,
      chipLabel: 'Google',
      chipClassName: getSourceChipClassName('Google'),
    }));
    return [...customMapped, ...fixedMapped, ...builtInMapped, ...googleMapped]
      .filter((event) => isDateRangeWithin(event.date, event.endDate, todayMin, after30))
      .sort((a, b) => {
        const leftDate = a.date < todayMin ? todayMin : a.date;
        const rightDate = b.date < todayMin ? todayMin : b.date;
        return leftDate.localeCompare(rightDate) || a.title.localeCompare(b.title, 'tr');
      })
      .slice(0, 20) as UpcomingMonthlyEvent[];
  }, [googleEvents, todayMin, after30]);
  const todayFocusedChecklist = useMemo(
    () => weeklyChecklist.filter((item) => !item.done && item.focusToday && !isChecklistItemDeferred(item)),
    // clockTick: deferred items become "today" again after midnight without other state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weeklyChecklist, clockTick]
  );
  // Today's calendar entries: timed events by start time first, then all-day / untimed ones.
  const todayEvents = useMemo(() => {
    const todayDateKey = getTodayDateKey();
    const storedCustomEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []);
    const allCustomEvents = Array.isArray(storedCustomEvents) ? storedCustomEvents : [];
    // Recurring events come from their occurrences below (date..endDate is only their first occurrence).
    const customEvents: HomeTodayEvent[] = allCustomEvents
      .filter((event) => event && typeof event === 'object' && !event.recurrence?.json && isDateRangeActiveOn(event.date, event.endDate, todayDateKey))
      .map((event) => {
        const meta = getHomeCalendarCollectionMeta(event.collectionId);
        const sortMinutes = getCustomEventSortMinutes(event);
        const timeLabel = formatHomeCustomEventTime(event);
        return {
          id: `normal-${event.id}`,
          title: event.title,
          timeLabel: sortMinutes === null ? 'Tüm gün' : timeLabel,
          sortMinutes,
          source: 'Normal',
          chipLabel: meta.label,
          chipClassName: meta.chipClassName,
          celebrationText: '',
          recurring: Boolean(event.recurrence?.json),
        };
      });
    const recurringTodayEvents: HomeTodayEvent[] = upcomingMonthlyEvents
      .filter((event) => isDateRangeActiveOn(event.date, event.endDate, todayDateKey) && event.source === 'Normal' && event.recurring)
      .filter((event) => !customEvents.some((customEvent) => customEvent.id === `normal-${event.id}`))
      .map((event) => {
        const original = allCustomEvents.find((customEvent) => customEvent.id === event.id);
        const sortMinutes = original ? getCustomEventSortMinutes(original) : null;
        return {
          id: `recurring-${event.id}`,
          title: event.title,
          timeLabel: sortMinutes !== null && original ? formatHomeCustomEventTime(original) : 'Tüm gün',
          sortMinutes,
          source: 'Normal',
          chipLabel: event.chipLabel || 'Kişisel',
          chipClassName: event.chipClassName || getSourceChipClassName('Normal'),
          celebrationText: '',
          recurring: true,
        };
      });
    const storedFixedEvents = loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []);
    const fixedEvents: HomeTodayEvent[] = (Array.isArray(storedFixedEvents) ? storedFixedEvents : [])
      .filter((event) => event.month === todayDateKey.slice(5, 7) && event.day === todayDateKey.slice(8, 10))
      .map((event) => {
        const fixedTitle = (event.title || '').trim();
        const source = getFixedEventTypeLabel(event.type);
        return {
          id: `fixed-${event.id}`,
          title: getFixedEventDisplayTitle(event.title || '', event.type),
          timeLabel: 'Tüm gün',
          sortMinutes: null,
          source,
          chipLabel: getSourceChipLabel(source),
          chipClassName: getSourceChipClassName(source),
          celebrationText:
            event.type === 'myBirthday'
              ? '🎉 İyi ki doğdunuz! Doğum gününüz kutlu olsun!'
              : event.type === 'birthday'
                ? fixedTitle
                  ? `🎂 Bugün ${getTurkishPossessiveName(fixedTitle)} doğum günü`
                  : '🎂 Bugün doğum günü var!'
                : '',
        };
      });
    const googleTodayEvents: HomeTodayEvent[] = googleEvents
      .filter((event) => event.date === todayDateKey)
      .map((event) => ({
        id: `google-${event.id}`,
        title: event.title,
        timeLabel: 'Tüm gün',
        sortMinutes: null,
        source: 'Google',
        chipLabel: 'Google',
        chipClassName: getSourceChipClassName('Google'),
        celebrationText: '',
      }));
    const builtInTodayEvents: HomeTodayEvent[] = getHomeEditableBuiltInSpecialEvents([new Date().getFullYear()])
      .filter((event) => isDateRangeActiveOn(event.date, event.endDate, todayDateKey))
      .map((event) => ({
        id: event.id,
        title: event.title,
        timeLabel: 'Tüm gün',
        sortMinutes: null,
        source: event.source,
        chipLabel: getSourceChipLabel(event.source),
        chipClassName: getSourceChipClassName(event.source),
        celebrationText: '',
      }));
    return [...customEvents, ...recurringTodayEvents, ...fixedEvents, ...builtInTodayEvents, ...googleTodayEvents]
      .sort((a, b) => {
        const leftRank = a.sortMinutes === null ? 1 : 0;
        const rightRank = b.sortMinutes === null ? 1 : 0;
        if (leftRank !== rightRank) return leftRank - rightRank;
        if (a.sortMinutes !== null && b.sortMinutes !== null && a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
        return a.title.localeCompare(b.title, 'tr');
      });
    // todayMin: recomputed when the day rolls over while the page stays open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleEvents, upcomingMonthlyEvents, todayMin]);

  useEffect(() => {
    if (!draggedChecklistId) {
      checklistDragClientYRef.current = null;
      if (checklistDragFrameRef.current !== null) {
        window.cancelAnimationFrame(checklistDragFrameRef.current);
        checklistDragFrameRef.current = null;
      }
      return;
    }

    const edgeThreshold = 120;
    const maxStep = 20;

    const tick = () => {
      const clientY = checklistDragClientYRef.current;
      if (typeof clientY === 'number') {
        const viewportHeight = window.innerHeight;
        let delta = 0;

        if (clientY < edgeThreshold) {
          delta = -Math.ceil(((edgeThreshold - clientY) / edgeThreshold) * maxStep);
        } else if (clientY > viewportHeight - edgeThreshold) {
          delta = Math.ceil(((clientY - (viewportHeight - edgeThreshold)) / edgeThreshold) * maxStep);
        }

        if (delta !== 0) {
          window.scrollBy({ top: delta, behavior: 'auto' });
        }
      }

      checklistDragFrameRef.current = window.requestAnimationFrame(tick);
    };

    const handleWindowDragOver = (event: DragEvent) => {
      checklistDragClientYRef.current = event.clientY;
    };

    window.addEventListener('dragover', handleWindowDragOver);
    checklistDragFrameRef.current = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('dragover', handleWindowDragOver);
      checklistDragClientYRef.current = null;
      if (checklistDragFrameRef.current !== null) {
        window.cancelAnimationFrame(checklistDragFrameRef.current);
        checklistDragFrameRef.current = null;
      }
    };
  }, [draggedChecklistId]);

  const locationLabel = buildLocationLabel(weather?.city || weatherInput, weatherDistrict, weatherNeighborhood);
  const completedChecklistCount = weeklyChecklist.filter((item) => item.done).length;
  const checklistCategories = Array.from(
    new Set(weeklyChecklist.map((item) => normalizeChecklistCategory(item.category)).filter(Boolean))
  ).sort((left, right) => left.localeCompare(right, 'tr'));
  const completedChecklistHistory = [...weeklyChecklist]
    .filter((item) => item.done && item.completedAt)
    .sort((left, right) => (right.completedAt || 0) - (left.completedAt || 0))
    .slice(0, 5);
  const overdueChecklistItems = weeklyChecklist
    .filter((item) => isChecklistItemOverdue(item))
    .sort((left, right) => getChecklistDueAt(left) - getChecklistDueAt(right));
  const checklistScopeFilters: Array<{ id: ChecklistScope; label: string; count: number }> = [
    { id: 'open', label: 'Açık', count: weeklyChecklist.filter((item) => !item.done).length },
    { id: 'today', label: 'Bugün', count: todayFocusedChecklist.length },
    { id: 'overdue', label: 'Geciken', count: overdueChecklistItems.length },
    { id: 'deferred', label: 'Yarın', count: weeklyChecklist.filter((item) => !item.done && isChecklistItemDeferred(item)).length },
    { id: 'done', label: 'Tamamlanan', count: completedChecklistCount },
    { id: 'all', label: 'Tümü', count: weeklyChecklist.length },
  ];
  const lingering = (item: WeeklyChecklistItem) => (item.done ? lingeringDone[item.id] : undefined);
  const scopeFilteredChecklist = weeklyChecklist.filter((item) => {
    if (activeChecklistScope === 'open') return !item.done || Boolean(lingering(item));
    if (activeChecklistScope === 'today') return (!item.done && item.focusToday && !isChecklistItemDeferred(item)) || Boolean(lingering(item)?.focus);
    if (activeChecklistScope === 'overdue') return isChecklistItemOverdue(item) || Boolean(lingering(item)?.overdue);
    if (activeChecklistScope === 'deferred') return !item.done && isChecklistItemDeferred(item);
    if (activeChecklistScope === 'done') return item.done;
    return true;
  });
  const filteredChecklist = activeChecklistCategoryFilter === 'all'
    ? scopeFilteredChecklist
    : scopeFilteredChecklist.filter((item) => normalizeChecklistCategory(item.category) === activeChecklistCategoryFilter);
  const emptyChecklistMessage = (() => {
    if (activeChecklistCategoryFilter !== 'all') return 'Bu kategoride bu görünüme uyan madde yok.';
    if (activeChecklistScope === 'today') return 'Bugün odağına alınmış madde yok.';
    if (activeChecklistScope === 'overdue') return 'Geciken madde yok.';
    if (activeChecklistScope === 'deferred') return 'Yarına taşınmış madde yok.';
    if (activeChecklistScope === 'done') return 'Tamamlanan madde yok.';
    if (activeChecklistScope === 'open') return 'Açık madde kalmadı. Tebrikler!';
    return 'Henüz madde yok.';
  })();
  const visibleChecklist = isChecklistExpanded ? filteredChecklist : filteredChecklist.slice(0, CHECKLIST_COLLAPSED_PREVIEW_COUNT);
  const hiddenChecklistCount = Math.max(filteredChecklist.length - visibleChecklist.length, 0);
  // Reordering only makes sense when the visible list is a contiguous slice of the full list.
  const canReorderChecklist = activeChecklistCategoryFilter === 'all' && (activeChecklistScope === 'open' || activeChecklistScope === 'all');
  const canDragChecklist = canReorderChecklist && !isCoarsePointer;
  const nextDeadlineChecklistItem = weeklyChecklist
    .filter((item) => !item.done && item.durationMinutes && item.createdAt && !isChecklistItemOverdue(item))
    .sort((left, right) => getChecklistDueAt(left) - getChecklistDueAt(right))[0] || null;
  // Bugün card lists: the live ones plus items ticked on this visit (shown struck through).
  const todayFocusedDisplay = weeklyChecklist.filter((item) => todayFocusedChecklist.includes(item) || Boolean(lingering(item)?.focus));
  const todayFocusIds = new Set(todayFocusedDisplay.map((item) => item.id));
  const overdueOutsideFocus = weeklyChecklist
    .filter((item) => (isChecklistItemOverdue(item) || Boolean(lingering(item)?.overdue)) && !todayFocusIds.has(item.id))
    .sort((left, right) => getChecklistDueAt(left) - getChecklistDueAt(right));
  const overdueOpenCount = overdueOutsideFocus.filter((item) => !item.done).length;
  const editingItem = editingChecklistId ? weeklyChecklist.find((item) => item.id === editingChecklistId) || null : null;
  const editingHasCustomDuration = Boolean(editingItem?.durationMinutes) && getChecklistEditDurationPreset(editingItem?.durationMinutes) === CHECKLIST_DURATION_KEEP_PRESET;

  const moveChecklistItem = (id: string, direction: 'up' | 'down') => {
    const index = visibleChecklist.findIndex((item) => item.id === id);
    if (index < 0) return;
    const neighbor = visibleChecklist[direction === 'up' ? index - 1 : index + 1];
    if (!neighbor || neighbor.done !== visibleChecklist[index].done) return;
    setWeeklyChecklist((prev) => reorderChecklistItems(prev, id, neighbor.id));
  };

  const todaySeed = getTodayDateKey();
  const currentWeekSeed = getCurrentWeekDateKey();
  // Parsed once on mount (and again when the tab becomes visible), not on every render/keystroke.
  const movieCandidates = useMemo(() => {
    const raw = loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, []);
    return (Array.isArray(raw) ? raw : [])
      .filter((item): item is Partial<CinemaItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
      .filter((item) => item.status === 'İzleyeceğim' && item.category === 'Film')
      .sort(compareDailyPickCandidates);
  }, [libraryReadKey]);
  const bookCandidates = useMemo(() => {
    const raw = loadJson<Partial<BookItem>[]>(KITAPLIK_BOOKS_KEY, []);
    return (Array.isArray(raw) ? raw : [])
      .filter((item): item is Partial<BookItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
      .filter((item) => item.status === 'Okuyacağım')
      .sort(compareDailyPickCandidates);
  }, [libraryReadKey]);
  // Reroll offsets are remembered for the current day (film) / week (book) only.
  const movieRefreshKey = homeUi.movieReroll?.seed === todaySeed ? homeUi.movieReroll.offset : 0;
  const bookRefreshKey = homeUi.bookReroll?.seed === currentWeekSeed ? homeUi.bookReroll.offset : 0;
  const dailyMovieSuggestion = useMemo(
    () => pickDailyStableItem(movieCandidates, `${todaySeed}-movie-${movieRefreshKey}`),
    [movieCandidates, movieRefreshKey, todaySeed]
  );
  const weeklyBookSuggestion = useMemo(
    () => pickDailyStableItem(bookCandidates, `${currentWeekSeed}-book-${bookRefreshKey}`),
    [bookCandidates, bookRefreshKey, currentWeekSeed]
  );
  const rerollMovie = () => setHomeUi((prev) => ({
    ...prev,
    movieReroll: { seed: todaySeed, offset: (prev.movieReroll?.seed === todaySeed ? prev.movieReroll.offset : 0) + 1 },
  }));
  const rerollBook = () => setHomeUi((prev) => ({
    ...prev,
    bookReroll: { seed: currentWeekSeed, offset: (prev.bookReroll?.seed === currentWeekSeed ? prev.bookReroll.offset : 0) + 1 },
  }));

  /** Updates one film/book through the same normalizer the Sinema/Kitaplık pages use (shape unchanged). */
  const updateLibraryEntry = <T extends { id: string; title: string }>(
    key: string,
    id: string,
    normalize: (entry: Record<string, unknown>) => T | null,
    messageFor: (item: T) => string
  ) => {
    const stored = loadJson<unknown[]>(key, []);
    if (!Array.isArray(stored)) return;
    const index = stored.findIndex((entry) => (entry as { id?: unknown } | null)?.id === id);
    if (index < 0) {
      showToast({ message: 'Kayıt bulunamadı; liste başka bir cihazda değişmiş olabilir.', tone: 'error' });
      setLibraryReadKey((current) => current + 1);
      return;
    }
    const previous = stored[index] as Record<string, unknown>;
    const nextEntry = normalize(previous);
    if (!nextEntry) return;
    const next = [...stored];
    next[index] = nextEntry;
    saveJson(key, next);
    setLibraryReadKey((current) => current + 1);
    showToast({
      message: messageFor(nextEntry),
      tone: 'success',
      action: { label: 'Geri al', onAction: () => restoreLibraryEntry(key, previous) },
    });
  };

  const markMovieWatched = (id: string) => updateLibraryEntry(
    SINEMA_LIST_KEY,
    id,
    (entry) => {
      // Same rule as the Sinema page: an explicit status change sets the watch date.
      const base = normalizeCinemaItem(entry as Partial<CinemaItem>);
      return base ? applyCinemaStatusChange(base, 'İzledim') : null;
    },
    (item) => `"${item.title}" izlendi olarak işaretlendi.`
  );

  const startBook = (id: string) => updateLibraryEntry(
    KITAPLIK_BOOKS_KEY,
    id,
    (entry) => normalizeBook({ ...(entry as Partial<BookItem>), status: 'Okuyorum' }),
    (item) => `"${item.title}" okunuyor olarak işaretlendi.`
  );

  const isMyBirthdayToday = todayEvents.some((event) => event.source === 'Kendi Doğum Günüm');
  const homeDateLabel = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  // getGreetingByHour returns "Selam!\nAlt cümle"; the header shows only the first, short line.
  const headerGreeting = isMyBirthdayToday ? `İyi ki doğdun ${userName}, bugün senin günün!` : greeting.split('\n')[0];
  const nowForRender = Date.now();
  const nearestCountdown = [...countdowns]
    .filter((countdown) => new Date(countdown.targetDate).getTime() > nowForRender)
    .sort((left, right) => new Date(left.targetDate).getTime() - new Date(right.targetDate).getTime())[0] || null;

  const renderChecklistRow = (item: WeeklyChecklistItem, visibleIndex: number) => {
    const isDeferred = isChecklistItemDeferred(item);
    const previousVisible = visibleChecklist[visibleIndex - 1];
    const nextVisible = visibleChecklist[visibleIndex + 1];
    return (
      <HomeChecklistRow
        key={item.id}
        item={item}
        variant="full"
        isEditing={editingChecklistId === item.id}
        isOverdue={isChecklistItemOverdue(item)}
        isDeferred={isDeferred}
        isTodayActive={!item.done && Boolean(item.focusToday) && !isDeferred}
        onToggleDone={() => toggleChecklistItem(item.id)}
        onEdit={() => startEditingChecklistItem(item)}
        onToggleToday={() => toggleChecklistTodayFocus(item.id)}
        onToggleDefer={() => deferChecklistItemToTomorrow(item.id)}
        onDelete={() => deleteChecklistItem(item)}
        canReorder={canReorderChecklist}
        canMoveUp={canReorderChecklist && Boolean(previousVisible) && previousVisible.done === item.done}
        canMoveDown={canReorderChecklist && Boolean(nextVisible) && nextVisible.done === item.done}
        onMoveUp={() => moveChecklistItem(item.id, 'up')}
        onMoveDown={() => moveChecklistItem(item.id, 'down')}
        menuOpen={openChecklistMenuId === item.id}
        onToggleMenu={() => setOpenChecklistMenuId((current) => (current === item.id ? null : item.id))}
        onCloseMenu={() => setOpenChecklistMenuId(null)}
        draggable={canDragChecklist}
        dragging={draggedChecklistId === item.id}
        onDragStart={(event) => {
          checklistDragClientYRef.current = event.clientY;
          setDraggedChecklistId(item.id);
        }}
        onDragEnd={() => {
          checklistDragClientYRef.current = null;
          setDraggedChecklistId(null);
        }}
        onDragOver={(event) => {
          checklistDragClientYRef.current = event.clientY;
          if (draggedChecklistId) event.preventDefault();
        }}
        onDrop={() => {
          if (canReorderChecklist) handleChecklistDrop(item.id);
        }}
      />
    );
  };

  const renderTodayRow = (item: WeeklyChecklistItem) => {
    const isDeferred = isChecklistItemDeferred(item);
    return (
      <HomeChecklistRow
        key={`today-${item.id}`}
        item={item}
        variant="today"
        isEditing={editingChecklistId === item.id}
        isOverdue={isChecklistItemOverdue(item)}
        isDeferred={isDeferred}
        isTodayActive={!item.done && Boolean(item.focusToday) && !isDeferred}
        onToggleDone={() => toggleChecklistItem(item.id, { focusOpenAfterRestore: false })}
        onEdit={() => startEditingChecklistItem(item)}
      />
    );
  };

  const todayHasContent = todayFocusedDisplay.length > 0 || overdueOutsideFocus.length > 0 || todayEvents.length > 0;

  return (
    <section className="home-page">
      <div className="home-layout">
        <div className="card home-header">
          <h1 className="home-greeting">{headerGreeting}</h1>
          <div className="home-header-chips">
            <span className="chip home-header-chip">{homeDateLabel}</span>
            <span className="chip home-header-chip">{getSeasonInfo()}</span>
            {weather ? <span className="chip home-header-chip">{`${Math.round(weather.temp)}°C • ${weather.description}`}</span> : null}
            {nearestCountdown ? (
              <span className="chip home-header-chip accent" title={formatCountdownTarget(nearestCountdown.targetDate)}>
                {`${nearestCountdown.title} • ${formatCountdownRemaining(nearestCountdown.targetDate, nowForRender)}`}
              </span>
            ) : null}
          </div>
        </div>

        <div className="home-col home-col-main">
          <HomeCard
            title="Bugün"
            icon="spark"
            className="home-today-card"
            actions={(
              <span className={overdueChecklistItems.length > 0 ? 'chip home-chip home-chip-overdue' : 'chip home-chip'}>
                {overdueChecklistItems.length > 0 ? `${overdueChecklistItems.length} geciken` : 'Geciken yok'}
              </span>
            )}
          >
            <form
              ref={composerRef}
              className={editingChecklistId ? 'home-composer editing' : 'home-composer'}
              onSubmit={submitChecklistForm}
              onKeyDown={handleComposerKeyDown}
            >
              {editingChecklistId ? (
                <div className="home-composer-editing" role="status">
                  <span>{editingItem ? `Düzenleniyor: "${editingItem.text}"` : 'Madde düzenleniyor'}</span>
                  <button type="button" className="home-text-btn" onClick={cancelEditingChecklistItem}>Vazgeç <kbd>Esc</kbd></button>
                </div>
              ) : null}
              <div className="home-composer-row">
                <input
                  ref={quickAddInputRef}
                  className="text-input home-input"
                  value={checklistInput}
                  onChange={(event) => setChecklistInput(event.target.value)}
                  placeholder={editingChecklistId ? 'Maddeyi düzenle' : 'Yeni görev ekle…'}
                  aria-label={editingChecklistId ? 'Checklist maddesini düzenle' : 'Yeni checklist maddesi'}
                  aria-keyshortcuts="n"
                  enterKeyHint="done"
                />
                <button type="submit" className="primary-btn home-btn">{editingChecklistId ? 'Kaydet' : 'Ekle'}</button>
              </div>
              <button
                type="button"
                className="home-text-btn home-composer-detail-toggle"
                onClick={() => setIsChecklistDetailsOpen((current) => !current)}
                aria-expanded={isChecklistDetailsOpen}
                aria-controls={composerDetailsId}
              >
                {isChecklistDetailsOpen ? 'Detayı gizle' : 'Detay ekle'}
              </button>
              {isChecklistDetailsOpen ? (
                <div className="home-composer-details" id={composerDetailsId}>
                  <label className="home-field">
                    <span className="home-field-label">Kategori</span>
                    <input
                      className="text-input home-input"
                      value={checklistCategoryInput}
                      onChange={(event) => setChecklistCategoryInput(event.target.value)}
                      placeholder="Örn. İş, Ev"
                      list={categoryListId}
                      autoComplete="off"
                    />
                    <datalist id={categoryListId}>
                      {checklistCategories.map((category) => <option key={category} value={category} />)}
                    </datalist>
                  </label>
                  <label className="home-field home-field-note">
                    <span className="home-field-label">Not</span>
                    <textarea
                      className="text-input home-input home-textarea"
                      value={checklistNoteInput}
                      onChange={(event) => setChecklistNoteInput(event.target.value)}
                      placeholder="İsteğe bağlı"
                      rows={2}
                    />
                  </label>
                  <div className="home-field home-field-wide">
                    <span className="home-field-label" id={durationLabelId}>Süre</span>
                    <div className="home-pill-row" role="group" aria-labelledby={durationLabelId}>
                      <button
                        type="button"
                        className={checklistDurationPreset === '' ? 'home-pill active' : 'home-pill'}
                        aria-pressed={checklistDurationPreset === ''}
                        onClick={() => setChecklistDurationPreset('')}
                      >
                        Süre yok
                      </button>
                      {editingHasCustomDuration && editingItem ? (
                        <button
                          type="button"
                          className={checklistDurationPreset === CHECKLIST_DURATION_KEEP_PRESET ? 'home-pill active' : 'home-pill'}
                          aria-pressed={checklistDurationPreset === CHECKLIST_DURATION_KEEP_PRESET}
                          onClick={() => setChecklistDurationPreset(CHECKLIST_DURATION_KEEP_PRESET)}
                        >
                          {`Mevcut (${formatExactDuration(editingItem.durationMinutes || 0) || formatChecklistDuration(editingItem.durationMinutes)})`}
                        </button>
                      ) : null}
                      {CHECKLIST_DURATION_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className={checklistDurationPreset === preset.id ? 'home-pill active' : 'home-pill'}
                          aria-pressed={checklistDurationPreset === preset.id}
                          onClick={() => setChecklistDurationPreset(preset.id)}
                        >
                          {preset.labelTr}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="home-field home-field-wide">
                    <button
                      type="button"
                      className={checklistFocusToday ? 'home-today-toggle active' : 'home-today-toggle'}
                      aria-pressed={checklistFocusToday}
                      onClick={() => setChecklistFocusToday((current) => !current)}
                    >
                      Bugün odağına al
                    </button>
                  </div>
                </div>
              ) : null}
            </form>

            {nextDeadlineChecklistItem ? (
              <p className="home-today-deadline">
                <ToolIcon name="clock" className="tool-icon" />
                <span>
                  {'En yakın süre: '}
                  <strong>{formatChecklistRemainingTime(nextDeadlineChecklistItem, 'tr')}</strong>
                  {` · ${nextDeadlineChecklistItem.text}`}
                </span>
              </p>
            ) : null}

            {todayFocusedDisplay.length > 0 ? (
              <div className="home-today-group">
                <h3 className="home-group-title"><span className="home-dot today" aria-hidden="true" />Bugünün odağı <span className="home-count-badge">{todayFocusedChecklist.length}</span></h3>
                <ul className="home-task-list">{todayFocusedDisplay.map(renderTodayRow)}</ul>
              </div>
            ) : null}
            {overdueOutsideFocus.length > 0 ? (
              <div className="home-today-group">
                <h3 className="home-group-title"><span className="home-dot overdue" aria-hidden="true" />Gecikenler <span className="home-count-badge">{overdueOpenCount}</span></h3>
                <ul className="home-task-list">
                  {(showAllOverdue ? overdueOutsideFocus : overdueOutsideFocus.slice(0, OVERDUE_PREVIEW_COUNT)).map(renderTodayRow)}
                </ul>
                {overdueOutsideFocus.length > OVERDUE_PREVIEW_COUNT ? (
                  <button type="button" className="home-text-btn" onClick={() => setShowAllOverdue((value) => !value)} aria-expanded={showAllOverdue}>
                    {showAllOverdue ? 'Daha az göster' : `Tümünü göster (${overdueOutsideFocus.length})`}
                  </button>
                ) : null}
              </div>
            ) : null}
            {todayEvents.length > 0 ? (
              <div className="home-today-group">
                <h3 className="home-group-title"><span className="home-dot event" aria-hidden="true" />Takvimde bugün <span className="home-count-badge">{todayEvents.length}</span></h3>
                <ul className="home-today-events">
                  {todayEvents.map((event) => (
                    <li key={event.id} className="home-today-event">
                      <span className="home-today-event-time">{event.timeLabel}</span>
                      <div className="home-today-event-copy">
                        <strong>{event.title}</strong>
                        {event.celebrationText ? <span className="home-muted-line">{event.celebrationText}</span> : null}
                      </div>
                      <span className="home-today-event-chips">
                        <span className={event.chipClassName}>{event.chipLabel}</span>
                        {event.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!todayHasContent ? (
              weeklyChecklist.length === 0 ? (
                <div className="home-empty-state">
                  <strong>Hoş geldin! İlk görevini ekleyerek başla.</strong>
                  <span>Yukarıdaki alana yaz ve Enter'a bas. İstersen “Detay ekle” ile kategori, not ve süre de verebilirsin. Kısayol: <kbd>N</kbd></span>
                </div>
              ) : (
                <p className="home-empty-line"><span>Bugün için odak veya etkinlik yok. Listeden bir maddeyi “Bugün” yaparak buraya alabilirsin.</span></p>
              )
            ) : null}
          </HomeCard>

          <HomeCard
            title="Checklist"
            icon="check"
            className="home-checklist-card"
            actions={weeklyChecklist.length > 0 ? (
              <button
                type="button"
                className="home-collapse-toggle always"
                onClick={() => setIsChecklistExpanded((current) => !current)}
                aria-expanded={isChecklistExpanded}
                aria-label={isChecklistExpanded ? 'Checklisti daralt' : 'Checklisti aç'}
              >
                {isChecklistExpanded ? 'Daralt' : 'Aç'}
              </button>
            ) : null}
          >
            {weeklyChecklist.length === 0 ? (
              <div className="home-empty-line">
                <span>Checklist boş.</span>
                <button type="button" className="secondary-btn home-btn slim" onClick={requestComposerFocus}>İlk görevi ekle</button>
              </div>
            ) : (
              <>
                <HorizontalScroller className="home-chip-row home-chip-strip" role="group" aria-label="Checklist görünümü">
                  {checklistScopeFilters.map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      className={activeChecklistScope === filter.id ? 'home-filter-chip active' : 'home-filter-chip'}
                      aria-pressed={activeChecklistScope === filter.id}
                      onClick={() => setActiveChecklistScope(filter.id)}
                    >
                      <span>{filter.label}</span>
                      <span className="home-filter-count">{filter.count}</span>
                    </button>
                  ))}
                </HorizontalScroller>
                {checklistCategories.length > 0 ? (
                  <div className="home-chip-strip-row">
                  {/* One draggable row (no wrapping) however many categories there are; "yönet" stays visible. */}
                  <HorizontalScroller className="home-chip-row home-chip-strip" role="group" aria-label="Kategori filtresi">
                    <button
                      type="button"
                      className={activeChecklistCategoryFilter === 'all' ? 'home-filter-chip active' : 'home-filter-chip'}
                      aria-pressed={activeChecklistCategoryFilter === 'all'}
                      onClick={() => setActiveChecklistCategoryFilter('all')}
                    >
                      Tüm kategoriler
                    </button>
                    {checklistCategories.map((category) => {
                      const tone = getChecklistCategoryTone(category);
                      const isActive = activeChecklistCategoryFilter === category;
                      return (
                        <button
                          key={`filter-${category}`}
                          type="button"
                          className={isActive ? 'home-filter-chip category active' : 'home-filter-chip category'}
                          aria-pressed={isActive}
                          onClick={() => setActiveChecklistCategoryFilter((current) => (current === category ? 'all' : category))}
                          style={{
                            background: isActive ? tone.activeBackgroundColor : tone.backgroundColor,
                            borderColor: isActive ? tone.activeBorderColor : tone.borderColor,
                            color: tone.textColor,
                          }}
                        >
                          {category}
                        </button>
                      );
                    })}
                  </HorizontalScroller>
                    <button type="button" className="home-text-btn" onClick={() => setCategoryManagerOpen(true)}>Kategorileri yönet</button>
                  </div>
                ) : null}
                {!canReorderChecklist && visibleChecklist.length > 1 ? (
                  <p className="home-help-text">Sıralama yalnızca “Açık” veya “Tümü” görünümünde, kategori filtresi kapalıyken değiştirilebilir.</p>
                ) : null}
                {visibleChecklist.length > 0 ? (
                  <ul className="home-task-list">{visibleChecklist.map(renderChecklistRow)}</ul>
                ) : (
                  <p className="home-empty-line"><span>{emptyChecklistMessage}</span></p>
                )}
                {hiddenChecklistCount > 0 ? (
                  <button type="button" className="home-text-btn" onClick={() => setIsChecklistExpanded(true)}>
                    {`+${hiddenChecklistCount} madde daha · Tümünü göster`}
                  </button>
                ) : null}
                {completedChecklistCount > 0 || completedChecklistHistory.length > 0 ? (
                  <div className="home-checklist-footer">
                    {completedChecklistHistory.length > 0 ? (
                      <button type="button" className="home-text-btn" onClick={() => setShowChecklistHistory((current) => !current)} aria-expanded={showChecklistHistory}>
                        {showChecklistHistory ? 'Geçmişi gizle' : `Geçmişi göster (${completedChecklistHistory.length})`}
                      </button>
                    ) : null}
                    {completedChecklistCount > 0 ? (
                      <button type="button" className="secondary-btn home-btn slim" onClick={archiveCompletedChecklistItems}>
                        {`Tamamlananları arşivle (${completedChecklistCount})`}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {showChecklistHistory && completedChecklistHistory.length > 0 ? (
                  <ul className="home-history-list" aria-label="Son tamamlananlar">
                    {completedChecklistHistory.map((item) => (
                      <li key={`history-${item.id}`} className="home-history-row">
                        <div className="home-history-copy">
                          <strong>{item.text}</strong>
                          <span className="home-muted-line">{formatChecklistHistoryTime(item.completedAt || item.createdAt || Date.now(), 'tr')}</span>
                        </div>
                        {item.category ? (
                          <span className="chip home-chip" style={{ background: getChecklistCategoryTone(item.category).backgroundColor, borderColor: getChecklistCategoryTone(item.category).borderColor, color: getChecklistCategoryTone(item.category).textColor }}>{item.category}</span>
                        ) : null}
                        <button type="button" className="home-today-toggle neutral" onClick={() => toggleChecklistItem(item.id)}>Tamamlanmadı</button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </HomeCard>
        </div>

        <div className="home-col home-col-side">
          <HomeDailySummaryCard
            clockTick={clockTick}
            collapsed={Boolean(homeUi.collapsed.daily)}
            onToggleCollapsed={() => toggleSection('daily')}
          />
          <HomeUpcomingEventsCard
            events={upcomingMonthlyEvents}
            todayKey={todayMin}
            collapsed={Boolean(homeUi.collapsed.events)}
            onToggleCollapsed={() => toggleSection('events')}
          />
          <HomeWeatherCard
            weather={weather}
            hourlyForecast={hourlyForecast}
            loading={weatherLoading}
            error={weatherError}
            canRetry={Boolean(WEATHER_API_URL)}
            updatedAt={weatherUpdatedAt}
            locationLabel={locationLabel}
            clockTick={clockTick}
            showSettings={showWeatherSettings}
            onToggleSettings={toggleWeatherSettings}
            cityInput={weatherInput}
            districtInput={districtInput}
            neighborhoodInput={neighborhoodInput}
            onCityInputChange={setWeatherInput}
            onDistrictInputChange={setDistrictInput}
            onNeighborhoodInputChange={setNeighborhoodInput}
            onSubmitLocation={() => void fetchWeather(weatherInput, districtInput, neighborhoodInput)}
            onRefresh={refreshWeatherNow}
            onRetry={retryWeather}
            outingOpen={homeUi.outingOpen}
            onToggleOuting={() => setHomeUi((prev) => ({ ...prev, outingOpen: !prev.outingOpen }))}
            outingStart={homeUi.outingStart}
            outingEnd={homeUi.outingEnd}
            onOutingStartChange={(value) => setHomeUi((prev) => ({ ...prev, outingStart: value }))}
            onOutingEndChange={(value) => setHomeUi((prev) => ({ ...prev, outingEnd: value }))}
            collapsed={Boolean(homeUi.collapsed.weather)}
            onToggleCollapsed={() => toggleSection('weather')}
          />
          <HomeCountdownsCard
            countdowns={countdowns}
            title={countdownTitle}
            onTitleChange={setCountdownTitle}
            dateTime={countdownDateTime}
            onDateTimeChange={setCountdownDateTime}
            onCreate={addCountdown}
            onDelete={(countdown) => removeCountdownWithUndo(countdown, 'deleted')}
            onArchive={(countdown) => removeCountdownWithUndo(countdown, 'expired')}
            collapsed={Boolean(homeUi.collapsed.countdowns)}
            onToggleCollapsed={() => toggleSection('countdowns')}
          />
        </div>

        <div className="home-col home-col-bottom">
          <HomeRecommendationsCard
            movie={dailyMovieSuggestion}
            book={weeklyBookSuggestion}
            movieCount={movieCandidates.length}
            bookCount={bookCandidates.length}
            onRerollMovie={rerollMovie}
            onRerollBook={rerollBook}
            onMarkMovieWatched={markMovieWatched}
            onStartBook={startBook}
            collapsed={Boolean(homeUi.collapsed.recommendations)}
            onToggleCollapsed={() => toggleSection('recommendations')}
          />
        </div>
      </div>

      <Modal open={categoryManagerOpen} title="Kategorileri yönet" onClose={() => setCategoryManagerOpen(false)}>
        {checklistCategories.length === 0 ? (
          <p className="muted">Henüz kategori yok.</p>
        ) : (
          <ul className="home-category-list">
            {checklistCategories.map((category) => {
              const tone = getChecklistCategoryTone(category);
              const count = weeklyChecklist.filter((item) => normalizeChecklistCategory(item.category) === category).length;
              return (
                <li key={`manage-${category}`} className="home-category-row">
                  <span className="chip home-chip" style={{ background: tone.backgroundColor, borderColor: tone.borderColor, color: tone.textColor }}>{category}</span>
                  <span className="home-muted-line">{`${count} madde`}</span>
                  <button type="button" className="secondary-btn home-btn slim danger-text" onClick={() => deleteChecklistCategory(category)} aria-label={`${category} kategorisini sil`}>Sil</button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="home-help-text">Bir kategoriyi silmek yalnızca etiketi kaldırır; maddeler silinmez. İşlem bildirimden geri alınabilir.</p>
      </Modal>
    </section>
  );
}
