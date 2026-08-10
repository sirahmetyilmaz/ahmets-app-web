import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { RRule, RRuleSet, type Options as RRuleOptions, type Weekday as RRuleWeekday } from 'rrule';
import { useAuth } from '../authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDayForSourceId, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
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

export const normalizeCustomEventForWeb = (event: CustomEvent): CustomEvent => {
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

export const buildAllDayNotificationFromUnit = (amount: number, unit: NotificationCustomAllDayUnit, atTime: string): EventNotification => ({
  type: 'notification',
  daysBefore: Math.max(0, amount) * (unit === 'week' ? 7 : 1),
  atTime: formatHourMinuteInput(atTime) || '09:00',
});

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

export const upgradeManagedSpecialEventRules = (events: ManagedSpecialEvent[]) => {
  const seedYear = new Date().getFullYear();
  return events.map((event) => {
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

export const buildRecurrenceSummaryFromJson = (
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

export const buildEventRRuleSet = (event: CustomEvent) => {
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

