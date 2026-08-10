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
import type { useTakvimPageController } from './useTakvimPageController';

type TakvimPageViewProps = ReturnType<typeof useTakvimPageController>;

export function TakvimPageView(props: TakvimPageViewProps) {
  const {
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
  } = props;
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
