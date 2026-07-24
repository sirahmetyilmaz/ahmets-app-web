import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { RRule, RRuleSet, type Options as RRuleOptions, type Weekday as RRuleWeekday } from 'rrule';
import { useAuth } from '../auth';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { transactManagedJsonValue } from '../cloudSync';
import { firebaseEnabled } from '../firebase';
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
  getDailyStableIndex, pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates
} from '../app/shared';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState, CalendarCollectionId,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates, EventNotification
} from '../app/shared';
import { appendArchiveItems, createArchiveItem } from '../archive';

const formatCalendarDateInput = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-');
  if (!year || !month || !day) return '';
  return `${day}.${month}.${year}`;
};

const parseCalendarDateInput = (value: string) => {
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const normalized = `${year}-${month}-${day}`;
  const parsed = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const sameDay = parsed.getDate() === Number(day);
  const sameMonth = parsed.getMonth() + 1 === Number(month);
  const sameYear = parsed.getFullYear() === Number(year);
  return sameDay && sameMonth && sameYear ? normalized : null;
};

const formatCalendarMonthDayInput = (isoDate: string) => {
  const [, month, day] = isoDate.split('-');
  if (!month || !day) return '';
  return `${day}.${month}`;
};

const parseCalendarMonthDayInput = (value: string) => {
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{2})[./-](\d{2})(?:[./-]\d{4})?$/);
  if (!match) return null;
  const [, day, month] = match;
  const parsed = new Date(`2024-${month}-${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const sameDay = parsed.getDate() === Number(day);
  const sameMonth = parsed.getMonth() + 1 === Number(month);
  return sameDay && sameMonth ? { month, day, key: `${month}-${day}` } : null;
};

const getCalendarWeekdayLabel = (year: string, month: string, day: string) => {
  const parsed = new Date(`${year}-${month}-${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('tr-TR', { weekday: 'long' });
};

type RecurrencePreset = 'none' | 'daily' | 'weeklyCurrentDay' | 'monthlyFirstWeekday' | 'yearlyDate' | 'weekdays' | 'custom';
type RecurrenceUnit = 'day' | 'week' | 'month' | 'year';
type RecurrenceEndMode = 'never' | 'until' | 'count';
type MonthlyRecurrenceMode = 'monthDay' | 'nthWeekday';

const RECURRENCE_PRESET_OPTIONS: Array<{ value: RecurrencePreset; label: string }> = [
  { value: 'none', label: 'Tekrarlanmaz' },
  { value: 'daily', label: 'Her gün' },
  { value: 'weeklyCurrentDay', label: 'Her hafta [Girdiğim Gün]' },
  { value: 'monthlyFirstWeekday', label: 'Her ayın ilk [Girdiğim Gün]' },
  { value: 'yearlyDate', label: 'Her yıl [Girdiğim Tarih]' },
  { value: 'weekdays', label: 'Hafta içi her gün' },
  { value: 'custom', label: 'Özel...' },
];

const RRULE_WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const CUSTOM_RECURRENCE_WEEKDAY_OPTIONS = [
  { code: 'MO', shortLabel: 'Pt', fullLabel: 'Pazartesi' },
  { code: 'TU', shortLabel: 'Sa', fullLabel: 'Salı' },
  { code: 'WE', shortLabel: 'Ça', fullLabel: 'Çarşamba' },
  { code: 'TH', shortLabel: 'Pe', fullLabel: 'Perşembe' },
  { code: 'FR', shortLabel: 'Cu', fullLabel: 'Cuma' },
  { code: 'SA', shortLabel: 'Ct', fullLabel: 'Cumartesi' },
  { code: 'SU', shortLabel: 'Pz', fullLabel: 'Pazar' },
] as const;

const getRecurrenceWeekdayLabel = (weekdayCode: string) =>
  CUSTOM_RECURRENCE_WEEKDAY_OPTIONS.find((option) => option.code === weekdayCode)?.fullLabel || 'Pazartesi';

const sortRecurrenceWeekdays = (weekdayCodes: string[]) =>
  CUSTOM_RECURRENCE_WEEKDAY_OPTIONS
    .map((option) => option.code)
    .filter((code) => weekdayCodes.includes(code));

const getMonthlyWeekOrderLabel = (weekOrder: number) => {
  if (weekOrder === 1) return 'ilk';
  if (weekOrder === 2) return 'ikinci';
  if (weekOrder === 3) return 'üçüncü';
  if (weekOrder === 4) return 'dördüncü';
  return 'beşinci';
};

const getRRuleWeekdayCode = (isoDate: string) => {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'MO';
  return RRULE_WEEKDAY_CODES[parsed.getDay()] || 'MO';
};

const getNthWeekdayOfMonth = (isoDate: string) => {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 1;
  return Math.ceil(parsed.getDate() / 7);
};

const buildRRuleString = (json: {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval?: number;
  byDay?: string[];
  bySetPos?: number;
  byMonth?: number;
  byMonthDay?: number;
  until?: string;
  count?: number;
}) => {
  const parts = [`FREQ=${json.freq}`];
  if (json.interval && json.interval > 1) parts.push(`INTERVAL=${json.interval}`);
  if (json.byDay?.length) parts.push(`BYDAY=${json.byDay.join(',')}`);
  if (typeof json.bySetPos === 'number') parts.push(`BYSETPOS=${json.bySetPos}`);
  if (typeof json.byMonth === 'number') parts.push(`BYMONTH=${json.byMonth}`);
  if (typeof json.byMonthDay === 'number') parts.push(`BYMONTHDAY=${json.byMonthDay}`);
  if (json.until) parts.push(`UNTIL=${json.until}`);
  if (typeof json.count === 'number') parts.push(`COUNT=${json.count}`);
  return `RRULE:${parts.join(';')}`;
};

const ALL_DAY_EVENT_LABEL = 'Tüm gün';
const ALL_DAY_EVENT_LABELS = ['tüm gün', 'tum gün', 'all day'];
const UNTITLED_EVENT_LABEL = 'Başlıksız';

const parseEventTimeRange = (value: string) => {
  const trimmed = value.trim();
  const match = trimmed.match(/^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  const [, startHour, startMinute, endHour, endMinute] = match;
  const start = `${startHour}:${startMinute}`;
  const end = `${endHour}:${endMinute}`;
  if (!isValidHourMinute(start) || !isValidHourMinute(end)) return null;
  if (start > end) return null;
  return { start, end };
};

const isAllDayEventValue = (time?: string, allDay?: boolean) => {
  if (allDay) return true;
  if (!time) return false;
  const normalized = time.trim().toLocaleLowerCase('tr-TR');
  return ALL_DAY_EVENT_LABELS.includes(normalized);
};

const getCustomEventTimeLabel = (time?: string, endTime?: string, allDay?: boolean) => {
  if (isAllDayEventValue(time, allDay)) return ALL_DAY_EVENT_LABEL;
  if (!time) return 'Saat belirtilmedi';
  const parsed = parseEventTimeRange(time);
  if (parsed) return time;
  if (isValidHourMinute(time)) return endTime && isValidHourMinute(endTime) ? `${time}-${endTime}` : time;
  return 'Saat belirtilmedi';
};

const getCustomEventTimeSortKey = (time?: string, endTime?: string, allDay?: boolean) => {
  if (isAllDayEventValue(time, allDay)) return '00:00';
  if (!time) return '99:99';
  const parsed = parseEventTimeRange(time);
  if (parsed) return parsed.start;
  if (isValidHourMinute(time)) return time;
  return endTime && isValidHourMinute(endTime) ? endTime : '99:99';
};

const CALENDAR_COLLECTIONS: Array<{ id: CalendarCollectionId; label: string; chipClassName: string }> = [
  { id: 'personal', label: 'Kişisel', chipClassName: 'chip chip-personal' },
  { id: 'family', label: 'Aile', chipClassName: 'chip chip-family' },
  { id: 'work', label: 'İş', chipClassName: 'chip chip-work' },
  { id: 'health', label: 'Sağlık', chipClassName: 'chip chip-health' },
];

const isCalendarCollectionId = (value: unknown): value is CalendarCollectionId =>
  CALENDAR_COLLECTIONS.some((collection) => collection.id === value);

const getCalendarCollectionMeta = (collectionId?: CalendarCollectionId) =>
  CALENDAR_COLLECTIONS.find((collection) => collection.id === collectionId) || CALENDAR_COLLECTIONS[0];

const getCalendarCollectionLabel = (collectionId?: CalendarCollectionId) => getCalendarCollectionMeta(collectionId).label;
const getCalendarCollectionChipClassName = (collectionId?: CalendarCollectionId) => getCalendarCollectionMeta(collectionId).chipClassName;
const getCalendarChipClassNameByLabel = (label: string) =>
  CALENDAR_COLLECTIONS.find((collection) => collection.label === label)?.chipClassName || getSourceChipClassName(label);

const normalizeCustomEventForWeb = (event: CustomEvent): CustomEvent => {
  const parsedRange = event.time ? parseEventTimeRange(event.time) : null;
  const allDay = isAllDayEventValue(event.time, event.allDay);
  return {
    ...event,
    title: String(event.title || '').trim() || UNTITLED_EVENT_LABEL,
    allDay,
    time: allDay ? ALL_DAY_EVENT_LABEL : (parsedRange?.start || event.time),
    endTime: allDay ? undefined : (event.endTime || parsedRange?.end),
  };
};

type NotificationCustomTimedUnit = 'minute' | 'hour' | 'day' | 'week';
type NotificationCustomAllDayUnit = 'day' | 'week';

const DEFAULT_TIMED_NOTIFICATION: Extract<EventNotification, { offsetMinutes: number }> = { type: 'notification', offsetMinutes: -10 };
const DEFAULT_ALL_DAY_NOTIFICATION: Extract<EventNotification, { daysBefore: number; atTime: string }> = { type: 'notification', daysBefore: 1, atTime: '17:00' };

const isTimedNotification = (notification: EventNotification): notification is Extract<EventNotification, { offsetMinutes: number }> =>
  typeof (notification as { offsetMinutes?: number }).offsetMinutes === 'number';

const isAllDayNotification = (notification: EventNotification): notification is Extract<EventNotification, { daysBefore: number; atTime: string }> =>
  typeof (notification as { daysBefore?: number }).daysBefore === 'number' && typeof (notification as { atTime?: string }).atTime === 'string';

const buildTimedNotificationFromUnit = (amount: number, unit: NotificationCustomTimedUnit): EventNotification => {
  const multiplier = unit === 'minute' ? 1 : unit === 'hour' ? 60 : unit === 'day' ? 1440 : 10080;
  return { type: 'notification', offsetMinutes: -Math.max(0, amount) * multiplier };
};

const buildAllDayNotificationFromUnit = (amount: number, unit: NotificationCustomAllDayUnit, atTime: string): EventNotification => ({
  type: 'notification',
  daysBefore: Math.max(0, amount) * (unit === 'week' ? 7 : 1),
  atTime: formatHourMinuteInput(atTime) || '09:00',
});

const getTimedNotificationPresetValue = (notification: EventNotification) => {
  if (!isTimedNotification(notification)) return '10m';
  if (notification.offsetMinutes === 0) return 'at-start';
  if (notification.offsetMinutes === -5) return '5m';
  if (notification.offsetMinutes === -10) return '10m';
  if (notification.offsetMinutes === -15) return '15m';
  if (notification.offsetMinutes === -30) return '30m';
  if (notification.offsetMinutes === -60) return '1h';
  if (notification.offsetMinutes === -1440) return '1d';
  return 'custom';
};

const getAllDayNotificationPresetValue = (notification: EventNotification) => {
  if (!isAllDayNotification(notification)) return 'same-day-09';
  if (notification.daysBefore === 0 && notification.atTime === '09:00') return 'same-day-09';
  if (notification.daysBefore === 1 && notification.atTime === '17:00') return '1-day-17';
  if (notification.daysBefore === 1 && notification.atTime === '09:00') return '1-day-09';
  if (notification.daysBefore === 7 && notification.atTime === '09:00') return '1-week-09';
  return 'custom';
};

const buildTimedNotificationPreset = (value: string): EventNotification => {
  if (value === 'at-start') return { type: 'notification', offsetMinutes: 0 };
  if (value === '5m') return { type: 'notification', offsetMinutes: -5 };
  if (value === '10m') return { type: 'notification', offsetMinutes: -10 };
  if (value === '15m') return { type: 'notification', offsetMinutes: -15 };
  if (value === '30m') return { type: 'notification', offsetMinutes: -30 };
  if (value === '1h') return { type: 'notification', offsetMinutes: -60 };
  if (value === '1d') return { type: 'notification', offsetMinutes: -1440 };
  return DEFAULT_TIMED_NOTIFICATION;
};

const buildAllDayNotificationPreset = (value: string): EventNotification => {
  if (value === 'same-day-09') return { type: 'notification', daysBefore: 0, atTime: '09:00' };
  if (value === '1-day-17') return { type: 'notification', daysBefore: 1, atTime: '17:00' };
  if (value === '1-day-09') return { type: 'notification', daysBefore: 1, atTime: '09:00' };
  if (value === '1-week-09') return { type: 'notification', daysBefore: 7, atTime: '09:00' };
  return DEFAULT_ALL_DAY_NOTIFICATION;
};

const convertNotificationToAllDay = (notification: EventNotification): EventNotification => {
  if (isAllDayNotification(notification)) return notification;
  if (notification.offsetMinutes <= -10080) return { type: 'notification', daysBefore: 7, atTime: '09:00' };
  if (notification.offsetMinutes <= -1440) return { type: 'notification', daysBefore: 1, atTime: '09:00' };
  if (notification.offsetMinutes <= -60) return { type: 'notification', daysBefore: 1, atTime: '17:00' };
  return { type: 'notification', daysBefore: 0, atTime: '09:00' };
};

const convertNotificationToTimed = (notification: EventNotification): EventNotification => {
  if (isTimedNotification(notification)) return notification;
  return DEFAULT_TIMED_NOTIFICATION;
};

const getNotificationSummaryLabel = (notification: EventNotification) => {
  if (isTimedNotification(notification)) {
    if (notification.offsetMinutes === 0) return 'Etkinlik başladığında';
    const absolute = Math.abs(notification.offsetMinutes);
    if (absolute % 10080 === 0) return `${absolute / 10080} hafta önce`;
    if (absolute % 1440 === 0) return `${absolute / 1440} gün önce`;
    if (absolute % 60 === 0) return `${absolute / 60} saat önce`;
    return `${absolute} dakika önce`;
  }
  if (notification.daysBefore === 0) return `Aynı gün saat ${notification.atTime}`;
  if (notification.daysBefore === 7) return `1 hafta önce saat ${notification.atTime}`;
  return `${notification.daysBefore} gün önce saat ${notification.atTime}`;
};

type BrowserNotificationPermissionState = NotificationPermission | 'unsupported';

const CALENDAR_NOTIFICATION_LOG_KEY = '@TakvimScreen:notificationLog';
const SPECIAL_EVENTS_KEY: SyncStorageKey = '@TakvimScreen:specialEvents';
const BUILT_IN_SPECIAL_OVERRIDES_KEY: SyncStorageKey = '@TakvimScreen:builtInSpecialOverrides';
const AGENDA_GROUP_COLLAPSED_LIMIT = 5;
const NOTIFICATION_POLL_INTERVAL_MS = 30000;
const NOTIFICATION_DUE_WINDOW_MS = 90000;
const NOTIFICATION_LOG_RETENTION_MS = 1000 * 60 * 60 * 24 * 30;
const NOTIFICATION_LOOKAHEAD_CAP_DAYS = 120;

const getBrowserNotificationPermissionState = (): BrowserNotificationPermissionState => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
};

const readCalendarNotificationLog = () => {
  if (typeof window === 'undefined') return {} as Record<string, number>;
  try {
    const raw = localStorage.getItem(CALENDAR_NOTIFICATION_LOG_KEY);
    if (!raw) return {} as Record<string, number>;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Object.entries(parsed).reduce<Record<string, number>>((acc, [key, value]) => {
      if (typeof value === 'number' && Number.isFinite(value)) {
        acc[key] = value;
      }
      return acc;
    }, {});
  } catch {
    return {} as Record<string, number>;
  }
};

const writeCalendarNotificationLog = (value: Record<string, number>) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(CALENDAR_NOTIFICATION_LOG_KEY, JSON.stringify(value));
};

const pruneCalendarNotificationLog = (value: Record<string, number>, now: number) =>
  Object.entries(value).reduce<Record<string, number>>((acc, [key, timestamp]) => {
    if (now - timestamp <= NOTIFICATION_LOG_RETENTION_MS) {
      acc[key] = timestamp;
    }
    return acc;
  }, {});

const getEventNotificationLeadDays = (notification: EventNotification) =>
  isTimedNotification(notification)
    ? Math.ceil(Math.abs(notification.offsetMinutes) / 1440)
    : notification.daysBefore;

const getEventNotificationStartTime = (event: CustomEvent) => {
  if (isAllDayEventValue(event.time, event.allDay)) return null;
  if (event.time && isValidHourMinute(event.time)) return event.time;
  const parsedRange = parseEventTimeRange(event.time || '');
  if (parsedRange) return parsedRange.start;
  return null;
};

const getEventNotificationTriggerDate = (event: CustomEvent, occurrenceDate: string, notification: EventNotification) => {
  if (isTimedNotification(notification)) {
    const startTime = getEventNotificationStartTime(event);
    if (!startTime) return null;
    const eventStart = new Date(`${occurrenceDate}T${startTime}:00`);
    if (Number.isNaN(eventStart.getTime())) return null;
    return new Date(eventStart.getTime() + notification.offsetMinutes * 60000);
  }

  const reminderDate = getCalendarDateObject(occurrenceDate);
  reminderDate.setDate(reminderDate.getDate() - Math.max(0, notification.daysBefore));
  const reminderTime = formatHourMinuteInput(notification.atTime);
  if (!isValidHourMinute(reminderTime)) return null;
  const [hour, minute] = reminderTime.split(':').map(Number);
  reminderDate.setHours(hour || 0, minute || 0, 0, 0);
  return reminderDate;
};

const buildEventNotificationInstanceId = (
  eventId: string,
  occurrenceDate: string,
  notificationIndex: number,
  triggerDate: Date
) => `${eventId}:${occurrenceDate}:${notificationIndex}:${triggerDate.toISOString()}`;

const buildEventNotificationBody = (event: CustomEvent, occurrenceDate: string) => {
  const dateLabel = formatDateTurkish(occurrenceDate);
  if (isAllDayEventValue(event.time, event.allDay)) {
    return `${dateLabel} • Tüm gün`;
  }
  return `${dateLabel} • ${getCustomEventTimeLabel(event.time, event.endTime, event.allDay)}`;
};

type VisibleCalendarEvent = CustomEvent & {
  sourceEventId: string;
  occurrenceDate: string;
  isRecurringInstance: boolean;
};

type RecurringSeriesActionMode = 'edit' | 'delete';
type RecurringSeriesActionScope = 'single' | 'following' | 'all';

type AgendaGroupKey = 'normal' | 'fixed' | 'birthday' | 'myBirthday' | 'special' | 'week';

type AgendaListItem =
  | {
    id: string;
    kind: 'custom';
    group: AgendaGroupKey;
    title: string;
    description?: string;
    dateValue: string;
    dateLabel: string;
    secondaryLabel?: string;
    chipLabel: string;
    chipClassName: string;
    recurring: boolean;
    recurrenceLabel?: string;
    eventId: string;
    occurrenceDate: string;
  }
  | {
    id: string;
    kind: 'fixed';
    group: AgendaGroupKey;
    title: string;
    description?: string;
    dateValue: string;
    dateLabel: string;
    secondaryLabel?: string;
    chipLabel: string;
    chipClassName: string;
    eventId: string;
  }
  | {
    id: string;
    kind: 'builtIn';
    group: AgendaGroupKey;
    title: string;
    description?: string;
    dateValue: string;
    dateLabel: string;
    secondaryLabel?: string;
    chipLabel: string;
    chipClassName: string;
    source: string;
    sourceId: string;
    isOverridden: boolean;
    endDate?: string;
  };

type AgendaGroup = {
  key: AgendaGroupKey;
  title: string;
  items: AgendaListItem[];
};

type CalendarMutationStatus = {
  type: 'success' | 'error';
  message: string;
};

type BuiltInSpecialOverride = {
  sourceId: string;
  title: string;
  date: string;
  endDate?: string;
  source: 'Özel Gün' | 'Hafta';
  updatedAt: number;
};

type ManagedSpecialEvent = BuiltInSpecialOverride;

type EditableBuiltInSpecialEvent = {
  id: string;
  sourceId: string;
  date: string;
  endDate?: string;
  title: string;
  source: 'Özel Gün' | 'Hafta';
  isOverridden: boolean;
};

const RRULE_WEEKDAY_MAP: Record<string, RRuleWeekday> = {
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
  SU: RRule.SU,
};

const getCalendarDateObject = (isoDate: string) => new Date(`${isoDate}T12:00:00`);

const formatCalendarIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const addCalendarDays = (isoDate: string, days: number) => {
  const next = getCalendarDateObject(isoDate);
  next.setDate(next.getDate() + days);
  return formatCalendarIsoDate(next);
};

const expandBuiltInSpecialEventToDates = (event: EditableBuiltInSpecialEvent) => {
  const rangeEnd = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
  const dates: string[] = [];
  for (let cursor = event.date; cursor <= rangeEnd; cursor = addCalendarDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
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

const buildDefaultManagedSpecialEvents = () => {
  const seedYear = new Date().getFullYear();
  return collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([seedYear])).map((event) => ({
    sourceId: getAnnualBuiltInSpecialSourceId(event.id, event.date),
    title: event.title,
    date: getAnnualSpecialDateForYear(event.date, 0),
    endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, 0) : undefined,
    source: event.source,
    updatedAt: Date.now(),
  } satisfies ManagedSpecialEvent));
};

const loadManagedSpecialEvents = () => {
  if (localStorage.getItem(SPECIAL_EVENTS_KEY) !== null) {
    return loadJson<ManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, []);
  }
  const managed = loadJson<ManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, []);
  if (managed.length) return managed;
  const legacyOverrides = loadJson<ManagedSpecialEvent[]>(BUILT_IN_SPECIAL_OVERRIDES_KEY, []);
  if (legacyOverrides.length) return legacyOverrides;
  return buildDefaultManagedSpecialEvents();
};

const getRecurrenceUntilIsoDate = (until?: string) => {
  if (!until || until.length < 8) return null;
  return `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
};

const getUtcNoonDateFromIso = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
};

const formatUtcDateAsIso = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

const uniqSortedIsoDates = (dates: string[]) => Array.from(new Set(dates)).sort((a, b) => a.localeCompare(b));
type EventRecurrenceJson = NonNullable<NonNullable<CustomEvent['recurrence']>['json']>;

const buildRecurrenceSummaryFromJson = (
  isoDate: string,
  json: EventRecurrenceJson,
  exdates?: string[]
): NonNullable<CustomEvent['recurrence']> => {
  const weekdayCode = getRRuleWeekdayCode(isoDate);
  const weekdayLabel = new Date(`${isoDate}T00:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' });
  const monthlyWeekOrder = getNthWeekdayOfMonth(isoDate);
  const monthlyWeekOrderLabel = getMonthlyWeekOrderLabel(monthlyWeekOrder);
  const interval = Math.max(1, json.interval || 1);
  const byDay = sortRecurrenceWeekdays(json.byDay || []);
  const eventDateObject = new Date(`${isoDate}T00:00:00`);
  const eventDayOfMonth = eventDateObject.getDate();
  let labelBase = '';

  if (json.freq === 'DAILY') {
    labelBase = interval === 1 ? 'Her gün' : `${interval} günde bir`;
  }

  if (json.freq === 'WEEKLY') {
    const weekdays = byDay.length ? byDay : [weekdayCode];
    labelBase = interval === 1 ? 'Her hafta' : `${interval} haftada bir`;
    labelBase = `${labelBase} ${weekdays.map(getRecurrenceWeekdayLabel).join(', ')}`;
  }

  if (json.freq === 'MONTHLY') {
    if (typeof json.byMonthDay === 'number') {
      labelBase = interval === 1
        ? `Her ayın ${json.byMonthDay}. günü`
        : `${interval} ayda bir, ayın ${json.byMonthDay}. günü`;
    } else {
      const selectedWeekday = byDay[0] || weekdayCode;
      labelBase = interval === 1
        ? `Her ayın ${getMonthlyWeekOrderLabel(json.bySetPos || monthlyWeekOrder)} ${getRecurrenceWeekdayLabel(selectedWeekday)} günü`
        : `${interval} ayda bir, ayın ${getMonthlyWeekOrderLabel(json.bySetPos || monthlyWeekOrder)} ${getRecurrenceWeekdayLabel(selectedWeekday)} günü`;
    }
  }

  if (json.freq === 'YEARLY') {
    const month = json.byMonth || eventDateObject.getMonth() + 1;
    const day = json.byMonthDay || eventDayOfMonth;
    const yearlyIso = `${eventDateObject.getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    labelBase = interval === 1 ? `Her yıl ${formatDateTurkish(yearlyIso)}` : `${interval} yılda bir`;
  }

  if (json.until) {
    const untilIso = getRecurrenceUntilIsoDate(json.until);
    if (untilIso) labelBase = `${labelBase} • ${formatDateTurkish(untilIso)} tarihine kadar`;
  }

  if (typeof json.count === 'number') {
    labelBase = `${labelBase} • ${json.count} tekrar`;
  }

  return {
    label: labelBase,
    rrule: buildRRuleString(json),
    exdates: exdates?.length ? uniqSortedIsoDates(exdates) : undefined,
    json,
  };
};

const buildEventRRuleSet = (event: CustomEvent) => {
  const recurrence = event.recurrence;
  if (!recurrence?.json) return null;
  const json = recurrence.json as EventRecurrenceJson;
  const options: Partial<RRuleOptions> = {
    dtstart: getUtcNoonDateFromIso(event.date),
    interval: Math.max(1, json.interval || 1),
  };

  if (json.freq === 'DAILY') options.freq = RRule.DAILY;
  if (json.freq === 'WEEKLY') options.freq = RRule.WEEKLY;
  if (json.freq === 'MONTHLY') options.freq = RRule.MONTHLY;
  if (json.freq === 'YEARLY') options.freq = RRule.YEARLY;

  if (json.byDay?.length) {
    options.byweekday = json.byDay
      .map((code) => RRULE_WEEKDAY_MAP[code])
      .filter(Boolean);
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

const getRecurringOccurrenceDatesBetween = (event: CustomEvent, startIso: string, endIso: string) => {
  const set = buildEventRRuleSet(event);
  if (!set) return [];
  return set
    .between(getUtcNoonDateFromIso(startIso), getUtcNoonDateFromIso(endIso), true)
    .map(formatUtcDateAsIso);
};

const getNextRecurringOccurrenceDate = (event: CustomEvent, fromIso: string) => {
  const set = buildEventRRuleSet(event);
  if (!set) return null;
  const next = set.after(getUtcNoonDateFromIso(fromIso), true);
  return next ? formatUtcDateAsIso(next) : null;
};

const getNonRecurringDateRangeBetween = (event: CustomEvent, startIso: string, endIso: string) => {
  const rangeEnd = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
  const dates: string[] = [];
  for (let cursor = event.date; cursor <= rangeEnd; cursor = addCalendarDays(cursor, 1)) {
    if (cursor >= startIso && cursor <= endIso) dates.push(cursor);
  }
  return dates;
};

const getFiniteRecurringOccurrenceDates = (event: CustomEvent) => {
  if (!event.recurrence?.json || typeof event.recurrence.json.count !== 'number') return null;
  const set = buildEventRRuleSet(event);
  if (!set) return null;
  return set.all().map(formatUtcDateAsIso);
};

export function TakvimPage() {
  const { user } = useAuth();
  const calendarDraft = useMemo(
    () => loadJson<Partial<{ eventTitle: string; eventDescription: string; eventTime: string; eventTimeMode: 'allDay' | 'range'; eventStartTime: string; eventEndTime: string; eventDateInput: string; eventEndDateInput: string; eventKind: 'normal' | 'fixed'; fixedType: 'birthday' | 'myBirthday' | 'other'; eventNotifications: EventNotification[]; eventCollectionId: CalendarCollectionId }>>(CALENDAR_DRAFT_KEY, {}),
    []
  );
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey());
  const [eventDateInput, setEventDateInput] = useState(() => calendarDraft.eventDateInput || formatCalendarDateInput(getTodayDateKey()));
  const [eventEndDateInput, setEventEndDateInput] = useState(() => calendarDraft.eventEndDateInput || '');
  const [displayMonth, setDisplayMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [eventTitle, setEventTitle] = useState(() => calendarDraft.eventTitle || '');
  const [eventDescription, setEventDescription] = useState(() => calendarDraft.eventDescription || '');
  const [eventTime, setEventTime] = useState(() => calendarDraft.eventTime || '');
  const [eventTimeMode, setEventTimeMode] = useState<'allDay' | 'range'>(() => calendarDraft.eventTimeMode || 'allDay');
  const [eventStartTime, setEventStartTime] = useState(() => calendarDraft.eventStartTime || '09:00');
  const [eventEndTime, setEventEndTime] = useState(() => calendarDraft.eventEndTime || '10:00');
  const [eventNotifications, setEventNotifications] = useState<EventNotification[]>(() => calendarDraft.eventNotifications || []);
  const [eventCollectionId, setEventCollectionId] = useState<CalendarCollectionId>(() => (isCalendarCollectionId(calendarDraft.eventCollectionId) ? calendarDraft.eventCollectionId : 'personal'));
  const [eventRecurrencePreset, setEventRecurrencePreset] = useState<RecurrencePreset>('none');
  const [customRecurrenceOpen, setCustomRecurrenceOpen] = useState(false);
  const [customRecurrenceInterval, setCustomRecurrenceInterval] = useState('1');
  const [customRecurrenceUnit, setCustomRecurrenceUnit] = useState<RecurrenceUnit>('week');
  const [customRecurrenceEndMode, setCustomRecurrenceEndMode] = useState<RecurrenceEndMode>('never');
  const [customRecurrenceUntilInput, setCustomRecurrenceUntilInput] = useState(() => formatCalendarDateInput(getTodayDateKey()));
  const [customRecurrenceCount, setCustomRecurrenceCount] = useState('10');
  const [customRecurrenceUntilPickerOpen, setCustomRecurrenceUntilPickerOpen] = useState(false);
  const [customRecurrenceUntilDay, setCustomRecurrenceUntilDay] = useState('01');
  const [customRecurrenceUntilMonth, setCustomRecurrenceUntilMonth] = useState('01');
  const [customRecurrenceUntilYear, setCustomRecurrenceUntilYear] = useState(String(new Date().getFullYear()));
  const [customRecurrenceWeekdays, setCustomRecurrenceWeekdays] = useState<string[]>(() => sortRecurrenceWeekdays([getRRuleWeekdayCode(getTodayDateKey())]));
  const [customRecurrenceMonthMode, setCustomRecurrenceMonthMode] = useState<MonthlyRecurrenceMode>('monthDay');
  const [eventKind, setEventKind] = useState<'normal' | 'fixed'>(() => calendarDraft.eventKind || 'normal');
  const [fixedType, setFixedType] = useState<'birthday' | 'myBirthday' | 'other'>(() => calendarDraft.fixedType || 'other');
  const [eventDatePickerOpen, setEventDatePickerOpen] = useState(false);
  const [eventDatePickerTarget, setEventDatePickerTarget] = useState<'start' | 'end'>('start');
  const [eventPickerDay, setEventPickerDay] = useState('01');
  const [eventPickerMonth, setEventPickerMonth] = useState('01');
  const [eventPickerYear, setEventPickerYear] = useState(String(new Date().getFullYear()));
  const [eventTimePickerOpen, setEventTimePickerOpen] = useState(false);
  const [eventTimePickerTarget, setEventTimePickerTarget] = useState<'start' | 'end'>('start');
  const [eventPickerHour, setEventPickerHour] = useState('12');
  const [eventPickerMinute, setEventPickerMinute] = useState('00');
  const [notificationCustomOpen, setNotificationCustomOpen] = useState(false);
  const [notificationCustomIndex, setNotificationCustomIndex] = useState<number | null>(null);
  const [notificationCustomTimedAmount, setNotificationCustomTimedAmount] = useState('10');
  const [notificationCustomTimedUnit, setNotificationCustomTimedUnit] = useState<NotificationCustomTimedUnit>('minute');
  const [notificationCustomAllDayAmount, setNotificationCustomAllDayAmount] = useState('1');
  const [notificationCustomAllDayUnit, setNotificationCustomAllDayUnit] = useState<NotificationCustomAllDayUnit>('day');
  const [notificationCustomAllDayTime, setNotificationCustomAllDayTime] = useState('17:00');
  const [calendarAction, setCalendarAction] = useState<'event' | null>(null);
  const [eventDetailsOpen, setEventDetailsOpen] = useState(false);
  const [panelEditingId, setPanelEditingId] = useState('');
  const [panelEditingKind, setPanelEditingKind] = useState<'normal' | 'fixed' | null>(null);
  const [showDatesList, setShowDatesList] = useState(false);
  const [specialManagerOpen, setSpecialManagerOpen] = useState(false);
  const [expandedSpecialManager, setExpandedSpecialManager] = useState(false);
  const [expandedAgendaGroups, setExpandedAgendaGroups] = useState<AgendaGroupKey[]>([]);
  const [customEvents, setCustomEvents] = useState<CustomEvent[]>(() => loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []).map(normalizeCustomEventForWeb));
  const [fixedAnnualEvents, setFixedAnnualEvents] = useState<FixedAnnualEvent[]>(() => loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []));
  const [managedSpecialEvents, setManagedSpecialEvents] = useState<ManagedSpecialEvent[]>(loadManagedSpecialEvents);
  const [googleEvents, setGoogleEvents] = useState<Array<{ id: string; date: string; title: string }>>([]);
  const [visibleCustomEventsByDate, setVisibleCustomEventsByDate] = useState<Map<string, VisibleCalendarEvent[]>>(new Map());
  const [seriesActionState, setSeriesActionState] = useState<{
    mode: RecurringSeriesActionMode;
    eventId: string;
    occurrenceDate: string;
  } | null>(null);
  const [calendarMutationPending, setCalendarMutationPending] = useState(false);
  const [calendarMutationStatus, setCalendarMutationStatus] = useState<CalendarMutationStatus | null>(null);
  const [googleCalendarStatus, setGoogleCalendarStatus] = useState<CalendarMutationStatus | null>(null);
  const [builtInEditingItem, setBuiltInEditingItem] = useState<EditableBuiltInSpecialEvent | null>(null);
  const [builtInEditSource, setBuiltInEditSource] = useState<'Özel Gün' | 'Hafta'>('Özel Gün');
  const [builtInEditTitle, setBuiltInEditTitle] = useState('');
  const [builtInEditDateInput, setBuiltInEditDateInput] = useState('');
  const [builtInEditEndDateInput, setBuiltInEditEndDateInput] = useState('');
  const [browserNotificationPermission, setBrowserNotificationPermission] = useState<BrowserNotificationPermissionState>(() => getBrowserNotificationPermissionState());
  const previousEventTimeModeRef = useRef(eventTimeMode);
  const notificationLogRef = useRef<Record<string, number>>(readCalendarNotificationLog());

  useEffect(() => saveJson(CUSTOM_EVENTS_KEY, customEvents), [customEvents]);
  useEffect(() => saveJson(FIXED_ANNUAL_EVENTS_KEY, fixedAnnualEvents), [fixedAnnualEvents]);
  useEffect(() => saveJson(SPECIAL_EVENTS_KEY, managedSpecialEvents), [managedSpecialEvents]);
  useEffect(() => {
    saveJson(CALENDAR_DRAFT_KEY, { eventTitle, eventDescription, eventTime, eventTimeMode, eventStartTime, eventEndTime, eventDateInput, eventEndDateInput, eventKind, fixedType, eventNotifications, eventCollectionId });
  }, [eventCollectionId, eventDateInput, eventDescription, eventEndDateInput, eventEndTime, eventKind, eventNotifications, eventStartTime, eventTime, eventTimeMode, eventTitle, fixedType]);
  useEffect(() => {
    setEventDateInput(formatCalendarDateInput(selectedDate));
  }, [selectedDate]);
  useEffect(() => {
    setEventTime(eventTimeMode === 'allDay' ? ALL_DAY_EVENT_LABEL : `${eventStartTime}-${eventEndTime}`);
  }, [eventEndTime, eventStartTime, eventTimeMode]);
  useEffect(() => {
    if (previousEventTimeModeRef.current === eventTimeMode) return;
    setEventNotifications((prev) => (
      prev.length
        ? prev.map((notification) => (eventTimeMode === 'allDay' ? convertNotificationToAllDay(notification) : convertNotificationToTimed(notification)))
        : [eventTimeMode === 'allDay' ? DEFAULT_ALL_DAY_NOTIFICATION : DEFAULT_TIMED_NOTIFICATION]
    ));
    previousEventTimeModeRef.current = eventTimeMode;
  }, [eventTimeMode]);
  useEffect(() => {
    const syncPermissionState = () => setBrowserNotificationPermission(getBrowserNotificationPermissionState());
    syncPermissionState();
    window.addEventListener('focus', syncPermissionState);
    document.addEventListener('visibilitychange', syncPermissionState);
    return () => {
      window.removeEventListener('focus', syncPermissionState);
      document.removeEventListener('visibilitychange', syncPermissionState);
    };
  }, []);
  useEffect(() => {
    if (browserNotificationPermission !== 'granted') return;

    const emitDueNotifications = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      const dueWindowStart = now - NOTIFICATION_DUE_WINDOW_MS;
      const nextLog = pruneCalendarNotificationLog(notificationLogRef.current, now);
      let logChanged = Object.keys(nextLog).length !== Object.keys(notificationLogRef.current).length;

      customEvents.forEach((event) => {
        const notifications = event.notifications || [];
        if (!notifications.length) return;
        const maxLeadDays = Math.min(
          NOTIFICATION_LOOKAHEAD_CAP_DAYS,
          notifications.reduce((max, notification) => Math.max(max, getEventNotificationLeadDays(notification)), 0) + 2
        );
        const rangeEnd = addCalendarDays(getTodayDateKey(), maxLeadDays);
        const occurrenceDates = event.recurrence?.json
          ? getRecurringOccurrenceDatesBetween(event, getTodayDateKey(), rangeEnd)
          : event.date >= getTodayDateKey() && event.date <= rangeEnd
            ? [event.date]
            : [];

        occurrenceDates.forEach((occurrenceDate) => {
          notifications.forEach((notification, notificationIndex) => {
            const triggerDate = getEventNotificationTriggerDate(event, occurrenceDate, notification);
            if (!triggerDate) return;
            const triggerTime = triggerDate.getTime();
            if (triggerTime < dueWindowStart || triggerTime > now) return;

            const notificationId = buildEventNotificationInstanceId(event.id, occurrenceDate, notificationIndex, triggerDate);
            if (nextLog[notificationId]) return;

            const notificationBody = buildEventNotificationBody(event, occurrenceDate);
            const browserNotification = new Notification(event.title, {
              body: event.description ? `${notificationBody}\n${event.description}` : notificationBody,
              tag: notificationId,
            });
            browserNotification.onclick = () => {
              window.focus();
            };
            nextLog[notificationId] = now;
            logChanged = true;
          });
        });
      });

      if (!logChanged) return;
      notificationLogRef.current = nextLog;
      writeCalendarNotificationLog(nextLog);
    };

    emitDueNotifications();
    const intervalId = window.setInterval(emitDueNotifications, NOTIFICATION_POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [browserNotificationPermission, customEvents]);
  useEffect(() => {
    const loadGoogleEvents = async () => {
      if (!GOOGLE_CALENDAR_API_URL) {
        setGoogleCalendarStatus(null);
        return;
      }
      try {
        const year = displayMonth.getFullYear();
        const month = displayMonth.getMonth();
        const start = new Date(year, month, 1).toISOString();
        const end = new Date(year, month + 3, 0, 23, 59, 59).toISOString();
        const params = new URLSearchParams({ calendarId: TURKISH_HOLIDAYS_CALENDAR_ID, timeMin: start, timeMax: end });
        const response = await fetchWithWorkerAuth(`${GOOGLE_CALENDAR_API_URL}?${params.toString()}`);
        if (!response.ok) {
          setGoogleCalendarStatus({ type: 'error', message: 'Google takvim etkinlikleri alınamadı.' });
          return;
        }
        const payload = await response.json();
        const items = (Array.isArray(payload?.items) ? payload.items : [])
          .map((item: { id?: string; summary?: string; start?: { date?: string; dateTime?: string } }) => ({
            id: String(item.id || ''),
            title: String(item.summary || ''),
            date: String(item.start?.date || item.start?.dateTime || '').slice(0, 10),
          }))
          .filter((item: { id: string; title: string; date: string }) => item.id && item.title && item.date);
        setGoogleEvents(items);
        setGoogleCalendarStatus(null);
      } catch {
        setGoogleCalendarStatus({ type: 'error', message: 'Google takvim etkinlikleri alınırken bağlantı sorunu oluştu.' });
      }
    };
    void loadGoogleEvents();
  }, [displayMonth]);
  const selectedDayEvents = visibleCustomEventsByDate.get(selectedDate) || [];
  const selectedDayGoogleEvents = googleEvents.filter((item) => item.date === selectedDate);
  const selectedDayFixedEvents = fixedAnnualEvents.filter(
    (item) => item.month === selectedDate.slice(5, 7) && item.day === selectedDate.slice(8, 10)
  );
  const hasMyBirthdayEvent = fixedAnnualEvents.some((event) => event.type === 'myBirthday');
  const parsedEventDate = parseCalendarDateInput(eventDateInput);
  const parsedEventEndDate = parseCalendarDateInput(eventEndDateInput);
  const parsedCustomRecurrenceUntil = parseCalendarDateInput(customRecurrenceUntilInput);
  const eventPickerDayOptions = useMemo(() => {
    const year = Number(eventPickerYear);
    const month = Number(eventPickerMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return ['01'];
    const dayCount = new Date(year, month, 0).getDate();
    return Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, '0'));
  }, [eventPickerMonth, eventPickerYear]);
  const customRecurrenceUntilDayOptions = useMemo(() => {
    const year = Number(customRecurrenceUntilYear);
    const month = Number(customRecurrenceUntilMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return ['01'];
    const dayCount = new Date(year, month, 0).getDate();
    return Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, '0'));
  }, [customRecurrenceUntilMonth, customRecurrenceUntilYear]);

  useEffect(() => {
    if (!eventPickerDayOptions.includes(eventPickerDay)) {
      setEventPickerDay(eventPickerDayOptions[eventPickerDayOptions.length - 1] || '01');
    }
  }, [eventPickerDay, eventPickerDayOptions]);
  useEffect(() => {
    if (!customRecurrenceUntilDayOptions.includes(customRecurrenceUntilDay)) {
      setCustomRecurrenceUntilDay(customRecurrenceUntilDayOptions[customRecurrenceUntilDayOptions.length - 1] || '01');
    }
  }, [customRecurrenceUntilDay, customRecurrenceUntilDayOptions]);
  useEffect(() => {
    if (!parsedEventDate) return;
    setCustomRecurrenceWeekdays((prev) => (prev.length ? prev : sortRecurrenceWeekdays([getRRuleWeekdayCode(parsedEventDate)])));
  }, [parsedEventDate]);

  const activeRecurrence = useMemo(() => {
    if (!parsedEventDate || eventKind !== 'normal') return null;
    const weekdayCode = getRRuleWeekdayCode(parsedEventDate);
    const weekdayLabel = new Date(`${parsedEventDate}T00:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' });
    const monthlyWeekOrder = getNthWeekdayOfMonth(parsedEventDate);
    const monthlyWeekOrderLabel = getMonthlyWeekOrderLabel(monthlyWeekOrder);
    if (eventRecurrencePreset === 'none') return null;
    if (eventRecurrencePreset === 'daily') {
      const json = { freq: 'DAILY' as const };
      return { label: 'Her gün', rrule: buildRRuleString(json), json };
    }
    if (eventRecurrencePreset === 'weeklyCurrentDay') {
      const json = { freq: 'WEEKLY' as const, byDay: [weekdayCode] };
      return { label: `Her hafta ${weekdayLabel}`, rrule: buildRRuleString(json), json };
    }
    if (eventRecurrencePreset === 'monthlyFirstWeekday') {
      const json = { freq: 'MONTHLY' as const, byDay: [weekdayCode], bySetPos: 1 };
      return { label: `Her ayın ilk ${weekdayLabel}`, rrule: buildRRuleString(json), json };
    }
    if (eventRecurrencePreset === 'yearlyDate') {
      const eventDate = new Date(`${parsedEventDate}T00:00:00`);
      const json = { freq: 'YEARLY' as const, byMonth: eventDate.getMonth() + 1, byMonthDay: eventDate.getDate() };
      return { label: `Her yıl ${formatDateTurkish(parsedEventDate)}`, rrule: buildRRuleString(json), json };
    }
    if (eventRecurrencePreset === 'weekdays') {
      const json = { freq: 'WEEKLY' as const, byDay: ['MO', 'TU', 'WE', 'TH', 'FR'] };
      return { label: 'Hafta içi her gün', rrule: buildRRuleString(json), json };
    }
    const interval = Math.max(1, Number(customRecurrenceInterval) || 1);
    const freqMap: Record<RecurrenceUnit, 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'> = {
      day: 'DAILY',
      week: 'WEEKLY',
      month: 'MONTHLY',
      year: 'YEARLY',
    };
    const json: NonNullable<CustomEvent['recurrence']>['json'] = {
      freq: freqMap[customRecurrenceUnit],
      interval,
    };
    const eventDateObject = new Date(`${parsedEventDate}T00:00:00`);
    const eventDayOfMonth = eventDateObject.getDate();
    const safeWeekdays = sortRecurrenceWeekdays(customRecurrenceWeekdays.length ? customRecurrenceWeekdays : [weekdayCode]);
    let labelBase = interval === 1 ? `Her ${customRecurrenceUnit === 'day' ? 'gün' : customRecurrenceUnit === 'week' ? 'hafta' : customRecurrenceUnit === 'month' ? 'ay' : 'yıl'}` : `${interval} ${customRecurrenceUnit === 'day' ? 'günde' : customRecurrenceUnit === 'week' ? 'haftada' : customRecurrenceUnit === 'month' ? 'ayda' : 'yılda'} bir`;
    if (customRecurrenceUnit === 'week') {
      json.byDay = safeWeekdays;
      labelBase = `${labelBase} ${safeWeekdays.map(getRecurrenceWeekdayLabel).join(', ')}`;
    }
    if (customRecurrenceUnit === 'month') {
      if (customRecurrenceMonthMode === 'nthWeekday') {
        json.byDay = [weekdayCode];
        json.bySetPos = monthlyWeekOrder;
        labelBase = interval === 1
          ? `Her ayın ${monthlyWeekOrderLabel} ${weekdayLabel} günü`
          : `${interval} ayda bir, ayın ${monthlyWeekOrderLabel} ${weekdayLabel} günü`;
      } else {
        json.byMonthDay = eventDayOfMonth;
        labelBase = interval === 1
          ? `Her ayın ${eventDayOfMonth}. günü`
          : `${interval} ayda bir, ayın ${eventDayOfMonth}. günü`;
      }
    }
    if (customRecurrenceEndMode === 'until' && parsedCustomRecurrenceUntil) {
      json.until = `${parsedCustomRecurrenceUntil.replaceAll('-', '')}T235900Z`;
      labelBase = `${labelBase} • ${formatDateTurkish(parsedCustomRecurrenceUntil)} tarihine kadar`;
    }
    if (customRecurrenceEndMode === 'count') {
      json.count = Math.max(1, Number(customRecurrenceCount) || 1);
      labelBase = `${labelBase} • ${json.count} tekrar`;
    }
    return { label: labelBase, rrule: buildRRuleString(json), json };
  }, [customRecurrenceCount, customRecurrenceEndMode, customRecurrenceInterval, customRecurrenceMonthMode, customRecurrenceUnit, customRecurrenceWeekdays, eventKind, eventRecurrencePreset, parsedCustomRecurrenceUntil, parsedEventDate]);

  const customRecurrencePreview = useMemo(() => {
    if (!parsedEventDate || eventKind !== 'normal') return null;
    const weekdayCode = getRRuleWeekdayCode(parsedEventDate);
    const weekdayLabel = new Date(`${parsedEventDate}T00:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' });
    const monthlyWeekOrder = getNthWeekdayOfMonth(parsedEventDate);
    const monthlyWeekOrderLabel = getMonthlyWeekOrderLabel(monthlyWeekOrder);
    const interval = Math.max(1, Number(customRecurrenceInterval) || 1);
    const freqMap: Record<RecurrenceUnit, 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'> = {
      day: 'DAILY',
      week: 'WEEKLY',
      month: 'MONTHLY',
      year: 'YEARLY',
    };
    const json: NonNullable<CustomEvent['recurrence']>['json'] = {
      freq: freqMap[customRecurrenceUnit],
      interval,
    };
    const eventDateObject = new Date(`${parsedEventDate}T00:00:00`);
    const eventDayOfMonth = eventDateObject.getDate();
    const safeWeekdays = sortRecurrenceWeekdays(customRecurrenceWeekdays.length ? customRecurrenceWeekdays : [weekdayCode]);
    let labelBase = interval === 1 ? `Her ${customRecurrenceUnit === 'day' ? 'gün' : customRecurrenceUnit === 'week' ? 'hafta' : customRecurrenceUnit === 'month' ? 'ay' : 'yıl'}` : `${interval} ${customRecurrenceUnit === 'day' ? 'günde' : customRecurrenceUnit === 'week' ? 'haftada' : customRecurrenceUnit === 'month' ? 'ayda' : 'yılda'} bir`;
    if (customRecurrenceUnit === 'week') {
      json.byDay = safeWeekdays;
      labelBase = `${labelBase} ${safeWeekdays.map(getRecurrenceWeekdayLabel).join(', ')}`;
    }
    if (customRecurrenceUnit === 'month') {
      if (customRecurrenceMonthMode === 'nthWeekday') {
        json.byDay = [weekdayCode];
        json.bySetPos = monthlyWeekOrder;
        labelBase = interval === 1
          ? `Her ayın ${monthlyWeekOrderLabel} ${weekdayLabel} günü`
          : `${interval} ayda bir, ayın ${monthlyWeekOrderLabel} ${weekdayLabel} günü`;
      } else {
        json.byMonthDay = eventDayOfMonth;
        labelBase = interval === 1
          ? `Her ayın ${eventDayOfMonth}. günü`
          : `${interval} ayda bir, ayın ${eventDayOfMonth}. günü`;
      }
    }
    if (customRecurrenceEndMode === 'until' && parsedCustomRecurrenceUntil) {
      json.until = `${parsedCustomRecurrenceUntil.replaceAll('-', '')}T235900Z`;
      labelBase = `${labelBase} • ${formatDateTurkish(parsedCustomRecurrenceUntil)} tarihine kadar`;
    }
    if (customRecurrenceEndMode === 'count') {
      json.count = Math.max(1, Number(customRecurrenceCount) || 1);
      labelBase = `${labelBase} • ${json.count} tekrar`;
    }
    return { label: labelBase, rrule: buildRRuleString(json), json };
  }, [customRecurrenceCount, customRecurrenceEndMode, customRecurrenceInterval, customRecurrenceMonthMode, customRecurrenceUnit, customRecurrenceWeekdays, eventKind, parsedCustomRecurrenceUntil, parsedEventDate]);

  const resetCustomRecurrenceState = (isoDate: string) => {
    setCustomRecurrenceInterval('1');
    setCustomRecurrenceUnit('week');
    setCustomRecurrenceEndMode('never');
    setCustomRecurrenceUntilInput(formatCalendarDateInput(isoDate));
    setCustomRecurrenceCount('10');
    setCustomRecurrenceWeekdays(sortRecurrenceWeekdays([getRRuleWeekdayCode(isoDate)]));
    setCustomRecurrenceMonthMode('monthDay');
  };

  const applyRecurrenceFormFromEvent = (event: CustomEvent) => {
    resetCustomRecurrenceState(event.date);
    const recurrence = event.recurrence?.json;
    if (!recurrence) {
      setEventRecurrencePreset('none');
      return;
    }
    const eventWeekday = getRRuleWeekdayCode(event.date);
    const byDay = recurrence.byDay || [];
    const isWeekdaysPreset = recurrence.freq === 'WEEKLY'
      && (recurrence.interval || 1) === 1
      && byDay.join(',') === 'MO,TU,WE,TH,FR'
      && !recurrence.until
      && !recurrence.count;
    const isWeeklyCurrentDayPreset = recurrence.freq === 'WEEKLY'
      && (recurrence.interval || 1) === 1
      && byDay.length === 1
      && byDay[0] === eventWeekday
      && !recurrence.until
      && !recurrence.count;
    const isMonthlyFirstWeekdayPreset = recurrence.freq === 'MONTHLY'
      && (recurrence.interval || 1) === 1
      && byDay.length === 1
      && byDay[0] === eventWeekday
      && recurrence.bySetPos === 1
      && !recurrence.until
      && !recurrence.count;
    const eventDateObject = getCalendarDateObject(event.date);
    const isYearlyDatePreset = recurrence.freq === 'YEARLY'
      && (recurrence.interval || 1) === 1
      && recurrence.byMonth === eventDateObject.getMonth() + 1
      && recurrence.byMonthDay === eventDateObject.getDate()
      && !recurrence.until
      && !recurrence.count;

    if (recurrence.freq === 'DAILY' && (recurrence.interval || 1) === 1 && !recurrence.until && !recurrence.count) {
      setEventRecurrencePreset('daily');
      return;
    }
    if (isWeeklyCurrentDayPreset) {
      setEventRecurrencePreset('weeklyCurrentDay');
      return;
    }
    if (isMonthlyFirstWeekdayPreset) {
      setEventRecurrencePreset('monthlyFirstWeekday');
      return;
    }
    if (isYearlyDatePreset) {
      setEventRecurrencePreset('yearlyDate');
      return;
    }
    if (isWeekdaysPreset) {
      setEventRecurrencePreset('weekdays');
      return;
    }

    setEventRecurrencePreset('custom');
    setCustomRecurrenceInterval(String(Math.max(1, recurrence.interval || 1)));
    setCustomRecurrenceUnit(
      recurrence.freq === 'DAILY' ? 'day'
        : recurrence.freq === 'WEEKLY' ? 'week'
          : recurrence.freq === 'MONTHLY' ? 'month'
            : 'year'
    );
    if (recurrence.until) {
      const untilIso = getRecurrenceUntilIsoDate(recurrence.until);
      if (untilIso) setCustomRecurrenceUntilInput(formatCalendarDateInput(untilIso));
      setCustomRecurrenceEndMode('until');
    } else if (typeof recurrence.count === 'number') {
      setCustomRecurrenceCount(String(recurrence.count));
      setCustomRecurrenceEndMode('count');
    } else {
      setCustomRecurrenceEndMode('never');
    }
    if (recurrence.freq === 'WEEKLY') {
      setCustomRecurrenceWeekdays(sortRecurrenceWeekdays(byDay.length ? byDay : [eventWeekday]));
    }
    if (recurrence.freq === 'MONTHLY') {
      setCustomRecurrenceMonthMode(typeof recurrence.byMonthDay === 'number' ? 'monthDay' : 'nthWeekday');
    }
  };

  const closeCalendarPanel = () => {
    setCalendarAction(null);
    setEventDetailsOpen(false);
    setPanelEditingId('');
    setPanelEditingKind(null);
    setNotificationCustomOpen(false);
    setNotificationCustomIndex(null);
  };

  const syncSelectedDate = (isoDate: string) => {
    setSelectedDate(isoDate);
    const nextMonth = new Date(`${isoDate}T00:00:00`);
    setDisplayMonth(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1));
  };

  const openEventPanelForDate = (isoDate: string) => {
    setCalendarMutationStatus(null);
    syncSelectedDate(isoDate);
    setPanelEditingId('');
    setPanelEditingKind(null);
    setEventKind('normal');
    setEventTimeMode('allDay');
    setEventStartTime('09:00');
    setEventEndTime('10:00');
    setEventDateInput(formatCalendarDateInput(isoDate));
    setEventEndDateInput('');
    setEventRecurrencePreset('none');
    resetCustomRecurrenceState(isoDate);
    setEventTitle('');
    setEventDescription('');
    setEventNotifications([DEFAULT_ALL_DAY_NOTIFICATION]);
    setEventCollectionId('personal');
    setEventDetailsOpen(false);
    setFixedType('other');
    setCalendarAction('event');
  };

  const openEventDatePicker = (target: 'start' | 'end' = 'start') => {
    const sourceValue = target === 'start' ? parsedEventDate : parsedEventEndDate || parsedEventDate;
    const source = sourceValue ? new Date(`${sourceValue}T00:00:00`) : new Date(`${selectedDate}T00:00:00`);
    setEventPickerDay(String(source.getDate()).padStart(2, '0'));
    setEventPickerMonth(String(source.getMonth() + 1).padStart(2, '0'));
    setEventPickerYear(String(source.getFullYear()));
    setEventDatePickerTarget(target);
    setEventDatePickerOpen(true);
  };

  const applyEventDatePicker = () => {
    const normalized = `${eventPickerYear}-${eventPickerMonth}-${eventPickerDay}`;
    const parsed = parseCalendarDateInput(formatCalendarDateInput(normalized));
    if (!parsed) return;
    if (eventDatePickerTarget === 'start') {
      setEventDateInput(formatCalendarDateInput(parsed));
      syncSelectedDate(parsed);
    } else {
      setEventEndDateInput(formatCalendarDateInput(parsed));
    }
    setEventDatePickerOpen(false);
  };

  const openCustomRecurrenceUntilPicker = () => {
    const source = parsedCustomRecurrenceUntil ? new Date(`${parsedCustomRecurrenceUntil}T00:00:00`) : new Date(`${selectedDate}T00:00:00`);
    setCustomRecurrenceUntilDay(String(source.getDate()).padStart(2, '0'));
    setCustomRecurrenceUntilMonth(String(source.getMonth() + 1).padStart(2, '0'));
    setCustomRecurrenceUntilYear(String(source.getFullYear()));
    setCustomRecurrenceUntilPickerOpen(true);
  };

  const applyCustomRecurrenceUntilPicker = () => {
    const normalized = `${customRecurrenceUntilYear}-${customRecurrenceUntilMonth}-${customRecurrenceUntilDay}`;
    const parsed = parseCalendarDateInput(formatCalendarDateInput(normalized));
    if (!parsed) return;
    setCustomRecurrenceUntilInput(formatCalendarDateInput(parsed));
    setCustomRecurrenceUntilPickerOpen(false);
  };

  const toggleCustomRecurrenceWeekday = (weekdayCode: string) => {
    setCustomRecurrenceWeekdays((prev) => {
      if (prev.includes(weekdayCode)) {
        return prev.length === 1 ? prev : prev.filter((code) => code !== weekdayCode);
      }
      return sortRecurrenceWeekdays([...prev, weekdayCode]);
    });
  };

  const openNotificationCustomModal = (index: number) => {
    const current = eventNotifications[index];
    setNotificationCustomIndex(index);
    if (eventTimeMode === 'allDay') {
      const converted = current ? convertNotificationToAllDay(current) : DEFAULT_ALL_DAY_NOTIFICATION;
      const source = isAllDayNotification(converted) ? converted : DEFAULT_ALL_DAY_NOTIFICATION;
      setNotificationCustomAllDayAmount(String(source.daysBefore >= 7 && source.daysBefore % 7 === 0 ? source.daysBefore / 7 : source.daysBefore));
      setNotificationCustomAllDayUnit(source.daysBefore >= 7 && source.daysBefore % 7 === 0 ? 'week' : 'day');
      setNotificationCustomAllDayTime(source.atTime);
    } else {
      const converted = current ? convertNotificationToTimed(current) : DEFAULT_TIMED_NOTIFICATION;
      const source = isTimedNotification(converted) ? converted : DEFAULT_TIMED_NOTIFICATION;
      const absolute = Math.abs(source.offsetMinutes);
      if (absolute % 10080 === 0 && absolute !== 0) {
        setNotificationCustomTimedAmount(String(absolute / 10080));
        setNotificationCustomTimedUnit('week');
      } else if (absolute % 1440 === 0 && absolute !== 0) {
        setNotificationCustomTimedAmount(String(absolute / 1440));
        setNotificationCustomTimedUnit('day');
      } else if (absolute % 60 === 0 && absolute !== 0) {
        setNotificationCustomTimedAmount(String(absolute / 60));
        setNotificationCustomTimedUnit('hour');
      } else {
        setNotificationCustomTimedAmount(String(Math.max(0, absolute)));
        setNotificationCustomTimedUnit('minute');
      }
    }
    setNotificationCustomOpen(true);
  };

  const addNotificationRow = () => {
    setEventNotifications((prev) => [...prev, eventTimeMode === 'allDay' ? DEFAULT_ALL_DAY_NOTIFICATION : DEFAULT_TIMED_NOTIFICATION]);
  };

  const updateNotificationPreset = (index: number, value: string) => {
    if (value === 'custom') {
      openNotificationCustomModal(index);
      return;
    }
    setEventNotifications((prev) => prev.map((notification, currentIndex) => {
      if (currentIndex !== index) return notification;
      return eventTimeMode === 'allDay' ? buildAllDayNotificationPreset(value) : buildTimedNotificationPreset(value);
    }));
  };

  const removeNotificationRow = (index: number) => {
    setEventNotifications((prev) => prev.filter((_, currentIndex) => currentIndex !== index));
  };

  const applyNotificationCustomModal = () => {
    if (notificationCustomIndex === null) return;
    const nextNotification = eventTimeMode === 'allDay'
      ? buildAllDayNotificationFromUnit(Number(notificationCustomAllDayAmount) || 0, notificationCustomAllDayUnit, notificationCustomAllDayTime)
      : buildTimedNotificationFromUnit(Number(notificationCustomTimedAmount) || 0, notificationCustomTimedUnit);
    setEventNotifications((prev) => prev.map((notification, currentIndex) => (currentIndex === notificationCustomIndex ? nextNotification : notification)));
    setNotificationCustomOpen(false);
    setNotificationCustomIndex(null);
  };

  const requestBrowserNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserNotificationPermission('unsupported');
      return;
    }
    const permission = await Notification.requestPermission();
    setBrowserNotificationPermission(permission);
    setCalendarMutationStatus({
      type: permission === 'granted' ? 'success' : 'error',
      message: permission === 'granted'
        ? 'Tarayıcı bildirimleri açıldı.'
        : permission === 'denied'
          ? 'Tarayıcı bildirim izni reddedildi.'
          : 'Tarayıcı bildirim izni beklemede kaldı.',
    });
  };

  const openEventTimePicker = (target: 'start' | 'end') => {
    const normalized = formatHourMinuteInput(target === 'start' ? eventStartTime : eventEndTime);
    const [hour = '12', minute = '00'] = normalized && isValidHourMinute(normalized) ? normalized.split(':') : ['12', '00'];
    setEventTimePickerTarget(target);
    setEventPickerHour(hour);
    setEventPickerMinute(minute);
    setEventTimePickerOpen(true);
  };

  const applyEventTimePicker = () => {
    if (eventTimePickerTarget === 'start') {
      setEventStartTime(`${eventPickerHour}:${eventPickerMinute}`);
    } else {
      setEventEndTime(`${eventPickerHour}:${eventPickerMinute}`);
    }
    setEventTimePickerOpen(false);
  };

  const handleCalendarCellClick = (isoDate: string) => {
    if (selectedDate === isoDate) {
      openEventPanelForDate(isoDate);
      return;
    }
    syncSelectedDate(isoDate);
    setEventKind('normal');
  };

  const addCustomEvent = async () => {
    if (!parsedEventDate) return false;
    const title = eventTitle.trim() || UNTITLED_EVENT_LABEL;
    const description = eventDescription.trim();
    const timeValue = eventTimeMode === 'allDay' ? ALL_DAY_EVENT_LABEL : `${eventStartTime}-${eventEndTime}`;
    const validRange = eventTimeMode === 'range' ? parseEventTimeRange(timeValue) : null;
    if (eventTimeMode === 'range' && !validRange) return false;
    if (eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate < parsedEventDate) return false;
    await persistCustomEvents((prev) => [
      {
        id: `event-${Date.now()}`,
        date: parsedEventDate,
        endDate: eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate > parsedEventDate ? parsedEventEndDate : undefined,
        title,
        description: description || undefined,
        time: timeValue,
        endTime: eventTimeMode === 'allDay' ? undefined : eventEndTime,
        allDay: eventTimeMode === 'allDay',
        collectionId: eventCollectionId,
        notifications: eventNotifications,
        recurrence: activeRecurrence || undefined,
        isImportant: false,
      },
      ...prev,
    ]);
    syncSelectedDate(parsedEventDate);
    setEventTitle('');
    setEventDescription('');
    setEventTimeMode('allDay');
    setEventEndDateInput('');
    setEventStartTime('09:00');
    setEventEndTime('10:00');
    setEventNotifications([DEFAULT_ALL_DAY_NOTIFICATION]);
    setEventRecurrencePreset('none');
    resetCustomRecurrenceState(parsedEventDate);
    return true;
  };

  const addFixedEvent = async () => {
    if (!parsedEventDate) return false;
    const title = eventTitle.trim();
    const description = eventDescription.trim();
    if (fixedType === 'myBirthday' && hasMyBirthdayEvent) return false;
    if ((fixedType === 'birthday' || fixedType === 'other') && !title) return false;
    const month = parsedEventDate.slice(5, 7);
    const day = parsedEventDate.slice(8, 10);
    await persistFixedAnnualEvents((prev) => [
      {
        id: `fixed-${Date.now()}`,
        title,
        description: description || undefined,
        month,
        day,
        type: fixedType,
      },
      ...prev,
    ]);
    syncSelectedDate(parsedEventDate);
    setEventTitle('');
    setEventDescription('');
    setFixedType('other');
    return true;
  };

  const savePanelEdits = async () => {
    if (!panelEditingId || !panelEditingKind || !parsedEventDate) return false;
    const title = eventTitle.trim() || UNTITLED_EVENT_LABEL;
    const description = eventDescription.trim();
    if (panelEditingKind === 'normal') {
      const timeValue = eventTimeMode === 'allDay' ? ALL_DAY_EVENT_LABEL : `${eventStartTime}-${eventEndTime}`;
      const validRange = eventTimeMode === 'range' ? parseEventTimeRange(timeValue) : null;
      if (eventTimeMode === 'range' && !validRange) return false;
      if (eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate < parsedEventDate) return false;
      const existingRecurrenceExdates = customEvents.find((event) => event.id === panelEditingId)?.recurrence?.exdates || [];
      await persistCustomEvents((prev) => prev.map((event) => (
        event.id === panelEditingId
          ? {
            ...event,
            date: parsedEventDate,
            endDate: eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate > parsedEventDate ? parsedEventEndDate : undefined,
            title,
            description: description || undefined,
            time: timeValue,
            endTime: eventTimeMode === 'allDay' ? undefined : eventEndTime,
            allDay: eventTimeMode === 'allDay',
            collectionId: eventCollectionId,
            notifications: eventNotifications,
            recurrence: activeRecurrence
              ? { ...activeRecurrence, exdates: existingRecurrenceExdates.length ? existingRecurrenceExdates : undefined }
              : undefined,
          }
          : event
      )));
      syncSelectedDate(parsedEventDate);
      setPanelEditingId('');
      setPanelEditingKind(null);
      return true;
    }

    if (fixedType === 'myBirthday' && fixedAnnualEvents.some((event) => event.type === 'myBirthday' && event.id !== panelEditingId)) return false;
    if ((fixedType === 'birthday' || fixedType === 'other') && !title) return false;
    const month = parsedEventDate.slice(5, 7);
    const day = parsedEventDate.slice(8, 10);
    await persistFixedAnnualEvents((prev) => prev.map((event) => (
      event.id === panelEditingId
        ? { ...event, title, description: description || undefined, month, day, type: fixedType }
        : event
    )));
    syncSelectedDate(parsedEventDate);
    setPanelEditingId('');
    setPanelEditingKind(null);
    return true;
  };

  const startEditingCustomEvent = (event: CustomEvent) => {
    setCalendarMutationStatus(null);
    setPanelEditingId(event.id);
    setPanelEditingKind('normal');
    syncSelectedDate(event.date);
    setEventDateInput(formatCalendarDateInput(event.date));
    setEventEndDateInput(event.endDate ? formatCalendarDateInput(event.endDate) : '');
    setEventKind('normal');
    setEventTitle(event.title);
    setEventDescription(event.description || '');
    setEventTime(event.time || '');
    setEventNotifications(event.notifications || []);
    setEventCollectionId(isCalendarCollectionId(event.collectionId) ? event.collectionId : 'personal');
    setEventDetailsOpen(true);
    if (isAllDayEventValue(event.time, event.allDay)) {
      setEventTimeMode('allDay');
      setEventStartTime('09:00');
      setEventEndTime('10:00');
    } else {
      const parsedRange = parseEventTimeRange(event.time || '');
      setEventTimeMode('range');
      setEventStartTime(parsedRange?.start || (isValidHourMinute(event.time || '') ? event.time! : '09:00'));
      setEventEndTime(event.endTime || parsedRange?.end || parsedRange?.start || '10:00');
    }
    setFixedType('other');
    applyRecurrenceFormFromEvent(event);
    setCalendarAction('event');
  };

  const startEditingFixedEvent = (event: FixedAnnualEvent) => {
    setCalendarMutationStatus(null);
    const fixedDate = `${new Date().getFullYear()}-${event.month.padStart(2, '0')}-${event.day.padStart(2, '0')}`;
    setPanelEditingId(event.id);
    setPanelEditingKind('fixed');
    syncSelectedDate(fixedDate);
    setEventDateInput(formatCalendarDateInput(fixedDate));
    setEventEndDateInput('');
    setEventKind('fixed');
    setEventTitle(event.title);
    setEventDescription(event.description || '');
    setEventTime('');
    setEventNotifications([]);
    setEventCollectionId('personal');
    setFixedType(event.type || 'other');
    setEventDetailsOpen(true);
    setEventRecurrencePreset('none');
    resetCustomRecurrenceState(fixedDate);
    setCalendarAction('event');
  };

  const startEditingBuiltInSpecialEvent = (event: EditableBuiltInSpecialEvent) => {
    setCalendarMutationStatus(null);
    setBuiltInEditingItem(event);
    setBuiltInEditSource(event.source);
    setBuiltInEditTitle(event.title);
    setBuiltInEditDateInput(formatCalendarMonthDayInput(event.date));
    setBuiltInEditEndDateInput(event.endDate ? formatCalendarMonthDayInput(event.endDate) : '');
    setSpecialManagerOpen(true);
  };

  const closeBuiltInSpecialEditor = () => {
    setBuiltInEditingItem(null);
    setBuiltInEditSource('Özel Gün');
    setBuiltInEditTitle('');
    setBuiltInEditDateInput('');
    setBuiltInEditEndDateInput('');
  };

  const startNewBuiltInSpecialEvent = () => {
    setCalendarMutationStatus(null);
    setBuiltInEditingItem(null);
    setBuiltInEditSource('Özel Gün');
    setBuiltInEditTitle('');
    setBuiltInEditDateInput(formatCalendarMonthDayInput(selectedDate));
    setBuiltInEditEndDateInput('');
    setSpecialManagerOpen(true);
  };

  const saveBuiltInSpecialOverride = async () => {
    const parsedDate = parseCalendarMonthDayInput(builtInEditDateInput);
    const parsedEndDate = parseCalendarMonthDayInput(builtInEditEndDateInput);
    if (!parsedDate || (builtInEditEndDateInput.trim() && !parsedEndDate)) {
      setCalendarMutationStatus({ type: 'error', message: 'Özel gün tarihini kontrol et.' });
      return;
    }
    if (parsedEndDate && parsedEndDate.key < parsedDate.key) {
      setCalendarMutationStatus({ type: 'error', message: 'Bitiş tarihi başlangıçtan önce olamaz.' });
      return;
    }
    const title = builtInEditTitle.trim();
    if (!title) {
      setCalendarMutationStatus({ type: 'error', message: 'Özel gün başlığı boş olamaz.' });
      return;
    }
    const sourceId = builtInEditingItem?.sourceId || `custom-special-${Date.now()}`;
    await persistManagedSpecialEvents((prev) => [
      {
        sourceId,
        title,
        date: `0000-${parsedDate.month}-${parsedDate.day}`,
        endDate: parsedEndDate && parsedEndDate.key > parsedDate.key ? `0000-${parsedEndDate.month}-${parsedEndDate.day}` : undefined,
        source: builtInEditSource,
        updatedAt: Date.now(),
      },
      ...prev.filter((override) => override.sourceId !== sourceId),
    ]);
    setCalendarMutationStatus({ type: 'success', message: builtInEditingItem ? 'Özel gün / hafta güncellendi.' : 'Yeni özel gün / hafta eklendi.' });
    closeBuiltInSpecialEditor();
  };

  const resetBuiltInSpecialOverride = async () => {
    if (!builtInEditingItem) return;
    await persistManagedSpecialEvents((prev) => prev.filter((override) => override.sourceId !== builtInEditingItem.sourceId));
    setCalendarMutationStatus({ type: 'success', message: 'Özel gün / hafta listeden kaldırıldı.' });
    closeBuiltInSpecialEditor();
  };

  const removeCustomBuiltInSpecialEvent = async (sourceId: string) => {
    await persistManagedSpecialEvents((prev) => prev.filter((override) => override.sourceId !== sourceId));
    if (builtInEditingItem?.sourceId === sourceId) closeBuiltInSpecialEditor();
    setCalendarMutationStatus({ type: 'success', message: 'Eklediğin özel gün / hafta silindi.' });
  };

  const closeSeriesActionDialog = () => {
    setSeriesActionState(null);
  };

  const openRecurringSeriesAction = (mode: RecurringSeriesActionMode, eventId: string, occurrenceDate: string) => {
    setCalendarMutationStatus(null);
    const target = customEvents.find((event) => event.id === eventId);
    if (!target) return;
    if (!target.recurrence?.json) {
      if (mode === 'edit') {
        startEditingCustomEvent(target);
        return;
      }
      void removeCustomEventById(eventId);
      return;
    }
    setSeriesActionState({ mode, eventId, occurrenceDate });
  };

  const buildDetachedOccurrenceEvent = (event: CustomEvent, occurrenceDate: string): CustomEvent => ({
    ...event,
    id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: occurrenceDate,
    recurrence: undefined,
  });

  const buildRecurrenceWithExdates = (
    startDate: string,
    recurrenceJson: EventRecurrenceJson,
    exdates: string[]
  ) => buildRecurrenceSummaryFromJson(startDate, recurrenceJson, exdates);

  const buildSeriesBeforeRecurrence = (event: CustomEvent, splitDate: string) => {
    if (!event.recurrence?.json || splitDate <= event.date) return null;
    const previousDate = addCalendarDays(splitDate, -1);
    const previousExdates = (event.recurrence.exdates || []).filter((date) => date <= previousDate);

    if (typeof event.recurrence.json.count === 'number') {
      const beforeCount = (getFiniteRecurringOccurrenceDates(event) || []).filter((date) => date < splitDate).length;
      if (beforeCount <= 0) return null;
      const nextJson = { ...event.recurrence.json, count: beforeCount };
      delete nextJson.until;
      return buildRecurrenceWithExdates(event.date, nextJson, previousExdates);
    }

    const nextJson = { ...event.recurrence.json, until: `${previousDate.replaceAll('-', '')}T235900Z` };
    delete nextJson.count;
    return buildRecurrenceWithExdates(event.date, nextJson, previousExdates);
  };

  const buildSeriesFollowingRecurrence = (event: CustomEvent, splitDate: string) => {
    if (!event.recurrence?.json) return null;
    const nextExdates = (event.recurrence.exdates || []).filter((date) => date >= splitDate);

    if (typeof event.recurrence.json.count === 'number') {
      const remainingCount = (getFiniteRecurringOccurrenceDates(event) || []).filter((date) => date >= splitDate).length;
      if (remainingCount <= 0) return null;
      const nextJson = { ...event.recurrence.json, count: remainingCount };
      delete nextJson.until;
      return buildRecurrenceWithExdates(splitDate, nextJson, nextExdates);
    }

    return buildRecurrenceWithExdates(splitDate, { ...event.recurrence.json }, nextExdates);
  };

  const persistCustomEvents = async (updater: (events: CustomEvent[]) => CustomEvent[]) => {
    if (user?.uid && firebaseEnabled) {
      const nextEvents = await transactManagedJsonValue<CustomEvent[]>(
        user.uid,
        '@TakvimScreen:customEvents',
        customEvents,
        updater
      );
      setCustomEvents(nextEvents.map(normalizeCustomEventForWeb));
      return nextEvents;
    }

    let nextEvents: CustomEvent[] = [];
    setCustomEvents((prev) => {
      nextEvents = updater(prev).map(normalizeCustomEventForWeb);
      return nextEvents;
    });
    return nextEvents;
  };

  const persistFixedAnnualEvents = async (updater: (events: FixedAnnualEvent[]) => FixedAnnualEvent[]) => {
    if (user?.uid && firebaseEnabled) {
      const nextEvents = await transactManagedJsonValue<FixedAnnualEvent[]>(
        user.uid,
        '@TakvimScreen:fixedAnnualEvents',
        fixedAnnualEvents,
        updater
      );
      setFixedAnnualEvents(nextEvents);
      return nextEvents;
    }

    let nextEvents: FixedAnnualEvent[] = [];
    setFixedAnnualEvents((prev) => {
      nextEvents = updater(prev);
      return nextEvents;
    });
    return nextEvents;
  };

  const persistManagedSpecialEvents = async (updater: (events: ManagedSpecialEvent[]) => ManagedSpecialEvent[]) => {
    if (user?.uid && firebaseEnabled) {
      const nextEvents = await transactManagedJsonValue<ManagedSpecialEvent[]>(
        user.uid,
        SPECIAL_EVENTS_KEY,
        managedSpecialEvents,
        updater
      );
      setManagedSpecialEvents(nextEvents);
      return nextEvents;
    }

    let nextEvents: ManagedSpecialEvent[] = [];
    setManagedSpecialEvents((prev) => {
      nextEvents = updater(prev);
      return nextEvents;
    });
    return nextEvents;
  };

  const runCalendarMutation = async (
    action: () => Promise<boolean | void>,
    options: {
      successMessage?: string;
      validationMessage?: string;
      errorMessage: string;
    }
  ) => {
    if (calendarMutationPending) return false;
    setCalendarMutationPending(true);
    setCalendarMutationStatus(null);
    try {
      const result = await action();
      if (result === false) {
        if (options.validationMessage) {
          setCalendarMutationStatus({ type: 'error', message: options.validationMessage });
        }
        return false;
      }
      if (options.successMessage) {
        setCalendarMutationStatus({ type: 'success', message: options.successMessage });
      }
      return true;
    } catch (error) {
      console.error(error);
      setCalendarMutationStatus({ type: 'error', message: options.errorMessage });
      return false;
    } finally {
      setCalendarMutationPending(false);
    }
  };

  const removeCustomEventById = async (eventId: string) => {
    const target = customEvents.find((event) => event.id === eventId);
    if (target) {
      appendArchiveItems(createArchiveItem({
        source: 'calendar',
        reason: 'deleted',
        title: target.title || 'Başlıksız',
        description: target.description,
        originalId: target.id,
        date: target.date,
        endDate: target.endDate,
        time: target.time,
        endTime: target.endTime,
        payload: target,
      }));
    }
    await persistCustomEvents((prev) => prev.filter((event) => event.id !== eventId));
  };

  const removeFixedAnnualEventById = async (eventId: string) => {
    const target = fixedAnnualEvents.find((event) => event.id === eventId);
    if (target) {
      appendArchiveItems(createArchiveItem({
        source: 'calendar',
        reason: 'deleted',
        title: target.title || 'Başlıksız',
        originalId: target.id,
        date: `****-${target.month}-${target.day}`,
        payload: target,
      }));
    }
    await persistFixedAnnualEvents((prev) => prev.filter((event) => event.id !== eventId));
  };

  const handleRemoveCustomEvent = async (eventId: string) => runCalendarMutation(
    () => removeCustomEventById(eventId),
    {
      successMessage: 'Etkinlik silindi.',
      errorMessage: 'Etkinlik silinirken bir sorun oluştu.',
    }
  );

  const handleRemoveFixedAnnualEvent = async (eventId: string) => runCalendarMutation(
    () => removeFixedAnnualEventById(eventId),
    {
      successMessage: 'Sabit tarih silindi.',
      errorMessage: 'Sabit tarih silinirken bir sorun oluştu.',
    }
  );

  const applyRecurringSeriesScope = async (scope: RecurringSeriesActionScope) => {
    if (!seriesActionState) return;
    const sourceEvent = customEvents.find((event) => event.id === seriesActionState.eventId);
    if (!sourceEvent?.recurrence?.json) {
      closeSeriesActionDialog();
      return;
    }
    const sourceRecurrenceJson = sourceEvent.recurrence.json as EventRecurrenceJson;

    const { mode, occurrenceDate } = seriesActionState;

    if (mode === 'edit') {
      if (scope === 'all') {
        closeSeriesActionDialog();
        startEditingCustomEvent(sourceEvent);
        return;
      }

      if (scope === 'single') {
        const detachedEvent = buildDetachedOccurrenceEvent(sourceEvent, occurrenceDate);
        const nextExdates = uniqSortedIsoDates([...(sourceEvent.recurrence.exdates || []), occurrenceDate]);
        await persistCustomEvents((prev) => [
          detachedEvent,
          ...prev.map((event) => (
            event.id === sourceEvent.id
              ? { ...event, recurrence: buildRecurrenceWithExdates(event.date, (event.recurrence?.json as EventRecurrenceJson) || sourceRecurrenceJson, nextExdates) }
              : event
          )),
        ]);
        closeSeriesActionDialog();
        startEditingCustomEvent(detachedEvent);
        return;
      }

      if (occurrenceDate <= sourceEvent.date) {
        closeSeriesActionDialog();
        startEditingCustomEvent(sourceEvent);
        return;
      }

      const leadingRecurrence = buildSeriesBeforeRecurrence(sourceEvent, occurrenceDate);
      const followingRecurrence = buildSeriesFollowingRecurrence(sourceEvent, occurrenceDate);
      if (!followingRecurrence) {
        closeSeriesActionDialog();
        startEditingCustomEvent(sourceEvent);
        return;
      }

      const splitEvent: CustomEvent = {
        ...sourceEvent,
        id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        date: occurrenceDate,
        recurrence: followingRecurrence,
      };

      await persistCustomEvents((prev) => {
        const next = prev
          .map((event) => (event.id === sourceEvent.id ? { ...event, recurrence: leadingRecurrence || undefined } : event))
          .filter((event) => event.id !== sourceEvent.id || Boolean(leadingRecurrence));
        return [splitEvent, ...next];
      });
      closeSeriesActionDialog();
      startEditingCustomEvent(splitEvent);
      return;
    }

    if (scope === 'all') {
      appendArchiveItems(createArchiveItem({
        source: 'calendar',
        reason: 'deleted',
        title: sourceEvent.title || 'Başlıksız',
        description: sourceEvent.description,
        originalId: sourceEvent.id,
        date: sourceEvent.date,
        endDate: sourceEvent.endDate,
        time: sourceEvent.time,
        endTime: sourceEvent.endTime,
        payload: sourceEvent,
      }));
      await persistCustomEvents((prev) => prev.filter((event) => event.id !== sourceEvent.id));
      closeSeriesActionDialog();
      return;
    }

    if (scope === 'single') {
      const nextExdates = uniqSortedIsoDates([...(sourceEvent.recurrence.exdates || []), occurrenceDate]);
      await persistCustomEvents((prev) => prev.map((event) => (
        event.id === sourceEvent.id
          ? { ...event, recurrence: buildRecurrenceWithExdates(event.date, (event.recurrence?.json as EventRecurrenceJson) || sourceRecurrenceJson, nextExdates) }
          : event
      )));
      closeSeriesActionDialog();
      return;
    }

    if (occurrenceDate <= sourceEvent.date) {
      await persistCustomEvents((prev) => prev.filter((event) => event.id !== sourceEvent.id));
      closeSeriesActionDialog();
      return;
    }

    const leadingRecurrence = buildSeriesBeforeRecurrence(sourceEvent, occurrenceDate);
    if (!leadingRecurrence) {
      await persistCustomEvents((prev) => prev.filter((event) => event.id !== sourceEvent.id));
      closeSeriesActionDialog();
      return;
    }

    await persistCustomEvents((prev) => prev.map((event) => (
      event.id === sourceEvent.id ? { ...event, recurrence: leadingRecurrence } : event
    )));
    closeSeriesActionDialog();
  };

  const handleRecurringSeriesScope = async (scope: RecurringSeriesActionScope) => {
    if (!seriesActionState) return false;
    const scopeLabel =
      scope === 'single' ? 'Bu tarih için işlem tamamlandı.' :
        scope === 'following' ? 'Seri seçilen tarihten itibaren güncellendi.' :
          'Seri düzenleme panelinde açıldı.';
    const deleteScopeLabel =
      scope === 'single' ? 'Bu tarih seriden kaldırıldı.' :
        scope === 'following' ? 'Seçilen tarih ve sonrası kaldırıldı.' :
          'Tüm seri kaldırıldı.';
    return runCalendarMutation(
      () => applyRecurringSeriesScope(scope),
      {
        successMessage: seriesActionState.mode === 'edit' ? scopeLabel : deleteScopeLabel,
        errorMessage: seriesActionState.mode === 'edit'
          ? 'Yinelenen etkinlik güncellenirken bir sorun oluştu.'
          : 'Yinelenen etkinlik silinirken bir sorun oluştu.',
      }
    );
  };

  const monthDays = useMemo(() => {
    const year = displayMonth.getFullYear();
    const month = displayMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekDay = (firstDay.getDay() + 6) % 7;
    const dayCount = new Date(year, month + 1, 0).getDate();
    const prevMonthDayCount = new Date(year, month, 0).getDate();
    const cells: Array<{ date: string; day: number; isCurrentMonth: boolean }> = [];
    for (let i = startWeekDay - 1; i >= 0; i -= 1) {
      const day = prevMonthDayCount - i;
      const prevDate = new Date(year, month - 1, day);
      cells.push({
        day,
        date: `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}-${String(prevDate.getDate()).padStart(2, '0')}`,
        isCurrentMonth: false,
      });
    }
    for (let day = 1; day <= dayCount; day += 1) {
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({ date, day, isCurrentMonth: true });
    }
    let nextDay = 1;
    while (cells.length % 7 !== 0) {
      const nextDate = new Date(year, month + 1, nextDay);
      cells.push({
        day: nextDay,
        date: `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`,
        isCurrentMonth: false,
      });
      nextDay += 1;
    }
    return cells;
  }, [displayMonth]);

  const todayDateKey = getTodayDateKey();

  useEffect(() => {
    const relevantDates = Array.from(new Set([...monthDays.map((cell) => cell.date), selectedDate])).sort((a, b) => a.localeCompare(b));
    const nextMap = new Map<string, VisibleCalendarEvent[]>();
    relevantDates.forEach((date) => nextMap.set(date, []));

    const rangeStart = relevantDates[0] || selectedDate;
    const rangeEnd = relevantDates[relevantDates.length - 1] || selectedDate;

    customEvents.forEach((event) => {
      const occurrenceDates = event.recurrence?.json
        ? getRecurringOccurrenceDatesBetween(event, rangeStart, rangeEnd)
        : getNonRecurringDateRangeBetween(event, rangeStart, rangeEnd);

      occurrenceDates.forEach((occurrenceDate) => {
        if (!nextMap.has(occurrenceDate)) return;
        const item: VisibleCalendarEvent = {
          ...event,
          id: event.recurrence?.json ? `${event.id}-${occurrenceDate}` : event.id,
          date: occurrenceDate,
          sourceEventId: event.id,
          occurrenceDate,
          isRecurringInstance: Boolean(event.recurrence?.json),
        };
        nextMap.set(occurrenceDate, [...(nextMap.get(occurrenceDate) || []), item]);
      });
    });

    nextMap.forEach((events, date) => {
      const sorted = [...events].sort((a, b) => {
        const timeOrder = getCustomEventTimeSortKey(a.time, a.endTime, a.allDay).localeCompare(getCustomEventTimeSortKey(b.time, b.endTime, b.allDay), 'tr');
        if (timeOrder !== 0) return timeOrder;
        return a.title.localeCompare(b.title, 'tr');
      });
      nextMap.set(date, sorted);
    });

    setVisibleCustomEventsByDate(nextMap);
  }, [customEvents, monthDays, selectedDate]);

  const editableBuiltInSpecialEvents = useMemo<EditableBuiltInSpecialEvent[]>(() => {
    const visibleYears = Array.from(new Set([...monthDays.map((cell) => Number(cell.date.slice(0, 4))), Number(todayDateKey.slice(0, 4)), Number(todayDateKey.slice(0, 4)) + 1])).filter((year) => Number.isFinite(year));
    return managedSpecialEvents
      .flatMap((event) => visibleYears.map((year) => ({
        id: `special-${event.sourceId}-${year}`,
        sourceId: event.sourceId,
        date: getAnnualSpecialDateForYear(event.date, year),
        endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, year) : undefined,
        title: event.title,
        source: event.source,
        isOverridden: true,
      } satisfies EditableBuiltInSpecialEvent)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'tr'));
  }, [managedSpecialEvents, monthDays, todayDateKey]);

  const builtInEventsByDate = useMemo(() => {
    const map = new Map<string, EditableBuiltInSpecialEvent[]>();
    editableBuiltInSpecialEvents.forEach((event) => {
      expandBuiltInSpecialEventToDates(event).forEach((date) => {
        map.set(date, [...(map.get(date) || []), event]);
      });
    });
    return map;
  }, [editableBuiltInSpecialEvents]);

  const specialManagerEvents = useMemo(() => {
    const map = new Map<string, EditableBuiltInSpecialEvent>();
    editableBuiltInSpecialEvents.forEach((event) => {
      const previous = map.get(event.sourceId);
      if (!previous || (previous.date < todayDateKey && event.date >= todayDateKey) || (event.date >= todayDateKey && event.date < previous.date)) {
        map.set(event.sourceId, event);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'tr'));
  }, [editableBuiltInSpecialEvents, todayDateKey]);

  const selectedDayBuiltInEvents = builtInEventsByDate.get(selectedDate) || [];
  const seriesActionEvent = useMemo(
    () => (seriesActionState ? customEvents.find((event) => event.id === seriesActionState.eventId) || null : null),
    [customEvents, seriesActionState]
  );

  const eventMap = useMemo(() => {
    const map = new Map<string, Array<{ title: string; source: string }>>();
    visibleCustomEventsByDate.forEach((events, date) => {
      if (!monthDays.some((cell) => cell.date === date)) return;
      events.forEach((event) => {
        map.set(date, [...(map.get(date) || []), { title: event.title, source: getCalendarCollectionLabel(event.collectionId) }]);
      });
    });
    googleEvents.forEach((event) => {
      map.set(event.date, [...(map.get(event.date) || []), { title: event.title, source: 'Google' }]);
    });
    monthDays.forEach((cell) => {
      const cellMonth = cell.date.slice(5, 7);
      const cellDay = cell.date.slice(8, 10);
      fixedAnnualEvents
        .filter((event) => event.month === cellMonth && event.day === cellDay)
        .forEach((event) => {
          map.set(cell.date, [...(map.get(cell.date) || []), { title: getFixedEventDisplayTitle(event.title, event.type), source: getFixedEventTypeLabel(event.type) }]);
        });
    });
    editableBuiltInSpecialEvents.forEach((event) => {
      expandBuiltInSpecialEventToDates(event).forEach((date) => {
        map.set(date, [...(map.get(date) || []), { title: event.title, source: event.source }]);
      });
    });
    return map;
  }, [editableBuiltInSpecialEvents, fixedAnnualEvents, googleEvents, monthDays, visibleCustomEventsByDate]);

  const agendaGroups = useMemo(() => {
    const groupMap = new Map<AgendaGroupKey, AgendaGroup>();
    const groupTitles: Record<AgendaGroupKey, string> = {
      normal: 'Normal',
      fixed: 'Yıllık Sabitler',
      birthday: 'Doğum Günleri',
      myBirthday: 'Kendi Doğum Günüm',
      special: 'Özel Günler',
      week: 'Haftalar',
    };
    const pushGroupItem = (group: AgendaGroupKey, item: AgendaListItem) => {
      if (!groupMap.has(group)) {
        groupMap.set(group, { key: group, title: groupTitles[group], items: [] });
      }
      groupMap.get(group)!.items.push(item);
    };

    customEvents.forEach((event) => {
      if (event.recurrence?.json) {
        const nextOccurrence = getNextRecurringOccurrenceDate(event, todayDateKey);
        if (!nextOccurrence) return;
        const weekdayLabel = new Date(`${nextOccurrence}T00:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' });
        pushGroupItem('normal', {
          id: `agenda-recurring-${event.id}`,
          kind: 'custom',
          group: 'normal',
          title: event.title,
          description: event.description,
          dateValue: nextOccurrence,
          dateLabel: formatDateTurkish(nextOccurrence),
        secondaryLabel: `Sıradaki: ${formatDateTurkish(nextOccurrence)} ${weekdayLabel}`,
        chipLabel: getCalendarCollectionLabel(event.collectionId),
        chipClassName: getCalendarCollectionChipClassName(event.collectionId),
        recurring: true,
        recurrenceLabel: event.recurrence.label,
        eventId: event.id,
          occurrenceDate: nextOccurrence,
        });
        return;
      }

      if (event.date < todayDateKey) return;
      pushGroupItem('normal', {
        id: `agenda-custom-${event.id}`,
        kind: 'custom',
        group: 'normal',
        title: event.title,
        description: event.description,
        dateValue: event.date,
        dateLabel: event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : formatDateTurkish(event.date),
        secondaryLabel: event.allDay && event.endDate
          ? `${formatDateTurkish(event.date)} - ${formatDateTurkish(event.endDate)}`
          : getCustomEventTimeLabel(event.time, event.endTime, event.allDay),
        chipLabel: getCalendarCollectionLabel(event.collectionId),
        chipClassName: getCalendarCollectionChipClassName(event.collectionId),
        recurring: false,
        eventId: event.id,
        occurrenceDate: event.date,
      });
    });

    fixedAnnualEvents.forEach((event) => {
      const nextDate = getNextFixedAnnualEventDate(event.month, event.day, todayDateKey);
      const group: AgendaGroupKey = event.type === 'birthday' ? 'birthday' : event.type === 'myBirthday' ? 'myBirthday' : 'fixed';
      pushGroupItem(group, {
        id: `agenda-fixed-${event.id}`,
        kind: 'fixed',
        group,
        title: getFixedEventDisplayTitle(event.title, event.type),
        description: event.description,
        dateValue: nextDate,
        dateLabel: formatDateTurkish(nextDate),
        secondaryLabel: `Sıradaki: ${formatDateTurkish(nextDate)}`,
        chipLabel: getFixedEventTypeLabel(event.type),
        chipClassName: getFixedEventChipClassName(event.type),
        eventId: event.id,
      });
    });

    editableBuiltInSpecialEvents
      .filter((event) => event.date >= todayDateKey && event.date <= addCalendarDays(todayDateKey, 120))
      .forEach((event) => {
      const group: AgendaGroupKey = event.source === 'Hafta' ? 'week' : 'special';
      pushGroupItem(group, {
        id: `agenda-built-${event.sourceId}`,
        kind: 'builtIn',
        group,
        title: event.title,
        dateValue: event.date,
        dateLabel: event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : formatDateTurkish(event.date),
        secondaryLabel: event.endDate ? `${formatDateTurkish(event.date)} - ${formatDateTurkish(event.endDate)}` : undefined,
        chipLabel: event.source,
        chipClassName: getSourceChipClassName(event.source),
        source: event.source,
        sourceId: event.sourceId,
        isOverridden: event.isOverridden,
        endDate: event.endDate,
      });
    });

    const orderedKeys: AgendaGroupKey[] = ['normal', 'birthday', 'myBirthday', 'fixed', 'special', 'week'];
    return orderedKeys
      .map((key) => {
        const group = groupMap.get(key);
        if (!group) return null;
        return {
          ...group,
          items: group.items.sort((a, b) => a.dateValue.localeCompare(b.dateValue) || a.title.localeCompare(b.title, 'tr')),
        };
      })
      .filter(Boolean) as AgendaGroup[];
  }, [customEvents, editableBuiltInSpecialEvents, fixedAnnualEvents, todayDateKey]);

  const todayDateNumber = new Date(`${todayDateKey}T00:00:00`).getDate();
  const selectedDayTotal = selectedDayEvents.length + selectedDayGoogleEvents.length + selectedDayFixedEvents.length + selectedDayBuiltInEvents.length;
  const monthlyVisibleEvents = monthDays
    .filter((cell) => cell.isCurrentMonth)
    .reduce((total, cell) => total + (eventMap.get(cell.date)?.length || 0), 0);
  const customMonthlyDayLabel = parsedEventDate
    ? `Her ayın ${new Date(`${parsedEventDate}T00:00:00`).getDate()}. günü`
    : 'Her ayın seçilen günü';
  const customMonthlyNthWeekdayLabel = parsedEventDate
    ? `Her ayın ${getMonthlyWeekOrderLabel(getNthWeekdayOfMonth(parsedEventDate))} ${new Date(`${parsedEventDate}T00:00:00`).toLocaleDateString('tr-TR', { weekday: 'long' })} günü`
    : 'Her ayın seçilen hafta içi günü';
  const jumpToToday = () => {
    syncSelectedDate(todayDateKey);
  };

  return (
    <section className="calendar-page">
      {calendarMutationStatus ? (
        <div className={`calendar-status-banner ${calendarMutationStatus.type}`}>
          {calendarMutationStatus.message}
        </div>
      ) : null}
      {googleCalendarStatus ? (
        <div className={`calendar-status-banner ${googleCalendarStatus.type}`}>
          {googleCalendarStatus.message}
        </div>
      ) : null}
      <div className="calendar-summary-grid">
        <div className="calendar-summary-card">
          <span>Seçili gün</span>
          <strong>{formatDateTurkish(selectedDate)}</strong>
          <small>{selectedDayTotal} kayıt görünüyor</small>
        </div>
        <div className="calendar-summary-card accent">
          <span>Bu ay görünür etkinlik</span>
          <strong>{monthlyVisibleEvents}</strong>
          <small>Takvim ızgarasındaki toplam yoğunluk</small>
        </div>
        <div className="calendar-summary-card">
          <span>Sabit tarih arşivi</span>
          <strong>{fixedAnnualEvents.length}</strong>
          <small>Yıllık tekrar eden kayıt</small>
        </div>
      </div>
      <div className="card calendar-main-card">
        <div className="calendar-head">
          <div className="calendar-month-nav">
            <button className="calendar-nav-btn" onClick={() => setDisplayMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))} aria-label="Önceki ay">‹</button>
            <strong>{displayMonth.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</strong>
            <button className="calendar-nav-btn" onClick={() => setDisplayMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))} aria-label="Sonraki ay">›</button>
          </div>
          <button className="calendar-today-shortcut" onClick={jumpToToday} aria-label="Bugünün tarihine git" title="Bugünün tarihine git">
            <span className="calendar-today-shortcut-day">{todayDateNumber}</span>
          </button>
        </div>
        <div className="calendar-grid week">
          {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((label) => (
            <div key={label} className="calendar-weekday">{label}</div>
          ))}
        </div>
        <div className="calendar-grid">
          {monthDays.map((cell) => {
            const isActive = cell.date === selectedDate;
            const isToday = cell.date === todayDateKey;
            const events = eventMap.get(cell.date) || [];
            const className = [
              'calendar-cell',
              isActive ? 'active' : '',
              isToday ? 'today' : '',
              cell.isCurrentMonth ? '' : 'outside',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={cell.date}
                className={className}
                onClick={() => handleCalendarCellClick(cell.date)}
              >
                <span>{cell.day}</span>
                {events.slice(0, 2).map((event, index) => (
                  <small key={`${cell.date}-${event.title}-${index}`} className="calendar-event-line">
                    <span className={`${getCalendarChipClassNameByLabel(event.source).replaceAll('chip ', '')} calendar-event-dot`} />
                    <span className="calendar-event-title">{event.title}</span>
                    <span className="calendar-event-source">{event.source}</span>
                  </small>
                ))}
                {events.length > 2 ? <small>+{events.length - 2} etkinlik</small> : null}
              </button>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        className={`calendar-fab ${calendarAction === 'event' ? 'open' : ''}`}
        onClick={() => {
          if (calendarAction === 'event') {
            closeCalendarPanel();
            return;
          }
          openEventPanelForDate(selectedDate);
        }}
        aria-label={calendarAction === 'event' ? 'Etkinlik ekleme panelini kapat' : 'Etkinlik ekleme panelini aç'}
        title={calendarAction === 'event' ? 'Etkinlik panelini kapat' : 'Etkinlik ekle'}
      >
        +
      </button>
      {calendarAction === 'event' ? (
        <div className="inline-modal-overlay" onClick={closeCalendarPanel}>
          <div className="inline-modal-card calendar-event-panel-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap calendar-event-panel-header">
              <h3>{panelEditingId ? 'Etkinliği Düzenle' : 'Etkinlik Ekle'}</h3>
              <button className="secondary-btn" onClick={closeCalendarPanel}>Kapat</button>
            </div>
            <div className="calendar-event-panel-body">
              <div className="selected-day-label">Seçili Gün: {formatDateTurkish(selectedDate)}</div>
              <div className="row wrap">
                <div className="countdown-picker-group calendar-picker-group">
                  <input
                    className="text-input slim countdown-picker-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={eventDateInput}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setEventDateInput(nextValue);
                      const parsedDate = parseCalendarDateInput(nextValue);
                      if (parsedDate) syncSelectedDate(parsedDate);
                    }}
                    placeholder="gg.aa.yyyy"
                  />
                  <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventDatePicker('start')} aria-label="Tarih seç">
                    <ToolIcon name="calendar" className="tool-icon" />
                  </button>
                </div>
                {eventTimeMode === 'allDay' && eventKind === 'normal' ? (
                  <div className="countdown-picker-group calendar-picker-group">
                    <input
                      className="text-input slim countdown-picker-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      value={eventEndDateInput}
                      onChange={(event) => setEventEndDateInput(event.target.value)}
                      placeholder="Bitiş tarihi (opsiyonel)"
                    />
                    <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventDatePicker('end')} aria-label="Bitiş tarihi seç">
                      <ToolIcon name="calendar" className="tool-icon" />
                    </button>
                  </div>
                ) : null}
                <input
                  className="text-input slim"
                  value={eventTitle}
                  onChange={(event) => setEventTitle(event.target.value)}
                  placeholder={eventKind === 'fixed' && fixedType === 'birthday' ? 'Kimin doğum günü?' : eventKind === 'fixed' && fixedType === 'myBirthday' ? 'Başlık (isteğe bağlı)' : 'Etkinlik başlığı (opsiyonel)'}
                />
                <select className="text-input slim" value={eventKind} onChange={(event) => setEventKind(event.target.value as 'normal' | 'fixed')}>
                  <option value="normal">Normal Etkinlik</option>
                  <option value="fixed">Yıllık Sabit Etkinlik</option>
                </select>
                {eventKind === 'fixed' ? (
                  <select className="text-input slim" value={fixedType} onChange={(event) => setFixedType(event.target.value as 'birthday' | 'myBirthday' | 'other')}>
                    <option value="other">Diğer</option>
                    <option value="birthday">Doğum Günü</option>
                    <option value="myBirthday" disabled={hasMyBirthdayEvent}>Kendi Doğum Günüm</option>
                  </select>
                ) : null}
              </div>
              <div className="calendar-time-help">{parsedEventDate ? 'Tarih formatı: gg.aa.yyyy' : 'Geçerli bir tarih gir: gg.aa.yyyy'}</div>
              <button className="secondary-btn calendar-details-toggle" type="button" onClick={() => setEventDetailsOpen((prev) => !prev)}>
                {eventDetailsOpen ? 'Detayları gizle' : 'Detay ekle'}
              </button>
              {eventDetailsOpen ? (
                <div className="calendar-event-details">
                  <textarea
                    className="editor short-editor"
                    value={eventDescription}
                    onChange={(event) => setEventDescription(event.target.value)}
                    placeholder="Açıklama (opsiyonel)"
                  />
                  {eventKind === 'normal' ? (
                    <div className="calendar-collection-row">
                      {CALENDAR_COLLECTIONS.map((collection) => (
                        <button
                          key={collection.id}
                          className={`calendar-collection-chip ${collection.id} ${eventCollectionId === collection.id ? 'active' : ''}`}
                          type="button"
                          onClick={() => setEventCollectionId(collection.id)}
                        >
                          <span className={`calendar-collection-chip-dot ${collection.id}`} />
                          <span>{collection.label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {eventKind === 'normal' ? (
                    <div className="calendar-recurrence-shell">
                      <select
                        className="text-input slim"
                        value={eventRecurrencePreset}
                        onChange={(event) => {
                          const value = event.target.value as RecurrencePreset;
                          if (value === 'custom') {
                            setCustomRecurrenceOpen(true);
                            return;
                          }
                          setEventRecurrencePreset(value);
                        }}
                      >
                        {RECURRENCE_PRESET_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                      {activeRecurrence ? (
                        <div className="calendar-recurrence-preview">
                          <strong>Etkinlik Yineleme</strong>
                          <small>{activeRecurrence.label}</small>
                        </div>
                      ) : null}
                      {eventRecurrencePreset === 'custom' ? <button className="secondary-btn" type="button" onClick={() => setCustomRecurrenceOpen(true)}>Özel Ayarı Düzenle</button> : null}
                    </div>
                  ) : null}
                  {eventKind === 'normal' ? (
                    <>
                      <div className="calendar-time-controls row wrap">
                        <button className={eventTimeMode === 'allDay' ? 'primary-btn' : 'secondary-btn'} type="button" onClick={() => setEventTimeMode('allDay')}>Tüm Gün</button>
                        <button className={eventTimeMode === 'range' ? 'primary-btn' : 'secondary-btn'} type="button" onClick={() => setEventTimeMode('range')}>Saat Aralığı</button>
                      </div>
                      <div className="selected-day-label">
                        {eventTimeMode === 'allDay' ? 'Zaman: Tüm gün' : `Saat Aralığı: ${eventStartTime}-${eventEndTime}`}
                      </div>
                      <div className="calendar-time-controls row wrap">
                        {eventTimeMode === 'range' ? (
                          <>
                            <div className="countdown-picker-group calendar-picker-group">
                              <input
                                className="text-input slim countdown-picker-input"
                                type="text"
                                inputMode="numeric"
                                maxLength={5}
                                value={eventStartTime}
                                onChange={(event) => setEventStartTime(formatHourMinuteInput(event.target.value))}
                                placeholder="Başlangıç"
                              />
                              <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventTimePicker('start')} aria-label="Başlangıç saati seç">
                                <ToolIcon name="clock" className="tool-icon" />
                              </button>
                            </div>
                            <div className="countdown-picker-group calendar-picker-group">
                              <input
                                className="text-input slim countdown-picker-input"
                                type="text"
                                inputMode="numeric"
                                maxLength={5}
                                value={eventEndTime}
                                onChange={(event) => setEventEndTime(formatHourMinuteInput(event.target.value))}
                                placeholder="Bitiş"
                              />
                              <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventTimePicker('end')} aria-label="Bitiş saati seç">
                                <ToolIcon name="clock" className="tool-icon" />
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                      <div className="calendar-time-help">{eventTimeMode === 'allDay' ? 'Bitiş tarihi girersen etkinlik o tarihe kadar tüm günlerde görünür.' : '24 saatlik aralık kullan. Örn: 09:15 - 11:30'}</div>
                    </>
                  ) : null}
                  {eventKind === 'normal' ? (
                    <div className="calendar-notification-shell">
                      <div className="row between wrap">
                        <strong>Bildirimler</strong>
                        <button className="secondary-btn" type="button" onClick={addNotificationRow}>Bildirim ekle</button>
                      </div>
                      <div className="calendar-time-help">
                        {browserNotificationPermission === 'granted'
                          ? 'Tarayıcı bildirimleri açık. Uygulama açıkken hatırlatmalar çalışır.'
                          : browserNotificationPermission === 'unsupported'
                            ? 'Bu tarayıcı bildirim API desteği sunmuyor.'
                            : browserNotificationPermission === 'denied'
                              ? 'Tarayıcı bildirim izni kapalı. Hatırlatmalar için izni yeniden açman gerekir.'
                              : 'Hatırlatmaların görünmesi için tarayıcı bildirim iznini aç.'}
                      </div>
                      {browserNotificationPermission === 'default' ? (
                        <div className="row wrap">
                          <button className="secondary-btn" type="button" onClick={() => { void requestBrowserNotificationPermission(); }}>
                            Bildirim izni ver
                          </button>
                        </div>
                      ) : null}
                      {eventNotifications.length === 0 ? <div className="calendar-time-help">Henüz bildirim eklenmedi.</div> : null}
                      {eventNotifications.map((notification, index) => (
                        <div key={`notification-${index}`} className="calendar-notification-row">
                          <select
                            className="text-input slim"
                            value={eventTimeMode === 'allDay' ? getAllDayNotificationPresetValue(notification) : getTimedNotificationPresetValue(notification)}
                            onChange={(event) => updateNotificationPreset(index, event.target.value)}
                          >
                            {eventTimeMode === 'allDay' ? (
                              <>
                                <option value="same-day-09">Aynı gün saat 09:00</option>
                                <option value="1-day-17">1 gün önce saat 17:00</option>
                                <option value="1-day-09">1 gün önce saat 09:00</option>
                                <option value="1-week-09">1 hafta önce saat 09:00</option>
                                <option value="custom">Özel...</option>
                              </>
                            ) : (
                              <>
                                <option value="at-start">Etkinlik başladığında</option>
                                <option value="5m">5 dakika önce</option>
                                <option value="10m">10 dakika önce</option>
                                <option value="15m">15 dakika önce</option>
                                <option value="30m">30 dakika önce</option>
                                <option value="1h">1 saat önce</option>
                                <option value="1d">1 gün önce</option>
                                <option value="custom">Özel...</option>
                              </>
                            )}
                          </select>
                          <div className="calendar-notification-summary">{getNotificationSummaryLabel(notification)}</div>
                          <button className="danger-btn" type="button" onClick={() => removeNotificationRow(index)}>X</button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="row wrap calendar-event-panel-footer">
              <button
                className="primary-btn"
                disabled={calendarMutationPending}
                onClick={async () => {
                  const isCreated = await runCalendarMutation(
                    () => (panelEditingId ? savePanelEdits() : eventKind === 'fixed' ? addFixedEvent() : addCustomEvent()),
                    {
                      successMessage: panelEditingId
                        ? (panelEditingKind === 'fixed' ? 'Sabit tarih güncellendi.' : 'Etkinlik güncellendi.')
                        : (eventKind === 'fixed' ? 'Sabit tarih eklendi.' : 'Etkinlik eklendi.'),
                      validationMessage: panelEditingId || eventKind === 'fixed'
                        ? 'Tarih ve gerekli alanları kontrol et.'
                        : 'Tarih ve saat bilgisini kontrol et.',
                      errorMessage: panelEditingId
                        ? 'Kayıt güncellenirken bir sorun oluştu.'
                        : 'Kayıt eklenirken bir sorun oluştu.',
                    }
                  );
                  if (isCreated) closeCalendarPanel();
                }}
              >
                {calendarMutationPending ? 'İşleniyor...' : panelEditingId ? 'Kaydet' : 'Ekle'}
              </button>
              <button className="secondary-btn" onClick={closeCalendarPanel} disabled={calendarMutationPending}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {eventDatePickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setEventDatePickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Tarih Seç</h3>
              <button className="secondary-btn" onClick={() => setEventDatePickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-time-help">Sıralama gün, ay ve yıl şeklindedir.</div>
            <div className="calendar-date-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Gün</span>
                <select className="text-input slim" value={eventPickerDay} onChange={(event) => setEventPickerDay(event.target.value)}>
                  {eventPickerDayOptions.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Ay</span>
                <select className="text-input slim" value={eventPickerMonth} onChange={(event) => setEventPickerMonth(event.target.value)}>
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
              <label className="calendar-date-picker-field">
                <span>Yıl</span>
                <select className="text-input slim" value={eventPickerYear} onChange={(event) => setEventPickerYear(event.target.value)}>
                  {Array.from({ length: 8 }, (_, index) => String(new Date().getFullYear() + index)).map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">
              <div>{`${eventPickerDay}.${eventPickerMonth}.${eventPickerYear}`}</div>
              <small>{getCalendarWeekdayLabel(eventPickerYear, eventPickerMonth, eventPickerDay)}</small>
            </div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyEventDatePicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setEventDatePickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {eventTimePickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setEventTimePickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Saat Seç</h3>
              <button className="secondary-btn" onClick={() => setEventTimePickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-time-help">24 saat biçiminde saat ve dakika seçebilirsin.</div>
            <div className="calendar-time-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Saat</span>
                <select className="text-input slim" value={eventPickerHour} onChange={(event) => setEventPickerHour(event.target.value)}>
                  {Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')).map((hour) => (
                    <option key={hour} value={hour}>{hour}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Dakika</span>
                <select className="text-input slim" value={eventPickerMinute} onChange={(event) => setEventPickerMinute(event.target.value)}>
                  {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((minute) => (
                    <option key={minute} value={minute}>{minute}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">{`${eventPickerHour}:${eventPickerMinute}`}</div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyEventTimePicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setEventTimePickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {seriesActionState && seriesActionEvent ? (
        <div className="inline-modal-overlay" onClick={closeSeriesActionDialog}>
          <div className="inline-modal-card calendar-recurrence-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>{seriesActionState.mode === 'edit' ? 'Yinelenen Etkinliği Düzenle' : 'Yinelenen Etkinliği Sil'}</h3>
              <button className="secondary-btn" onClick={closeSeriesActionDialog}>Kapat</button>
            </div>
            <div className="calendar-recurrence-preview">
              <strong>{seriesActionEvent.title}</strong>
              <small>{formatDateTurkish(seriesActionState.occurrenceDate)} için işlem seç</small>
            </div>
            <div className="calendar-series-actions">
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('single'); }}>
                <strong>Sadece bu etkinlik</strong>
                <small>Bu tarihi seriden ayır ve yalnız bu kopyayı {seriesActionState.mode === 'edit' ? 'düzenle' : 'sil'}.</small>
              </button>
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('following'); }}>
                <strong>Bu ve sonraki etkinlikler</strong>
                <small>Seriyi bu tarihten itibaren böl ve devamını {seriesActionState.mode === 'edit' ? 'ayrı bir seri olarak düzenle' : 'kaldır'}.</small>
              </button>
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('all'); }}>
                <strong>Tüm etkinlikler</strong>
                <small>Serinin tamamına uygula.</small>
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {customRecurrenceOpen ? (
        <div className="inline-modal-overlay" onClick={() => setCustomRecurrenceOpen(false)}>
          <div className="inline-modal-card calendar-recurrence-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Özel Yineleme</h3>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-recurrence-grid">
              <label className="calendar-date-picker-field">
                <span>Sıklık</span>
                <input className="text-input slim" inputMode="numeric" value={customRecurrenceInterval} onChange={(event) => setCustomRecurrenceInterval(event.target.value.replace(/[^\d]/g, '').slice(0, 3) || '1')} />
              </label>
              <label className="calendar-date-picker-field">
                <span>Birim</span>
                <select className="text-input slim" value={customRecurrenceUnit} onChange={(event) => setCustomRecurrenceUnit(event.target.value as RecurrenceUnit)}>
                  <option value="day">gün</option>
                  <option value="week">hafta</option>
                  <option value="month">ay</option>
                  <option value="year">yıl</option>
                </select>
              </label>
            </div>
            {customRecurrenceUnit === 'week' ? (
              <div className="calendar-date-picker-field">
                <span>Şu Günlerde Yinele</span>
                <div className="calendar-recurrence-days">
                  {CUSTOM_RECURRENCE_WEEKDAY_OPTIONS.map((option) => (
                    <button
                      key={option.code}
                      type="button"
                      className={`calendar-recurrence-day-btn ${customRecurrenceWeekdays.includes(option.code) ? 'selected' : ''}`}
                      onClick={() => toggleCustomRecurrenceWeekday(option.code)}
                      title={option.fullLabel}
                      aria-label={option.fullLabel}
                    >
                      {option.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {customRecurrenceUnit === 'month' ? (
              <label className="calendar-date-picker-field">
                <span>Aylık Yineleme Şekli</span>
                <select className="text-input slim" value={customRecurrenceMonthMode} onChange={(event) => setCustomRecurrenceMonthMode(event.target.value as MonthlyRecurrenceMode)}>
                  <option value="monthDay">{customMonthlyDayLabel}</option>
                  <option value="nthWeekday">{customMonthlyNthWeekdayLabel}</option>
                </select>
              </label>
            ) : null}
            <div className="calendar-recurrence-grid">
              <label className="calendar-date-picker-field">
                <span>Bitiş</span>
                <select className="text-input slim" value={customRecurrenceEndMode} onChange={(event) => setCustomRecurrenceEndMode(event.target.value as RecurrenceEndMode)}>
                  <option value="never">Hiçbir zaman</option>
                  <option value="until">Şu tarihte</option>
                  <option value="count">Şu kadar tekrardan sonra</option>
                </select>
              </label>
              {customRecurrenceEndMode === 'until' ? (
                <label className="calendar-date-picker-field">
                  <span>Bitiş Tarihi</span>
                  <div className="countdown-picker-group calendar-picker-group">
                    <input className="text-input slim countdown-picker-input" type="text" inputMode="numeric" maxLength={10} value={customRecurrenceUntilInput} onChange={(event) => setCustomRecurrenceUntilInput(event.target.value)} placeholder="gg.aa.yyyy" />
                    <button className="icon-btn countdown-picker-btn" type="button" onClick={openCustomRecurrenceUntilPicker} aria-label="Bitiş tarihi seç">
                      <ToolIcon name="calendar" className="tool-icon" />
                    </button>
                  </div>
                </label>
              ) : null}
              {customRecurrenceEndMode === 'count' ? (
                <label className="calendar-date-picker-field">
                  <span>Tekrar Sayısı</span>
                  <input className="text-input slim" inputMode="numeric" value={customRecurrenceCount} onChange={(event) => setCustomRecurrenceCount(event.target.value.replace(/[^\d]/g, '').slice(0, 4) || '1')} />
                </label>
              ) : null}
            </div>
            {customRecurrencePreview ? (
              <div className="calendar-recurrence-preview">
                <strong>Yineleme Özeti</strong>
                <small>{customRecurrencePreview.label}</small>
              </div>
            ) : null}
            <div className="row wrap">
              <button className="primary-btn" onClick={() => { setEventRecurrencePreset('custom'); setCustomRecurrenceOpen(false); }}>Uygula</button>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {notificationCustomOpen ? (
        <div className="inline-modal-overlay" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>
          <div className="inline-modal-card calendar-recurrence-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Özel Bildirim</h3>
              <button className="secondary-btn" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>Kapat</button>
            </div>
            {eventTimeMode === 'allDay' ? (
              <>
                <div className="calendar-recurrence-grid">
                  <label className="calendar-date-picker-field">
                    <span>Kaç Birim Önce</span>
                    <input className="text-input slim" inputMode="numeric" value={notificationCustomAllDayAmount} onChange={(event) => setNotificationCustomAllDayAmount(event.target.value.replace(/[^\d]/g, '').slice(0, 3) || '0')} />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Birim</span>
                    <select className="text-input slim" value={notificationCustomAllDayUnit} onChange={(event) => setNotificationCustomAllDayUnit(event.target.value as NotificationCustomAllDayUnit)}>
                      <option value="day">gün</option>
                      <option value="week">hafta</option>
                    </select>
                  </label>
                </div>
                <label className="calendar-date-picker-field">
                  <span>Saat</span>
                  <input className="text-input slim" type="text" inputMode="numeric" maxLength={5} value={notificationCustomAllDayTime} onChange={(event) => setNotificationCustomAllDayTime(formatHourMinuteInput(event.target.value))} placeholder="17:00" />
                </label>
                <div className="calendar-recurrence-preview">
                  <strong>Bildirim Özeti</strong>
                  <small>{getNotificationSummaryLabel(buildAllDayNotificationFromUnit(Number(notificationCustomAllDayAmount) || 0, notificationCustomAllDayUnit, notificationCustomAllDayTime))}</small>
                </div>
              </>
            ) : (
              <>
                <div className="calendar-recurrence-grid">
                  <label className="calendar-date-picker-field">
                    <span>Kaç Birim Önce</span>
                    <input className="text-input slim" inputMode="numeric" value={notificationCustomTimedAmount} onChange={(event) => setNotificationCustomTimedAmount(event.target.value.replace(/[^\d]/g, '').slice(0, 4) || '0')} />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Birim</span>
                    <select className="text-input slim" value={notificationCustomTimedUnit} onChange={(event) => setNotificationCustomTimedUnit(event.target.value as NotificationCustomTimedUnit)}>
                      <option value="minute">dakika</option>
                      <option value="hour">saat</option>
                      <option value="day">gün</option>
                      <option value="week">hafta</option>
                    </select>
                  </label>
                </div>
                <div className="calendar-recurrence-preview">
                  <strong>Bildirim Özeti</strong>
                  <small>{getNotificationSummaryLabel(buildTimedNotificationFromUnit(Number(notificationCustomTimedAmount) || 0, notificationCustomTimedUnit))}</small>
                </div>
              </>
            )}
            <div className="row wrap">
              <button className="primary-btn" onClick={applyNotificationCustomModal}>Uygula</button>
              <button className="secondary-btn" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {customRecurrenceUntilPickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Bitiş Tarihi Seç</h3>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-date-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Gün</span>
                <select className="text-input slim" value={customRecurrenceUntilDay} onChange={(event) => setCustomRecurrenceUntilDay(event.target.value)}>
                  {customRecurrenceUntilDayOptions.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Ay</span>
                <select className="text-input slim" value={customRecurrenceUntilMonth} onChange={(event) => setCustomRecurrenceUntilMonth(event.target.value)}>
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
              <label className="calendar-date-picker-field">
                <span>Yıl</span>
                <select className="text-input slim" value={customRecurrenceUntilYear} onChange={(event) => setCustomRecurrenceUntilYear(event.target.value)}>
                  {Array.from({ length: 8 }, (_, index) => String(new Date().getFullYear() + index)).map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">
              <div>{`${customRecurrenceUntilDay}.${customRecurrenceUntilMonth}.${customRecurrenceUntilYear}`}</div>
              <small>{getCalendarWeekdayLabel(customRecurrenceUntilYear, customRecurrenceUntilMonth, customRecurrenceUntilDay)}</small>
            </div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyCustomRecurrenceUntilPicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      <div className="two-col">
        <div className="card calendar-detail-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calendar" className="tool-icon" /></span><span>Seçili Gün Etkinlikleri</span></h3>
          <div className="list-wrap">
            {selectedDayEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{event.title}</strong>
                  {event.description ? <div className="muted">{event.description}</div> : null}
                  <div className="muted">{getCustomEventTimeLabel(event.time, event.endTime, event.allDay)}</div>
                  {event.recurrence ? <div className="muted">{event.recurrence.label}</div> : null}
                </div>
                <div className="row wrap">
                  <span className={getCalendarCollectionChipClassName(event.collectionId)}>{getCalendarCollectionLabel(event.collectionId)}</span>
                  {event.recurrence ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                  <button
                    className="secondary-btn"
                    disabled={calendarMutationPending}
                    onClick={() => {
                      if (event.recurrence?.json) {
                        openRecurringSeriesAction('edit', event.sourceEventId, event.occurrenceDate);
                        return;
                      }
                      const target = customEvents.find((item) => item.id === event.sourceEventId);
                      if (target) startEditingCustomEvent(target);
                    }}
                  >
                    Düzenle
                  </button>
                  <button
                    className="danger-btn"
                    disabled={calendarMutationPending}
                    onClick={() => {
                      if (event.recurrence?.json) {
                        openRecurringSeriesAction('delete', event.sourceEventId, event.occurrenceDate);
                        return;
                      }
                      void handleRemoveCustomEvent(event.sourceEventId);
                    }}
                  >
                    Sil
                  </button>
                </div>
              </div>
            ))}
            {selectedDayGoogleEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{event.title}</strong>
                </div>
                <span className={getSourceChipClassName('Google')}>Google</span>
              </div>
            ))}
            {selectedDayBuiltInEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{event.title}</strong>
                  <div className="muted">Yönetilen özel gün / hafta kaydı</div>
                </div>
                <span className={getSourceChipClassName(event.source)}>{event.source}</span>
              </div>
            ))}
            {selectedDayFixedEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{getFixedEventDisplayTitle(event.title, event.type)}</strong>
                  {event.description ? <div className="muted">{event.description}</div> : null}
                  <div className="muted">Yıllık sabit tarih</div>
                </div>
                <span className={getFixedEventChipClassName(event.type)}>{getFixedEventTypeLabel(event.type)}</span>
                <button className="danger-btn" disabled={calendarMutationPending} onClick={() => { void handleRemoveFixedAnnualEvent(event.id); }}>Sil</button>
              </div>
            ))}
            {selectedDayEvents.length === 0 && selectedDayGoogleEvents.length === 0 && selectedDayBuiltInEvents.length === 0 && selectedDayFixedEvents.length === 0 ? <p className="muted">Seçili gün için etkinlik yok.</p> : null}
          </div>
        </div>
        <div className="card calendar-archive-card">
          <h3 className="section-toggle-title" onClick={() => setShowDatesList((prev) => !prev)}>
            Tarihlerim {showDatesList ? '▾' : '▸'}
          </h3>
          {showDatesList ? (
            <div className="list-wrap">
              <div className="calendar-special-manager">
                <div className="row between wrap">
                  <div>
                    <strong>Özel Gün ve Haftalar</strong>
                    <div className="muted">Gömülü kayıtları düzenle veya kendi özel gününü ekle.</div>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      if (specialManagerOpen) {
                        setSpecialManagerOpen(false);
                        return;
                      }
                      startNewBuiltInSpecialEvent();
                    }}
                  >
                    {specialManagerOpen ? 'Paneli kapat' : 'Yönet'}
                  </button>
                </div>
                {specialManagerOpen ? (
                  <div className="calendar-special-manager-body">
                    <div className="calendar-recurrence-grid">
                      <label className="calendar-date-picker-field">
                        <span>Tür</span>
                        <select className="text-input slim" value={builtInEditSource} onChange={(event) => setBuiltInEditSource(event.target.value as 'Özel Gün' | 'Hafta')}>
                          <option value="Özel Gün">Özel Gün</option>
                          <option value="Hafta">Hafta</option>
                        </select>
                      </label>
                      <label className="calendar-date-picker-field">
                        <span>Başlık</span>
                        <input className="text-input slim" value={builtInEditTitle} onChange={(event) => setBuiltInEditTitle(event.target.value)} placeholder="Örn: Aile günü" />
                      </label>
                      <label className="calendar-date-picker-field">
                        <span>Başlangıç</span>
                        <input className="text-input slim" inputMode="numeric" maxLength={5} value={builtInEditDateInput} onChange={(event) => setBuiltInEditDateInput(event.target.value)} placeholder="gg.aa" />
                      </label>
                      <label className="calendar-date-picker-field">
                        <span>Bitiş</span>
                        <input className="text-input slim" inputMode="numeric" maxLength={5} value={builtInEditEndDateInput} onChange={(event) => setBuiltInEditEndDateInput(event.target.value)} placeholder="Opsiyonel" />
                      </label>
                    </div>
                    <div className="row wrap">
                      <button className="primary-btn" type="button" onClick={() => { void saveBuiltInSpecialOverride(); }}>{builtInEditingItem ? 'Güncelle' : 'Yeni ekle'}</button>
                      <button className="secondary-btn" type="button" onClick={startNewBuiltInSpecialEvent}>Yeni kayıt</button>
                      {builtInEditingItem ? <button className="danger-btn" type="button" onClick={() => { void removeCustomBuiltInSpecialEvent(builtInEditingItem.sourceId); }}>Sil</button> : null}
                    </div>
                    <div className="calendar-special-list">
                      {(expandedSpecialManager ? specialManagerEvents : specialManagerEvents.slice(0, 8)).map((event) => (
                        <button
                          key={`manager-${event.sourceId}`}
                          type="button"
                          className={`calendar-special-row ${builtInEditingItem?.sourceId === event.sourceId ? 'active' : ''}`}
                          onClick={() => startEditingBuiltInSpecialEvent(event)}
                        >
                          <span>
                            <strong>{event.title}</strong>
                            <small>{event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : formatDateTurkish(event.date)}</small>
                          </span>
                          <span className={getSourceChipClassName(event.source)}>{event.source}</span>
                        </button>
                      ))}
                      {specialManagerEvents.length > 8 ? (
                        <button type="button" className="secondary-btn calendar-agenda-more-btn" onClick={() => setExpandedSpecialManager((prev) => !prev)}>
                          {expandedSpecialManager ? 'Listeyi kısalt' : `${specialManagerEvents.length - 8} kayıt daha göster`}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
              {agendaGroups.map((group) => (
                <div key={group.key} className="calendar-agenda-group">
                  <div className="calendar-agenda-group-title">
                    <span>{group.title}</span>
                    <span>{group.items.length}</span>
                  </div>
                  <div className="list-wrap">
                    {(expandedAgendaGroups.includes(group.key) ? group.items : group.items.slice(0, AGENDA_GROUP_COLLAPSED_LIMIT)).map((item) => (
                      <div key={item.id} className="list-item">
                        <div>
                          <strong>{item.title}</strong>
                          <div className="muted">{item.dateLabel}</div>
                          {item.description ? <div className="muted">{item.description}</div> : null}
                          {item.secondaryLabel ? <div className="muted">{item.secondaryLabel}</div> : null}
                          {item.kind === 'custom' && item.recurrenceLabel ? <div className="muted">{item.recurrenceLabel}</div> : null}
                          {item.kind === 'builtIn' ? <div className="muted">Özel gün yönetiminden geliyor</div> : null}
                        </div>
                        <div className="row wrap">
                          <span className={item.chipClassName}>{item.chipLabel}</span>
                          {item.kind === 'custom' && item.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                          {item.kind !== 'builtIn' ? (
                            <button
                              className="secondary-btn"
                              disabled={calendarMutationPending}
                              onClick={() => {
                                if (item.kind === 'custom') {
                                  if (item.recurring) {
                                    openRecurringSeriesAction('edit', item.eventId, item.occurrenceDate);
                                    return;
                                  }
                                  const target = customEvents.find((event) => event.id === item.eventId);
                                  if (target) startEditingCustomEvent(target);
                                  return;
                                }
                                if (item.kind === 'fixed') {
                                  const target = fixedAnnualEvents.find((event) => event.id === item.eventId);
                                  if (target) startEditingFixedEvent(target);
                                }
                              }}
                            >
                              Düzenle
                            </button>
                          ) : null}
                          {item.kind !== 'builtIn' ? (
                            <button
                              className="danger-btn"
                              disabled={calendarMutationPending}
                              onClick={() => {
                                if (item.kind === 'custom') {
                                  if (item.recurring) {
                                    openRecurringSeriesAction('delete', item.eventId, item.occurrenceDate);
                                    return;
                                  }
                                  void handleRemoveCustomEvent(item.eventId);
                                  return;
                                }
                                if (item.kind === 'fixed') {
                                  void handleRemoveFixedAnnualEvent(item.eventId);
                                }
                              }}
                            >
                              Sil
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    {group.items.length > AGENDA_GROUP_COLLAPSED_LIMIT ? (
                      <button
                        type="button"
                        className="secondary-btn calendar-agenda-more-btn"
                        onClick={() => setExpandedAgendaGroups((prev) => (
                          prev.includes(group.key)
                            ? prev.filter((key) => key !== group.key)
                            : [...prev, group.key]
                        ))}
                      >
                        {expandedAgendaGroups.includes(group.key) ? 'Daha az göster' : `${group.items.length - AGENDA_GROUP_COLLAPSED_LIMIT} kayıt daha göster`}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {agendaGroups.length === 0 ? <p className="muted">Henüz tarih yok.</p> : null}
            </div>
          ) : null}
        </div>
      </div>

    </section>
  );
}
