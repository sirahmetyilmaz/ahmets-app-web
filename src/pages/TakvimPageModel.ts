import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { RRule, RRuleSet, type Options as RRuleOptions, type Weekday as RRuleWeekday } from 'rrule';
import { useAuth } from '../authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDayForSourceId, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { isStoredArrayUnreadable } from '../app/storageGuard';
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
import type { TakvimLayerKey } from './takvim/uiPrefs';
import { buildCanonicalRecurrence, canonicalizeRecurrenceJson, normalizeCalendarEvent } from './takvim/normalize';

export const formatCalendarDateInput = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-');
  if (!year || !month || !day) return '';
  return `${day}.${month}.${year}`;
};

export const parseCalendarDateInput = (value: string) => {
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

export const formatCalendarMonthDayInput = (isoDate: string) => {
  const [, month, day] = isoDate.split('-');
  if (!month || !day) return '';
  return `${day}.${month}`;
};

export const parseCalendarMonthDayInput = (value: string) => {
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

export const getCalendarWeekdayLabel = (year: string, month: string, day: string) => {
  const parsed = new Date(`${year}-${month}-${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('tr-TR', { weekday: 'long' });
};

export type RecurrencePreset = 'none' | 'daily' | 'weeklyCurrentDay' | 'monthlyFirstWeekday' | 'yearlyDate' | 'weekdays' | 'custom';
export type RecurrenceUnit = 'day' | 'week' | 'month' | 'year';
export type RecurrenceEndMode = 'never' | 'until' | 'count';
export type MonthlyRecurrenceMode = 'monthDay' | 'nthWeekday';

export const RECURRENCE_PRESET_OPTIONS: Array<{ value: RecurrencePreset; label: string }> = [
  { value: 'none', label: 'Tekrarlanmaz' },
  { value: 'daily', label: 'Her gün' },
  { value: 'weeklyCurrentDay', label: 'Her hafta [Girdiğim Gün]' },
  { value: 'monthlyFirstWeekday', label: 'Her ayın ilk [Girdiğim Gün]' },
  { value: 'yearlyDate', label: 'Her yıl [Girdiğim Tarih]' },
  { value: 'weekdays', label: 'Hafta içi her gün' },
  { value: 'custom', label: 'Özel...' },
];

export const RRULE_WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
export const CUSTOM_RECURRENCE_WEEKDAY_OPTIONS = [
  { code: 'MO', shortLabel: 'Pt', fullLabel: 'Pazartesi' },
  { code: 'TU', shortLabel: 'Sa', fullLabel: 'Salı' },
  { code: 'WE', shortLabel: 'Ça', fullLabel: 'Çarşamba' },
  { code: 'TH', shortLabel: 'Pe', fullLabel: 'Perşembe' },
  { code: 'FR', shortLabel: 'Cu', fullLabel: 'Cuma' },
  { code: 'SA', shortLabel: 'Ct', fullLabel: 'Cumartesi' },
  { code: 'SU', shortLabel: 'Pz', fullLabel: 'Pazar' },
] as const;

export const getRecurrenceWeekdayLabel = (weekdayCode: string) =>
  CUSTOM_RECURRENCE_WEEKDAY_OPTIONS.find((option) => option.code === weekdayCode)?.fullLabel || 'Pazartesi';

export const sortRecurrenceWeekdays = (weekdayCodes: string[]) =>
  CUSTOM_RECURRENCE_WEEKDAY_OPTIONS
    .map((option) => option.code)
    .filter((code) => weekdayCodes.includes(code));

export const getMonthlyWeekOrderLabel = (weekOrder: number) => {
  if (weekOrder === 1) return 'ilk';
  if (weekOrder === 2) return 'ikinci';
  if (weekOrder === 3) return 'üçüncü';
  if (weekOrder === 4) return 'dördüncü';
  return 'beşinci';
};

export const getRRuleWeekdayCode = (isoDate: string) => {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'MO';
  return RRULE_WEEKDAY_CODES[parsed.getDay()] || 'MO';
};

export const getNthWeekdayOfMonth = (isoDate: string) => {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 1;
  return Math.ceil(parsed.getDate() / 7);
};

export const buildRRuleString = (json: {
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

export const ALL_DAY_EVENT_LABEL = 'Tüm gün';
export const ALL_DAY_EVENT_LABELS = ['tüm gün', 'tum gün', 'all day'];
export const UNTITLED_EVENT_LABEL = 'Başlıksız';

export const parseEventTimeRange = (value: string) => {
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

export const isAllDayEventValue = (time?: string, allDay?: boolean) => {
  if (allDay) return true;
  if (!time) return false;
  const normalized = time.trim().toLocaleLowerCase('tr-TR');
  return ALL_DAY_EVENT_LABELS.includes(normalized);
};

export const getCustomEventTimeLabel = (time?: string, endTime?: string, allDay?: boolean) => {
  if (isAllDayEventValue(time, allDay)) return ALL_DAY_EVENT_LABEL;
  if (!time) return 'Saat belirtilmedi';
  const parsed = parseEventTimeRange(time);
  if (parsed) return time;
  if (isValidHourMinute(time)) return endTime && isValidHourMinute(endTime) ? `${time}-${endTime}` : time;
  return 'Saat belirtilmedi';
};

export const getCustomEventTimeSortKey = (time?: string, endTime?: string, allDay?: boolean) => {
  if (isAllDayEventValue(time, allDay)) return '00:00';
  if (!time) return '99:99';
  const parsed = parseEventTimeRange(time);
  if (parsed) return parsed.start;
  if (isValidHourMinute(time)) return time;
  return endTime && isValidHourMinute(endTime) ? endTime : '99:99';
};

export const CALENDAR_COLLECTIONS: Array<{ id: CalendarCollectionId; label: string; chipClassName: string }> = [
  { id: 'personal', label: 'Kişisel', chipClassName: 'chip chip-personal' },
  { id: 'family', label: 'Aile', chipClassName: 'chip chip-family' },
  { id: 'work', label: 'İş', chipClassName: 'chip chip-work' },
  { id: 'health', label: 'Sağlık', chipClassName: 'chip chip-health' },
];

export const isCalendarCollectionId = (value: unknown): value is CalendarCollectionId =>
  CALENDAR_COLLECTIONS.some((collection) => collection.id === value);

export const getCalendarCollectionMeta = (collectionId?: CalendarCollectionId) =>
  CALENDAR_COLLECTIONS.find((collection) => collection.id === collectionId) || CALENDAR_COLLECTIONS[0];

export const getCalendarCollectionLabel = (collectionId?: CalendarCollectionId) => getCalendarCollectionMeta(collectionId).label;
export const getCalendarCollectionChipClassName = (collectionId?: CalendarCollectionId) => getCalendarCollectionMeta(collectionId).chipClassName;
export const getCalendarChipClassNameByLabel = (label: string) =>
  CALENDAR_COLLECTIONS.find((collection) => collection.label === label)?.chipClassName || getSourceChipClassName(label);

/** A stored custom event plus the optional fields the shared type does not list yet. */
export type CalendarEventRecord = CustomEvent & {
  /** true: on a recurring event endDate is the per-occurrence span (see takvim/normalize.ts). */
  endDateIsSpan?: boolean;
};

/**
 * Canonical stored shape of a custom event. The rules live in ./takvim/normalize.ts, which is kept
 * byte-identical with the mobile app (utils/calendar/normalize.ts) so both apps write the same JSON
 * (no "Tüm gün" time for all-day events, no legacy reminders mirror, Monday-first weekdays, ...).
 * Readers keep accepting old values such as time "Tüm gün".
 */
export const normalizeCustomEventForWeb = (event: CustomEvent): CustomEvent => normalizeCalendarEvent(event);

export type NotificationCustomTimedUnit = 'minute' | 'hour' | 'day' | 'week';
export type NotificationCustomAllDayUnit = 'day' | 'week';

export const DEFAULT_TIMED_NOTIFICATION: Extract<EventNotification, { offsetMinutes: number }> = { type: 'notification', offsetMinutes: -10 };
export const DEFAULT_ALL_DAY_NOTIFICATION: Extract<EventNotification, { daysBefore: number; atTime: string }> = { type: 'notification', daysBefore: 1, atTime: '17:00' };

export const isTimedNotification = (notification: EventNotification): notification is Extract<EventNotification, { offsetMinutes: number }> =>
  typeof (notification as { offsetMinutes?: number }).offsetMinutes === 'number';

export const isAllDayNotification = (notification: EventNotification): notification is Extract<EventNotification, { daysBefore: number; atTime: string }> =>
  typeof (notification as { daysBefore?: number }).daysBefore === 'number' && typeof (notification as { atTime?: string }).atTime === 'string';

export const buildTimedNotificationFromUnit = (amount: number, unit: NotificationCustomTimedUnit): EventNotification => {
  const multiplier = unit === 'minute' ? 1 : unit === 'hour' ? 60 : unit === 'day' ? 1440 : 10080;
  return { type: 'notification', offsetMinutes: -Math.max(0, amount) * multiplier };
};

export const buildAllDayNotificationFromUnit = (amount: number, unit: NotificationCustomAllDayUnit, atTime: string): EventNotification => {
  // "9" or "25:00" must never be stored (the mobile app could not schedule it): fall back to 09:00.
  const formattedTime = formatHourMinuteInput(atTime);
  return {
    type: 'notification',
    daysBefore: Math.max(0, amount) * (unit === 'week' ? 7 : 1),
    atTime: isValidHourMinute(formattedTime) ? formattedTime : '09:00',
  };
};

export const getTimedNotificationPresetValue = (notification: EventNotification) => {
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

export const getAllDayNotificationPresetValue = (notification: EventNotification) => {
  if (!isAllDayNotification(notification)) return 'same-day-09';
  if (notification.daysBefore === 0 && notification.atTime === '09:00') return 'same-day-09';
  if (notification.daysBefore === 1 && notification.atTime === '17:00') return '1-day-17';
  if (notification.daysBefore === 1 && notification.atTime === '09:00') return '1-day-09';
  if (notification.daysBefore === 7 && notification.atTime === '09:00') return '1-week-09';
  return 'custom';
};

export const buildTimedNotificationPreset = (value: string): EventNotification => {
  if (value === 'at-start') return { type: 'notification', offsetMinutes: 0 };
  if (value === '5m') return { type: 'notification', offsetMinutes: -5 };
  if (value === '10m') return { type: 'notification', offsetMinutes: -10 };
  if (value === '15m') return { type: 'notification', offsetMinutes: -15 };
  if (value === '30m') return { type: 'notification', offsetMinutes: -30 };
  if (value === '1h') return { type: 'notification', offsetMinutes: -60 };
  if (value === '1d') return { type: 'notification', offsetMinutes: -1440 };
  return DEFAULT_TIMED_NOTIFICATION;
};

export const buildAllDayNotificationPreset = (value: string): EventNotification => {
  if (value === 'same-day-09') return { type: 'notification', daysBefore: 0, atTime: '09:00' };
  if (value === '1-day-17') return { type: 'notification', daysBefore: 1, atTime: '17:00' };
  if (value === '1-day-09') return { type: 'notification', daysBefore: 1, atTime: '09:00' };
  if (value === '1-week-09') return { type: 'notification', daysBefore: 7, atTime: '09:00' };
  return DEFAULT_ALL_DAY_NOTIFICATION;
};

export const convertNotificationToAllDay = (notification: EventNotification): EventNotification => {
  if (isAllDayNotification(notification)) return notification;
  if (notification.offsetMinutes <= -10080) return { type: 'notification', daysBefore: 7, atTime: '09:00' };
  if (notification.offsetMinutes <= -1440) return { type: 'notification', daysBefore: 1, atTime: '09:00' };
  if (notification.offsetMinutes <= -60) return { type: 'notification', daysBefore: 1, atTime: '17:00' };
  return { type: 'notification', daysBefore: 0, atTime: '09:00' };
};

export const convertNotificationToTimed = (notification: EventNotification): EventNotification => {
  if (isTimedNotification(notification)) return notification;
  return DEFAULT_TIMED_NOTIFICATION;
};

export const getNotificationSummaryLabel = (notification: EventNotification) => {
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

export type BrowserNotificationPermissionState = NotificationPermission | 'unsupported';

export const CALENDAR_NOTIFICATION_LOG_KEY = '@TakvimScreen:notificationLog';
export const SPECIAL_EVENTS_KEY: SyncStorageKey = '@TakvimScreen:specialEvents';
export const BUILT_IN_SPECIAL_OVERRIDES_KEY: SyncStorageKey = '@TakvimScreen:builtInSpecialOverrides';
export const SPECIAL_EVENTS_DEFAULT_MERGE_KEY = '@TakvimScreen:specialEventsDefaultMergeVersion';
export const SPECIAL_EVENTS_DEFAULT_MERGE_VERSION = '2026-08-10-dynamic-special-days';
export const NEW_DEFAULT_SPECIAL_SOURCE_IDS = new Set(['turkculuk-gunu']);
export const AGENDA_GROUP_COLLAPSED_LIMIT = 5;
export const NOTIFICATION_POLL_INTERVAL_MS = 30000;
export const NOTIFICATION_DUE_WINDOW_MS = 90000;
export const NOTIFICATION_LOG_RETENTION_MS = 1000 * 60 * 60 * 24 * 30;
export const NOTIFICATION_LOOKAHEAD_CAP_DAYS = 120;

export const getBrowserNotificationPermissionState = (): BrowserNotificationPermissionState => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
};

export const readCalendarNotificationLog = () => {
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

export const writeCalendarNotificationLog = (value: Record<string, number>) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(CALENDAR_NOTIFICATION_LOG_KEY, JSON.stringify(value));
};

export const pruneCalendarNotificationLog = (value: Record<string, number>, now: number) =>
  Object.entries(value).reduce<Record<string, number>>((acc, [key, timestamp]) => {
    if (now - timestamp <= NOTIFICATION_LOG_RETENTION_MS) {
      acc[key] = timestamp;
    }
    return acc;
  }, {});

export const getEventNotificationLeadDays = (notification: EventNotification) =>
  isTimedNotification(notification)
    ? Math.ceil(Math.abs(notification.offsetMinutes) / 1440)
    : notification.daysBefore;

export const getEventNotificationStartTime = (event: CustomEvent) => {
  if (isAllDayEventValue(event.time, event.allDay)) return null;
  if (event.time && isValidHourMinute(event.time)) return event.time;
  const parsedRange = parseEventTimeRange(event.time || '');
  if (parsedRange) return parsedRange.start;
  return null;
};

export const getEventNotificationTriggerDate = (event: CustomEvent, occurrenceDate: string, notification: EventNotification) => {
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

export const buildEventNotificationInstanceId = (
  eventId: string,
  occurrenceDate: string,
  notificationIndex: number,
  triggerDate: Date
) => `${eventId}:${occurrenceDate}:${notificationIndex}:${triggerDate.toISOString()}`;

export const buildEventNotificationBody = (event: CustomEvent, occurrenceDate: string) => {
  const dateLabel = formatDateTurkish(occurrenceDate);
  if (isAllDayEventValue(event.time, event.allDay)) {
    return `${dateLabel} • Tüm gün`;
  }
  return `${dateLabel} • ${getCustomEventTimeLabel(event.time, event.endTime, event.allDay)}`;
};

export type VisibleCalendarEvent = CustomEvent & {
  sourceEventId: string;
  occurrenceDate: string;
  isRecurringInstance: boolean;
};

/** One entry of a calendar day (grid cell, week/day view, side panel), with the layer it belongs to. */
export type TakvimDayItem = {
  key: string;
  kind: 'custom' | 'google' | 'fixed' | 'builtIn';
  layer: TakvimLayerKey;
  title: string;
  description?: string;
  /** Short label shown on grid lines (collection / source). */
  sourceLabel: string;
  chipClassName: string;
  /** Color class for the dot (chip-* without the leading "chip "). */
  dotClassName: string;
  timeLabel: string;
  allDay: boolean;
  sortKey: string;
  recurring?: boolean;
  recurrenceLabel?: string;
  event?: VisibleCalendarEvent;
  fixed?: FixedAnnualEvent;
  builtIn?: EditableBuiltInSpecialEvent;
};

/** Flat "Yaklaşanlar" row: next (or ongoing) occurrence of every source. */
export type TakvimAgendaItem = {
  key: string;
  kind: 'custom' | 'google' | 'fixed' | 'builtIn';
  layer: TakvimLayerKey;
  title: string;
  description?: string;
  start: string;
  end: string;
  timeLabel: string;
  chipLabel: string;
  chipClassName: string;
  recurring: boolean;
  recurrenceLabel?: string;
  eventId?: string;
  occurrenceDate?: string;
  fixed?: FixedAnnualEvent;
};

export type RecurringSeriesActionMode = 'edit' | 'delete';
export type RecurringSeriesActionScope = 'single' | 'following' | 'all';

export type AgendaGroupKey = 'normal' | 'fixed' | 'birthday' | 'myBirthday' | 'special' | 'week';

export type AgendaListItem =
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

export type AgendaGroup = {
  key: AgendaGroupKey;
  title: string;
  items: AgendaListItem[];
};

export type CalendarMutationStatus = {
  type: 'success' | 'error';
  message: string;
};

export type BuiltInSpecialOverride = {
  sourceId: string;
  title: string;
  date: string;
  endDate?: string;
  source: 'Özel Gün' | 'Hafta';
  updatedAt: number;
  usesBuiltInRule?: boolean;
};

export type ManagedSpecialEvent = BuiltInSpecialOverride;

export type EditableBuiltInSpecialEvent = {
  id: string;
  sourceId: string;
  date: string;
  endDate?: string;
  title: string;
  source: 'Özel Gün' | 'Hafta';
  isOverridden: boolean;
};

export const RRULE_WEEKDAY_MAP: Record<string, RRuleWeekday> = {
  MO: RRule.MO,
  TU: RRule.TU,
  WE: RRule.WE,
  TH: RRule.TH,
  FR: RRule.FR,
  SA: RRule.SA,
  SU: RRule.SU,
};

export const getCalendarDateObject = (isoDate: string) => new Date(`${isoDate}T12:00:00`);

export const formatCalendarIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const addCalendarDays = (isoDate: string, days: number) => {
  const next = getCalendarDateObject(isoDate);
  next.setDate(next.getDate() + days);
  return formatCalendarIsoDate(next);
};

export const expandBuiltInSpecialEventToDates = (event: EditableBuiltInSpecialEvent) => {
  const rangeEnd = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
  const dates: string[] = [];
  for (let cursor = event.date; cursor <= rangeEnd; cursor = addCalendarDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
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

export const buildDefaultManagedSpecialEvents = () => {
  const seedYear = new Date().getFullYear();
  return collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([seedYear])).map((event) => ({
    sourceId: getAnnualBuiltInSpecialSourceId(event.id, event.date),
    title: event.title,
    date: getAnnualSpecialDateForYear(event.date, 0),
    endDate: event.endDate ? getAnnualSpecialDateForYear(event.endDate, 0) : undefined,
    source: event.source,
    updatedAt: Date.now(),
    usesBuiltInRule: true,
  } satisfies ManagedSpecialEvent));
};

/**
 * One entry per sourceId. Older sync merges matched these entries by content (they have no `id`),
 * so the list could hold the same special day twice or more. A user-customised copy
 * (usesBuiltInRule !== true) beats a default one; otherwise the newest updatedAt wins.
 * Entries without a sourceId are kept untouched. Same logic in HomePageModel and the mobile app.
 */
export const dedupeManagedSpecialEvents = <T extends { sourceId?: unknown; updatedAt?: unknown; usesBuiltInRule?: unknown }>(events: T[]): T[] => {
  const indexBySourceId = new Map<string, number>();
  const result: T[] = [];
  const rank = (event: T) => [event.usesBuiltInRule === true ? 0 : 1, Number(event.updatedAt) || 0];
  events.forEach((event) => {
    const sourceId = event && typeof event.sourceId === 'string' ? event.sourceId : null;
    if (sourceId === null) {
      result.push(event);
      return;
    }
    const at = indexBySourceId.get(sourceId);
    if (at === undefined) {
      indexBySourceId.set(sourceId, result.length);
      result.push(event);
      return;
    }
    const [customNew, timeNew] = rank(event);
    const [customOld, timeOld] = rank(result[at]);
    if (customNew > customOld || (customNew === customOld && timeNew > timeOld)) result[at] = event;
  });
  return result;
};

export const upgradeManagedSpecialEventRules = (events: ManagedSpecialEvent[]) => {
  const seedYear = new Date().getFullYear();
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

export const mergeNewDefaultManagedSpecialEvents = (events: ManagedSpecialEvent[]) => {
  const nextEvents = [...events];
  const existingSourceIds = new Set(nextEvents.map((event) => event.sourceId));
  buildDefaultManagedSpecialEvents()
    .filter((event) => NEW_DEFAULT_SPECIAL_SOURCE_IDS.has(event.sourceId))
    .forEach((event) => {
      if (existingSourceIds.has(event.sourceId)) return;
      existingSourceIds.add(event.sourceId);
      nextEvents.push(event);
    });
  return nextEvents;
};

export const loadManagedSpecialEvents = () => {
  // Stored but unreadable: show the defaults and never write over it (it may be recoverable).
  if (isStoredArrayUnreadable(SPECIAL_EVENTS_KEY)) return buildDefaultManagedSpecialEvents();
  const shouldMergeNewDefaults = localStorage.getItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY) !== SPECIAL_EVENTS_DEFAULT_MERGE_VERSION;
  if (localStorage.getItem(SPECIAL_EVENTS_KEY) !== null) {
    const storedEvents = loadJson<ManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, []);
    const events = upgradeManagedSpecialEventRules(storedEvents);
    if (!shouldMergeNewDefaults) {
      if (JSON.stringify(events) !== JSON.stringify(storedEvents)) saveJson(SPECIAL_EVENTS_KEY, events);
      return events;
    }
    const mergedEvents = mergeNewDefaultManagedSpecialEvents(events);
    saveJson(SPECIAL_EVENTS_KEY, mergedEvents);
    localStorage.setItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY, SPECIAL_EVENTS_DEFAULT_MERGE_VERSION);
    return mergedEvents;
  }
  const managed = upgradeManagedSpecialEventRules(loadJson<ManagedSpecialEvent[]>(SPECIAL_EVENTS_KEY, []));
  if (managed.length) {
    if (!shouldMergeNewDefaults) return managed;
    const mergedEvents = mergeNewDefaultManagedSpecialEvents(managed);
    saveJson(SPECIAL_EVENTS_KEY, mergedEvents);
    localStorage.setItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY, SPECIAL_EVENTS_DEFAULT_MERGE_VERSION);
    return mergedEvents;
  }
  const legacyOverrides = upgradeManagedSpecialEventRules(loadJson<ManagedSpecialEvent[]>(BUILT_IN_SPECIAL_OVERRIDES_KEY, []));
  if (legacyOverrides.length) {
    if (!shouldMergeNewDefaults) return legacyOverrides;
    const mergedEvents = mergeNewDefaultManagedSpecialEvents(legacyOverrides);
    saveJson(SPECIAL_EVENTS_KEY, mergedEvents);
    localStorage.setItem(SPECIAL_EVENTS_DEFAULT_MERGE_KEY, SPECIAL_EVENTS_DEFAULT_MERGE_VERSION);
    return mergedEvents;
  }
  return buildDefaultManagedSpecialEvents();
};

export const getRecurrenceUntilIsoDate = (until?: string) => {
  if (!until || until.length < 8) return null;
  return `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
};

export const getUtcNoonDateFromIso = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 12, 0, 0));
};

export const formatUtcDateAsIso = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

export const uniqSortedIsoDates = (dates: string[]) => Array.from(new Set(dates)).sort((a, b) => a.localeCompare(b));
export type EventRecurrenceJson = NonNullable<NonNullable<CustomEvent['recurrence']>['json']>;

/**
 * Recurrence object (label, rrule, mirrors) in the canonical stored shape shared with the mobile app
 * (takvim/normalize.ts), so a freshly built recurrence is never rewritten by either normalizer.
 */
export const buildRecurrenceSummaryFromJson = (
  isoDate: string,
  json: EventRecurrenceJson,
  exdates?: string[]
): NonNullable<CustomEvent['recurrence']> => {
  const canonicalJson = canonicalizeRecurrenceJson(json);
  if (!canonicalJson) return withRecurrenceMirrors({ exdates, json });
  return buildCanonicalRecurrence(isoDate, canonicalJson, exdates);
};

const RECURRENCE_FREQ_MIRROR = {
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
} as const;

/**
 * Builds a FRESH recurrence object (never spread an old one over it): recurrence.json is the source of
 * truth; rrule is rebuilt from it and the mobile mirror fields (freq/interval/byWeekDays/byDay/bySetPos/
 * byMonth/byMonthDay/until/count/exceptions) are always written together with exdates, so a stale
 * `exceptions` array can never resurrect deleted exdates on mobile. Every recurrence write goes through here.
 */
export const withRecurrenceMirrors = (input: {
  label?: string;
  exdates?: string[];
  json: EventRecurrenceJson;
}): NonNullable<CustomEvent['recurrence']> => {
  const source = input.json;
  const json: EventRecurrenceJson = { freq: source.freq };
  if (typeof source.interval === 'number' && source.interval > 1) json.interval = Math.floor(source.interval);
  if (source.byDay?.length) json.byDay = [...source.byDay];
  if (typeof source.bySetPos === 'number') json.bySetPos = source.bySetPos;
  if (typeof source.byMonth === 'number') json.byMonth = source.byMonth;
  if (typeof source.byMonthDay === 'number') json.byMonthDay = source.byMonthDay;
  if (source.until) json.until = source.until;
  if (typeof source.count === 'number') json.count = source.count;
  const exdates = input.exdates?.length ? uniqSortedIsoDates(input.exdates) : undefined;
  const byWeekDays = json.byDay
    ? json.byDay
      .map((code) => (RRULE_WEEKDAY_CODES as readonly string[]).indexOf(code))
      .filter((day) => day >= 0)
    : undefined;
  return {
    label: input.label,
    rrule: buildRRuleString(json),
    exdates,
    json,
    freq: RECURRENCE_FREQ_MIRROR[json.freq],
    interval: Math.max(1, json.interval || 1),
    byWeekDays: byWeekDays?.length ? byWeekDays : undefined,
    byDay: json.byDay ? [...json.byDay] : undefined,
    bySetPos: json.bySetPos,
    byMonth: json.byMonth,
    byMonthDay: json.byMonthDay,
    until: getRecurrenceUntilIsoDate(json.until) || undefined,
    count: json.count,
    exceptions: exdates ? [...exdates] : undefined,
  };
};

export const buildEventRRuleSet = (event: CustomEvent, settings?: { includeExdates?: boolean }) => {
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
  if (settings?.includeExdates !== false) {
    recurrence.exdates?.forEach((isoDate) => set.exdate(getUtcNoonDateFromIso(isoDate)));
  }
  return set;
};

export const getRecurringOccurrenceDatesBetween = (event: CustomEvent, startIso: string, endIso: string) => {
  const set = buildEventRRuleSet(event);
  if (!set) return [];
  return set
    .between(getUtcNoonDateFromIso(startIso), getUtcNoonDateFromIso(endIso), true)
    .map(formatUtcDateAsIso);
};

export const getNextRecurringOccurrenceDate = (event: CustomEvent, fromIso: string) => {
  const set = buildEventRRuleSet(event);
  if (!set) return null;
  const next = set.after(getUtcNoonDateFromIso(fromIso), true);
  return next ? formatUtcDateAsIso(next) : null;
};

export const getNonRecurringDateRangeBetween = (event: CustomEvent, startIso: string, endIso: string) => {
  const rangeEnd = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
  const dates: string[] = [];
  for (let cursor = event.date; cursor <= rangeEnd; cursor = addCalendarDays(cursor, 1)) {
    if (cursor >= startIso && cursor <= endIso) dates.push(cursor);
  }
  return dates;
};

export const getFiniteRecurringOccurrenceDates = (event: CustomEvent) => {
  if (!event.recurrence?.json || typeof event.recurrence.json.count !== 'number') return null;
  const set = buildEventRRuleSet(event);
  if (!set) return null;
  return set.all().map(formatUtcDateAsIso);
};

/**
 * All dates the RRULE itself produces for a COUNT-limited series, BEFORE exdates are removed.
 * RFC 5545: COUNT counts generated occurrences, exdates are subtracted afterwards, so series splits
 * must count from this raw list (counting after exdate removal loses one occurrence per exdate).
 */
export const getRawCountRuleOccurrenceDates = (event: CustomEvent) => {
  if (!event.recurrence?.json || typeof event.recurrence.json.count !== 'number') return null;
  const set = buildEventRRuleSet(event, { includeExdates: false });
  if (!set) return null;
  return set.all().map(formatUtcDateAsIso);
};

/** Whole calendar days from `fromIso` to `toIso` (DST-safe). */
export const getCalendarDayDiff = (fromIso: string, toIso: string) =>
  Math.round((getUtcNoonDateFromIso(toIso).getTime() - getUtcNoonDateFromIso(fromIso).getTime()) / 86400000);

const MAX_OCCURRENCE_SPAN_DAYS = 366;

/**
 * On a RECURRING event, endDate is a per-occurrence span: every occurrence lasts (endDate - date) days.
 * The series end only comes from until/count. Non-recurring events return 0 here.
 */
export const getRecurringOccurrenceSpanDays = (event: CustomEvent) => {
  if (!event.recurrence?.json || !event.endDate || event.endDate <= event.date) return 0;
  return Math.min(MAX_OCCURRENCE_SPAN_DAYS, Math.max(0, getCalendarDayDiff(event.date, event.endDate)));
};

export type EventDateHit = {
  /** The visible calendar day. */
  date: string;
  /** Start date of the occurrence this day belongs to (the series occurrence for recurring events). */
  occurrenceDate: string;
  occurrenceEndDate: string;
};

/** Every visible day of an event between startIso and endIso (inclusive), applying the per-occurrence span. */
export const getEventDateHitsBetween = (event: CustomEvent, startIso: string, endIso: string): EventDateHit[] => {
  if (!event.recurrence?.json) {
    const occurrenceEndDate = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
    if (occurrenceEndDate < startIso || event.date > endIso) return [];
    return getNonRecurringDateRangeBetween(event, startIso, endIso)
      .map((date) => ({ date, occurrenceDate: event.date, occurrenceEndDate }));
  }
  const span = getRecurringOccurrenceSpanDays(event);
  const hits: EventDateHit[] = [];
  getRecurringOccurrenceDatesBetween(event, span ? addCalendarDays(startIso, -span) : startIso, endIso).forEach((occurrenceDate) => {
    const occurrenceEndDate = span ? addCalendarDays(occurrenceDate, span) : occurrenceDate;
    for (let offset = 0; offset <= span; offset += 1) {
      const date = offset ? addCalendarDays(occurrenceDate, offset) : occurrenceDate;
      if (date >= startIso && date <= endIso) hits.push({ date, occurrenceDate, occurrenceEndDate });
    }
  });
  return hits;
};

/** The occurrence that is ongoing today or the next one after it (null when the event is over). */
export const getNextOrOngoingOccurrence = (event: CustomEvent, todayIso: string) => {
  if (!event.recurrence?.json) {
    const end = event.endDate && event.endDate >= event.date ? event.endDate : event.date;
    return end >= todayIso ? { start: event.date, end } : null;
  }
  const span = getRecurringOccurrenceSpanDays(event);
  const start = getNextRecurringOccurrenceDate(event, span ? addCalendarDays(todayIso, -span) : todayIso);
  if (!start) return null;
  return { start, end: span ? addCalendarDays(start, span) : start };
};

const isValidEventNotification = (notification: unknown): notification is EventNotification => {
  if (!notification || typeof notification !== 'object') return false;
  const candidate = notification as EventNotification;
  return isTimedNotification(candidate) || isAllDayNotification(candidate);
};

/**
 * A present `notifications` array (even []) is authoritative. Only events that have no notifications
 * array at all fall back to the legacy `reminders` field (old mobile builds).
 */
export const getEffectiveEventNotifications = (event: CustomEvent): EventNotification[] => {
  if (Array.isArray(event.notifications)) return event.notifications.filter(isValidEventNotification);
  if (!Array.isArray(event.reminders) || !event.reminders.length) return [];
  const allDay = isAllDayEventValue(event.time, event.allDay);
  return event.reminders.flatMap((reminder): EventNotification[] => {
    const amount = Number(reminder?.amount);
    if (!Number.isFinite(amount) || amount < 0) return [];
    const minutes = amount * (reminder.unit === 'day' ? 1440 : reminder.unit === 'hour' ? 60 : 1);
    if (allDay) return [{ type: 'notification', daysBefore: Math.ceil(minutes / 1440), atTime: '09:00' } satisfies EventNotification];
    return [{ type: 'notification', offsetMinutes: -Math.round(minutes) } satisfies EventNotification];
  });
};

export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Feb 29 in a non-leap year becomes Feb 28; every other value is returned unchanged. */
export const clampIsoToValidDate = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-');
  if (month === '02' && day === '29' && !isLeapYear(Number(year))) return `${year}-02-28`;
  return isoDate;
};

/**
 * Date parser for fixed (annual) dates: the year is irrelevant there, so 29.02 is accepted in any
 * year (validated against a leap year). Everything else is validated like parseCalendarDateInput.
 */
export const parseFixedCalendarDateInput = (value: string) => {
  const strict = parseCalendarDateInput(value);
  if (strict) return strict;
  const match = value.trim().match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  return day === '29' && month === '02' ? `${year}-02-29` : null;
};

/** Fixed annual dates on Feb 29 are shown on Feb 28 in non-leap years. */
export const fixedEventMatchesDate = (event: Pick<FixedAnnualEvent, 'month' | 'day'>, isoDate: string) => {
  const month = String(event.month || '').padStart(2, '0');
  const day = String(event.day || '').padStart(2, '0');
  if (isoDate.slice(5, 7) === month && isoDate.slice(8, 10) === day) return true;
  return month === '02' && day === '29' && isoDate.slice(5, 10) === '02-28' && !isLeapYear(Number(isoDate.slice(0, 4)));
};

/** ISO-8601 week number (weeks start on Monday, week 1 contains the first Thursday). */
export const getIsoWeekNumber = (isoDate: string) => {
  const date = getUtcNoonDateFromIso(isoDate);
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4, 12));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86400000));
};

/** Monday of the week containing isoDate. */
export const getWeekStartIso = (isoDate: string) => {
  const weekday = (getCalendarDateObject(isoDate).getDay() + 6) % 7;
  return addCalendarDays(isoDate, -weekday);
};

/** Start time (HH:MM) of a timed event, '' for all-day events; used for duplicate detection. */
export const getEventStartTimeKey = (event: CustomEvent) => {
  if (isAllDayEventValue(event.time, event.allDay)) return '';
  const range = parseEventTimeRange(event.time || '');
  if (range) return range.start;
  return event.time && isValidHourMinute(event.time) ? event.time : '';
};

export const CALENDAR_PICKER_PAST_YEARS = 50;
export const CALENDAR_PICKER_FUTURE_YEARS = 10;

/**
 * Year options for the date pickers: the past 50 years (birthdays, old dates) up to 10 years ahead.
 * The currently selected year is always included so an out-of-range value never shows a wrong option.
 */
export const getCalendarPickerYearOptions = (selectedYear?: string) => {
  const currentYear = new Date().getFullYear();
  const years = new Set<number>();
  for (let year = currentYear - CALENDAR_PICKER_PAST_YEARS; year <= currentYear + CALENDAR_PICKER_FUTURE_YEARS; year += 1) {
    years.add(year);
  }
  const selected = Number(selectedYear);
  if (Number.isInteger(selected) && selected > 0) years.add(selected);
  return Array.from(years).sort((a, b) => a - b).map(String);
};

