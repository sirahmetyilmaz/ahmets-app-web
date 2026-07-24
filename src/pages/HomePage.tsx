import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RRule, RRuleSet, type Options as RRuleOptions, type Weekday as RRuleWeekday } from 'rrule';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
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

const parseCountdownDateTimeInput = (value: string) => {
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

const formatCountdownDateTime = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${pad(parsed.getDate())}.${pad(parsed.getMonth() + 1)}.${parsed.getFullYear()} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
};

const getWeekdayLabelFromParts = (year: string, month: string, day: string) => {
  const parsed = new Date(`${year}-${month}-${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('tr-TR', { weekday: 'long' });
};

const HOME_ALL_DAY_EVENT_LABELS = ['tüm gün', 'tum gün', 'all day'];

const HOME_COLLECTION_META: Record<CalendarCollectionId, { label: string; chipClassName: string }> = {
  personal: { label: 'Kişisel', chipClassName: 'chip chip-personal' },
  family: { label: 'Aile', chipClassName: 'chip chip-family' },
  work: { label: 'İş', chipClassName: 'chip chip-work' },
  health: { label: 'Sağlık', chipClassName: 'chip chip-health' },
};

const isHomeCalendarCollectionId = (value: unknown): value is CalendarCollectionId =>
  value === 'personal' || value === 'family' || value === 'work' || value === 'health';

const getHomeCalendarCollectionMeta = (collectionId?: CalendarCollectionId) =>
  HOME_COLLECTION_META[isHomeCalendarCollectionId(collectionId) ? collectionId : 'personal'];

const HOME_RRULE_WEEKDAY_MAP: Record<string, RRuleWeekday> = {
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
  SU: RRule.SU,
};

const getUtcNoonDateFromIso = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
};

const formatUtcDateAsIso = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

const addDaysToDateKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + days);
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
};

const SPECIAL_EVENTS_KEY = '@TakvimScreen:specialEvents';
const BUILT_IN_SPECIAL_OVERRIDES_KEY = '@TakvimScreen:builtInSpecialOverrides';

type HomeBuiltInSpecialOverride = {
  sourceId: string;
  title: string;
  date: string;
  endDate?: string;
  source: 'Özel Gün' | 'Hafta';
  updatedAt: number;
};

type HomeManagedSpecialEvent = HomeBuiltInSpecialOverride;

type HomeEditableBuiltInSpecialEvent = {
  id: string;
  sourceId: string;
  date: string;
  endDate?: string;
  title: string;
  source: 'Özel Gün' | 'Hafta';
};

const getAnnualSpecialDateForYear = (date: string, year: number) => {
  const [, month, day] = date.split('-');
  return `${year}-${month || '01'}-${day || '01'}`;
};

const getAnnualBuiltInSpecialSourceId = (id: string, date: string) => {
  const year = date.slice(0, 4);
  const yearToken = `-${year}`;
  const yearIndex = id.indexOf(yearToken);
  return yearIndex >= 0 ? id.slice(0, yearIndex) : id;
};

const getHomeEditableBuiltInSpecialEvents = (years: number[]) => {
  const hasManagedSpecialEvents = localStorage.getItem(SPECIAL_EVENTS_KEY) !== null;
  const managedEvents = hasManagedSpecialEvents
    ? loadJson<HomeManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, [])
    : [];
  const legacyOverrides = loadJson<HomeBuiltInSpecialOverride[]>(BUILT_IN_SPECIAL_OVERRIDES_KEY, []);
  const uniqueYears = Array.from(new Set(years)).filter((year) => Number.isFinite(year));
  const sourceEvents = hasManagedSpecialEvents
    ? managedEvents
    : legacyOverrides.length
      ? legacyOverrides
      : collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([new Date().getFullYear()])).map((event) => ({
        sourceId: getAnnualBuiltInSpecialSourceId(event.id, event.date),
        title: event.title,
        date: getAnnualSpecialDateForYear(event.date, 0),
        endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, 0) : undefined,
        source: event.source,
        updatedAt: Date.now(),
      } satisfies HomeManagedSpecialEvent));
  return sourceEvents.flatMap((event) => uniqueYears.map((year) => ({
    id: `special-${event.sourceId}-${year}`,
    sourceId: event.sourceId,
    date: getAnnualSpecialDateForYear(event.date, year),
    endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, year) : undefined,
    title: event.title,
    source: event.source,
  } satisfies HomeEditableBuiltInSpecialEvent)));
};

const isDateRangeActiveOn = (startDate: string, endDate: string | undefined, dateKey: string) =>
  startDate <= dateKey && (endDate || startDate) >= dateKey;

const isDateRangeWithin = (startDate: string, endDate: string | undefined, minDate: string, maxDate: string) =>
  startDate <= maxDate && (endDate || startDate) >= minDate;

type HomeEventRecurrenceJson = NonNullable<NonNullable<CustomEvent['recurrence']>['json']>;

const getRecurrenceUntilIsoDate = (until?: string) => {
  if (!until || until.length < 8) return null;
  return `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
};

const buildHomeEventRRuleSet = (event: CustomEvent) => {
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

const getNextHomeRecurringOccurrenceDate = (event: CustomEvent, fromIso: string) => {
  const set = buildHomeEventRRuleSet(event);
  if (!set) return null;
  const next = set.after(getUtcNoonDateFromIso(fromIso), true);
  return next ? formatUtcDateAsIso(next) : null;
};

const formatHomeCustomEventTime = (event: CustomEvent) => {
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

type HomeDraftState = Partial<{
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

const normalizeChecklistCategory = (value?: string | null) => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
};

const normalizeChecklistDurationMinutes = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const normalized = Math.round(value);
  return normalized > 0 ? normalized : null;
};

const normalizeChecklistNote = (value: unknown) => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

const CHECKLIST_DURATION_PRESETS = [
  { id: '1-day', labelTr: '1 gün', labelEn: '1 day', minutes: 24 * 60 },
  { id: '2-day', labelTr: '2 gün', labelEn: '2 days', minutes: 2 * 24 * 60 },
  { id: '3-day', labelTr: '3 gün', labelEn: '3 days', minutes: 3 * 24 * 60 },
  { id: '1-week', labelTr: '1 hafta', labelEn: '1 week', minutes: 7 * 24 * 60 },
  { id: '2-week', labelTr: '2 hafta', labelEn: '2 weeks', minutes: 14 * 24 * 60 },
  { id: '1-month', labelTr: '1 ay', labelEn: '1 month', minutes: 30 * 24 * 60 },
] as const;

const getChecklistDurationPresetMinutes = (presetId?: string | null) =>
  CHECKLIST_DURATION_PRESETS.find((preset) => preset.id === presetId)?.minutes ?? null;

const getChecklistDurationPresetId = (durationMinutes?: number | null) =>
  CHECKLIST_DURATION_PRESETS.find((preset) => preset.minutes === durationMinutes)?.id ?? '';

const formatChecklistDuration = (durationMinutes?: number | null) => {
  if (!durationMinutes || durationMinutes <= 0) return '';
  const preset = CHECKLIST_DURATION_PRESETS.find((item) => item.minutes === durationMinutes);
  if (preset) return preset.labelTr;
  const days = Math.floor(durationMinutes / (24 * 60));
  if (days > 0) return `${days} gün`;
  const hours = Math.floor(durationMinutes / 60);
  if (hours > 0) return `${hours} saat`;
  return `${durationMinutes} dk`;
};

const formatChecklistRemainingTime = (item: WeeklyChecklistItem, language: 'tr' | 'en') => {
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
    if (parts.length === 3) break;
  }

  const label = parts.join(' ') || `1 ${language === 'en' ? 'minute' : 'dk'}`;

  if (diff >= 0) {
    return language === 'en' ? `${label} left` : `${label} kaldı`;
  }
  return language === 'en' ? `${label} overdue` : `${label} gecikti`;
};

type ChecklistScope = 'all' | 'open' | 'today' | 'overdue' | 'deferred' | 'done';

const CHECKLIST_CATEGORY_TONES = [
  { backgroundColor: 'rgba(29, 50, 77, 0.88)', borderColor: 'rgba(90, 146, 214, 0.72)', textColor: '#E4F0FF', activeBackgroundColor: 'rgba(33, 68, 109, 0.98)', activeBorderColor: 'rgba(132, 185, 255, 0.9)' },
  { backgroundColor: 'rgba(36, 57, 36, 0.88)', borderColor: 'rgba(88, 165, 106, 0.72)', textColor: '#DBFBE3', activeBackgroundColor: 'rgba(44, 80, 49, 0.98)', activeBorderColor: 'rgba(123, 214, 143, 0.9)' },
  { backgroundColor: 'rgba(70, 50, 33, 0.88)', borderColor: 'rgba(200, 148, 77, 0.72)', textColor: '#FFEAD2', activeBackgroundColor: 'rgba(91, 65, 41, 0.98)', activeBorderColor: 'rgba(242, 183, 107, 0.9)' },
  { backgroundColor: 'rgba(63, 38, 63, 0.88)', borderColor: 'rgba(183, 119, 198, 0.72)', textColor: '#F9E1FF', activeBackgroundColor: 'rgba(85, 48, 92, 0.98)', activeBorderColor: 'rgba(217, 154, 232, 0.9)' },
  { backgroundColor: 'rgba(45, 52, 70, 0.88)', borderColor: 'rgba(127, 148, 199, 0.72)', textColor: '#E3EBFF', activeBackgroundColor: 'rgba(55, 65, 91, 0.98)', activeBorderColor: 'rgba(161, 181, 242, 0.9)' },
  { backgroundColor: 'rgba(60, 40, 40, 0.88)', borderColor: 'rgba(202, 114, 114, 0.72)', textColor: '#FFE1E1', activeBackgroundColor: 'rgba(85, 50, 50, 0.98)', activeBorderColor: 'rgba(242, 154, 154, 0.9)' },
] as const;

const getChecklistCategoryTone = (category?: string) => {
  const normalized = normalizeChecklistCategory(category);
  if (!normalized) return CHECKLIST_CATEGORY_TONES[0];
  const hash = Array.from(normalized).reduce((total, char) => total + char.charCodeAt(0), 0);
  return CHECKLIST_CATEGORY_TONES[hash % CHECKLIST_CATEGORY_TONES.length];
};

const getTomorrowStart = (timestamp = Date.now()) => {
  const tomorrow = new Date(timestamp);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow.getTime();
};

const getDayEnd = (mode: 'today' | 'tomorrow', timestamp = Date.now()) => {
  const date = new Date(timestamp);
  date.setHours(23, 59, 59, 999);
  if (mode === 'tomorrow') {
    date.setDate(date.getDate() + 1);
  }
  return date.getTime();
};

const isChecklistItemDeferred = (item: WeeklyChecklistItem, now = Date.now()) =>
  !item.done && (item.dateOverrideMode === 'tomorrow' || (typeof item.deferredUntil === 'number' && item.deferredUntil > now));

const clearChecklistDateOverride = (item: WeeklyChecklistItem): WeeklyChecklistItem => ({
  ...item,
  createdAt: typeof item.dateOverrideOriginalCreatedAt === 'number' ? item.dateOverrideOriginalCreatedAt : item.createdAt,
  deferredUntil: undefined,
  dateOverrideOriginalCreatedAt: undefined,
  dateOverrideMode: undefined,
  focusToday: false,
});

const applyChecklistDateOverride = (item: WeeklyChecklistItem, mode: 'today' | 'tomorrow', now = Date.now()): WeeklyChecklistItem => {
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

const formatChecklistHistoryTime = (timestamp: number, language: 'tr' | 'en') =>
  new Date(timestamp).toLocaleString(language === 'en' ? 'en-US' : 'tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const normalizeGoalItem = (item: unknown, index: number): GoalItem | null => {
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

const normalizeChecklistItem = (item: Partial<WeeklyChecklistItem> | null | undefined, index: number) => {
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

const sortChecklistByCompletion = (items: WeeklyChecklistItem[]) => items
  .map((item, index) => ({ item, index }))
  .sort((left, right) => {
    if (left.item.done === right.item.done) return left.index - right.index;
    return left.item.done ? 1 : -1;
  })
  .map(({ item }) => item);

const toggleChecklistItemWithRestore = (items: WeeklyChecklistItem[], id: string) => {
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

const mergeGoalsIntoChecklist = (checklist: WeeklyChecklistItem[], goals: GoalItem[]) => {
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

const reorderChecklistItems = (items: WeeklyChecklistItem[], draggedId: string, targetId: string) => {
  const sourceIndex = items.findIndex((item) => item.id === draggedId);
  const targetIndex = items.findIndex((item) => item.id === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return items;
  const next = [...items];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return sortChecklistByCompletion(next);
};

const isChecklistItemOverdue = (item: WeeklyChecklistItem, now = Date.now()) => {
  if (item.done) return false;
  if (!item.durationMinutes || !item.createdAt) return false;
  return item.createdAt + item.durationMinutes * 60 * 1000 < now;
};

export function HomePage() {
  const hourlyScrollRef = useRef<HTMLDivElement | null>(null);
  const hourlyDragStartXRef = useRef(0);
  const hourlyDragStartScrollRef = useRef(0);
  const hourlyDraggingRef = useRef(false);
  const checklistDragClientYRef = useRef<number | null>(null);
  const checklistDragFrameRef = useRef<number | null>(null);
  const homeDraft = useMemo(() => loadJson<HomeDraftState>(HOME_DRAFT_KEY, {}), []);
  const [canScrollHourlyLeft, setCanScrollHourlyLeft] = useState(false);
  const [canScrollHourlyRight, setCanScrollHourlyRight] = useState(false);
  const [userName] = useState(() => localStorage.getItem(HOME_USER_NAME_KEY) || 'Ahmet');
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
  const [checklistInput, setChecklistInput] = useState(() => homeDraft.checklistInput || '');
  const [checklistCategoryInput, setChecklistCategoryInput] = useState(() => homeDraft.checklistCategoryInput || '');
  const [checklistNoteInput, setChecklistNoteInput] = useState(() => homeDraft.checklistNoteInput || '');
  const [checklistDurationPreset, setChecklistDurationPreset] = useState(() => homeDraft.checklistDurationPreset || '1-week');
  const [checklistFocusToday, setChecklistFocusToday] = useState(() => homeDraft.checklistFocusToday || false);
  const [weeklyChecklist, setWeeklyChecklist] = useState<WeeklyChecklistItem[]>(() => sortChecklistByCompletion(initialChecklistState.checklist));
  const [draggedChecklistId, setDraggedChecklistId] = useState<string | null>(null);
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null);
  const [activeChecklistScope, setActiveChecklistScope] = useState<ChecklistScope>('open');
  const [activeChecklistCategoryFilter, setActiveChecklistCategoryFilter] = useState<'all' | string>('all');
  const goalInput = '';
  const setGoalInput: React.Dispatch<React.SetStateAction<string>> = () => undefined;
  const sortedGoals: GoalItem[] = [];
  const setGoals: React.Dispatch<React.SetStateAction<GoalItem[]>> = () => undefined;
  const addGoal = () => undefined;
  const deleteGoal = (_goal: GoalItem) => undefined;
  const pinnedGoalCount = 0;
  const [countdownTitle, setCountdownTitle] = useState(() => homeDraft.countdownTitle || '');
  const [countdownDateTime, setCountdownDateTime] = useState(() => homeDraft.countdownDateTime || '');
  const [countdowns, setCountdowns] = useState<CountdownItem[]>(() => loadJson<CountdownItem[]>(COUNTDOWNS_ARRAY_KEY, []));
  const [countdownPickerOpen, setCountdownPickerOpen] = useState(false);
  const [countdownPickerDay, setCountdownPickerDay] = useState('01');
  const [countdownPickerMonth, setCountdownPickerMonth] = useState('01');
  const [countdownPickerYear, setCountdownPickerYear] = useState(String(new Date().getFullYear()));
  const [countdownPickerHour, setCountdownPickerHour] = useState('12');
  const [countdownPickerMinute, setCountdownPickerMinute] = useState('00');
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
  const [outingStartTime, setOutingStartTime] = useState('16:00');
  const [outingEndTime, setOutingEndTime] = useState('21:00');
  const [outingPlanSuggestion, setOutingPlanSuggestion] = useState('Saat aralığını girince öneri burada görünecek.');
  const [greeting, setGreeting] = useState(getGreetingByHour(userName));
  const [googleEvents, setGoogleEvents] = useState<Array<{ id: string; date: string; title: string }>>([]);
  const [movieRefreshKey, setMovieRefreshKey] = useState(0);
  const [bookRefreshKey, setBookRefreshKey] = useState(0);
  const [isChecklistExpanded, setIsChecklistExpanded] = useState(() => homeDraft.isChecklistExpanded ?? true);
  const [isChecklistDetailsOpen, setIsChecklistDetailsOpen] = useState(false);
  const [showChecklistHistory, setShowChecklistHistory] = useState(false);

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
  useEffect(() => {
    saveJson(HOME_DRAFT_KEY, {
      checklistInput,
      checklistCategoryInput,
      checklistNoteInput,
      checklistDurationPreset,
      checklistFocusToday,
      isChecklistExpanded,
      countdownTitle,
      countdownDateTime,
      weatherInput,
      districtInput,
      neighborhoodInput,
    });
  }, [checklistCategoryInput, checklistDurationPreset, checklistFocusToday, checklistInput, checklistNoteInput, countdownDateTime, countdownTitle, districtInput, isChecklistExpanded, neighborhoodInput, weatherInput]);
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
    const timer = window.setInterval(() => setGreeting(getGreetingByHour(userName)), 60000);
    return () => window.clearInterval(timer);
  }, [userName]);

  const fetchWeather = async (city: string, district?: string, neighborhood?: string) => {
    const normalizedCity = city.trim();
    const normalizedDistrict = (district || '').trim();
    const normalizedNeighborhood = (neighborhood || '').trim();
    if (!normalizedCity) return;
    if (!WEATHER_API_URL) {
      setWeatherError('Hava durumu bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const params = new URLSearchParams({ city: normalizedCity });
      if (normalizedDistrict) params.set('district', normalizedDistrict);
      if (normalizedNeighborhood) params.set('neighborhood', normalizedNeighborhood);
      const response = await fetchWithWorkerAuth(`${WEATHER_API_URL}?${params.toString()}`);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.weatherPayload || !payload?.openMeteoPayload) {
        throw new Error(String(payload?.message || 'Hava durumu alınamadı.'));
      }
      const weatherPayload = payload.weatherPayload;
      const openMeteoPayload = payload.openMeteoPayload;
      const cityName = normalizeLocationText(String(payload.cityName || normalizedCity));
      const districtName = normalizeLocationText(String(payload.districtName || normalizedDistrict));
      const neighborhoodName = normalizeLocationText(String(payload.neighborhoodName || normalizedNeighborhood));
      const currentRainProbability = Number(openMeteoPayload?.hourly?.precipitation_probability?.[0] || 0) / 100;
      setWeather({
        city: cityName,
        temp: Number(weatherPayload?.main?.temp || 0),
        description: String(weatherPayload?.weather?.[0]?.description || ''),
        humidity: Number(weatherPayload?.main?.humidity || 0),
        windSpeed: Number(weatherPayload?.wind?.speed || 0),
        feelsLike: Number(weatherPayload?.main?.feels_like || 0),
        icon: String(weatherPayload?.weather?.[0]?.icon || ''),
        rainProbability: currentRainProbability,
      });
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
      setHourlyForecast(hourly);
      setWeatherCity(cityName);
      setWeatherDistrict(districtName);
      setWeatherNeighborhood(neighborhoodName);
      setWeatherInput(cityName);
      setDistrictInput(districtName);
      setNeighborhoodInput(neighborhoodName);
      setShowWeatherSettings(false);
    } catch (error) {
      setWeatherError((error as { message?: string }).message || 'Hava durumu alınamadı.');
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    void fetchWeather(weatherCity, weatherDistrict, weatherNeighborhood);
  }, []);

  useEffect(() => {
    const start = toMinuteValue(outingStartTime);
    const end = toMinuteValue(outingEndTime);
    if (start === null || end === null) {
      setOutingPlanSuggestion('Saat formatını HH:MM olarak gir (örn: 16:00 - 21:00).');
      return;
    }
    if (hourlyForecast.length === 0) {
      setOutingPlanSuggestion('Saatlik tahmin yükleniyor.');
      return;
    }
    const selected = hourlyForecast.filter((item) => {
      const minute = toMinuteValue(item.time);
      if (minute === null) return false;
      return end >= start ? minute >= start && minute <= end : minute >= start || minute <= end;
    });
    if (selected.length === 0) {
      setOutingPlanSuggestion('Bu aralık için yeterli saatlik tahmin bulunamadı. Aralığı yakın saatlere çekebilirsin.');
      return;
    }
    const maxRain = Math.max(...selected.map((item) => item.rainProbability));
    const maxWind = Math.max(...selected.map((item) => item.windSpeed));
    const maxFeels = Math.max(...selected.map((item) => item.feelsLike));
    const minFeels = Math.min(...selected.map((item) => item.feelsLike));
    const worst = selected.find((item) => item.rainProbability === maxRain) || selected[0];
    if (maxRain >= 0.45) {
      setOutingPlanSuggestion(`${outingStartTime}-${outingEndTime} aralığında yağış olasılığı yüksek (%${Math.round(maxRain * 100)}). Şemsiye al ve kısa plan yap.`);
      return;
    }
    if (maxWind >= 10) {
      setOutingPlanSuggestion(`${outingStartTime}-${outingEndTime} aralığında rüzgar kuvvetli (${maxWind.toFixed(1)} m/s). Dış katman ekle.`);
      return;
    }
    setOutingPlanSuggestion(`${outingStartTime}-${outingEndTime} aralığı uygun görünüyor. Hissedilen ${Math.round(minFeels)}°C - ${Math.round(maxFeels)}°C. ${worst.outfitSuggestion}`);
  }, [hourlyForecast, outingStartTime, outingEndTime]);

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

  const addChecklist = () => {
    const text = checklistInput.trim();
    if (!text) return;
    const durationMinutes = getChecklistDurationPresetMinutes(checklistDurationPreset);
    const note = normalizeChecklistNote(checklistNoteInput);
    if (editingChecklistId) {
      setWeeklyChecklist((prev) => sortChecklistByCompletion(prev.map((item) => (
        item.id === editingChecklistId
          ? {
            ...item,
            text,
            category: normalizeChecklistCategory(checklistCategoryInput),
            note,
            focusToday: checklistFocusToday,
            durationMinutes,
            deferredUntil: checklistFocusToday || item.dateOverrideMode === 'today' ? undefined : item.deferredUntil,
            dateOverrideMode: checklistFocusToday || item.dateOverrideMode === 'today' ? undefined : item.dateOverrideMode,
            dateOverrideOriginalCreatedAt: checklistFocusToday || item.dateOverrideMode === 'today' ? undefined : item.dateOverrideOriginalCreatedAt,
          }
          : item
      ))));
      setEditingChecklistId(null);
      setActiveChecklistScope('all');
      setActiveChecklistCategoryFilter('all');
    } else {
      setWeeklyChecklist((prev) => sortChecklistByCompletion([
        {
          id: `checklist-${Date.now()}`,
          text,
          done: false,
          category: normalizeChecklistCategory(checklistCategoryInput),
          note,
          focusToday: checklistFocusToday,
          durationMinutes,
          createdAt: Date.now(),
        },
        ...prev,
      ]));
      setActiveChecklistScope('open');
      setActiveChecklistCategoryFilter('all');
    }
    setChecklistInput('');
    setChecklistCategoryInput('');
    setChecklistNoteInput('');
    setChecklistFocusToday(false);
    setChecklistDurationPreset('1-week');
    setIsChecklistDetailsOpen(false);
  };

  const submitChecklistForm = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addChecklist();
  };

  const toggleChecklistItem = (id: string, options?: { focusOpenAfterRestore?: boolean }) => {
    const currentItem = weeklyChecklist.find((item) => item.id === id);
    setWeeklyChecklist((prev) => toggleChecklistItemWithRestore(prev, id));
    if (currentItem?.done && options?.focusOpenAfterRestore !== false) {
      setActiveChecklistScope('open');
      setActiveChecklistCategoryFilter('all');
    }
  };

  const toggleChecklistTodayFocus = (id: string) => {
    setWeeklyChecklist((prev) => prev.map((item) => (
      item.id === id
        ? (item.durationMinutes
          ? (item.dateOverrideMode === 'today' ? clearChecklistDateOverride(item) : applyChecklistDateOverride(item, 'today'))
          : {
            ...item,
            focusToday: !item.focusToday,
            deferredUntil: undefined,
            dateOverrideMode: undefined,
            dateOverrideOriginalCreatedAt: undefined,
          })
        : item
    )));
  };

  const deferChecklistItemToTomorrow = (id: string) => {
    setWeeklyChecklist((prev) => prev.map((item) => (
      item.id === id
        ? (item.durationMinutes
          ? (item.dateOverrideMode === 'tomorrow' ? clearChecklistDateOverride(item) : applyChecklistDateOverride(item, 'tomorrow'))
          : {
            ...item,
            focusToday: false,
            deferredUntil: isChecklistItemDeferred(item) ? undefined : getTomorrowStart(),
            dateOverrideMode: undefined,
            dateOverrideOriginalCreatedAt: undefined,
          })
        : item
    )));
  };

  const deleteChecklistItem = (item: WeeklyChecklistItem) => {
    appendArchiveItems(createArchiveItem({
      source: 'checklist',
      reason: item.done ? 'completed' : 'deleted',
      title: item.text,
      originalId: item.id,
      payload: item,
    }));
    setWeeklyChecklist((prev) => prev.filter((check) => check.id !== item.id));
    if (editingChecklistId === item.id) {
      setEditingChecklistId(null);
      setChecklistInput('');
      setChecklistCategoryInput('');
      setChecklistNoteInput('');
      setChecklistFocusToday(false);
      setChecklistDurationPreset('1-week');
      setIsChecklistDetailsOpen(false);
    }
  };

  const handleChecklistDrop = (targetId: string) => {
    if (!draggedChecklistId || draggedChecklistId === targetId) return;
    setWeeklyChecklist((prev) => reorderChecklistItems(prev, draggedChecklistId, targetId));
    setDraggedChecklistId(null);
  };

  const startEditingChecklistItem = (item: WeeklyChecklistItem) => {
    setEditingChecklistId(item.id);
    setChecklistInput(item.text);
    setChecklistCategoryInput(item.category || '');
    setChecklistNoteInput(item.note || '');
    setChecklistFocusToday(Boolean(item.focusToday));
    setChecklistDurationPreset(getChecklistDurationPresetId(item.durationMinutes) || '1-week');
    setIsChecklistDetailsOpen(true);
  };

  const cancelEditingChecklistItem = () => {
    setEditingChecklistId(null);
    setChecklistInput('');
    setChecklistCategoryInput('');
    setChecklistNoteInput('');
    setChecklistFocusToday(false);
    setChecklistDurationPreset('1-week');
    setIsChecklistDetailsOpen(false);
  };

  const deleteChecklistCategory = (category: string) => {
    const normalized = normalizeChecklistCategory(category);
    if (!normalized) return;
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
  };

  const addCountdown = () => {
    if (!countdownDateTime) return;
    const parsed = parseCountdownDateTimeInput(countdownDateTime);
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) return;
    const title = countdownTitle.trim() || 'Yeni Geri Sayım';
    setCountdowns((prev) => [{ id: `${Date.now()}`, title, targetDate: parsed.toISOString() }, ...prev]);
    setCountdownTitle('');
    setCountdownDateTime('');
  };

  const deleteCountdown = (countdown: CountdownItem) => {
    appendArchiveItems(createArchiveItem({
      source: 'countdown',
      reason: 'deleted',
      title: countdown.title,
      originalId: countdown.id,
      date: countdown.targetDate.slice(0, 10),
      payload: countdown,
    }));
    setCountdowns((prev) => prev.filter((item) => item.id !== countdown.id));
  };

  const openCountdownDatePicker = () => {
    const parsed = parseCountdownDateTimeInput(countdownDateTime);
    const fallback = new Date(Date.now() + 60 * 60 * 1000);
    const source = parsed || fallback;
    setCountdownPickerDay(String(source.getDate()).padStart(2, '0'));
    setCountdownPickerMonth(String(source.getMonth() + 1).padStart(2, '0'));
    setCountdownPickerYear(String(source.getFullYear()));
    setCountdownPickerHour(String(source.getHours()).padStart(2, '0'));
    setCountdownPickerMinute(String(source.getMinutes()).padStart(2, '0'));
    setCountdownPickerOpen(true);
  };

  const countdownPickerDayOptions = useMemo(() => {
    const year = Number(countdownPickerYear);
    const month = Number(countdownPickerMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return ['01'];
    const dayCount = new Date(year, month, 0).getDate();
    return Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, '0'));
  }, [countdownPickerMonth, countdownPickerYear]);

  useEffect(() => {
    if (!countdownPickerDayOptions.includes(countdownPickerDay)) {
      setCountdownPickerDay(countdownPickerDayOptions[countdownPickerDayOptions.length - 1] || '01');
    }
  }, [countdownPickerDay, countdownPickerDayOptions]);

  const applyCountdownPicker = () => {
    const normalized = `${countdownPickerYear}-${countdownPickerMonth}-${countdownPickerDay}T${countdownPickerHour}:${countdownPickerMinute}:00`;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) return;
    const isSame =
      parsed.getFullYear() === Number(countdownPickerYear) &&
      parsed.getMonth() + 1 === Number(countdownPickerMonth) &&
      parsed.getDate() === Number(countdownPickerDay) &&
      parsed.getHours() === Number(countdownPickerHour) &&
      parsed.getMinutes() === Number(countdownPickerMinute);
    if (!isSame) return;
    setCountdownDateTime(formatCountdownDateTime(parsed.toISOString()));
    setCountdownPickerOpen(false);
  };

  const getCountdownRemaining = (targetDate: string) => {
    const diff = new Date(targetDate).getTime() - Date.now();
    if (diff <= 0) return 'Süre doldu';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${days}g ${hours}s ${minutes}d`;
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
    const customMapped = customEvents.flatMap((event) => {
      const occurrenceDate = event.recurrence?.json
        ? getNextHomeRecurringOccurrenceDate(event, todayMin)
        : event.date;
      if (!occurrenceDate) return [];
      if (!event.recurrence?.json && !isDateRangeWithin(event.date, event.endDate, todayMin, after30)) return [];
      const collectionMeta = getHomeCalendarCollectionMeta(event.collectionId);
      return [{
        id: event.id,
        date: occurrenceDate,
        endDate: event.endDate,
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
    [weeklyChecklist]
  );
  const todaySpecialEvents = useMemo(() => {
    const todayDateKey = getTodayDateKey();
    const checklistTodayItems = todayFocusedChecklist.map((item) => ({
      id: `checklist-${item.id}`,
      date: todayDateKey,
      title: item.text,
      time: item.durationMinutes ? formatChecklistDuration(item.durationMinutes) : 'Bugün odağı',
      source: 'Checklist',
      celebrationText: item.note ? `Not: ${item.note}` : 'Bugün odağı',
    }));
    const customEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, [])
      .filter((event) => isDateRangeActiveOn(event.date, event.endDate, todayDateKey))
      .map((event) => ({
        id: `normal-${event.id}`,
        date: event.date,
        endDate: event.endDate,
        title: event.title,
        time: formatHomeCustomEventTime(event),
        source: 'Normal',
        celebrationText: '',
      }));
    const recurringTodayEvents = upcomingMonthlyEvents
      .filter((event) => event.date === todayDateKey && event.source === 'Normal' && event.recurring)
      .filter((event) => !customEvents.some((customEvent) => customEvent.id === `normal-${event.id}`))
      .map((event) => ({
        id: `recurring-${event.id}`,
        date: event.date,
        title: event.title,
        time: 'Yinelenen',
        source: 'Normal',
        celebrationText: '',
      }));
    const fixedEvents = loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, [])
      .filter((event) => event.month === todayDateKey.slice(5, 7) && event.day === todayDateKey.slice(8, 10))
      .map((event) => {
        const fixedTitle = event.title.trim();
        return {
          id: `fixed-${event.id}`,
          date: todayDateKey,
          title: getFixedEventDisplayTitle(event.title, event.type),
          time: '',
          source: getFixedEventTypeLabel(event.type),
          celebrationText:
            event.type === 'myBirthday'
              ? '🎉 İyi ki doğdunuz! Doğum Gününüz kutlu olsun!'
              : event.type === 'birthday'
                ? fixedTitle
                  ? `🎂 Bugün ${getTurkishPossessiveName(fixedTitle)} Doğum Günü`
                  : '🎂 Bugün doğum günü var!'
                : '',
        };
      });
    const googleTodayEvents = googleEvents
      .filter((event) => event.date === todayDateKey)
      .map((event) => ({
        id: `google-${event.id}`,
        date: event.date,
        title: event.title,
        time: '',
        source: 'Google' as const,
        celebrationText: '',
      }));
    const builtInTodayEvents = getHomeEditableBuiltInSpecialEvents([new Date().getFullYear()])
      .filter((event) => isDateRangeActiveOn(event.date, event.endDate, todayDateKey))
      .map((event) => ({
        id: event.id,
        date: event.date,
        endDate: event.endDate,
        title: event.title,
        time: '',
        source: event.source,
        celebrationText: '',
      }));
    return [...checklistTodayItems, ...customEvents, ...recurringTodayEvents, ...fixedEvents, ...builtInTodayEvents, ...googleTodayEvents]
      .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'tr'));
  }, [googleEvents, todayFocusedChecklist, upcomingMonthlyEvents]);

  const updateHourlyScrollState = () => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    setCanScrollHourlyLeft(node.scrollLeft > 8);
    setCanScrollHourlyRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 8);
  };

  useEffect(() => {
    updateHourlyScrollState();
  }, [hourlyForecast]);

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

  const scrollHourlyForecast = (direction: 'left' | 'right') => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    node.scrollBy({ left: direction === 'right' ? 360 : -360, behavior: 'smooth' });
    window.setTimeout(updateHourlyScrollState, 220);
  };
  const locationLabel = buildLocationLabel(weather?.city || weatherInput, weatherDistrict, weatherNeighborhood);
  const completedChecklistCount = weeklyChecklist.filter((item) => item.done).length;
  const checklistCategories = Array.from(
    new Set(weeklyChecklist.map((item) => normalizeChecklistCategory(item.category)).filter(Boolean))
  );
  const completedChecklistHistory = [...weeklyChecklist]
    .filter((item) => item.done && item.completedAt)
    .sort((left, right) => (right.completedAt || 0) - (left.completedAt || 0))
    .slice(0, 5);
  const checklistScopeFilters: Array<{ id: ChecklistScope; label: string; count: number }> = [
    { id: 'open', label: 'Açık', count: weeklyChecklist.filter((item) => !item.done).length },
    { id: 'today', label: 'Bugün', count: todayFocusedChecklist.length },
    { id: 'overdue', label: 'Geciken', count: weeklyChecklist.filter((item) => isChecklistItemOverdue(item)).length },
    { id: 'deferred', label: 'Yarın', count: weeklyChecklist.filter((item) => !item.done && isChecklistItemDeferred(item)).length },
    { id: 'done', label: 'Tamamlanan', count: completedChecklistCount },
    { id: 'all', label: 'Tümü', count: weeklyChecklist.length },
  ];
  const scopeFilteredChecklist = weeklyChecklist.filter((item) => {
    if (activeChecklistScope === 'open') return !item.done;
    if (activeChecklistScope === 'today') return !item.done && item.focusToday && !isChecklistItemDeferred(item);
    if (activeChecklistScope === 'overdue') return isChecklistItemOverdue(item);
    if (activeChecklistScope === 'deferred') return !item.done && isChecklistItemDeferred(item);
    if (activeChecklistScope === 'done') return item.done;
    return true;
  });
  const filteredChecklist = activeChecklistCategoryFilter === 'all'
    ? scopeFilteredChecklist
    : scopeFilteredChecklist.filter((item) => normalizeChecklistCategory(item.category) === activeChecklistCategoryFilter);
  const emptyChecklistMessage = (() => {
    if (!isChecklistExpanded) return 'Tamamlanmamış checklist maddesi yok.';
    if (activeChecklistCategoryFilter !== 'all') return 'Bu kategoride checklist maddesi yok.';
    if (activeChecklistScope === 'today') return 'Bugün odağına eklenmiş checklist maddesi yok.';
    if (activeChecklistScope === 'overdue') return 'Geciken checklist maddesi yok.';
    if (activeChecklistScope === 'deferred') return 'Yarına taşınmış checklist maddesi yok.';
    if (activeChecklistScope === 'done') return 'Tamamlanan checklist maddesi yok.';
    if (activeChecklistScope === 'open') return 'Açık checklist maddesi yok.';
    return 'Henüz checklist maddesi yok.';
  })();
  const collapsedChecklistSource = filteredChecklist;
  const collapsedChecklistPreview = collapsedChecklistSource.slice(0, 4);
  const visibleChecklist = isChecklistExpanded ? filteredChecklist : collapsedChecklistPreview;
  const hiddenChecklistCount = Math.max(collapsedChecklistSource.length - visibleChecklist.length, 0);
  const remainingChecklistCount = weeklyChecklist.length - completedChecklistCount;
  const deferredChecklistCount = weeklyChecklist.filter((item) => isChecklistItemDeferred(item)).length;
  const nextTimedChecklistItem = weeklyChecklist
    .filter((item) => !item.done && item.durationMinutes && item.createdAt)
    .sort((left, right) => ((left.createdAt || 0) + (left.durationMinutes || 0) * 60 * 1000) - ((right.createdAt || 0) + (right.durationMinutes || 0) * 60 * 1000))[0] || null;
  const overdueChecklistItems = weeklyChecklist
    .filter((item) => isChecklistItemOverdue(item))
    .sort((left, right) => ((left.createdAt || 0) + (left.durationMinutes || 0) * 60 * 1000) - ((right.createdAt || 0) + (right.durationMinutes || 0) * 60 * 1000));
  const nextOverdueChecklistItem = overdueChecklistItems[0] || null;
  const nextUpcomingMonthlyEvent = upcomingMonthlyEvents[0] || null;
  const nextPersonalEvent = upcomingMonthlyEvents.find((event) => event.source === 'Normal') || null;
  const nextFixedAnnualEvent = useMemo(() => {
    const fixedEvents = loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []);
    return fixedEvents
      .map((event) => ({
        id: `fixed-${event.id}`,
        date: getNextFixedAnnualEventDate(event.month, event.day, todayMin),
        title: getFixedEventQuickLookTitle(event.title, event.type),
        source: getFixedEventTypeLabel(event.type),
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'tr'))[0] || null;
  }, [todayMin]);
  const nextTodayChecklistItem = todayFocusedChecklist[0] || null;
  const nextGoogleEvent = upcomingMonthlyEvents.find((event) => event.source === 'Google' && isDateRangeWithin(event.date, event.endDate, todayMin, after30)) || null;
  const nextBuiltInSpecialEvent = upcomingMonthlyEvents.find((event) => event.source === 'Özel Gün' || event.source === 'Hafta') || null;
  const todaySeed = getTodayDateKey();
  const currentWeekSeed = getCurrentWeekDateKey();
  const movieCandidates = loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, [])
    .filter((item): item is Partial<CinemaItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
    .filter((item) => item.status === 'İzleyeceğim' && item.category === 'Film')
    .sort((left, right) => left.title.localeCompare(right.title, 'tr'));
  const bookCandidates = loadJson<Partial<BookItem>[]>(KITAPLIK_BOOKS_KEY, [])
    .filter((item): item is Partial<BookItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
    .filter((item) => item.status === 'Okuyacağım')
    .sort((left, right) => left.title.localeCompare(right.title, 'tr'));
  const dailyMovieSuggestion = useMemo(
    () => pickDailyStableItem(movieCandidates, `${todaySeed}-movie-${movieRefreshKey}`),
    [movieCandidates, movieRefreshKey, todaySeed]
  );
  const weeklyBookSuggestion = useMemo(
    () => pickDailyStableItem(bookCandidates, `${currentWeekSeed}-book-${bookRefreshKey}`),
    [bookCandidates, bookRefreshKey, currentWeekSeed]
  );
  const isMyBirthdayToday = todaySpecialEvents.some((event) => event.source === 'Kendi Doğum Günüm');
  const homeDateLabel = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  const heroOutfitSuggestion = weather
    ? getOutfitSuggestion(`${Math.round(weather.temp)}°C`, weather.description, weather.feelsLike, weather.windSpeed, weather.humidity, weather.rainProbability)
    : 'Hava verisi gelince kıyafet önerisi burada görünecek.';
  const heroGreeting = isMyBirthdayToday ? `İyi ki doğdun ${userName}, bugün senin günün!` : greeting;
  const heroDescription = isMyBirthdayToday
    ? 'Doğum günün boyunca burada özel kutlama mesajı görünecek. Günün keyfini çıkar.'
    : 'Planlarını toparla, havayı kontrol et ve güne net başla.';
  const spotlightItems: Array<{
    id: string;
    label: string;
    title: string;
    detail: string;
    chip?: React.ReactNode;
  }> = [];
  if (nextTodayChecklistItem) {
    spotlightItems.push({
      id: `checklist-${nextTodayChecklistItem.id}`,
      label: 'Bugünkü checklist odağı',
      title: nextTodayChecklistItem.text,
      detail: nextTodayChecklistItem.note || 'Checklist içinde bugün odağına alınmış madde.',
      chip: <span className="chip checklist-chip today home-spotlight-chip">Bugün</span>,
    });
  }
  if (nextPersonalEvent) {
    spotlightItems.push({
      id: nextPersonalEvent.id,
      label: 'Sıradaki kişisel etkinlik',
      title: nextPersonalEvent.title,
      detail: formatDateRangeTurkish(nextPersonalEvent.date, nextPersonalEvent.endDate),
      chip: (
        <div className="row wrap">
          <span className={`${nextPersonalEvent.chipClassName || getSourceChipClassName(nextPersonalEvent.source)} home-spotlight-chip`}>
            {nextPersonalEvent.chipLabel || getSourceChipLabel(nextPersonalEvent.source)}
          </span>
          {nextPersonalEvent.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
        </div>
      ),
    });
  }
  if (nextFixedAnnualEvent) {
    spotlightItems.push({
      id: nextFixedAnnualEvent.id,
      label: 'Sıradaki yıllık sabit etkinlik',
      title: nextFixedAnnualEvent.title,
      detail: formatDateTurkish(nextFixedAnnualEvent.date),
      chip: <span className={`${getSourceChipClassName(nextFixedAnnualEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextFixedAnnualEvent.source)}</span>,
    });
  }
  if (nextGoogleEvent) {
    spotlightItems.push({
      id: nextGoogleEvent.id,
      label: 'Sıradaki Google etkinliği',
      title: nextGoogleEvent.title,
      detail: formatDateRangeTurkish(nextGoogleEvent.date, nextGoogleEvent.endDate),
      chip: <span className={`${getSourceChipClassName(nextGoogleEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextGoogleEvent.source)}</span>,
    });
  }
  if (nextBuiltInSpecialEvent) {
    spotlightItems.push({
      id: nextBuiltInSpecialEvent.id,
      label: 'Sıradaki özel gün / hafta',
      title: nextBuiltInSpecialEvent.title,
      detail: formatDateRangeTurkish(nextBuiltInSpecialEvent.date, nextBuiltInSpecialEvent.endDate),
      chip: <span className={`${getSourceChipClassName(nextBuiltInSpecialEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextBuiltInSpecialEvent.source)}</span>,
    });
  }

  const handleHourlyMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    hourlyDraggingRef.current = true;
    hourlyDragStartXRef.current = event.clientX;
    hourlyDragStartScrollRef.current = node.scrollLeft;
    node.classList.add('grabbing');
  };

  const handleHourlyMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const node = hourlyScrollRef.current;
    if (!node || !hourlyDraggingRef.current) return;
    const deltaX = event.clientX - hourlyDragStartXRef.current;
    node.scrollLeft = hourlyDragStartScrollRef.current - deltaX;
  };

  const stopHourlyDragging = () => {
    const node = hourlyScrollRef.current;
    hourlyDraggingRef.current = false;
    if (node) node.classList.remove('grabbing');
    updateHourlyScrollState();
  };

  return (
    <section className="home-page">
      <div className="home-dashboard-grid">
        <div className="hero-card home-hero-card">
          <div className="home-hero-main">
            <div className="logo-frame hero-logo-frame">
              <span className="hero-logo" role="img" aria-label="Logo" />
            </div>
            <div className="home-hero-copy">
              <h1>{heroGreeting}</h1>
              <p className="muted">{heroDescription}</p>
              <div className="chips-row home-hero-chips">
                <span className="chip">{homeDateLabel}</span>
                <span className="chip">{getSeasonInfo()}</span>
                {weather ? <span className="chip">{Math.round(weather.temp)}°C • {weather.description}</span> : null}
              </div>
              <div className="home-hero-lifestyle-row">
                <div className="home-hero-outfit">
                  <span className="home-hero-outfit-label"><ToolIcon name="outfit" className="tool-icon" /> Kıyafet Önerisi</span>
                  <strong>{heroOutfitSuggestion}</strong>
                </div>
              </div>
            </div>
          </div>
          <div className="home-hero-side">
            <div className="home-hero-special">
              <div className="home-hero-special-head">
                <span className="home-hero-special-label"><ToolIcon name="spark" className="tool-icon" /> Bugüne Özel</span>
              </div>
              {todaySpecialEvents.length > 0 ? (
                <div className="home-hero-special-list">
                  {todaySpecialEvents.slice(0, 3).map((event) => (
                    <div key={event.id} className="home-hero-special-item">
                      <div>
                        <strong>{event.title}</strong>
                        <small>{`${formatDateTurkish(event.date)} • ${event.celebrationText || event.time || 'Saat belirtilmedi'}`}</small>
                      </div>
                      <span className={getSourceChipClassName(event.source)}>{getSourceChipLabel(event.source)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="home-hero-special-empty">Bugün için checklist odağı veya etkinlik görünmüyor.</div>
              )}
            </div>
            <div className="home-hero-metric">
              <span>Checklist durumu</span>
              <strong>{weeklyChecklist.length}</strong>
              <small>{`${remainingChecklistCount} açık • ${completedChecklistCount} tamamlandı`}</small>
            </div>
            <div className="home-hero-metric">
              <span>Tamamlanan</span>
              <strong>{weeklyChecklist.length === 0 ? '0%' : `%${Math.round((completedChecklistCount / weeklyChecklist.length) * 100)}`}</strong>
              <small>{completedChecklistCount} tamamlanan madde</small>
            </div>
            <div className="home-hero-metric">
              <span>En Yakın Süre</span>
              <strong>{nextTimedChecklistItem ? formatChecklistRemainingTime(nextTimedChecklistItem, 'tr') : '--'}</strong>
              <small>{nextTimedChecklistItem ? `Checklist: ${nextTimedChecklistItem.text}` : 'Süre girilen açık madde yok'}</small>
            </div>
          </div>
        </div>
        <div className="card home-spotlight-card">
          <div className="home-spotlight-head">
            <div className="home-spotlight-title-block">
              <span className="sidebar-section-label">Bugün</span>
              <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="home" className="tool-icon" /></span><span>Hızlı bakış</span></h3>
            </div>
            <span className="chip">{locationLabel || 'Konum seçilmedi'}</span>
          </div>
          <div className="home-spotlight-list">
            {spotlightItems.length > 0 ? spotlightItems.map((item) => (
              <div key={item.id} className="home-spotlight-item">
                <span className="home-spotlight-label">{item.label}</span>
                <div className="home-spotlight-main">
                  <strong>{item.title}</strong>
                  {item.chip}
                </div>
                <small>{item.detail}</small>
              </div>
            )) : (
              <div className="home-spotlight-empty">
                <strong>Bugün sakin görünüyor.</strong>
                <small>Checklistte bir maddeyi Bugün yapınca veya takvime yakın bir kayıt düşünce burası otomatik dolacak.</small>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="card home-recommendations-card">
        <div className="home-events-head home-recommendations-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="spark" className="tool-icon" /></span><span>Günün Önerileri</span></h3>
          <span className="chip">Sinema + Kitaplık</span>
        </div>
        <div className="home-hero-picks home-recommendations-grid">
          <div className="home-hero-pick-card">
            <div className="home-hero-pick-head">
              <span className="home-hero-pick-label"><ToolIcon name="movie" className="tool-icon" /> Bugünün Filmi</span>
            </div>
            <div className="home-hero-pick-body">
              {dailyMovieSuggestion?.coverUrl ? (
                <img className="home-hero-pick-cover" src={dailyMovieSuggestion.coverUrl} alt={dailyMovieSuggestion.title} loading="lazy" />
              ) : (
                <div className="home-hero-pick-cover placeholder"><ToolIcon name="movie" className="tool-icon" /></div>
              )}
              <div className="home-hero-pick-copy">
                <strong>{dailyMovieSuggestion ? dailyMovieSuggestion.title : 'İzleyeceğin film bulunmuyor'}</strong>
                <small>{dailyMovieSuggestion ? `${dailyMovieSuggestion.year || 'Yıl belirtilmedi'} • ${dailyMovieSuggestion.genre || 'Tür belirtilmedi'}` : 'Sinema aracındaki İzleyeceğim listesinden günlük öneriler burada görünür.'}</small>
              </div>
            </div>
            <button
              type="button"
              className="home-hero-pick-refresh"
              onClick={() => setMovieRefreshKey((prev) => prev + 1)}
              disabled={movieCandidates.length < 2}
              aria-label="Bugünün filmini yeniden oluştur"
              title={movieCandidates.length < 2 ? 'Yeni öneri için en az iki film gerekli' : 'Bugünün filmini yeniden oluştur'}
            >
              <ToolIcon name="refresh" className="tool-icon" />
            </button>
          </div>
          <div className="home-hero-pick-card">
            <div className="home-hero-pick-head">
              <span className="home-hero-pick-label"><ToolIcon name="books" className="tool-icon" /> Bu Haftanın Kitabı</span>
            </div>
            <div className="home-hero-pick-body">
              {weeklyBookSuggestion?.coverUrl ? (
                <img className="home-hero-pick-cover" src={weeklyBookSuggestion.coverUrl} alt={weeklyBookSuggestion.title} loading="lazy" />
              ) : (
                <div className="home-hero-pick-cover placeholder"><ToolIcon name="books" className="tool-icon" /></div>
              )}
              <div className="home-hero-pick-copy">
                <strong>{weeklyBookSuggestion ? weeklyBookSuggestion.title : 'Bu hafta için kitap bulunmuyor'}</strong>
                <small>{weeklyBookSuggestion ? `${weeklyBookSuggestion.author || 'Yazar belirtilmedi'} • ${weeklyBookSuggestion.category || 'Kategori belirtilmedi'}` : 'Kitaplık aracındaki Okuyacağım listesinden haftalık öneriler burada görünür.'}</small>
              </div>
            </div>
            <button
              type="button"
              className="home-hero-pick-refresh"
              onClick={() => setBookRefreshKey((prev) => prev + 1)}
              disabled={bookCandidates.length < 2}
              aria-label="Bu haftanın kitabını yeniden oluştur"
              title={bookCandidates.length < 2 ? 'Yeni öneri için en az iki kitap gerekli' : 'Bu haftanın kitabını yeniden oluştur'}
            >
              <ToolIcon name="refresh" className="tool-icon" />
            </button>
          </div>
        </div>
      </div>
      <div className="card home-events-card">
        <div className="home-events-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calendar" className="tool-icon" /></span><span>30 Gün İçindeki Etkinlikler</span></h3>
          <div className="home-events-summary">
            <span className="chip home-events-summary-chip">{`Yaklaşan etkinlik sayısı: ${upcomingMonthlyEvents.length}`}</span>
            {nextUpcomingMonthlyEvent ? (
              <span className="chip home-events-summary-chip accent">{`En yakın: ${formatDateTurkish(nextUpcomingMonthlyEvent.date)} • ${nextUpcomingMonthlyEvent.title}`}</span>
            ) : null}
          </div>
        </div>
        <div className="list-wrap">
          {upcomingMonthlyEvents.length === 0 ? <p className="muted">Yaklaşan etkinlik bulunamadı.</p> : upcomingMonthlyEvents.map((event) => (
            <div key={event.id} className="list-item">
              <div className="event-item-copy">
                <span className="event-inline-icon"><ToolIcon name="calendar" className="tool-icon" /></span>
                <div>
                <strong>{formatDateRangeTurkish(event.date, event.endDate)}</strong>
                <div className="muted">{event.title}</div>
                </div>
              </div>
              <div className="row wrap">
                {event.chipLabel && event.chipClassName ? <span className={event.chipClassName}>{event.chipLabel}</span> : <span className={getSourceChipClassName(event.source)}>{getSourceChipLabel(event.source)}</span>}
                {event.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="home-overview-grid">
        <div className="home-overview-card">
          <span>Bugün Odağı</span>
          <strong>{todayFocusedChecklist.length}</strong>
          <small>{nextTodayChecklistItem ? nextTodayChecklistItem.text : 'Bugüne alınmış checklist maddesi yok'}</small>
        </div>
        <div className="home-overview-card">
          <span>En Yakın Checklist</span>
          <strong>{nextTimedChecklistItem ? formatChecklistRemainingTime(nextTimedChecklistItem, 'tr') : '--'}</strong>
          <small>{nextTimedChecklistItem ? nextTimedChecklistItem.text : 'Süreli açık checklist maddesi yok'}</small>
        </div>
        <div className="home-overview-card accent">
          <span>Gecikenler</span>
          <strong>{overdueChecklistItems.length}</strong>
          <small>{nextOverdueChecklistItem ? `En yakın geciken: ${nextOverdueChecklistItem.text}` : 'Gecikmiş checklist maddesi yok'}</small>
        </div>
      </div>
      <div style={{ display: 'none' }}>
        <div className="card home-goals-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="target" className="tool-icon" /></span><span>Bugünün/Bu Haftanın Hedefi</span></h3>
          <div className="row home-entry-row">
            <input className="text-input" value={goalInput} onChange={(event) => setGoalInput(event.target.value)} placeholder="Yeni bir hedef yaz..." />
            <button className="primary-btn" onClick={addGoal}>Ekle</button>
          </div>
          <div className="list-wrap">
            {sortedGoals.map((goal) => (
              <div key={goal.id} className="list-item">
                <div>
                  <div>{goal.text}</div>
                  {goal.isPinned ? <div className="muted pinned-label">📌 Sabitlendi</div> : null}
                </div>
                <div className="row">
                  <button className="secondary-btn" onClick={() => setGoals((prev) => prev.map((item) => item.id === goal.id ? { ...item, isPinned: !item.isPinned } : item))}>
                    {goal.isPinned ? 'Sabiti Kaldır' : 'Sabitle'}
                  </button>
                  <button className="danger-btn" onClick={() => deleteGoal(goal)}>Sil</button>
                </div>
              </div>
            ))}
            {sortedGoals.length === 0 ? <p className="muted">Henüz hedef yok.</p> : null}
          </div>
        </div>

        <div className="card home-checklist-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="check" className="tool-icon" /></span><span>Haftalık Checklist</span></h3>
          <div className="row home-entry-row">
            <input className="text-input" value={checklistInput} onChange={(event) => setChecklistInput(event.target.value)} placeholder="Yeni bir checklist maddesi ekle.." />
            <button className="primary-btn" onClick={addChecklist}>Ekle</button>
          </div>
          <div className="list-wrap">
            {weeklyChecklist.map((item) => (
              <div key={item.id} className="list-item">
                <label className="row grow">
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => toggleChecklistItem(item.id)}
                  />
                  <span className={item.done ? 'done-text' : ''}>{item.text}</span>
                </label>
                <button className="danger-btn" onClick={() => deleteChecklistItem(item)}>Sil</button>
              </div>
            ))}
            {weeklyChecklist.length === 0 ? <p className="muted">Henüz checklist maddesi yok.</p> : null}
          </div>
        </div>
      </div>
      <div className="card home-checklist-card">
        <div className="home-section-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="check" className="tool-icon" /></span><span>Checklist</span></h3>
          <button
            type="button"
            className="home-section-toggle-btn"
            onClick={() => setIsChecklistExpanded((current) => !current)}
          >
            {isChecklistExpanded ? 'Daralt' : 'Aç'}
          </button>
        </div>
        {isChecklistExpanded ? (
          <>
            <form className={isChecklistDetailsOpen ? 'home-checklist-composer open' : 'home-checklist-composer'} onSubmit={submitChecklistForm}>
              <div className="home-checklist-quick-row">
                <input className="text-input home-checklist-input" value={checklistInput} onChange={(event) => setChecklistInput(event.target.value)} placeholder="Aklına geleni yaz..." />
                <button type="submit" className="primary-btn home-checklist-add-btn">{editingChecklistId ? 'Kaydet' : 'Ekle'}</button>
                <button
                  type="button"
                  className={isChecklistDetailsOpen ? 'secondary-btn home-checklist-detail-toggle active' : 'secondary-btn home-checklist-detail-toggle'}
                  onClick={() => setIsChecklistDetailsOpen((current) => !current)}
                >
                  {isChecklistDetailsOpen ? 'Detayı gizle' : 'Detay ekle'}
                </button>
              </div>
              {isChecklistDetailsOpen ? (
                <div className="home-checklist-detail-panel">
                  <input className="text-input home-checklist-input small home-checklist-detail-category" value={checklistCategoryInput} onChange={(event) => setChecklistCategoryInput(event.target.value)} placeholder="Kategori" />
                  <textarea className="text-input home-checklist-note-input home-checklist-detail-note" value={checklistNoteInput} onChange={(event) => setChecklistNoteInput(event.target.value)} placeholder="Not (opsiyonel)" rows={3} />
                  <div className="home-checklist-duration-picker home-checklist-detail-duration">
                    {CHECKLIST_DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`home-checklist-duration-pill${checklistDurationPreset === preset.id ? ' active' : ''}`}
                        onClick={() => setChecklistDurationPreset((current) => current === preset.id ? '' : preset.id)}
                      >
                        {preset.labelTr}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`home-checklist-option-pill home-checklist-detail-focus${checklistFocusToday ? ' active' : ''}`}
                    onClick={() => setChecklistFocusToday((current) => !current)}
                  >
                    Bugün odağı
                  </button>
                </div>
              ) : null}
            </form>
            {editingChecklistId ? (
              <div className="home-checklist-actions">
                <button type="button" className="secondary-btn" onClick={cancelEditingChecklistItem}>Düzenlemeyi İptal Et</button>
              </div>
            ) : null}
          </>
        ) : null}
        <div className="home-checklist-filter-row" aria-label="Checklist filtreleri">
            {checklistScopeFilters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`home-checklist-filter-chip${activeChecklistScope === filter.id ? ' active' : ''}`}
                onClick={() => setActiveChecklistScope(filter.id)}
              >
                <span>{filter.label}</span>
                <span className="home-checklist-filter-count">{filter.count}</span>
              </button>
            ))}
            {checklistCategories.length > 0 ? (
              <button
                type="button"
                className={`home-checklist-filter-chip category-reset${activeChecklistCategoryFilter === 'all' ? ' active' : ''}`}
                onClick={() => setActiveChecklistCategoryFilter('all')}
              >
                Kategoriler
              </button>
            ) : null}
            {checklistCategories.map((category) => (
              <div
                key={`filter-${category}`}
                className={`home-checklist-category-pill${activeChecklistCategoryFilter === category ? ' active' : ''}`}
                style={{
                  background: activeChecklistCategoryFilter === category ? getChecklistCategoryTone(category).activeBackgroundColor : getChecklistCategoryTone(category).backgroundColor,
                  borderColor: activeChecklistCategoryFilter === category ? getChecklistCategoryTone(category).activeBorderColor : getChecklistCategoryTone(category).borderColor,
                }}
              >
                <button
                  type="button"
                  className="home-checklist-category-label"
                  onClick={() => setActiveChecklistCategoryFilter((current) => current === category ? 'all' : category)}
                  style={{ color: getChecklistCategoryTone(category).textColor }}
                >
                  {category}
                </button>
                <button
                  type="button"
                  className="home-checklist-category-delete"
                  onClick={() => deleteChecklistCategory(category)}
                  aria-label={`${category} kategorisini sil`}
                  style={{ color: getChecklistCategoryTone(category).textColor }}
                >
                  ×
                </button>
              </div>
            ))}
        </div>
        {todayFocusedChecklist.length > 0 ? (
          <div className="home-checklist-today-panel">
            <div className="home-checklist-today-head" data-count={`${todayFocusedChecklist.length} odak`}>
              <strong>Bugün Modu</strong>
              <span>{todayFocusedChecklist.length} odak</span>
            </div>
            <div className="home-checklist-today-list">
              {todayFocusedChecklist.slice(0, 5).map((item) => <span key={`today-${item.id}`}>• {item.text}</span>)}
            </div>
          </div>
        ) : null}
        <div className="list-wrap">
          {visibleChecklist.map((item) => (
            (() => {
              const isOverdue = isChecklistItemOverdue(item);
              const categoryTone = item.category ? getChecklistCategoryTone(item.category) : null;
              return (
            <div
              key={item.id}
              className={`list-item checklist-list-item${draggedChecklistId === item.id ? ' dragging' : ''}${isOverdue ? ' overdue' : ''}`}
              draggable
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
                event.preventDefault();
              }}
              onDrop={() => handleChecklistDrop(item.id)}
            >
              <button type="button" className="home-checklist-drag-handle" aria-label="Maddenin yerini taşı">
                ⋮⋮
              </button>
              <label className="row grow checklist-item-main">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={() => toggleChecklistItem(item.id)}
                />
                <div className="checklist-item-copy">
                  <span className={item.done ? 'done-text' : ''}>{item.text}</span>
                  {item.note ? <small className="checklist-item-note">{item.note}</small> : null}
                </div>
              </label>
              <div className="row wrap checklist-item-meta">
                {item.category ? <span className="chip checklist-chip" style={categoryTone ? { background: categoryTone.backgroundColor, borderColor: categoryTone.borderColor, color: categoryTone.textColor } : undefined}>{item.category}</span> : null}
                {item.durationMinutes ? <span className="chip checklist-chip subtle">{formatChecklistDuration(item.durationMinutes)}</span> : null}
                {item.durationMinutes ? <span className="chip checklist-chip remaining">{formatChecklistRemainingTime(item, 'tr')}</span> : null}
                {item.focusToday && !item.done ? <span className="chip checklist-chip today">Bugün</span> : null}
                {isChecklistItemDeferred(item) ? <span className="chip checklist-chip deferred">Yarına taşındı</span> : null}
                {isOverdue ? <span className="chip checklist-chip overdue">Süre aşıldı</span> : null}
              </div>
              <div className="home-checklist-inline-actions">
                {item.done ? (
                  <button type="button" className="secondary-btn slim active" onClick={() => toggleChecklistItem(item.id)}>Geri al</button>
                ) : (
                  <>
                    <button type="button" className={`secondary-btn slim${item.focusToday ? ' active' : ''}`} onClick={() => toggleChecklistTodayFocus(item.id)}>{item.durationMinutes && item.dateOverrideMode === 'today' ? 'Geri al' : 'Bugün'}</button>
                    <button type="button" className={`secondary-btn slim${isChecklistItemDeferred(item) ? ' active' : ''}`} onClick={() => deferChecklistItemToTomorrow(item.id)}>{isChecklistItemDeferred(item) ? 'Geri al' : 'Yarına taşı'}</button>
                  </>
                )}
              </div>
              <button className="secondary-btn" onClick={() => startEditingChecklistItem(item)}>Düzenle</button>
              <button className="danger-btn" onClick={() => deleteChecklistItem(item)}>Sil</button>
            </div>
              );
            })()
          ))}
          {visibleChecklist.length === 0 ? (
            <p className="muted home-checklist-empty">{emptyChecklistMessage}</p>
          ) : null}
        </div>
        {hiddenChecklistCount > 0 ? <p className="muted home-checklist-collapsed-note">+{hiddenChecklistCount} madde daha gizli</p> : null}
        {completedChecklistHistory.length > 0 ? (
          <div className="home-checklist-history">
            <div className="home-checklist-history-head" data-count={String(completedChecklistHistory.length)}>
              <strong>Checklist Geçmişi</strong>
              <button type="button" className="secondary-btn slim" onClick={() => setShowChecklistHistory((prev) => !prev)}>
                <span>{showChecklistHistory ? 'Gizle' : 'Göster'}</span>
                <span className="home-checklist-history-count">{completedChecklistHistory.length}</span>
              </button>
            </div>
            {showChecklistHistory ? (
              <div className="home-checklist-history-list">
                {completedChecklistHistory.map((item) => (
                  <div key={`history-${item.id}`} className="home-checklist-history-item">
                    <div>
                      <strong>{item.text}</strong>
                      <small>{formatChecklistHistoryTime(item.completedAt || item.createdAt || Date.now(), 'tr')}</small>
                    </div>
                    {item.category ? <span className="chip checklist-chip" style={{ background: getChecklistCategoryTone(item.category).backgroundColor, borderColor: getChecklistCategoryTone(item.category).borderColor, color: getChecklistCategoryTone(item.category).textColor }}>{item.category}</span> : null}
                    <button type="button" className="secondary-btn slim" onClick={() => toggleChecklistItem(item.id)}>Geri al</button>
                  </div>
                ))}
                </div>
            ) : (
              <p className="muted home-checklist-history-note">Tamamlanan maddeler saklanıyor. Gerekirse Göster ile açıp geri alabilirsin.</p>
            )}
          </div>
        ) : null}
        {isChecklistExpanded ? <p className="muted home-checklist-help">Bugün odağı, not, kategori ve yarına taşıma ile checklisti daha rahat yönetebilirsin.</p> : null}
      </div>
      <div className="card home-weather-card">
        <div className="weather-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="weather" className="tool-icon" /></span><span>Hava Durumu</span></h3>
          <button className="icon-btn" onClick={() => setShowWeatherSettings((prev) => !prev)} aria-label="Hava durumu ayarları">⚙</button>
        </div>
        {showWeatherSettings ? (
          <div className="settings-panel">
            <div className="row wrap">
              <input className="text-input slim" value={weatherInput} onChange={(event) => setWeatherInput(event.target.value)} placeholder="İl girin" />
              <input className="text-input slim" value={districtInput} onChange={(event) => setDistrictInput(event.target.value)} placeholder="İlçe girin (opsiyonel)" />
              <input className="text-input slim" value={neighborhoodInput} onChange={(event) => setNeighborhoodInput(event.target.value)} placeholder="Mahalle girin (opsiyonel)" />
              <button className="primary-btn" onClick={() => void fetchWeather(weatherInput, districtInput, neighborhoodInput)}>{weatherLoading ? 'Yükleniyor...' : 'Kaydet ve Güncelle'}</button>
            </div>
          </div>
        ) : null}
        {weather ? (
          <div className="weather-grid expanded">
            <div className="weather-item full location-item">
              <span className="location-chip">Konum</span>
              <strong className="location-text">{locationLabel}</strong>
              <span className="muted">{weather.description}</span>
            </div>
            <div className="weather-item"><span className="weather-item-label"><ToolIcon name="thermo" className="tool-icon" /> Hissedilen</span><strong>{Math.round(weather.temp)}°C</strong><span>{Math.round(weather.feelsLike)}°C gibi</span></div>
            <div className="weather-item"><span className="weather-item-label"><ToolIcon name="drop" className="tool-icon" /> Nem</span><strong>%{weather.humidity}</strong><span>Havadaki yoğunluk</span></div>
            <div className="weather-item"><span className="weather-item-label"><ToolIcon name="wind" className="tool-icon" /> Rüzgar</span><strong>{weather.windSpeed.toFixed(1)} m/s</strong><span>Esinti seviyesi</span></div>
            <div className="weather-item"><span className="weather-item-label"><ToolIcon name="rain" className="tool-icon" /> Yağış</span><strong>%{Math.round(weather.rainProbability * 100)}</strong><span>Yağış olasılığı</span></div>
            <div className="weather-item weather-season"><span className="weather-item-label"><ToolIcon name="leaf" className="tool-icon" /> Mevsim</span><strong>{getSeasonInfo()}</strong><span>Mevsim özeti</span></div>
            <div className="weather-item full"><span className="weather-item-label"><ToolIcon name="outfit" className="tool-icon" /> Kıyafet Önerisi</span><strong>Hazır kombin</strong><span>{getOutfitSuggestion(`${Math.round(weather.temp)}°C`, weather.description, weather.feelsLike, weather.windSpeed, weather.humidity, weather.rainProbability)}</span></div>
            <div className="weather-item full">
              <span className="weather-item-label"><ToolIcon name="route" className="tool-icon" /> Dışarı Çıkış Planı</span>
              <strong>Saat aralığı analizi</strong>
              <div className="row wrap">
                <input className="text-input tiny" value={outingStartTime} onChange={(event) => setOutingStartTime(formatHourMinuteInput(event.target.value))} placeholder="16:00" />
                <input className="text-input tiny" value={outingEndTime} onChange={(event) => setOutingEndTime(formatHourMinuteInput(event.target.value))} placeholder="21:00" />
              </div>
              <span>{outingPlanSuggestion}</span>
            </div>
          </div>
        ) : null}
        {hourlyForecast.length > 0 ? (
          <div className="hourly-shell">
            {canScrollHourlyLeft ? <button className="hourly-nav-btn hourly-prev-btn" onClick={() => scrollHourlyForecast('left')} aria-label="Önceki saatleri göster">‹</button> : null}
            <div
              className="hourly-scroll"
              ref={hourlyScrollRef}
              onScroll={updateHourlyScrollState}
              onMouseDown={handleHourlyMouseDown}
              onMouseMove={handleHourlyMouseMove}
              onMouseUp={stopHourlyDragging}
              onMouseLeave={stopHourlyDragging}
            >
              <div className="hourly-grid full-day">
                {hourlyForecast.map((item) => (
                  <div key={item.dt} className="hourly-item">
                    <strong>{item.time}</strong>
                    <span>{item.temp}</span>
                    <span className="muted">{item.description}</span>
                    <span className="muted hourly-outfit"><ToolIcon name="outfit" className="tool-icon" /> {item.outfitSuggestion}</span>
                  </div>
                ))}
              </div>
            </div>
            {canScrollHourlyRight ? <button className="hourly-nav-btn hourly-next-btn" onClick={() => scrollHourlyForecast('right')} aria-label="Sonraki saatleri göster">›</button> : null}
          </div>
        ) : null}
        {weatherError ? <div className="error">{weatherError}</div> : null}
      </div>

      <div className="card home-countdowns-card">
        <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="clock" className="tool-icon" /></span><span>Geri Sayımlar</span></h3>
        <div className="row wrap">
          <input className="text-input slim" value={countdownTitle} onChange={(event) => setCountdownTitle(event.target.value)} placeholder="Başlık" />
          <div className="countdown-picker-group">
            <input
              className="text-input slim countdown-picker-input"
              type="text"
              inputMode="numeric"
              maxLength={16}
              value={countdownDateTime}
              onChange={(event) => setCountdownDateTime(event.target.value)}
              aria-label="Geri sayım tarih ve saati"
              placeholder="gg.aa.yyyy ss:dd"
            />
            <button className="icon-btn countdown-picker-btn" type="button" onClick={openCountdownDatePicker} aria-label="Takvimden tarih ve saat seç">
              <ToolIcon name="calendar" className="tool-icon" />
            </button>
          </div>
          <button className="primary-btn" onClick={addCountdown}>Geri Sayım Ekle</button>
        </div>
        <div className="calendar-time-help">
          {countdownDateTime && !parseCountdownDateTimeInput(countdownDateTime) ? 'Geçerli format: gg.aa.yyyy ss:dd' : 'Format: gg.aa.yyyy ss:dd (24 saat)'}
        </div>
        <div className="list-wrap">
          {countdowns.map((countdown) => (
            <div key={countdown.id} className="list-item">
              <div>
                <strong>{countdown.title}</strong>
                <div className="muted">{getCountdownRemaining(countdown.targetDate)}</div>
                <div className="muted">{formatCountdownDateTime(countdown.targetDate)}</div>
              </div>
              <button className="danger-btn" onClick={() => deleteCountdown(countdown)}>Sil</button>
            </div>
          ))}
          {countdowns.length === 0 ? <p className="muted">Henüz geri sayım yok.</p> : null}
        </div>
      </div>
      {countdownPickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setCountdownPickerOpen(false)}>
          <div className="inline-modal-card countdown-custom-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Geri Sayım Tarihi Seç</h3>
              <button className="secondary-btn" onClick={() => setCountdownPickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-time-help">Sıralama gün, ay, yıl ve 24 saat biçimindedir.</div>
            <div className="countdown-custom-picker-grid">
              <label className="countdown-custom-field">
                <span>Gün</span>
                <select className="text-input slim" value={countdownPickerDay} onChange={(event) => setCountdownPickerDay(event.target.value)}>
                  {countdownPickerDayOptions.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
              </label>
              <label className="countdown-custom-field">
                <span>Ay</span>
                <select className="text-input slim" value={countdownPickerMonth} onChange={(event) => setCountdownPickerMonth(event.target.value)}>
                  {[
                    ['01', 'Ocak'],
                    ['02', 'Şubat'],
                    ['03', 'Mart'],
                    ['04', 'Nisan'],
                    ['05', 'Mayıs'],
                    ['06', 'Haziran'],
                    ['07', 'Temmuz'],
                    ['08', 'Ağustos'],
                    ['09', 'Eylül'],
                    ['10', 'Ekim'],
                    ['11', 'Kasım'],
                    ['12', 'Aralık'],
                  ].map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="countdown-custom-field">
                <span>Yıl</span>
                <select className="text-input slim" value={countdownPickerYear} onChange={(event) => setCountdownPickerYear(event.target.value)}>
                  {Array.from({ length: 8 }, (_, index) => String(new Date().getFullYear() + index)).map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </label>
              <label className="countdown-custom-field">
                <span>Saat</span>
                <select className="text-input slim" value={countdownPickerHour} onChange={(event) => setCountdownPickerHour(event.target.value)}>
                  {Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')).map((hour) => (
                    <option key={hour} value={hour}>{hour}</option>
                  ))}
                </select>
              </label>
              <label className="countdown-custom-field">
                <span>Dakika</span>
                <select className="text-input slim" value={countdownPickerMinute} onChange={(event) => setCountdownPickerMinute(event.target.value)}>
                  {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((minute) => (
                    <option key={minute} value={minute}>{minute}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="countdown-custom-preview">
              <div>{`${countdownPickerDay}.${countdownPickerMonth}.${countdownPickerYear} ${countdownPickerHour}:${countdownPickerMinute}`}</div>
              <small>{getWeekdayLabelFromParts(countdownPickerYear, countdownPickerMonth, countdownPickerDay)}</small>
            </div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyCountdownPicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setCountdownPickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
