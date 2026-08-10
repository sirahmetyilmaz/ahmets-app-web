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

import {
  formatCalendarDateInput, parseCalendarDateInput, formatCalendarMonthDayInput, parseCalendarMonthDayInput,
  getCalendarWeekdayLabel, RecurrencePreset, RecurrenceUnit, RecurrenceEndMode,
  MonthlyRecurrenceMode, RECURRENCE_PRESET_OPTIONS, RRULE_WEEKDAY_CODES, CUSTOM_RECURRENCE_WEEKDAY_OPTIONS,
  getRecurrenceWeekdayLabel, sortRecurrenceWeekdays, getMonthlyWeekOrderLabel, getRRuleWeekdayCode,
  getNthWeekdayOfMonth, buildRRuleString, ALL_DAY_EVENT_LABEL, ALL_DAY_EVENT_LABELS,
  UNTITLED_EVENT_LABEL, parseEventTimeRange, isAllDayEventValue, getCustomEventTimeLabel,
  getCustomEventTimeSortKey, CALENDAR_COLLECTIONS, isCalendarCollectionId, getCalendarCollectionMeta,
  getCalendarCollectionLabel, getCalendarCollectionChipClassName, getCalendarChipClassNameByLabel, normalizeCustomEventForWeb,
  NotificationCustomTimedUnit, NotificationCustomAllDayUnit, DEFAULT_TIMED_NOTIFICATION, DEFAULT_ALL_DAY_NOTIFICATION,
  isTimedNotification, isAllDayNotification, buildTimedNotificationFromUnit, buildAllDayNotificationFromUnit,
  getTimedNotificationPresetValue, getAllDayNotificationPresetValue, buildTimedNotificationPreset, buildAllDayNotificationPreset,
  convertNotificationToAllDay, convertNotificationToTimed, getNotificationSummaryLabel, BrowserNotificationPermissionState,
  CALENDAR_NOTIFICATION_LOG_KEY, SPECIAL_EVENTS_KEY, BUILT_IN_SPECIAL_OVERRIDES_KEY, SPECIAL_EVENTS_DEFAULT_MERGE_KEY,
  SPECIAL_EVENTS_DEFAULT_MERGE_VERSION, NEW_DEFAULT_SPECIAL_SOURCE_IDS, AGENDA_GROUP_COLLAPSED_LIMIT, NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATION_DUE_WINDOW_MS, NOTIFICATION_LOG_RETENTION_MS, NOTIFICATION_LOOKAHEAD_CAP_DAYS, getBrowserNotificationPermissionState,
  readCalendarNotificationLog, writeCalendarNotificationLog, pruneCalendarNotificationLog, getEventNotificationLeadDays,
  getEventNotificationStartTime, getEventNotificationTriggerDate, buildEventNotificationInstanceId, buildEventNotificationBody,
  VisibleCalendarEvent, RecurringSeriesActionMode, RecurringSeriesActionScope, AgendaGroupKey,
  AgendaListItem, AgendaGroup, CalendarMutationStatus, BuiltInSpecialOverride,
  ManagedSpecialEvent, EditableBuiltInSpecialEvent, RRULE_WEEKDAY_MAP, getCalendarDateObject,
  formatCalendarIsoDate, addCalendarDays, expandBuiltInSpecialEventToDates, getAnnualSpecialDateForYear,
  getAnnualBuiltInSpecialSourceId, buildDefaultManagedSpecialEvents, upgradeManagedSpecialEventRules, mergeNewDefaultManagedSpecialEvents,
  loadManagedSpecialEvents, getRecurrenceUntilIsoDate, getUtcNoonDateFromIso, formatUtcDateAsIso,
  uniqSortedIsoDates, EventRecurrenceJson, buildRecurrenceSummaryFromJson, buildEventRRuleSet,
  getRecurringOccurrenceDatesBetween, getNextRecurringOccurrenceDate, getNonRecurringDateRangeBetween, getFiniteRecurringOccurrenceDates
} from './TakvimPageModel';
export function useTakvimPageController() {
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
      .flatMap((event) => visibleYears.map((year) => {
        const builtInEvent = event.usesBuiltInRule ? resolveBuiltInSpecialDayForSourceId(event.sourceId, year) : null;
        return {
          id: `special-${event.sourceId}-${year}`,
          sourceId: event.sourceId,
          date: builtInEvent?.date || getAnnualSpecialDateForYear(event.date, year),
          endDate: builtInEvent?.endDate || (event.endDate ? getAnnualSpecialDateForYear(event.endDate, year) : undefined),
          title: event.title,
          source: event.source,
          isOverridden: true,
        } satisfies EditableBuiltInSpecialEvent;
      }))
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

  return {
    user, calendarDraft, selectedDate, setSelectedDate,
    eventDateInput, setEventDateInput, eventEndDateInput, setEventEndDateInput,
    displayMonth, setDisplayMonth, eventTitle, setEventTitle,
    eventDescription, setEventDescription, eventTime, setEventTime,
    eventTimeMode, setEventTimeMode, eventStartTime, setEventStartTime,
    eventEndTime, setEventEndTime, eventNotifications, setEventNotifications,
    eventCollectionId, setEventCollectionId, eventRecurrencePreset, setEventRecurrencePreset,
    customRecurrenceOpen, setCustomRecurrenceOpen, customRecurrenceInterval, setCustomRecurrenceInterval,
    customRecurrenceUnit, setCustomRecurrenceUnit, customRecurrenceEndMode, setCustomRecurrenceEndMode,
    customRecurrenceUntilInput, setCustomRecurrenceUntilInput, customRecurrenceCount, setCustomRecurrenceCount,
    customRecurrenceUntilPickerOpen, setCustomRecurrenceUntilPickerOpen, customRecurrenceUntilDay, setCustomRecurrenceUntilDay,
    customRecurrenceUntilMonth, setCustomRecurrenceUntilMonth, customRecurrenceUntilYear, setCustomRecurrenceUntilYear,
    customRecurrenceWeekdays, setCustomRecurrenceWeekdays, customRecurrenceMonthMode, setCustomRecurrenceMonthMode,
    eventKind, setEventKind, fixedType, setFixedType,
    eventDatePickerOpen, setEventDatePickerOpen, eventDatePickerTarget, setEventDatePickerTarget,
    eventPickerDay, setEventPickerDay, eventPickerMonth, setEventPickerMonth,
    eventPickerYear, setEventPickerYear, eventTimePickerOpen, setEventTimePickerOpen,
    eventTimePickerTarget, setEventTimePickerTarget, eventPickerHour, setEventPickerHour,
    eventPickerMinute, setEventPickerMinute, notificationCustomOpen, setNotificationCustomOpen,
    notificationCustomIndex, setNotificationCustomIndex, notificationCustomTimedAmount, setNotificationCustomTimedAmount,
    notificationCustomTimedUnit, setNotificationCustomTimedUnit, notificationCustomAllDayAmount, setNotificationCustomAllDayAmount,
    notificationCustomAllDayUnit, setNotificationCustomAllDayUnit, notificationCustomAllDayTime, setNotificationCustomAllDayTime,
    calendarAction, setCalendarAction, eventDetailsOpen, setEventDetailsOpen,
    panelEditingId, setPanelEditingId, panelEditingKind, setPanelEditingKind,
    showDatesList, setShowDatesList, specialManagerOpen, setSpecialManagerOpen,
    expandedSpecialManager, setExpandedSpecialManager, expandedAgendaGroups, setExpandedAgendaGroups,
    customEvents, setCustomEvents, fixedAnnualEvents, setFixedAnnualEvents,
    managedSpecialEvents, setManagedSpecialEvents, googleEvents, setGoogleEvents,
    visibleCustomEventsByDate, setVisibleCustomEventsByDate, seriesActionState, setSeriesActionState,
    calendarMutationPending, setCalendarMutationPending, calendarMutationStatus, setCalendarMutationStatus,
    googleCalendarStatus, setGoogleCalendarStatus, builtInEditingItem, setBuiltInEditingItem,
    builtInEditSource, setBuiltInEditSource, builtInEditTitle, setBuiltInEditTitle,
    builtInEditDateInput, setBuiltInEditDateInput, builtInEditEndDateInput, setBuiltInEditEndDateInput,
    browserNotificationPermission, setBrowserNotificationPermission, previousEventTimeModeRef, notificationLogRef,
    selectedDayEvents, selectedDayGoogleEvents, selectedDayFixedEvents, hasMyBirthdayEvent,
    parsedEventDate, parsedEventEndDate, parsedCustomRecurrenceUntil, eventPickerDayOptions,
    customRecurrenceUntilDayOptions, activeRecurrence, customRecurrencePreview, resetCustomRecurrenceState,
    applyRecurrenceFormFromEvent, closeCalendarPanel, syncSelectedDate, openEventPanelForDate,
    openEventDatePicker, applyEventDatePicker, openCustomRecurrenceUntilPicker, applyCustomRecurrenceUntilPicker,
    toggleCustomRecurrenceWeekday, openNotificationCustomModal, addNotificationRow, updateNotificationPreset,
    removeNotificationRow, applyNotificationCustomModal, requestBrowserNotificationPermission, openEventTimePicker,
    applyEventTimePicker, handleCalendarCellClick, addCustomEvent, addFixedEvent,
    savePanelEdits, startEditingCustomEvent, startEditingFixedEvent, startEditingBuiltInSpecialEvent,
    closeBuiltInSpecialEditor, startNewBuiltInSpecialEvent, saveBuiltInSpecialOverride, resetBuiltInSpecialOverride,
    removeCustomBuiltInSpecialEvent, closeSeriesActionDialog, openRecurringSeriesAction, buildDetachedOccurrenceEvent,
    buildRecurrenceWithExdates, buildSeriesBeforeRecurrence, buildSeriesFollowingRecurrence, persistCustomEvents,
    persistFixedAnnualEvents, persistManagedSpecialEvents, runCalendarMutation, removeCustomEventById,
    removeFixedAnnualEventById, handleRemoveCustomEvent, handleRemoveFixedAnnualEvent, applyRecurringSeriesScope,
    handleRecurringSeriesScope, monthDays, todayDateKey, editableBuiltInSpecialEvents,
    builtInEventsByDate, specialManagerEvents, selectedDayBuiltInEvents, seriesActionEvent,
    eventMap, agendaGroups, todayDateNumber, selectedDayTotal,
    monthlyVisibleEvents, customMonthlyDayLabel, customMonthlyNthWeekdayLabel, jumpToToday
  };
}
