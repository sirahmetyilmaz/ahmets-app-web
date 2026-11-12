import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RRule, RRuleSet, type Options as RRuleOptions, type Weekday as RRuleWeekday } from 'rrule';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDayForSourceId, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { auth, firebaseEnabled } from '../firebase';
import type { SyncStorageKey } from '../syncKeys';
import { isStoredArrayUnreadable } from '../app/storageGuard';
import { dedupeManagedSpecialEvents } from './TakvimPageModel';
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
  normalizeCinemaItem, nextCinemaStatus, normalizeBookStatus, inferDatesByBookStatus, normalizeBook, getNextBookStatus, parseDurationToMinutes, getGreetingByHour,
  getSeasonInfo, getOutfitSuggestion, formatHourMinuteInput, isValidHourMinute, toMinuteValue, formatDateTurkish, formatDateRangeTurkish, formatDateTimeTurkish,
  pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates, getCurrentWeekDateKey
} from '../app/shared';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates, CalendarCollectionId
} from '../app/shared';
import { appendArchiveItems, createArchiveItem } from '../archive';

export const parseCountdownDateTimeInput = (value: string) => {
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{2})[./-](\d{2})[./-](\d{4})\s+([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  const normalized = `${year}-${month}-${day}T${hour}:${minute}:00`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  const isSameDate =
    parsed.getFullYear() === Number(year) &&
    parsed.getMonth() + 1 === Number(month) &&
    parsed.getDate() === Number(day) &&
    parsed.getHours() === Number(hour) &&
    parsed.getMinutes() === Number(minute);
  return isSameDate ? parsed : null;
};

export const formatCountdownDateTime = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${pad(parsed.getDate())}.${pad(parsed.getMonth() + 1)}.${parsed.getFullYear()} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
};

export const getWeekdayLabelFromParts = (year: string, month: string, day: string) => {
  const parsed = new Date(`${year}-${month}-${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('tr-TR', { weekday: 'long' });
};

export const HOME_ALL_DAY_EVENT_LABELS = ['tüm gün', 'tum gün', 'all day'];

export const HOME_COLLECTION_META: Record<CalendarCollectionId, { label: string; chipClassName: string }> = {
  personal: { label: 'Kişisel', chipClassName: 'chip chip-personal' },
  family: { label: 'Aile', chipClassName: 'chip chip-family' },
  work: { label: 'İş', chipClassName: 'chip chip-work' },
  health: { label: 'Sağlık', chipClassName: 'chip chip-health' },
};

export const isHomeCalendarCollectionId = (value: unknown): value is CalendarCollectionId =>
  value === 'personal' || value === 'family' || value === 'work' || value === 'health';

export const getHomeCalendarCollectionMeta = (collectionId?: CalendarCollectionId) =>
  HOME_COLLECTION_META[isHomeCalendarCollectionId(collectionId) ? collectionId : 'personal'];

export const HOME_RRULE_WEEKDAY_MAP: Record<string, RRuleWeekday> = {
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
  SU: RRule.SU,
};

export const getUtcNoonDateFromIso = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
};

export const formatUtcDateAsIso = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

export const addDaysToDateKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + days);
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
};

export const SPECIAL_EVENTS_KEY = '@TakvimScreen:specialEvents';
export const BUILT_IN_SPECIAL_OVERRIDES_KEY = '@TakvimScreen:builtInSpecialOverrides';
export const SPECIAL_EVENTS_DEFAULT_MERGE_KEY = '@TakvimScreen:specialEventsDefaultMergeVersion';
export const SPECIAL_EVENTS_DEFAULT_MERGE_VERSION = '2026-08-10-dynamic-special-days';
export const NEW_DEFAULT_SPECIAL_SOURCE_IDS = new Set(['turkculuk-gunu']);

export type HomeBuiltInSpecialOverride = {
  sourceId: string;
  title: string;
  date: string;
  endDate?: string;
  source: 'Özel Gün' | 'Hafta';
  updatedAt: number;
  usesBuiltInRule?: boolean;
};

export type HomeManagedSpecialEvent = HomeBuiltInSpecialOverride;

export type HomeEditableBuiltInSpecialEvent = {
  id: string;
  sourceId: string;
  date: string;
  endDate?: string;
  title: string;
  source: 'Özel Gün' | 'Hafta';
};

export const getAnnualSpecialDateForYear = (date: string, year: number) => {
  const [, month, day] = date.split('-');
  return `${year}-${month || '01'}-${day || '01'}`;
};

export const getAnnualBuiltInSpecialSourceId = (id: string, date: string) => {
  const year = date.slice(0, 4);
  const yearToken = `-${year}`;
  const yearIndex = id.indexOf(yearToken);
  return yearIndex >= 0 ? id.slice(0, yearIndex) : id;
};

export const buildHomeDefaultManagedSpecialEvents = () =>
  collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([new Date().getFullYear()])).map((event) => ({
    sourceId: getAnnualBuiltInSpecialSourceId(event.id, event.date),
    title: event.title,
    date: getAnnualSpecialDateForYear(event.date, 0),
    endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, 0) : undefined,
    source: event.source,
    updatedAt: Date.now(),
    usesBuiltInRule: true,
  } satisfies HomeManagedSpecialEvent));

export const upgradeHomeManagedSpecialEventRules = (events: HomeManagedSpecialEvent[]) => {
  const seedYear = new Date().getFullYear();
  // Drop duplicate copies left by older sync merges (see dedupeManagedSpecialEvents).
  return dedupeManagedSpecialEvents(events).map((event) => {
    if (typeof event.usesBuiltInRule === 'boolean') return event;
    const builtInEvent = resolveBuiltInSpecialDayForSourceId(event.sourceId, seedYear);
    if (!builtInEvent || builtInEvent.title !== event.title) return event;
    const expectedDate = getAnnualSpecialDateForYear(builtInEvent.date, 0);
    const expectedEndDate = builtInEvent.endDate ? getAnnualSpecialDateForYear(builtInEvent.endDate, 0) : undefined;
    if (event.date !== expectedDate || event.endDate !== expectedEndDate) return event;
    return { ...event, usesBuiltInRule: true };
  });
};

export const mergeHomeNewDefaultManagedSpecialEvents = (events: HomeManagedSpecialEvent[]) => {
  const nextEvents = [...events];
  const existingSourceIds = new Set(nextEvents.map((event) => event.sourceId));
  buildHomeDefaultManagedSpecialEvents()
    .filter((event) => NEW_DEFAULT_SPECIAL_SOURCE_IDS.has(event.sourceId))
    .forEach((event) => {
      if (existingSourceIds.has(event.sourceId)) return;
      existingSourceIds.add(event.sourceId);
      nextEvents.push(event);
    });
  return nextEvents;
};

export const loadHomeManagedSpecialEvents = (events: HomeManagedSpecialEvent[]) => {
  const upgradedEvents = upgradeHomeManagedSpecialEventRules(events);
  if (localStorage.getItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY) === SPECIAL_EVENTS_DEFAULT_MERGE_VERSION) {
    if (JSON.stringify(upgradedEvents) !== JSON.stringify(events)) saveJson(SPECIAL_EVENTS_KEY, upgradedEvents);
    return upgradedEvents;
  }
  const mergedEvents = mergeHomeNewDefaultManagedSpecialEvents(upgradedEvents);
  saveJson(SPECIAL_EVENTS_KEY, mergedEvents);
  localStorage.setItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY, SPECIAL_EVENTS_DEFAULT_MERGE_VERSION);
  return mergedEvents;
};

export const getHomeEditableBuiltInSpecialEvents = (years: number[]) => {
  // Stored but unreadable: fall through to the defaults below without writing over it.
  const hasManagedSpecialEvents = localStorage.getItem(SPECIAL_EVENTS_KEY) !== null && !isStoredArrayUnreadable(SPECIAL_EVENTS_KEY);
  const managedEvents = hasManagedSpecialEvents
    ? loadHomeManagedSpecialEvents(loadJson<HomeManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, []))
    : [];
  const legacyOverrides = loadJson<HomeBuiltInSpecialOverride[]>(BUILT_IN_SPECIAL_OVERRIDES_KEY, []);
  const uniqueYears = Array.from(new Set(years)).filter((year) => Number.isFinite(year));
  const sourceEvents = hasManagedSpecialEvents
    ? managedEvents
    : legacyOverrides.length
      ? loadHomeManagedSpecialEvents(legacyOverrides)
      : buildHomeDefaultManagedSpecialEvents();
  return sourceEvents.flatMap((event) => uniqueYears.map((year) => {
    const builtInEvent = event.usesBuiltInRule ? resolveBuiltInSpecialDayForSourceId(event.sourceId, year) : null;
    return {
      id: `special-${event.sourceId}-${year}`,
      sourceId: event.sourceId,
      date: builtInEvent?.date || getAnnualSpecialDateForYear(event.date, year),
      endDate: builtInEvent?.endDate || (event.endDate ? getAnnualSpecialDateForYear(event.endDate, year) : undefined),
      title: event.title,
      source: event.source,
    } satisfies HomeEditableBuiltInSpecialEvent;
  }));
};

export const isDateRangeActiveOn = (startDate: string, endDate: string | undefined, dateKey: string) =>
  startDate <= dateKey && (endDate || startDate) >= dateKey;

export const isDateRangeWithin = (startDate: string, endDate: string | undefined, minDate: string, maxDate: string) =>
  startDate <= maxDate && (endDate || startDate) >= minDate;

export type HomeEventRecurrenceJson = NonNullable<NonNullable<CustomEvent['recurrence']>['json']>;

export const getRecurrenceUntilIsoDate = (until?: string) => {
  if (!until || until.length < 8) return null;
  return `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
};

export const buildHomeEventRRuleSet = (event: CustomEvent) => {
  const recurrence = event.recurrence;
  if (!recurrence?.json) return null;
  const json = recurrence.json as HomeEventRecurrenceJson;
  const options: Partial<RRuleOptions> = {
    dtstart: getUtcNoonDateFromIso(event.date),
    interval: Math.max(1, json.interval || 1),
  };

  if (json.freq === 'DAILY') options.freq = RRule.DAILY;
  if (json.freq === 'WEEKLY') options.freq = RRule.WEEKLY;
  if (json.freq === 'MONTHLY') options.freq = RRule.MONTHLY;
  if (json.freq === 'YEARLY') options.freq = RRule.YEARLY;
  if (json.byDay?.length) {
    options.byweekday = json.byDay.map((code) => HOME_RRULE_WEEKDAY_MAP[code]).filter(Boolean);
  }
  if (typeof json.bySetPos === 'number') options.bysetpos = json.bySetPos;
  if (typeof json.byMonth === 'number') options.bymonth = json.byMonth;
  if (typeof json.byMonthDay === 'number') options.bymonthday = json.byMonthDay;
  if (json.until) {
    const untilIso = getRecurrenceUntilIsoDate(json.until);
    if (untilIso) options.until = getUtcNoonDateFromIso(untilIso);
  }
  if (typeof json.count === 'number') options.count = json.count;
  if (typeof options.freq !== 'number') return null;

  const set = new RRuleSet();
  set.rrule(new RRule(options as RRuleOptions));
  recurrence.exdates?.forEach((isoDate) => set.exdate(getUtcNoonDateFromIso(isoDate)));
  return set;
};

export const getNextHomeRecurringOccurrenceDate = (event: CustomEvent, fromIso: string) => {
  const set = buildHomeEventRRuleSet(event);
  if (!set) return null;
  const next = set.after(getUtcNoonDateFromIso(fromIso), true);
  return next ? formatUtcDateAsIso(next) : null;
};

export const formatHomeCustomEventTime = (event: CustomEvent) => {
  if (event.allDay) return 'Tüm gün';
  if (event.time) {
    const normalized = event.time.trim().toLocaleLowerCase('tr-TR');
    if (HOME_ALL_DAY_EVENT_LABELS.includes(normalized)) return 'Tüm gün';
    if (isValidHourMinute(event.time)) {
      return event.endTime && isValidHourMinute(event.endTime) ? `${event.time}-${event.endTime}` : event.time;
    }
    if (/^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.test(event.time)) return event.time;
  }
  return 'Saat belirtilmedi';
};

export type HomeDraftState = Partial<{
  checklistInput: string;
  checklistCategoryInput: string;
  checklistNoteInput: string;
  checklistDurationPreset: string;
  checklistFocusToday: boolean;
  isChecklistExpanded: boolean;
  countdownTitle: string;
  countdownDateTime: string;
  weatherInput: string;
  districtInput: string;
  neighborhoodInput: string;
}>;

export const normalizeChecklistCategory = (value?: string | null) => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
};

export const normalizeChecklistDurationMinutes = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const normalized = Math.round(value);
  return normalized > 0 ? normalized : null;
};

export const normalizeChecklistNote = (value: unknown) => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

export const CHECKLIST_DURATION_PRESETS = [
  { id: '1-day', labelTr: '1 gün', labelEn: '1 day', minutes: 24 * 60 },
  { id: '2-day', labelTr: '2 gün', labelEn: '2 days', minutes: 2 * 24 * 60 },
  { id: '3-day', labelTr: '3 gün', labelEn: '3 days', minutes: 3 * 24 * 60 },
  { id: '1-week', labelTr: '1 hafta', labelEn: '1 week', minutes: 7 * 24 * 60 },
  { id: '2-week', labelTr: '2 hafta', labelEn: '2 weeks', minutes: 14 * 24 * 60 },
  { id: '1-month', labelTr: '1 ay', labelEn: '1 month', minutes: 30 * 24 * 60 },
] as const;

export const getChecklistDurationPresetMinutes = (presetId?: string | null) =>
  CHECKLIST_DURATION_PRESETS.find((preset) => preset.id === presetId)?.minutes ?? null;

export const getChecklistDurationPresetId = (durationMinutes?: number | null) =>
  CHECKLIST_DURATION_PRESETS.find((preset) => preset.minutes === durationMinutes)?.id ?? '';

export const formatChecklistDuration = (durationMinutes?: number | null) => {
  if (!durationMinutes || durationMinutes <= 0) return '';
  const preset = CHECKLIST_DURATION_PRESETS.find((item) => item.minutes === durationMinutes);
  if (preset) return preset.labelTr;
  const days = Math.floor(durationMinutes / (24 * 60));
  if (days > 0) return `${days} gün`;
  const hours = Math.floor(durationMinutes / 60);
  if (hours > 0) return `${hours} saat`;
  return `${durationMinutes} dk`;
};

export const formatChecklistRemainingTime = (item: WeeklyChecklistItem, language: 'tr' | 'en') => {
  if (!item.durationMinutes || !item.createdAt) return '';
  const dueAt = item.createdAt + item.durationMinutes * 60 * 1000;
  const diff = dueAt - Date.now();
  const absMinutes = Math.max(1, Math.ceil(Math.abs(diff) / (60 * 1000)));
  const dayMinutes = 24 * 60;
  const weekMinutes = 7 * dayMinutes;
  const monthMinutes = 30 * dayMinutes;
  const hourMinutes = 60;
  const units = language === 'en'
    ? [
        { size: monthMinutes, singular: 'month', plural: 'months' },
        { size: weekMinutes, singular: 'week', plural: 'weeks' },
        { size: dayMinutes, singular: 'day', plural: 'days' },
        { size: hourMinutes, singular: 'hour', plural: 'hours' },
        { size: 1, singular: 'minute', plural: 'minutes' },
      ]
    : [
        { size: monthMinutes, singular: 'ay', plural: 'ay' },
        { size: weekMinutes, singular: 'hafta', plural: 'hafta' },
        { size: dayMinutes, singular: 'gün', plural: 'gün' },
        { size: hourMinutes, singular: 'saat', plural: 'saat' },
        { size: 1, singular: 'dk', plural: 'dk' },
      ];

  let remaining = absMinutes;
  const parts: string[] = [];
  for (const unit of units) {
    if (remaining < unit.size) continue;
    const value = Math.floor(remaining / unit.size);
    remaining -= value * unit.size;
    parts.push(`${value} ${value === 1 ? unit.singular : unit.plural}`);
    // Two units are precise enough ("7 ay 1 hafta") and keep the chip on one line.
    if (parts.length === 2) break;
  }

  const label = parts.join(' ') || `1 ${language === 'en' ? 'minute' : 'dk'}`;

  if (diff >= 0) {
    return language === 'en' ? `${label} left` : `${label} kaldı`;
  }
  return language === 'en' ? `${label} overdue` : `${label} gecikti`;
};

export type ChecklistScope = 'all' | 'open' | 'today' | 'overdue' | 'deferred' | 'done';

export const CHECKLIST_CATEGORY_TONES = [
  { backgroundColor: 'rgba(29, 50, 77, 0.88)', borderColor: 'rgba(90, 146, 214, 0.72)', textColor: '#E4F0FF', activeBackgroundColor: 'rgba(33, 68, 109, 0.98)', activeBorderColor: 'rgba(132, 185, 255, 0.9)' },
  { backgroundColor: 'rgba(36, 57, 36, 0.88)', borderColor: 'rgba(88, 165, 106, 0.72)', textColor: '#DBFBE3', activeBackgroundColor: 'rgba(44, 80, 49, 0.98)', activeBorderColor: 'rgba(123, 214, 143, 0.9)' },
  { backgroundColor: 'rgba(70, 50, 33, 0.88)', borderColor: 'rgba(200, 148, 77, 0.72)', textColor: '#FFEAD2', activeBackgroundColor: 'rgba(91, 65, 41, 0.98)', activeBorderColor: 'rgba(242, 183, 107, 0.9)' },
  { backgroundColor: 'rgba(63, 38, 63, 0.88)', borderColor: 'rgba(183, 119, 198, 0.72)', textColor: '#F9E1FF', activeBackgroundColor: 'rgba(85, 48, 92, 0.98)', activeBorderColor: 'rgba(217, 154, 232, 0.9)' },
  { backgroundColor: 'rgba(45, 52, 70, 0.88)', borderColor: 'rgba(127, 148, 199, 0.72)', textColor: '#E3EBFF', activeBackgroundColor: 'rgba(55, 65, 91, 0.98)', activeBorderColor: 'rgba(161, 181, 242, 0.9)' },
  { backgroundColor: 'rgba(60, 40, 40, 0.88)', borderColor: 'rgba(202, 114, 114, 0.72)', textColor: '#FFE1E1', activeBackgroundColor: 'rgba(85, 50, 50, 0.98)', activeBorderColor: 'rgba(242, 154, 154, 0.9)' },
] as const;

export const getChecklistCategoryTone = (category?: string) => {
  const normalized = normalizeChecklistCategory(category);
  if (!normalized) return CHECKLIST_CATEGORY_TONES[0];
  const hash = Array.from(normalized).reduce((total, char) => total + char.charCodeAt(0), 0);
  return CHECKLIST_CATEGORY_TONES[hash % CHECKLIST_CATEGORY_TONES.length];
};

export const getTomorrowStart = (timestamp = Date.now()) => {
  const tomorrow = new Date(timestamp);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow.getTime();
};

export const getDayEnd = (mode: 'today' | 'tomorrow', timestamp = Date.now()) => {
  const date = new Date(timestamp);
  date.setHours(23, 59, 59, 999);
  if (mode === 'tomorrow') {
    date.setDate(date.getDate() + 1);
  }
  return date.getTime();
};

export const isChecklistItemDeferred = (item: WeeklyChecklistItem, now = Date.now()) =>
  !item.done && (item.dateOverrideMode === 'tomorrow' || (typeof item.deferredUntil === 'number' && item.deferredUntil > now));

export const clearChecklistDateOverride = (item: WeeklyChecklistItem): WeeklyChecklistItem => ({
  ...item,
  createdAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : item.createdAt,
  deferredUntil: undefined,
  dateOverrideOriginalCreatedAt: undefined,
  dateOverrideMode: undefined,
  focusToday: false,
});

export const applyChecklistDateOverride = (item: WeeklyChecklistItem, mode: 'today' | 'tomorrow', now = Date.now()): WeeklyChecklistItem => {
  const dueAt = getDayEnd(mode, now);
  const durationMs = (item.durationMinutes || 0) * 60 * 1000;
  return {
    ...item,
    createdAt: dueAt - durationMs,
    deferredUntil: mode === 'tomorrow' ? getTomorrowStart(now) : undefined,
    dateOverrideOriginalCreatedAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : item.createdAt,
    dateOverrideMode: mode,
    focusToday: mode === 'today',
  };
};

export const formatChecklistHistoryTime = (timestamp: number, language: 'tr' | 'en') =>
  new Date(timestamp).toLocaleString(language === 'en' ? 'en-US' : 'tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export const normalizeGoalItem = (item: unknown, index: number): GoalItem | null => {
  if (typeof item === 'string') {
    const text = item.trim();
    if (!text) return null;
    return { id: `goal-migrated-${index}-${text}`, text, isPinned: false, createdAt: Date.now() - index * 1000 };
  }
  const typed = item as Partial<GoalItem> | null;
  if (!typed || typeof typed.text !== 'string' || !typed.text.trim()) return null;
  return {
    id: String(typed.id || `goal-${index}-${typed.text.trim()}`),
    text: typed.text.trim(),
    isPinned: Boolean(typed.isPinned),
    createdAt: typeof typed.createdAt === 'number' ? typed.createdAt : Date.now() - index * 1000,
  };
};

export const normalizeChecklistItem = (item: Partial<WeeklyChecklistItem> | null | undefined, index: number) => {
  if (typeof item?.text !== 'string' || !item.text.trim()) return null;
  const createdAt = typeof item.createdAt === 'number' ? item.createdAt : Date.now() - index * 1000;
  const done = Boolean(item.done);
  return {
    id: String(item.id || `checklist-${index}-${item.text.trim()}`),
    text: item.text.trim(),
    done,
    category: normalizeChecklistCategory(item.category),
    note: normalizeChecklistNote(item.note),
    focusToday: Boolean(item.focusToday),
    durationMinutes: normalizeChecklistDurationMinutes(item.durationMinutes),
    createdAt,
    completedAt: typeof item.completedAt === 'number' ? item.completedAt : (done ? createdAt : undefined),
    deferredUntil: typeof item.deferredUntil === 'number' ? item.deferredUntil : undefined,
    dateOverrideOriginalCreatedAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : undefined,
    dateOverrideMode: item.dateOverrideMode === 'today' || item.dateOverrideMode === 'tomorrow' ? item.dateOverrideMode : undefined,
    restorePendingIndex: typeof item.restorePendingIndex === 'number' ? item.restorePendingIndex : undefined,
    migratedFromGoalId: typeof item.migratedFromGoalId === 'string' ? item.migratedFromGoalId : undefined,
  } satisfies WeeklyChecklistItem;
};

export const sortChecklistByCompletion = (items: WeeklyChecklistItem[]) => items
  .map((item, index) => ({ item, index }))
  .sort((left, right) => {
    if (left.item.done === right.item.done) return left.index - right.index;
    return left.item.done ? 1 : -1;
  })
  .map(({ item }) => item);

export const toggleChecklistItemWithRestore = (items: WeeklyChecklistItem[], id: string) => {
  const currentIndex = items.findIndex((item) => item.id === id);
  if (currentIndex < 0) return items;
  const currentItem = items[currentIndex];

  if (!currentItem.done) {
    const next = [...items];
    next[currentIndex] = {
      ...currentItem,
      done: true,
      completedAt: Date.now(),
      restorePendingIndex: currentIndex,
    };
    return sortChecklistByCompletion(next);
  }

  const restoredItem: WeeklyChecklistItem = {
    ...clearChecklistDateOverride(currentItem),
    done: false,
    completedAt: undefined,
    restorePendingIndex: undefined,
  };
  const remaining = items.filter((item) => item.id !== id);
  const pending = remaining.filter((item) => !item.done);
  const completed = remaining.filter((item) => item.done);
  const restoreIndex = typeof currentItem.restorePendingIndex === 'number' ? currentItem.restorePendingIndex : pending.length;
  const boundedIndex = Math.max(0, Math.min(restoreIndex, pending.length));
  const nextPending = [...pending];
  nextPending.splice(boundedIndex, 0, restoredItem);
  return [...nextPending, ...completed];
};

export const mergeGoalsIntoChecklist = (checklist: WeeklyChecklistItem[], goals: GoalItem[]) => {
  if (goals.length === 0) return checklist;
  const existingIds = new Set(checklist.map((item) => item.id));
  return [
    ...checklist,
    ...goals
      .map((goal) => ({
        id: `goal-migrated-${goal.id}`,
        text: goal.text.trim(),
        done: false,
        category: '',
        note: '',
        focusToday: false,
        durationMinutes: null,
        createdAt: goal.createdAt,
        migratedFromGoalId: goal.id,
      }) satisfies WeeklyChecklistItem)
      .filter((item) => item.text && !existingIds.has(item.id)),
  ];
};

export const reorderChecklistItems = (items: WeeklyChecklistItem[], draggedId: string, targetId: string) => {
  const sourceIndex = items.findIndex((item) => item.id === draggedId);
  const targetIndex = items.findIndex((item) => item.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return items;
  const next = [...items];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return sortChecklistByCompletion(next);
};

/**
 * Composer value meaning "keep the item's current duration" — used when an edited item has a
 * duration that is not one of the presets. Never stored in a synced key.
 */
export const CHECKLIST_DURATION_KEEP_PRESET = 'keep-current';

export const isChecklistDurationPresetId = (value: unknown): value is string =>
  typeof value === 'string' && CHECKLIST_DURATION_PRESETS.some((preset) => preset.id === value);

/** Composer preset for an existing item: '' (none), a preset id, or KEEP for a custom duration. */
export const getChecklistEditDurationPreset = (durationMinutes?: number | null) => {
  if (!durationMinutes || durationMinutes <= 0) return '';
  return getChecklistDurationPresetId(durationMinutes) || CHECKLIST_DURATION_KEEP_PRESET;
};

/**
 * Applies the composer to an existing item. Fields the user did not change stay exactly as they
 * were — in particular duration, deadline (createdAt) and any Bugün/Yarın override.
 */
export const applyChecklistEdit = (
  item: WeeklyChecklistItem,
  edit: { text: string; category: string; note: string; durationPreset: string; focusToday: boolean }
): WeeklyChecklistItem => {
  const durationMinutes = edit.durationPreset === CHECKLIST_DURATION_KEEP_PRESET
    ? (item.durationMinutes ?? null)
    : getChecklistDurationPresetMinutes(edit.durationPreset);
  let next: WeeklyChecklistItem = { ...item, text: edit.text, category: edit.category, note: edit.note };
  if ((durationMinutes ?? null) !== (item.durationMinutes ?? null)) {
    // A new duration counts from the original creation time, so an active day override is undone first.
    const base = next.dateOverrideMode ? clearChecklistDateOverride(next) : next;
    next = { ...base, durationMinutes };
  }
  if (edit.focusToday !== Boolean(next.focusToday)) {
    if (edit.focusToday) {
      const base = next.dateOverrideMode === 'tomorrow' ? clearChecklistDateOverride(next) : next;
      next = { ...base, focusToday: true, deferredUntil: undefined };
    } else {
      next = next.dateOverrideMode === 'today' ? clearChecklistDateOverride(next) : { ...next, focusToday: false };
    }
  }
  return next;
};

/** Bugün toggle: an active "today" item leaves today (restoring its deadline), otherwise it joins today. */
export const toggleChecklistItemToday = (item: WeeklyChecklistItem, now = Date.now()): WeeklyChecklistItem => {
  const isActive = Boolean(item.focusToday) && !isChecklistItemDeferred(item, now);
  if (isActive) {
    return item.dateOverrideMode === 'today' ? clearChecklistDateOverride(item) : { ...item, focusToday: false };
  }
  if (item.durationMinutes) return applyChecklistDateOverride(item, 'today', now);
  return {
    ...item,
    createdAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : item.createdAt,
    focusToday: true,
    deferredUntil: undefined,
    dateOverrideMode: undefined,
    dateOverrideOriginalCreatedAt: undefined,
  };
};

/**
 * "Yarına taşı" toggle (identical in the mobile app). Un-deferring always clears the override and
 * restores the original start, so a later duration counts from the right time.
 */
export const toggleChecklistItemDeferred = (item: WeeklyChecklistItem, now = Date.now()): WeeklyChecklistItem => {
  if (isChecklistItemDeferred(item, now) || item.dateOverrideMode === 'tomorrow') {
    return {
      ...item,
      createdAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : item.createdAt,
      deferredUntil: undefined,
      dateOverrideMode: undefined,
      dateOverrideOriginalCreatedAt: undefined,
    };
  }
  return item.durationMinutes
    ? applyChecklistDateOverride(item, 'tomorrow', now)
    : { ...item, deferredUntil: getTomorrowStart(now), focusToday: false };
};

/**
 * Deterministic order for the daily film/book pick (identical in the mobile app). Plain code-point
 * comparison, because localeCompare can order differently in Chrome and Hermes (phone), which would
 * make the two devices pick different items.
 */
export const compareDailyPickCandidates = (left: { id: string; title: string }, right: { id: string; title: string }) => {
  const leftKey = `${left.title}\u0000${left.id}`;
  const rightKey = `${right.title}\u0000${right.id}`;
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
};

export const getChecklistDueAt =(item: WeeklyChecklistItem) =>
  (item.createdAt || 0) + (item.durationMinutes || 0) * 60 * 1000;

export const isChecklistItemOverdue = (item: WeeklyChecklistItem, now = Date.now()) => {
  if (item.done) return false;
  if (!item.durationMinutes || !item.createdAt) return false;
  return item.createdAt + item.durationMinutes * 60 * 1000 < now;
};

