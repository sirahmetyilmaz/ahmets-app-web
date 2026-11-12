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
import { appendArchiveItems, createArchiveItem, loadArchiveItems, saveArchiveItems } from '../archive';
import { useToast } from '../components/Toast';
import { isStoredArrayUnreadable, usePersistOnChange } from '../app/storageGuard';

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
  getRecurringOccurrenceDatesBetween, getNextRecurringOccurrenceDate, getNonRecurringDateRangeBetween, getFiniteRecurringOccurrenceDates,
  withRecurrenceMirrors, getRawCountRuleOccurrenceDates, getRecurringOccurrenceSpanDays, getEventDateHitsBetween,
  getNextOrOngoingOccurrence, getEffectiveEventNotifications, clampIsoToValidDate, parseFixedCalendarDateInput,
  fixedEventMatchesDate, getWeekStartIso, getCalendarDayDiff, type TakvimDayItem, type TakvimAgendaItem, type CalendarEventRecord
} from './TakvimPageModel';
import { canonicalizeRecurrenceJson, withEndDateSpanMarker } from './takvim/normalize';
import { loadTakvimUiPrefs, saveTakvimUiPrefs, type TakvimLayerKey, type TakvimUiPrefs, type TakvimViewMode } from './takvim/uiPrefs';
import { persistCustomEventsStandalone, persistFixedAnnualEventsStandalone, TAKVIM_EXTERNAL_CHANGE_EVENT } from './takvim/persist';
import { buildIcsCalendar, parseIcsCalendar, planIcsImport, getCustomEventDuplicateKey, getFixedEventDuplicateKey, type IcsImportPlan } from './takvim/ics';

type CalendarDraft = Partial<{
  eventTitle: string; eventDescription: string; eventTime: string; eventTimeMode: 'allDay' | 'range'; eventStartTime: string;
  eventEndTime: string; eventDateInput: string; eventEndDateInput: string; eventKind: 'normal' | 'fixed';
  fixedType: 'birthday' | 'myBirthday' | 'other'; eventNotifications: EventNotification[]; eventCollectionId: CalendarCollectionId;
}>;

// Same shape as a saved draft, with empty values (older readers keep working).
const EMPTY_CALENDAR_DRAFT: CalendarDraft = {
  eventTitle: '', eventDescription: '', eventTime: ALL_DAY_EVENT_LABEL, eventTimeMode: 'allDay', eventStartTime: '09:00',
  eventEndTime: '10:00', eventDateInput: '', eventEndDateInput: '', eventKind: 'normal', fixedType: 'other',
  eventNotifications: [], eventCollectionId: 'personal',
};

const readArrayFromStorage = <T,>(key: string): T[] => {
  const value = loadJson<unknown>(key, []);
  return Array.isArray(value) ? (value as T[]) : [];
};

const parseQueryDate = (search: string) => {
  const value = new URLSearchParams(search).get('date') || '';
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const isSameDate = parsed.getFullYear() === Number(match[1]) && parsed.getMonth() === Number(match[2]) - 1 && parsed.getDate() === Number(match[3]);
  return isSameDate ? value : null;
};

/** Recurrence controls of the form (preset + "Özel..." dialog). */
type RecurrenceFormState = {
  preset: RecurrencePreset;
  interval: string;
  unit: RecurrenceUnit;
  endMode: RecurrenceEndMode;
  untilInput: string;
  count: string;
  weekdays: string[];
  monthMode: MonthlyRecurrenceMode;
};

/** The form state applyRecurrenceFormFromEvent shows for a stored event. */
const deriveRecurrenceFormState = (event: CustomEvent): RecurrenceFormState => {
  const eventWeekday = getRRuleWeekdayCode(event.date);
  const form: RecurrenceFormState = {
    preset: 'none',
    interval: '1',
    unit: 'week',
    endMode: 'never',
    untilInput: formatCalendarDateInput(event.date),
    count: '10',
    weekdays: sortRecurrenceWeekdays([eventWeekday]),
    monthMode: 'monthDay',
  };
  const recurrence = event.recurrence?.json;
  if (!recurrence) return form;
  const byDay = recurrence.byDay || [];
  const isPlain = (recurrence.interval || 1) === 1 && !recurrence.until && !recurrence.count;
  const eventDateObject = getCalendarDateObject(event.date);
  if (recurrence.freq === 'DAILY' && isPlain) return { ...form, preset: 'daily' };
  if (recurrence.freq === 'WEEKLY' && isPlain && byDay.length === 1 && byDay[0] === eventWeekday) return { ...form, preset: 'weeklyCurrentDay' };
  if (recurrence.freq === 'MONTHLY' && isPlain && byDay.length === 1 && byDay[0] === eventWeekday && recurrence.bySetPos === 1) return { ...form, preset: 'monthlyFirstWeekday' };
  if (recurrence.freq === 'YEARLY' && isPlain && recurrence.byMonth === eventDateObject.getMonth() + 1 && recurrence.byMonthDay === eventDateObject.getDate()) return { ...form, preset: 'yearlyDate' };
  if (recurrence.freq === 'WEEKLY' && isPlain && byDay.join(',') === 'MO,TU,WE,TH,FR') return { ...form, preset: 'weekdays' };

  const next: RecurrenceFormState = {
    ...form,
    preset: 'custom',
    interval: String(Math.max(1, recurrence.interval || 1)),
    unit: recurrence.freq === 'DAILY' ? 'day' : recurrence.freq === 'WEEKLY' ? 'week' : recurrence.freq === 'MONTHLY' ? 'month' : 'year',
  };
  if (recurrence.until) {
    const untilIso = getRecurrenceUntilIsoDate(recurrence.until);
    if (untilIso) next.untilInput = formatCalendarDateInput(untilIso);
    next.endMode = 'until';
  } else if (typeof recurrence.count === 'number') {
    next.count = String(recurrence.count);
    next.endMode = 'count';
  }
  if (recurrence.freq === 'WEEKLY') next.weekdays = sortRecurrenceWeekdays(byDay.length ? byDay : [eventWeekday]);
  if (recurrence.freq === 'MONTHLY') next.monthMode = typeof recurrence.byMonthDay === 'number' ? 'monthDay' : 'nthWeekday';
  return next;
};

/** The rule (json only) that `activeRecurrence` builds from a form state; keep both in sync. */
const buildRecurrenceJsonFromForm = (form: RecurrenceFormState, isoDate: string): EventRecurrenceJson | null => {
  const weekdayCode = getRRuleWeekdayCode(isoDate);
  if (form.preset === 'none') return null;
  if (form.preset === 'daily') return { freq: 'DAILY' };
  if (form.preset === 'weeklyCurrentDay') return { freq: 'WEEKLY', byDay: [weekdayCode] };
  if (form.preset === 'monthlyFirstWeekday') return { freq: 'MONTHLY', byDay: [weekdayCode], bySetPos: 1 };
  if (form.preset === 'yearlyDate') {
    const eventDate = new Date(`${isoDate}T00:00:00`);
    return { freq: 'YEARLY', byMonth: eventDate.getMonth() + 1, byMonthDay: eventDate.getDate() };
  }
  if (form.preset === 'weekdays') return { freq: 'WEEKLY', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'] };
  const freqMap: Record<RecurrenceUnit, EventRecurrenceJson['freq']> = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' };
  const json: EventRecurrenceJson = { freq: freqMap[form.unit], interval: Math.max(1, Number(form.interval) || 1) };
  if (form.unit === 'week') json.byDay = sortRecurrenceWeekdays(form.weekdays.length ? form.weekdays : [weekdayCode]);
  if (form.unit === 'month') {
    if (form.monthMode === 'nthWeekday') {
      json.byDay = [weekdayCode];
      json.bySetPos = getNthWeekdayOfMonth(isoDate);
    } else {
      json.byMonthDay = new Date(`${isoDate}T00:00:00`).getDate();
    }
  }
  const until = parseCalendarDateInput(form.untilInput);
  if (form.endMode === 'until' && until) json.until = `${until.replaceAll('-', '')}T235900Z`;
  if (form.endMode === 'count') json.count = Math.max(1, Number(form.count) || 1);
  return json;
};

const isSameRecurrenceForm = (left: RecurrenceFormState, right: RecurrenceFormState) => JSON.stringify(left) === JSON.stringify(right);

/** Recurrence of the event loaded into the editor, kept as-is when the form cannot show it and is left untouched. */
type LoadedRecurrenceState = {
  eventId: string;
  json: EventRecurrenceJson;
  label?: string;
  form: RecurrenceFormState;
  /** false: the form would rewrite this rule (e.g. an imported BYMONTH=5;BYDAY=2SU or BYSETPOS=-1). */
  representable: boolean;
};

export type PendingSeriesEdit = {
  scope: 'single' | 'following';
  sourceEventId: string;
  occurrenceDate: string;
  /** Unsaved copy shown in the form; nothing is written until Save. */
  baseEvent: CustomEvent;
};

export function useTakvimPageController() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const calendarDraft = useMemo(() => {
    const value = loadJson<CalendarDraft | null>(CALENDAR_DRAFT_KEY, {});
    return value && typeof value === 'object' ? value : {};
  }, []);
  // Optional deep link (Anasayfa, reminder notifications): /takvim?date=YYYY-MM-DD preselects that day.
  const routeLocation = useLocation();
  const queryDate = useMemo(() => parseQueryDate(routeLocation.search), []);
  const [selectedDate, setSelectedDate] = useState(() => queryDate || getTodayDateKey());
  const [eventDateInput, setEventDateInput] = useState(() => calendarDraft.eventDateInput || formatCalendarDateInput(getTodayDateKey()));
  const [eventEndDateInput, setEventEndDateInput] = useState(() => calendarDraft.eventEndDateInput || '');
  const [displayMonth, setDisplayMonth] = useState(() => {
    const source = queryDate ? new Date(`${queryDate}T00:00:00`) : new Date();
    return new Date(source.getFullYear(), source.getMonth(), 1);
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
  const [builtInEditingItem, setBuiltInEditingItem] = useState<EditableBuiltInSpecialEvent | null>(null);
  const [builtInEditSource, setBuiltInEditSource] = useState<'Özel Gün' | 'Hafta'>('Özel Gün');
  const [builtInEditTitle, setBuiltInEditTitle] = useState('');
  const [builtInEditDateInput, setBuiltInEditDateInput] = useState('');
  const [builtInEditEndDateInput, setBuiltInEditEndDateInput] = useState('');
  const [browserNotificationPermission, setBrowserNotificationPermission] = useState<BrowserNotificationPermissionState>(() => getBrowserNotificationPermissionState());
  const [pendingSeriesEdit, setPendingSeriesEdit] = useState<PendingSeriesEdit | null>(null);
  const [loadedRecurrence, setLoadedRecurrence] = useState<LoadedRecurrenceState | null>(null);
  const [uiPrefs, setUiPrefs] = useState<TakvimUiPrefs>(loadTakvimUiPrefs);
  const [layersPanelOpen, setLayersPanelOpen] = useState(false);
  const [agendaSearch, setAgendaSearch] = useState('');
  const [agendaVisibleLimit, setAgendaVisibleLimit] = useState(60);
  const [importPreview, setImportPreview] = useState<{ fileName: string; plan: IcsImportPlan } | null>(null);
  const [importPending, setImportPending] = useState(false);
  const googleErrorShownRef = useRef(false);

  // Status messages are shown as toasts (the old inline banners were easy to miss).
  const setCalendarMutationStatus = (status: CalendarMutationStatus | null) => {
    if (!status) return;
    showToast({ message: status.message, tone: status.type });
  };
  const setGoogleCalendarStatus = (status: CalendarMutationStatus | null) => {
    if (!status) return;
    if (googleErrorShownRef.current) return;
    googleErrorShownRef.current = true;
    showToast({ message: status.message, tone: status.type });
  };

  // Only user changes are written: opening Takvim never writes (and so never syncs) these lists,
  // and a stored value that cannot be read as a list is never overwritten.
  const [customEventsUnreadable] = useState(() => isStoredArrayUnreadable(CUSTOM_EVENTS_KEY));
  const [fixedEventsUnreadable] = useState(() => isStoredArrayUnreadable(FIXED_ANNUAL_EVENTS_KEY));
  const [specialEventsUnreadable] = useState(() => isStoredArrayUnreadable(SPECIAL_EVENTS_KEY));
  const markCustomEventsSaved = usePersistOnChange(CUSTOM_EVENTS_KEY, customEvents, customEventsUnreadable);
  const markFixedEventsSaved = usePersistOnChange(FIXED_ANNUAL_EVENTS_KEY, fixedAnnualEvents, fixedEventsUnreadable);
  usePersistOnChange(SPECIAL_EVENTS_KEY, managedSpecialEvents, specialEventsUnreadable);
  useEffect(() => {
    if (customEventsUnreadable || fixedEventsUnreadable || specialEventsUnreadable) {
      showToast({ message: 'Kayıtlı takvim verilerinin bir kısmı okunamadı; üzerine yazılmaması için o bölümdeki değişiklikler kaydedilmeyecek.', tone: 'error' });
    }
    // Once per page open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => saveTakvimUiPrefs(uiPrefs), [uiPrefs]);
  // A write that bypassed this page's state (toast undo after a remount, another instance): reload lists.
  useEffect(() => {
    const reloadFromStorage = () => {
      const nextCustom = readArrayFromStorage<CustomEvent>(CUSTOM_EVENTS_KEY).map(normalizeCustomEventForWeb);
      const nextFixed = readArrayFromStorage<FixedAnnualEvent>(FIXED_ANNUAL_EVENTS_KEY);
      // Already in storage: record them so reloading does not write them back.
      markCustomEventsSaved(nextCustom);
      markFixedEventsSaved(nextFixed);
      setCustomEvents(nextCustom);
      setFixedAnnualEvents(nextFixed);
    };
    window.addEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, reloadFromStorage);
    return () => window.removeEventListener(TAKVIM_EXTERNAL_CHANGE_EVENT, reloadFromStorage);
  }, [markCustomEventsSaved, markFixedEventsSaved]);
  // The draft is only the ADD form's unsaved input (editing an existing event never overwrites it).
  const isAddFormOpen = calendarAction === 'event' && !panelEditingId && !pendingSeriesEdit;
  useEffect(() => {
    if (!isAddFormOpen) return;
    saveJson(CALENDAR_DRAFT_KEY, { eventTitle, eventDescription, eventTime, eventTimeMode, eventStartTime, eventEndTime, eventDateInput, eventEndDateInput, eventKind, fixedType, eventNotifications, eventCollectionId });
  }, [isAddFormOpen, eventCollectionId, eventDateInput, eventDescription, eventEndDateInput, eventEndTime, eventKind, eventNotifications, eventStartTime, eventTime, eventTimeMode, eventTitle, fixedType]);
  useEffect(() => {
    // Keep a typed value that already points at this day (e.g. 29.02 of a fixed date shown on 28.02).
    setEventDateInput((prev) => {
      const parsed = parseFixedCalendarDateInput(prev);
      if (parsed && clampIsoToValidDate(parsed) === selectedDate) return prev;
      return formatCalendarDateInput(selectedDate);
    });
  }, [selectedDate]);
  useEffect(() => {
    setEventTime(eventTimeMode === 'allDay' ? ALL_DAY_EVENT_LABEL : `${eventStartTime}-${eventEndTime}`);
  }, [eventEndTime, eventStartTime, eventTimeMode]);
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
  // Browser reminders are fired app-wide by components/CalendarReminderHost (not by this page).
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
  const hasMyBirthdayEvent = fixedAnnualEvents.some((event) => event.type === 'myBirthday');
  // Fixed (annual) dates ignore the year, so 29.02 is valid in any year.
  const parsedEventDate = eventKind === 'fixed' ? parseFixedCalendarDateInput(eventDateInput) : parseCalendarDateInput(eventDateInput);
  const parsedEventEndDate = parseCalendarDateInput(eventEndDateInput);
  const parsedCustomRecurrenceUntil = parseCalendarDateInput(customRecurrenceUntilInput);
  const isFixedStartDatePicker = eventKind === 'fixed' && eventDatePickerTarget === 'start';
  const eventPickerDayOptions = useMemo(() => {
    // Fixed dates: validate against a leap year so 29 Şubat can always be picked.
    const year = isFixedStartDatePicker ? 2024 : Number(eventPickerYear);
    const month = Number(eventPickerMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return ['01'];
    const dayCount = new Date(year, month, 0).getDate();
    return Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, '0'));
  }, [eventPickerMonth, eventPickerYear, isFixedStartDatePicker]);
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
    const form = deriveRecurrenceFormState(event);
    setEventRecurrencePreset(form.preset);
    setCustomRecurrenceInterval(form.interval);
    setCustomRecurrenceUnit(form.unit);
    setCustomRecurrenceEndMode(form.endMode);
    setCustomRecurrenceUntilInput(form.untilInput);
    setCustomRecurrenceCount(form.count);
    setCustomRecurrenceWeekdays(form.weekdays);
    setCustomRecurrenceMonthMode(form.monthMode);
    const loadedJson = event.recurrence?.json ? canonicalizeRecurrenceJson(event.recurrence.json) : null;
    if (!loadedJson) {
      setLoadedRecurrence(null);
      return;
    }
    const formJson = buildRecurrenceJsonFromForm(form, event.date);
    const representable = Boolean(formJson)
      && JSON.stringify(canonicalizeRecurrenceJson(formJson)) === JSON.stringify(loadedJson);
    setLoadedRecurrence({ eventId: event.id, json: loadedJson, label: event.recurrence?.label, form, representable });
  };

  const clearCalendarDraft = () => saveJson(CALENDAR_DRAFT_KEY, EMPTY_CALENDAR_DRAFT);

  const closeCalendarPanel = () => {
    setCalendarAction(null);
    setEventDetailsOpen(false);
    setPanelEditingId('');
    setPanelEditingKind(null);
    setPendingSeriesEdit(null);
    setLoadedRecurrence(null);
    setNotificationCustomOpen(false);
    setNotificationCustomIndex(null);
  };

  /** "Vazgeç": closes the form AND drops the unsaved add-form draft (Kapat / Escape keep it). */
  const discardCalendarPanel = () => {
    if (isAddFormOpen) clearCalendarDraft();
    closeCalendarPanel();
  };

  const syncSelectedDate = (isoDate: string) => {
    const safeDate = clampIsoToValidDate(isoDate);
    setSelectedDate(safeDate);
    const nextMonth = new Date(`${safeDate}T00:00:00`);
    setDisplayMonth(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1));
  };

  const resetAddFormFields = (isoDate: string) => {
    setEventKind('normal');
    setEventTimeMode('allDay');
    setEventStartTime('09:00');
    setEventEndTime('10:00');
    setEventDateInput(formatCalendarDateInput(isoDate));
    setEventEndDateInput('');
    setEventRecurrencePreset('none');
    resetCustomRecurrenceState(isoDate);
    setLoadedRecurrence(null);
    setEventTitle('');
    setEventDescription('');
    setEventNotifications([DEFAULT_ALL_DAY_NOTIFICATION]);
    setEventCollectionId('personal');
    setFixedType('other');
  };

  const openEventPanelForDate = (isoDate: string) => {
    syncSelectedDate(isoDate);
    setPanelEditingId('');
    setPanelEditingKind(null);
    setPendingSeriesEdit(null);
    resetAddFormFields(isoDate);
    setEventDetailsOpen(false);

    // Restore an unsaved add-form draft (typed earlier, maybe on another device) for the opened day.
    const draft = loadJson<CalendarDraft | null>(CALENDAR_DRAFT_KEY, null);
    const hasDraftContent = Boolean(draft && typeof draft === 'object'
      && ((typeof draft.eventTitle === 'string' && draft.eventTitle.trim()) || (typeof draft.eventDescription === 'string' && draft.eventDescription.trim())));
    if (draft && hasDraftContent) {
      setEventTitle(typeof draft.eventTitle === 'string' ? draft.eventTitle : '');
      setEventDescription(typeof draft.eventDescription === 'string' ? draft.eventDescription : '');
      if (draft.eventKind === 'fixed' || draft.eventKind === 'normal') setEventKind(draft.eventKind);
      if (draft.fixedType === 'birthday' || draft.fixedType === 'myBirthday' || draft.fixedType === 'other') setFixedType(draft.fixedType);
      if (draft.eventTimeMode === 'allDay' || draft.eventTimeMode === 'range') setEventTimeMode(draft.eventTimeMode);
      if (typeof draft.eventStartTime === 'string' && isValidHourMinute(draft.eventStartTime)) setEventStartTime(draft.eventStartTime);
      if (typeof draft.eventEndTime === 'string' && isValidHourMinute(draft.eventEndTime)) setEventEndTime(draft.eventEndTime);
      if (Array.isArray(draft.eventNotifications)) setEventNotifications(draft.eventNotifications.filter((item) => isTimedNotification(item) || isAllDayNotification(item)));
      if (isCalendarCollectionId(draft.eventCollectionId)) setEventCollectionId(draft.eventCollectionId);
      if (typeof draft.eventDescription === 'string' && draft.eventDescription.trim()) setEventDetailsOpen(true);
      showToast({
        message: 'Kaydedilmemiş taslağın geri yüklendi.',
        tone: 'info',
        action: {
          label: 'Temizle',
          onAction: () => {
            clearCalendarDraft();
            resetAddFormFields(isoDate);
          },
        },
      });
    }
    setCalendarAction('event');
  };

  const openEventDatePicker = (target: 'start' | 'end' = 'start') => {
    const sourceValue = target === 'start' ? parsedEventDate : parsedEventEndDate || parsedEventDate;
    // Read the parts from the string: a fixed 29.02 must not roll over to 01.03 through Date.
    const [year, month, day] = (sourceValue || selectedDate).split('-');
    setEventPickerDay(day || '01');
    setEventPickerMonth(month || '01');
    setEventPickerYear(year || String(new Date().getFullYear()));
    setEventDatePickerTarget(target);
    setEventDatePickerOpen(true);
  };

  const applyEventDatePicker = () => {
    const input = `${eventPickerDay}.${eventPickerMonth}.${eventPickerYear}`;
    const parsed = eventKind === 'fixed' && eventDatePickerTarget === 'start' ? parseFixedCalendarDateInput(input) : parseCalendarDateInput(input);
    if (!parsed) return;
    if (eventDatePickerTarget === 'start') {
      setEventDateInput(formatCalendarDateInput(parsed));
      syncSelectedDate(parsed);
    } else {
      setEventEndDateInput(formatCalendarDateInput(parsed));
    }
    setEventDatePickerOpen(false);
  };

  /** Explicit all-day / timed toggle: converts the current reminders, never injects defaults. */
  const changeEventTimeMode = (mode: 'allDay' | 'range') => {
    if (mode === eventTimeMode) return;
    setEventNotifications((prev) => prev.map((notification) => (mode === 'allDay' ? convertNotificationToAllDay(notification) : convertNotificationToTimed(notification))));
    setEventTimeMode(mode);
  };

  // Recurring events cannot get a (series) end date in the form: on a recurring event endDate means the
  // length of EACH occurrence; the series end comes from the custom recurrence (date / count).
  const recurrenceBlocksEndDate = eventKind === 'normal' && eventRecurrencePreset !== 'none';
  const selectRecurrencePreset = (value: RecurrencePreset) => {
    if (value === 'custom') {
      setCustomRecurrenceOpen(true);
      return;
    }
    if (eventRecurrencePreset === 'none' && value !== 'none' && eventEndDateInput.trim()) {
      setEventEndDateInput('');
      showToast({ message: 'Yinelenen etkinlikte bitiş tarihi kullanılmaz; seri bitişini "Özel..." yinelemeden ayarlayabilirsin.', tone: 'info' });
    }
    setEventRecurrencePreset(value);
  };
  const applyCustomRecurrence = () => {
    if (eventRecurrencePreset === 'none' && eventEndDateInput.trim()) {
      setEventEndDateInput('');
      showToast({ message: 'Yinelenen etkinlikte bitiş tarihi kullanılmaz; seri bitişi yineleme ayarından gelir.', tone: 'info' });
    }
    setEventRecurrencePreset('custom');
    setCustomRecurrenceOpen(false);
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

  /**
   * The form's custom event. `base` (the stored event when editing) is spread for unknown/extra fields,
   * but notifications are always written explicitly (possibly []) and the legacy `reminders` is cleared,
   * so a deleted reminder can never come back. The recurrence object is always built fresh.
   */
  const buildCustomEventFromForm = (
    base: CustomEvent | null,
    id: string,
    options: { exdates?: string[]; allowRecurringEndDate?: boolean } = {}
  ): CustomEvent | null => {
    if (!parsedEventDate) return null;
    const title = eventTitle.trim() || UNTITLED_EVENT_LABEL;
    const description = eventDescription.trim();
    const validRange = eventTimeMode === 'range' ? parseEventTimeRange(`${eventStartTime}-${eventEndTime}`) : null;
    if (eventTimeMode === 'range' && !validRange) return null;
    if (eventTimeMode === 'allDay' && eventEndDateInput.trim() && !parsedEventEndDate) return null;
    if (eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate < parsedEventDate) return null;
    // A loaded rule the form cannot show (imported BYMONTH+BYDAY, BYSETPOS=-1, ...) is saved unchanged
    // as long as the recurrence controls were not touched.
    const currentRecurrenceForm: RecurrenceFormState = {
      preset: eventRecurrencePreset,
      interval: customRecurrenceInterval,
      unit: customRecurrenceUnit,
      endMode: customRecurrenceEndMode,
      untilInput: customRecurrenceUntilInput,
      count: customRecurrenceCount,
      weekdays: customRecurrenceWeekdays,
      monthMode: customRecurrenceMonthMode,
    };
    const keepLoadedRecurrence = Boolean(
      loadedRecurrence
      && loadedRecurrence.eventId === id
      && !loadedRecurrence.representable
      && eventKind === 'normal'
      && isSameRecurrenceForm(currentRecurrenceForm, loadedRecurrence.form)
    );
    const keptJson = keepLoadedRecurrence
      ? ((base?.recurrence?.json as EventRecurrenceJson | undefined) || loadedRecurrence?.json)
      : undefined;
    const recurrence = keptJson
      ? withRecurrenceMirrors({ label: base?.recurrence?.label || loadedRecurrence?.label, json: keptJson, exdates: options.exdates })
      : activeRecurrence
        ? withRecurrenceMirrors({ label: activeRecurrence.label, json: activeRecurrence.json as EventRecurrenceJson, exdates: options.exdates })
        : undefined;
    let endDate = eventTimeMode === 'allDay' && parsedEventEndDate && parsedEventEndDate > parsedEventDate ? parsedEventEndDate : undefined;
    // New recurring events never get an end date; an existing recurring event keeps its per-occurrence span.
    if (recurrence && !options.allowRecurringEndDate) endDate = undefined;
    // All-day events store no time (the mobile app strips it; writing "Tüm gün" made both apps rewrite each other).
    return withEndDateSpanMarker<CalendarEventRecord>({
      ...(base || {}),
      id,
      date: parsedEventDate,
      endDate,
      title,
      description: description || undefined,
      time: eventTimeMode === 'allDay' ? undefined : validRange?.start,
      endTime: eventTimeMode === 'allDay' ? undefined : validRange?.end,
      allDay: eventTimeMode === 'allDay',
      collectionId: eventCollectionId,
      notifications: [...eventNotifications],
      reminders: undefined,
      recurrence,
      isImportant: base?.isImportant ?? false,
    });
  };

  const addCustomEvent = async () => {
    if (!parsedEventDate) return false;
    const newEvent = buildCustomEventFromForm(null, `event-${Date.now()}`);
    if (!newEvent) return false;
    await persistCustomEvents((prev) => [newEvent, ...prev]);
    clearCalendarDraft();
    syncSelectedDate(parsedEventDate);
    resetAddFormFields(parsedEventDate);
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
    clearCalendarDraft();
    syncSelectedDate(parsedEventDate);
    setEventTitle('');
    setEventDescription('');
    setFixedType('other');
    return true;
  };

  // "Only this" / "this and following" edits: the split / detach is written only here, on Save,
  // in one transaction (Cancel leaves the series untouched).
  const savePendingSeriesEdit = async (pending: PendingSeriesEdit) => {
    if (!parsedEventDate) return false;
    if (pending.scope === 'single') {
      const detached = buildCustomEventFromForm(pending.baseEvent, pending.baseEvent.id);
      if (!detached) return false;
      await persistCustomEvents((prev) => [
        detached,
        ...prev.map((event) => {
          if (event.id !== pending.sourceEventId || !event.recurrence?.json) return event;
          const exdates = uniqSortedIsoDates([...(event.recurrence.exdates || []), pending.occurrenceDate]);
          return { ...event, recurrence: buildRecurrenceWithExdates(event.date, event.recurrence.json as EventRecurrenceJson, exdates) };
        }),
      ]);
      syncSelectedDate(parsedEventDate);
      return true;
    }

    const followingExdates = (pending.baseEvent.recurrence?.exdates || []).filter((date) => date >= parsedEventDate);
    const nextSeries = buildCustomEventFromForm(pending.baseEvent, pending.baseEvent.id, { exdates: followingExdates, allowRecurringEndDate: true });
    if (!nextSeries) return false;
    const sourceSnapshot = customEvents.find((event) => event.id === pending.sourceEventId);
    await persistCustomEvents((prev) => {
      const current = prev.find((event) => event.id === pending.sourceEventId) || sourceSnapshot;
      if (!current?.recurrence?.json) return [nextSeries, ...prev];
      const leadingRecurrence = buildSeriesBeforeRecurrence(current, pending.occurrenceDate);
      const next = prev
        .map((event) => (event.id === pending.sourceEventId ? { ...event, recurrence: leadingRecurrence || undefined } : event))
        .filter((event) => event.id !== pending.sourceEventId || Boolean(leadingRecurrence));
      return [nextSeries, ...next];
    });
    syncSelectedDate(parsedEventDate);
    return true;
  };

  const savePanelEdits = async () => {
    if (!panelEditingId || !panelEditingKind || !parsedEventDate) return false;
    const title = eventTitle.trim() || UNTITLED_EVENT_LABEL;
    const description = eventDescription.trim();
    if (pendingSeriesEdit && panelEditingKind === 'normal') {
      const saved = await savePendingSeriesEdit(pendingSeriesEdit);
      if (!saved) return false;
      setPendingSeriesEdit(null);
      setPanelEditingId('');
      setPanelEditingKind(null);
      return true;
    }
    if (panelEditingKind === 'normal') {
      const stateBase = customEvents.find((event) => event.id === panelEditingId) || null;
      // Validate once up front; the transaction below rebuilds on the freshest stored copy.
      if (!buildCustomEventFromForm(stateBase, panelEditingId, { exdates: stateBase?.recurrence?.exdates, allowRecurringEndDate: true })) return false;
      await persistCustomEvents((prev) => prev.map((event) => {
        if (event.id !== panelEditingId) return event;
        return buildCustomEventFromForm(event, event.id, { exdates: event.recurrence?.exdates, allowRecurringEndDate: true }) || event;
      }));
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

  const startEditingCustomEvent = (event: CustomEvent, pending: PendingSeriesEdit | null = null) => {
    setPendingSeriesEdit(pending);
    setPanelEditingId(event.id);
    setPanelEditingKind('normal');
    syncSelectedDate(event.date);
    setEventDateInput(formatCalendarDateInput(event.date));
    setEventEndDateInput(event.endDate ? formatCalendarDateInput(event.endDate) : '');
    setEventKind('normal');
    setEventTitle(event.title);
    setEventDescription(event.description || '');
    setEventTime(event.time || '');
    // Exactly the stored reminders (a present array is authoritative); no defaults are injected.
    setEventNotifications(getEffectiveEventNotifications(event));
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
    // May be 29.02 in a non-leap year: the fixed-date parser accepts it, the grid shows it on 28.02.
    const fixedDate = `${new Date().getFullYear()}-${String(event.month).padStart(2, '0')}-${String(event.day).padStart(2, '0')}`;
    setPendingSeriesEdit(null);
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
    setLoadedRecurrence(null);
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
      void handleRemoveCustomEvent(eventId);
      return;
    }
    setSeriesActionState({ mode, eventId, occurrenceDate });
  };

  const buildDetachedOccurrenceEvent = (event: CustomEvent, occurrenceDate: string): CustomEvent => {
    // A recurring event's endDate is a per-occurrence span: the detached copy keeps the same length.
    const span = getRecurringOccurrenceSpanDays(event);
    return {
      ...event,
      id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: occurrenceDate,
      endDate: span ? addCalendarDays(occurrenceDate, span) : undefined,
      recurrence: undefined,
    };
  };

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
      // COUNT counts rule occurrences BEFORE exdates are removed (RFC 5545): count from the raw rule.
      const beforeCount = (getRawCountRuleOccurrenceDates(event) || []).filter((date) => date < splitDate).length;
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
      const remainingCount = (getRawCountRuleOccurrenceDates(event) || []).filter((date) => date >= splitDate).length;
      if (remainingCount <= 0) return null;
      const nextJson = { ...event.recurrence.json, count: remainingCount };
      delete nextJson.until;
      return buildRecurrenceWithExdates(splitDate, nextJson, nextExdates);
    }

    return buildRecurrenceWithExdates(splitDate, { ...event.recurrence.json }, nextExdates);
  };

  const persistCustomEvents = async (updater: (events: CustomEvent[]) => CustomEvent[]) => {
    if (user?.uid && firebaseEnabled) {
      // The cloud copy is written in the canonical shape too (same as the mobile app), so neither app
      // has to rewrite it afterwards.
      const nextEvents = await transactManagedJsonValue<CustomEvent[]>(
        user.uid,
        '@TakvimScreen:customEvents',
        customEvents,
        (current) => updater((Array.isArray(current) ? current : []).map(normalizeCustomEventForWeb)).map(normalizeCustomEventForWeb)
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

  // Removes the event and returns the exact stored copy (as seen by the persist updater) plus the
  // archive entry id, so a "Geri al" can put back the same object through the same persist path.
  const removeCustomEventWithDetails = async (eventId: string) => {
    const target = customEvents.find((event) => event.id === eventId);
    let archiveItemId: string | undefined;
    if (target) {
      const archiveItem = createArchiveItem({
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
      });
      archiveItemId = archiveItem.id;
      appendArchiveItems(archiveItem);
    }
    let storedCopy: CustomEvent | undefined;
    await persistCustomEvents((prev) => {
      storedCopy = prev.find((event) => event.id === eventId) || storedCopy;
      return prev.filter((event) => event.id !== eventId);
    });
    return { removed: storedCopy || target, archiveItemId };
  };

  const removeCustomEventById = async (eventId: string) => {
    await removeCustomEventWithDetails(eventId);
  };

  const removeFixedAnnualEventWithDetails = async (eventId: string) => {
    const target = fixedAnnualEvents.find((event) => event.id === eventId);
    let archiveItemId: string | undefined;
    if (target) {
      const archiveItem = createArchiveItem({
        source: 'calendar',
        reason: 'deleted',
        title: target.title || 'Başlıksız',
        originalId: target.id,
        date: `****-${target.month}-${target.day}`,
        payload: target,
      });
      archiveItemId = archiveItem.id;
      appendArchiveItems(archiveItem);
    }
    let storedCopy: FixedAnnualEvent | undefined;
    await persistFixedAnnualEvents((prev) => {
      storedCopy = prev.find((event) => event.id === eventId) || storedCopy;
      return prev.filter((event) => event.id !== eventId);
    });
    return { removed: storedCopy || target, archiveItemId };
  };

  const removeFixedAnnualEventById = async (eventId: string) => {
    await removeFixedAnnualEventWithDetails(eventId);
  };

  const dropArchiveItem = (archiveItemId?: string) => {
    if (!archiveItemId) return;
    const items = loadArchiveItems();
    if (items.some((item) => item.id === archiveItemId)) {
      saveArchiveItems(items.filter((item) => item.id !== archiveItemId));
    }
  };

  // Undo handlers run from a toast that may outlive this page (navigation, cloud remount). They never use
  // this page's state: they write through the same persist path (Firestore transaction when signed in,
  // localStorage otherwise) and a mounted page reloads via TAKVIM_EXTERNAL_CHANGE_EVENT.
  const undoUid = user?.uid || null;
  const runUndo = async (action: () => Promise<unknown>, successMessage: string, errorMessage: string) => {
    try {
      await action();
      showToast({ message: successMessage, tone: 'success' });
    } catch (error) {
      console.error(error);
      showToast({ message: errorMessage, tone: 'error' });
    }
  };

  /** Re-adds a removed event (no-op if it is already back). */
  const restoreRemovedCustomEvent = (removed: CustomEvent, archiveItemId?: string) => runUndo(
    async () => {
      await persistCustomEventsStandalone(undoUid, (prev) => (prev.some((event) => event.id === removed.id) ? prev : [removed, ...prev]));
      dropArchiveItem(archiveItemId);
    },
    'Etkinlik geri alındı.',
    'Etkinlik geri alınırken bir sorun oluştu.'
  );

  /** Puts a series back exactly as it was before a "this and following" delete. */
  const restoreCustomEventSnapshot = (snapshot: CustomEvent, archiveItemId?: string) => runUndo(
    async () => {
      await persistCustomEventsStandalone(undoUid, (prev) => (
        prev.some((event) => event.id === snapshot.id)
          ? prev.map((event) => (event.id === snapshot.id ? snapshot : event))
          : [snapshot, ...prev]
      ));
      dropArchiveItem(archiveItemId);
    },
    'Silme geri alındı.',
    'Silme geri alınırken bir sorun oluştu.'
  );

  /** Undo of an "only this occurrence" delete: removes just that exdate again. */
  const restoreSeriesOccurrence = (eventId: string, occurrenceDate: string, archiveItemId?: string) => runUndo(
    async () => {
      await persistCustomEventsStandalone(undoUid, (prev) => prev.map((event) => {
        if (event.id !== eventId || !event.recurrence?.json) return event;
        const exdates = (event.recurrence.exdates || []).filter((date) => date !== occurrenceDate);
        return { ...event, recurrence: buildRecurrenceSummaryFromJson(event.date, event.recurrence.json as EventRecurrenceJson, exdates) };
      }));
      dropArchiveItem(archiveItemId);
    },
    'Etkinlik tarihi geri alındı.',
    'Etkinlik tarihi geri alınırken bir sorun oluştu.'
  );

  const restoreRemovedFixedAnnualEvent = (removed: FixedAnnualEvent, archiveItemId?: string) => runUndo(
    async () => {
      await persistFixedAnnualEventsStandalone(undoUid, (prev) => (prev.some((event) => event.id === removed.id) ? prev : [removed, ...prev]));
      dropArchiveItem(archiveItemId);
    },
    'Sabit tarih geri alındı.',
    'Sabit tarih geri alınırken bir sorun oluştu.'
  );

  // Kept for the existing call sites; the functions above no longer depend on page state.
  const restoreHandlersRef = useRef({ restoreRemovedCustomEvent, restoreRemovedFixedAnnualEvent });
  restoreHandlersRef.current = { restoreRemovedCustomEvent, restoreRemovedFixedAnnualEvent };

  const archiveCalendarEvent = (event: CustomEvent) => {
    const archiveItem = createArchiveItem({
      source: 'calendar',
      reason: 'deleted',
      title: event.title || 'Başlıksız',
      description: event.description,
      originalId: event.id,
      date: event.date,
      endDate: event.endDate,
      time: event.time,
      endTime: event.endTime,
      payload: event,
    });
    appendArchiveItems(archiveItem);
    return archiveItem.id;
  };

  const handleRemoveCustomEvent = async (eventId: string) => {
    const captured: { removed?: CustomEvent; archiveItemId?: string } = {};
    const ok = await runCalendarMutation(
      async () => {
        const result = await removeCustomEventWithDetails(eventId);
        captured.removed = result.removed;
        captured.archiveItemId = result.archiveItemId;
      },
      {
        errorMessage: 'Etkinlik silinirken bir sorun oluştu.',
      }
    );
    if (ok) {
      const removed = captured.removed;
      showToast({
        message: 'Etkinlik silindi.',
        tone: 'success',
        action: removed
          ? { label: 'Geri al', onAction: () => { void restoreHandlersRef.current.restoreRemovedCustomEvent(removed, captured.archiveItemId); } }
          : undefined,
      });
    }
    return ok;
  };

  const handleRemoveFixedAnnualEvent = async (eventId: string) => {
    const captured: { removed?: FixedAnnualEvent; archiveItemId?: string } = {};
    const ok = await runCalendarMutation(
      async () => {
        const result = await removeFixedAnnualEventWithDetails(eventId);
        captured.removed = result.removed;
        captured.archiveItemId = result.archiveItemId;
      },
      {
        errorMessage: 'Sabit tarih silinirken bir sorun oluştu.',
      }
    );
    if (ok) {
      const removed = captured.removed;
      showToast({
        message: 'Sabit tarih silindi.',
        tone: 'success',
        action: removed
          ? { label: 'Geri al', onAction: () => { void restoreHandlersRef.current.restoreRemovedFixedAnnualEvent(removed, captured.archiveItemId); } }
          : undefined,
      });
    }
    return ok;
  };

  const applyRecurringSeriesScope = async (scope: RecurringSeriesActionScope) => {
    if (!seriesActionState) return;
    const sourceEvent = customEvents.find((event) => event.id === seriesActionState.eventId);
    if (!sourceEvent?.recurrence?.json) {
      closeSeriesActionDialog();
      return;
    }
    const { mode, occurrenceDate } = seriesActionState;

    if (mode === 'edit') {
      closeSeriesActionDialog();
      if (scope === 'all' || (scope === 'following' && occurrenceDate <= sourceEvent.date)) {
        startEditingCustomEvent(sourceEvent);
        return null;
      }

      if (scope === 'single') {
        // Nothing is written yet: the detach (new event + exdate) happens on Save.
        const detachedEvent = buildDetachedOccurrenceEvent(sourceEvent, occurrenceDate);
        startEditingCustomEvent(detachedEvent, { scope: 'single', sourceEventId: sourceEvent.id, occurrenceDate, baseEvent: detachedEvent });
        return null;
      }

      const followingRecurrence = buildSeriesFollowingRecurrence(sourceEvent, occurrenceDate);
      if (!followingRecurrence) {
        startEditingCustomEvent(sourceEvent);
        return null;
      }
      const span = getRecurringOccurrenceSpanDays(sourceEvent);
      const splitEvent: CustomEvent = {
        ...sourceEvent,
        id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        date: occurrenceDate,
        endDate: span ? addCalendarDays(occurrenceDate, span) : undefined,
        recurrence: followingRecurrence,
      };
      // The split is written on Save (savePendingSeriesEdit), in one transaction.
      startEditingCustomEvent(splitEvent, { scope: 'following', sourceEventId: sourceEvent.id, occurrenceDate, baseEvent: splitEvent });
      return null;
    }

    // ---- delete: every path archives what it removes and offers "Geri al" ----
    const snapshot = sourceEvent;
    if (scope === 'all' || (scope === 'following' && occurrenceDate <= sourceEvent.date)) {
      const archiveItemId = archiveCalendarEvent(snapshot);
      let storedCopy: CustomEvent | undefined;
      await persistCustomEvents((prev) => {
        storedCopy = prev.find((event) => event.id === sourceEvent.id) || storedCopy;
        return prev.filter((event) => event.id !== sourceEvent.id);
      });
      closeSeriesActionDialog();
      const removed = storedCopy || snapshot;
      return {
        message: 'Tüm seri silindi.',
        undo: () => { void restoreHandlersRef.current.restoreRemovedCustomEvent(removed, archiveItemId); },
      };
    }

    if (scope === 'single') {
      const archiveItemId = archiveCalendarEvent(buildDetachedOccurrenceEvent(sourceEvent, occurrenceDate));
      await persistCustomEvents((prev) => prev.map((event) => {
        if (event.id !== sourceEvent.id || !event.recurrence?.json) return event;
        const nextExdates = uniqSortedIsoDates([...(event.recurrence.exdates || []), occurrenceDate]);
        return { ...event, recurrence: buildRecurrenceWithExdates(event.date, event.recurrence.json as EventRecurrenceJson, nextExdates) };
      }));
      closeSeriesActionDialog();
      return {
        message: 'Bu tarih seriden kaldırıldı.',
        undo: () => { void restoreSeriesOccurrence(sourceEvent.id, occurrenceDate, archiveItemId); },
      };
    }

    // "This and following": archive the removed tail as its own series, keep the head.
    const followingRecurrence = buildSeriesFollowingRecurrence(sourceEvent, occurrenceDate);
    const span = getRecurringOccurrenceSpanDays(sourceEvent);
    const archiveItemId = archiveCalendarEvent(followingRecurrence
      ? {
        ...sourceEvent,
        id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        date: occurrenceDate,
        endDate: span ? addCalendarDays(occurrenceDate, span) : undefined,
        recurrence: followingRecurrence,
      }
      : sourceEvent);
    let storedCopy: CustomEvent | undefined;
    await persistCustomEvents((prev) => {
      const current = prev.find((event) => event.id === sourceEvent.id);
      storedCopy = current || storedCopy;
      if (!current) return prev;
      const leadingRecurrence = buildSeriesBeforeRecurrence(current, occurrenceDate);
      if (!leadingRecurrence) return prev.filter((event) => event.id !== sourceEvent.id);
      return prev.map((event) => (event.id === sourceEvent.id ? { ...event, recurrence: leadingRecurrence } : event));
    });
    closeSeriesActionDialog();
    const original = storedCopy || snapshot;
    return {
      message: 'Seçilen tarih ve sonrası silindi.',
      undo: () => { void restoreCustomEventSnapshot(original, archiveItemId); },
    };
  };

  const handleRecurringSeriesScope = async (scope: RecurringSeriesActionScope) => {
    if (!seriesActionState) return false;
    const isEdit = seriesActionState.mode === 'edit';
    const captured: { result?: { message: string; undo: () => void } | null } = {};
    const ok = await runCalendarMutation(
      async () => {
        captured.result = await applyRecurringSeriesScope(scope);
      },
      {
        errorMessage: isEdit
          ? 'Yinelenen etkinlik açılırken bir sorun oluştu.'
          : 'Yinelenen etkinlik silinirken bir sorun oluştu.',
      }
    );
    const result = captured.result;
    if (ok && result) {
      showToast({ message: result.message, tone: 'success', action: { label: 'Geri al', onAction: result.undo } });
    }
    return ok;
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
  const weekDays = useMemo(() => {
    const weekStart = getWeekStartIso(selectedDate);
    return Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index));
  }, [selectedDate]);

  useEffect(() => {
    const relevantDates = Array.from(new Set([...monthDays.map((cell) => cell.date), ...weekDays, selectedDate])).sort((a, b) => a.localeCompare(b));
    const nextMap = new Map<string, VisibleCalendarEvent[]>();
    relevantDates.forEach((date) => nextMap.set(date, []));

    const rangeStart = relevantDates[0] || selectedDate;
    const rangeEnd = relevantDates[relevantDates.length - 1] || selectedDate;

    customEvents.forEach((event) => {
      // Recurring events with an endDate show every occurrence over its (endDate - date) day span.
      let hits: ReturnType<typeof getEventDateHitsBetween> = [];
      try {
        hits = getEventDateHitsBetween(event, rangeStart, rangeEnd);
      } catch (error) {
        console.warn('Takvim etkinliği okunamadı.', event.id, error);
      }
      hits.forEach(({ date, occurrenceDate, occurrenceEndDate }) => {
        if (!nextMap.has(date)) return;
        const isRecurring = Boolean(event.recurrence?.json);
        const item: VisibleCalendarEvent = {
          ...event,
          id: isRecurring ? `${event.id}-${occurrenceDate}` : event.id,
          date: occurrenceDate,
          endDate: occurrenceEndDate > occurrenceDate ? occurrenceEndDate : undefined,
          sourceEventId: event.id,
          occurrenceDate,
          isRecurringInstance: isRecurring,
        };
        nextMap.set(date, [...(nextMap.get(date) || []), item]);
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
  }, [customEvents, monthDays, selectedDate, weekDays]);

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

  const selectedDayBuiltInEvents = (builtInEventsByDate.get(selectedDate) || [])
    .filter((event) => uiPrefs.layers[event.source === 'Hafta' ? 'specialWeeks' : 'specialDays'] !== false);
  const seriesActionEvent = useMemo(
    () => (seriesActionState ? customEvents.find((event) => event.id === seriesActionState.eventId) || null : null),
    [customEvents, seriesActionState]
  );

  const isLayerVisible = (layer: TakvimLayerKey) => uiPrefs.layers[layer] !== false;

  // Every entry of every relevant day (month grid + selected day), BEFORE layer filtering.
  const allDayItemsByDate = useMemo(() => {
    const map = new Map<string, TakvimDayItem[]>();
    const dates = Array.from(new Set([...monthDays.map((cell) => cell.date), ...weekDays, selectedDate]));
    const dateSet = new Set(dates);
    dates.forEach((date) => map.set(date, []));
    const push = (date: string, item: TakvimDayItem) => {
      if (!dateSet.has(date)) return;
      map.get(date)!.push(item);
    };
    visibleCustomEventsByDate.forEach((events, date) => {
      events.forEach((event) => {
        const collectionId = isCalendarCollectionId(event.collectionId) ? event.collectionId : 'personal';
        const allDay = isAllDayEventValue(event.time, event.allDay);
        const isMultiDay = Boolean(event.endDate && event.endDate > event.occurrenceDate);
        push(date, {
          key: `custom-${event.id}-${date}`,
          kind: 'custom',
          layer: collectionId,
          title: event.title,
          description: event.description,
          sourceLabel: getCalendarCollectionLabel(collectionId),
          chipClassName: getCalendarCollectionChipClassName(collectionId),
          dotClassName: getCalendarCollectionChipClassName(collectionId).replace('chip ', ''),
          timeLabel: isMultiDay && allDay
            ? formatDateRangeTurkish(event.occurrenceDate, event.endDate!)
            : getCustomEventTimeLabel(event.time, event.endTime, event.allDay),
          allDay,
          sortKey: `0-${getCustomEventTimeSortKey(event.time, event.endTime, event.allDay)}-${event.title}`,
          recurring: Boolean(event.recurrence?.json),
          recurrenceLabel: event.recurrence?.label,
          event,
        });
      });
    });
    googleEvents.forEach((event) => {
      push(event.date, {
        key: `google-${event.id}`,
        kind: 'google',
        layer: 'google',
        title: event.title,
        sourceLabel: 'Google',
        chipClassName: getSourceChipClassName('Google'),
        dotClassName: 'chip-google',
        timeLabel: 'Resmî tatil',
        allDay: true,
        sortKey: `1-${event.title}`,
      });
    });
    dates.forEach((date) => {
      fixedAnnualEvents
        .filter((event) => fixedEventMatchesDate(event, date))
        .forEach((event) => {
          push(date, {
            key: `fixed-${event.id}-${date}`,
            kind: 'fixed',
            layer: 'fixed',
            title: getFixedEventDisplayTitle(event.title, event.type),
            description: event.description,
            sourceLabel: getFixedEventTypeLabel(event.type),
            chipClassName: getFixedEventChipClassName(event.type),
            dotClassName: getFixedEventChipClassName(event.type).replace('chip ', ''),
            timeLabel: event.month === '02' && event.day === '29' && date.slice(5) === '02-28' ? 'Yıllık • 29 Şubat (bu yıl 28 Şubat)' : 'Yıllık sabit tarih',
            allDay: true,
            sortKey: `2-${event.title}`,
            fixed: event,
          });
        });
    });
    editableBuiltInSpecialEvents.forEach((event) => {
      expandBuiltInSpecialEventToDates(event).forEach((date) => {
        push(date, {
          key: `built-${event.id}-${date}`,
          kind: 'builtIn',
          layer: event.source === 'Hafta' ? 'specialWeeks' : 'specialDays',
          title: event.title,
          sourceLabel: event.source,
          chipClassName: getSourceChipClassName(event.source),
          dotClassName: getSourceChipClassName(event.source).replace('chip ', ''),
          timeLabel: event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : event.source,
          allDay: true,
          sortKey: `3-${event.title}`,
          builtIn: event,
        });
      });
    });
    map.forEach((items, date) => {
      map.set(date, [...items].sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'tr')));
    });
    return map;
  }, [editableBuiltInSpecialEvents, fixedAnnualEvents, googleEvents, monthDays, selectedDate, visibleCustomEventsByDate, weekDays]);

  const dayItemsByDate = useMemo(() => {
    const map = new Map<string, TakvimDayItem[]>();
    allDayItemsByDate.forEach((items, date) => {
      map.set(date, items.filter((item) => uiPrefs.layers[item.layer] !== false));
    });
    return map;
  }, [allDayItemsByDate, uiPrefs.layers]);

  // Legacy shape (title + source label) for the month grid lines.
  const eventMap = useMemo(() => {
    const map = new Map<string, Array<{ title: string; source: string }>>();
    dayItemsByDate.forEach((items, date) => {
      map.set(date, items.map((item) => ({ title: item.title, source: item.sourceLabel })));
    });
    return map;
  }, [dayItemsByDate]);

  const selectedDayItems = dayItemsByDate.get(selectedDate) || [];
  const selectedDayHiddenCount = (allDayItemsByDate.get(selectedDate) || []).length - selectedDayItems.length;
  const selectedDayEvents = selectedDayItems.flatMap((item) => (item.event ? [item.event] : []));
  const selectedDayGoogleEvents = googleEvents.filter((item) => item.date === selectedDate && isLayerVisible('google'));
  const selectedDayFixedEvents = selectedDayItems.flatMap((item) => (item.fixed ? [item.fixed] : []));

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
        // Ongoing occurrence (per-occurrence span) or the next one.
        const nextOccurrence = getNextOrOngoingOccurrence(event, todayDateKey)?.start;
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

      // Multi-day events that started earlier but still run today stay in the list.
      if ((event.endDate && event.endDate > event.date ? event.endDate : event.date) < todayDateKey) return;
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

  // Deep links while the page is already open (e.g. clicking a reminder notification).
  const lastQueryDateRef = useRef(queryDate);
  useEffect(() => {
    const nextQueryDate = parseQueryDate(routeLocation.search);
    if (!nextQueryDate || nextQueryDate === lastQueryDateRef.current) return;
    lastQueryDateRef.current = nextQueryDate;
    syncSelectedDate(nextQueryDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeLocation.search]);

  // ---------- views, navigation, layers ----------
  const viewMode = uiPrefs.view;
  const setViewMode = (view: TakvimViewMode) => {
    setUiPrefs((prev) => ({ ...prev, view }));
    // Week / day views follow the selected day: bring the month data along with it.
    if (view === 'week' || view === 'day') syncSelectedDate(selectedDate);
  };
  const toggleLayer = (layer: TakvimLayerKey) => {
    setUiPrefs((prev) => ({ ...prev, layers: { ...prev.layers, [layer]: !(prev.layers[layer] !== false) } }));
  };
  const toggleWeekNumbers = () => setUiPrefs((prev) => ({ ...prev, showWeekNumbers: !prev.showWeekNumbers }));
  const hiddenLayerCount = (Object.keys(uiPrefs.layers) as TakvimLayerKey[]).filter((key) => uiPrefs.layers[key] === false).length;

  const goToAdjacentPeriod = (direction: -1 | 1) => {
    if (viewMode === 'month') {
      setDisplayMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + direction, 1));
      return;
    }
    if (viewMode === 'week') {
      syncSelectedDate(addCalendarDays(selectedDate, 7 * direction));
      return;
    }
    if (viewMode === 'day') syncSelectedDate(addCalendarDays(selectedDate, direction));
  };
  const goToPreviousPeriod = () => goToAdjacentPeriod(-1);
  const goToNextPeriod = () => goToAdjacentPeriod(1);

  const periodTitle = (() => {
    if (viewMode === 'week') {
      const start = weekDays[0];
      const end = weekDays[6];
      const startDate = getCalendarDateObject(start);
      const endDate = getCalendarDateObject(end);
      const sameMonth = start.slice(0, 7) === end.slice(0, 7);
      return sameMonth
        ? `${startDate.getDate()}–${endDate.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}`
        : `${startDate.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} – ${endDate.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    if (viewMode === 'day') {
      return getCalendarDateObject(selectedDate).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (viewMode === 'agenda') return 'Yaklaşanlar';
    return displayMonth.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  })();

  // ---------- "Yaklaşanlar" (agenda view) ----------
  const agendaItems = useMemo(() => {
    const horizon = addCalendarDays(todayDateKey, 400);
    const items: TakvimAgendaItem[] = [];
    customEvents.forEach((event) => {
      let occurrence: { start: string; end: string } | null = null;
      try {
        occurrence = getNextOrOngoingOccurrence(event, todayDateKey);
      } catch {
        occurrence = null;
      }
      if (!occurrence || occurrence.start > horizon) return;
      const collectionId = isCalendarCollectionId(event.collectionId) ? event.collectionId : 'personal';
      const allDay = isAllDayEventValue(event.time, event.allDay);
      items.push({
        key: `custom-${event.id}`,
        kind: 'custom',
        layer: collectionId,
        title: event.title,
        description: event.description,
        start: occurrence.start,
        end: occurrence.end,
        timeLabel: allDay
          ? (occurrence.end > occurrence.start ? formatDateRangeTurkish(occurrence.start, occurrence.end) : ALL_DAY_EVENT_LABEL)
          : getCustomEventTimeLabel(event.time, event.endTime, event.allDay),
        chipLabel: getCalendarCollectionLabel(collectionId),
        chipClassName: getCalendarCollectionChipClassName(collectionId),
        recurring: Boolean(event.recurrence?.json),
        recurrenceLabel: event.recurrence?.label,
        eventId: event.id,
        occurrenceDate: occurrence.start,
      });
    });
    fixedAnnualEvents.forEach((event) => {
      const nextDate = getNextFixedAnnualEventDate(String(event.month), String(event.day), todayDateKey);
      items.push({
        key: `fixed-${event.id}`,
        kind: 'fixed',
        layer: 'fixed',
        title: getFixedEventDisplayTitle(event.title, event.type),
        description: event.description,
        start: nextDate,
        end: nextDate,
        timeLabel: 'Yıllık sabit tarih',
        chipLabel: getFixedEventTypeLabel(event.type),
        chipClassName: getFixedEventChipClassName(event.type),
        recurring: false,
        eventId: event.id,
        fixed: event,
      });
    });
    const seenBuiltIn = new Set<string>();
    editableBuiltInSpecialEvents.forEach((event) => {
      const end = event.endDate && event.endDate > event.date ? event.endDate : event.date;
      if (end < todayDateKey || event.date > horizon || seenBuiltIn.has(event.sourceId)) return;
      seenBuiltIn.add(event.sourceId);
      items.push({
        key: `built-${event.id}`,
        kind: 'builtIn',
        layer: event.source === 'Hafta' ? 'specialWeeks' : 'specialDays',
        title: event.title,
        start: event.date,
        end,
        timeLabel: end > event.date ? formatDateRangeTurkish(event.date, end) : event.source,
        chipLabel: event.source,
        chipClassName: getSourceChipClassName(event.source),
        recurring: false,
      });
    });
    googleEvents.forEach((event) => {
      if (event.date < todayDateKey) return;
      items.push({
        key: `google-${event.id}`,
        kind: 'google',
        layer: 'google',
        title: event.title,
        start: event.date,
        end: event.date,
        timeLabel: 'Resmî tatil',
        chipLabel: 'Google',
        chipClassName: getSourceChipClassName('Google'),
        recurring: false,
      });
    });
    const effectiveStart = (item: TakvimAgendaItem) => (item.start < todayDateKey ? todayDateKey : item.start);
    return items.sort((a, b) => effectiveStart(a).localeCompare(effectiveStart(b)) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'tr'));
  }, [customEvents, editableBuiltInSpecialEvents, fixedAnnualEvents, googleEvents, todayDateKey]);

  const normalizedAgendaSearch = agendaSearch.trim().toLocaleLowerCase('tr-TR');
  const filteredAgendaItems = agendaItems.filter((item) => {
    if (uiPrefs.layers[item.layer] === false) return false;
    if (!normalizedAgendaSearch) return true;
    return `${item.title}\n${item.description || ''}`.toLocaleLowerCase('tr-TR').includes(normalizedAgendaSearch);
  });
  const agendaDayGroups = (() => {
    const groups: Array<{ date: string; label: string; items: TakvimAgendaItem[] }> = [];
    filteredAgendaItems.slice(0, agendaVisibleLimit).forEach((item) => {
      const date = item.start < todayDateKey ? todayDateKey : item.start;
      let group = groups[groups.length - 1];
      if (!group || group.date !== date) {
        const diff = getCalendarDayDiff(todayDateKey, date);
        const weekday = getCalendarDateObject(date).toLocaleDateString('tr-TR', { weekday: 'long' });
        const label = diff === 0 ? `Bugün • ${formatDateTurkish(date)}` : diff === 1 ? `Yarın • ${formatDateTurkish(date)}` : `${formatDateTurkish(date)} • ${weekday}`;
        group = { date, label, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    });
    return groups;
  })();
  const showMoreAgendaItems = () => setAgendaVisibleLimit((value) => value + 60);

  // ---------- .ics export / import ----------
  const exportIcs = () => {
    try {
      const content = buildIcsCalendar(customEvents, fixedAnnualEvents);
      const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `takvim-${todayDateKey}.ics`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast({ message: `${customEvents.length} etkinlik ve ${fixedAnnualEvents.length} sabit tarih .ics olarak indirildi.`, tone: 'success' });
    } catch (error) {
      console.error(error);
      showToast({ message: '.ics dosyası oluşturulamadı.', tone: 'error' });
    }
  };

  const handleIcsFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) {
        showToast({ message: '.ics dosyası çok büyük (en fazla 5 MB).', tone: 'error' });
        return;
      }
      const text = await file.text();
      const parsed = parseIcsCalendar(text);
      if (!parsed.customEvents.length && !parsed.fixedEvents.length) {
        showToast({ message: 'Dosyada içe aktarılabilecek etkinlik bulunamadı.', tone: 'error' });
        return;
      }
      setImportPreview({ fileName: file.name, plan: planIcsImport(parsed, customEvents, fixedAnnualEvents) });
    } catch (error) {
      console.error(error);
      showToast({ message: '.ics dosyası okunamadı.', tone: 'error' });
    }
  };

  const undoIcsImport = (customIds: string[], fixedIds: string[]) => runUndo(
    async () => {
      if (customIds.length) {
        const ids = new Set(customIds);
        await persistCustomEventsStandalone(undoUid, (prev) => prev.filter((event) => !ids.has(event.id)));
      }
      if (fixedIds.length) {
        const ids = new Set(fixedIds);
        await persistFixedAnnualEventsStandalone(undoUid, (prev) => prev.filter((event) => !ids.has(event.id)));
      }
    },
    'İçe aktarma geri alındı.',
    'İçe aktarma geri alınırken bir sorun oluştu.'
  );

  const confirmIcsImport = async () => {
    if (!importPreview || importPending) return;
    const { plan } = importPreview;
    setImportPending(true);
    let addedCustomIds: string[] = [];
    let addedFixedIds: string[] = [];
    try {
      if (plan.customEvents.length) {
        // Duplicates are re-checked against the freshest stored list inside the transaction.
        await persistCustomEvents((prev) => {
          const keys = new Set(prev.map(getCustomEventDuplicateKey));
          const ids = new Set(prev.map((event) => event.id));
          const fresh = plan.customEvents.filter((event) => !ids.has(event.id) && !keys.has(getCustomEventDuplicateKey(event)));
          addedCustomIds = fresh.map((event) => event.id);
          return [...fresh, ...prev];
        });
      }
      if (plan.fixedEvents.length) {
        await persistFixedAnnualEvents((prev) => {
          const keys = new Set(prev.map(getFixedEventDuplicateKey));
          const ids = new Set(prev.map((event) => event.id));
          let hasMyBirthday = prev.some((event) => event.type === 'myBirthday');
          const fresh: FixedAnnualEvent[] = [];
          plan.fixedEvents.forEach((event) => {
            if (ids.has(event.id) || keys.has(getFixedEventDuplicateKey(event))) return;
            let next = event;
            if (event.type === 'myBirthday') {
              if (hasMyBirthday) {
                if (!event.title.trim()) return;
                next = { ...event, type: 'birthday' };
              } else {
                hasMyBirthday = true;
              }
            }
            fresh.push(next);
          });
          addedFixedIds = fresh.map((event) => event.id);
          return [...fresh, ...prev];
        });
      }
      setImportPreview(null);
      const customIds = addedCustomIds;
      const fixedIds = addedFixedIds;
      showToast({
        message: `${customIds.length} etkinlik ve ${fixedIds.length} sabit tarih içe aktarıldı.`,
        tone: 'success',
        action: customIds.length || fixedIds.length
          ? { label: 'Geri al', onAction: () => { void undoIcsImport(customIds, fixedIds); } }
          : undefined,
      });
    } catch (error) {
      console.error(error);
      showToast({ message: 'İçe aktarma sırasında bir sorun oluştu; mevcut kayıtların korunuyor.', tone: 'error' });
    } finally {
      setImportPending(false);
    }
  };

  return {
    viewMode, setViewMode, uiPrefs, toggleLayer, toggleWeekNumbers, hiddenLayerCount, layersPanelOpen, setLayersPanelOpen,
    goToPreviousPeriod, goToNextPeriod, periodTitle, weekDays, dayItemsByDate, selectedDayItems, selectedDayHiddenCount,
    agendaSearch, setAgendaSearch, filteredAgendaItems, agendaDayGroups, showMoreAgendaItems, agendaVisibleLimit,
    exportIcs, handleIcsFileSelected, importPreview, setImportPreview, importPending, confirmIcsImport,
    pendingSeriesEdit, discardCalendarPanel, changeEventTimeMode, recurrenceBlocksEndDate, selectRecurrencePreset, applyCustomRecurrence,
    isAddFormOpen,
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
    calendarMutationPending, setCalendarMutationPending, setCalendarMutationStatus,
    setGoogleCalendarStatus, builtInEditingItem, setBuiltInEditingItem,
    builtInEditSource, setBuiltInEditSource, builtInEditTitle, setBuiltInEditTitle,
    builtInEditDateInput, setBuiltInEditDateInput, builtInEditEndDateInput, setBuiltInEditEndDateInput,
    browserNotificationPermission, setBrowserNotificationPermission,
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
