import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  getDailyStableIndex, pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates
} from '../app/shared';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';

export function TakvimPage() {
  const calendarDraft = useMemo(
    () => loadJson<Partial<{ eventTitle: string; eventTime: string; eventKind: 'normal' | 'fixed'; fixedType: 'birthday' | 'myBirthday' | 'other' }>>(CALENDAR_DRAFT_KEY, {}),
    []
  );
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey());
  const [displayMonth, setDisplayMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [eventTitle, setEventTitle] = useState(() => calendarDraft.eventTitle || '');
  const [eventTime, setEventTime] = useState(() => calendarDraft.eventTime || '');
  const [eventKind, setEventKind] = useState<'normal' | 'fixed'>(() => calendarDraft.eventKind || 'normal');
  const [fixedType, setFixedType] = useState<'birthday' | 'myBirthday' | 'other'>(() => calendarDraft.fixedType || 'other');
  const [calendarAction, setCalendarAction] = useState<'event' | null>(null);
  const [showDatesList, setShowDatesList] = useState(false);
  const [editingDateId, setEditingDateId] = useState('');
  const [editingDateKind, setEditingDateKind] = useState<'normal' | 'fixed' | null>(null);
  const [editingDateValue, setEditingDateValue] = useState(getTodayDateKey());
  const [editingTitle, setEditingTitle] = useState('');
  const [editingTime, setEditingTime] = useState('');
  const [editingFixedType, setEditingFixedType] = useState<'birthday' | 'myBirthday' | 'other'>('other');
  const [customEvents, setCustomEvents] = useState<CustomEvent[]>(() => loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []));
  const [fixedAnnualEvents, setFixedAnnualEvents] = useState<FixedAnnualEvent[]>(() => loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []));
  const [googleEvents, setGoogleEvents] = useState<Array<{ id: string; date: string; title: string }>>([]);

  useEffect(() => saveJson(CUSTOM_EVENTS_KEY, customEvents), [customEvents]);
  useEffect(() => saveJson(FIXED_ANNUAL_EVENTS_KEY, fixedAnnualEvents), [fixedAnnualEvents]);
  useEffect(() => {
    saveJson(CALENDAR_DRAFT_KEY, { eventTitle, eventTime, eventKind, fixedType });
  }, [eventKind, eventTime, eventTitle, fixedType]);
  useEffect(() => {
    const loadGoogleEvents = async () => {
      if (!GOOGLE_CALENDAR_API_URL) return;
      const year = displayMonth.getFullYear();
      const month = displayMonth.getMonth();
      const start = new Date(year, month, 1).toISOString();
      const end = new Date(year, month + 3, 0, 23, 59, 59).toISOString();
      const params = new URLSearchParams({ calendarId: TURKISH_HOLIDAYS_CALENDAR_ID, timeMin: start, timeMax: end });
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
  }, [displayMonth]);

  const selectedDayEvents = customEvents
    .filter((item) => item.date === selectedDate)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const selectedDayGoogleEvents = googleEvents.filter((item) => item.date === selectedDate);
  const selectedDayFixedEvents = fixedAnnualEvents.filter(
    (item) => item.month === selectedDate.slice(5, 7) && item.day === selectedDate.slice(8, 10)
  );
  const hasMyBirthdayEvent = fixedAnnualEvents.some((event) => event.type === 'myBirthday');

  const addCustomEvent = () => {
    const title = eventTitle.trim();
    if (!title) return false;
    const normalizedTime = eventTime.trim();
    const validTime = normalizedTime ? (isValidHourMinute(normalizedTime) ? normalizedTime : undefined) : undefined;
    if (normalizedTime && !validTime) return false;
    setCustomEvents((prev) => [
      { id: `event-${Date.now()}`, date: selectedDate, title, time: validTime, isImportant: false },
      ...prev,
    ]);
    setEventTitle('');
    setEventTime('');
    return true;
  };

  const addFixedEvent = () => {
    const title = eventTitle.trim();
    if (fixedType === 'myBirthday' && hasMyBirthdayEvent) return false;
    if ((fixedType === 'birthday' || fixedType === 'other') && !title) return false;
    const month = selectedDate.slice(5, 7);
    const day = selectedDate.slice(8, 10);
    setFixedAnnualEvents((prev) => [
      {
        id: `fixed-${Date.now()}`,
        title,
        month,
        day,
        type: fixedType,
      },
      ...prev,
    ]);
    setEventTitle('');
    setFixedType('other');
    return true;
  };

  const startEditingCustomEvent = (event: CustomEvent) => {
    setEditingDateId(event.id);
    setEditingDateKind('normal');
    setEditingDateValue(event.date);
    setEditingTitle(event.title);
    setEditingTime(event.time || '');
    setEditingFixedType('other');
  };

  const startEditingFixedEvent = (event: FixedAnnualEvent) => {
    setEditingDateId(event.id);
    setEditingDateKind('fixed');
    setEditingDateValue(`${new Date().getFullYear()}-${event.month.padStart(2, '0')}-${event.day.padStart(2, '0')}`);
    setEditingTitle(event.title);
    setEditingTime('');
    setEditingFixedType(event.type || 'other');
  };

  const cancelEditingDate = () => {
    setEditingDateId('');
    setEditingDateKind(null);
    setEditingDateValue(getTodayDateKey());
    setEditingTitle('');
    setEditingTime('');
    setEditingFixedType('other');
  };

  const saveEditingDate = () => {
    const title = editingTitle.trim();
    if (!editingDateId || !editingDateKind) return;
    if (editingDateKind === 'normal') {
      if (!title) return;
      const normalizedTime = editingTime.trim();
      const validTime = normalizedTime ? (isValidHourMinute(normalizedTime) ? normalizedTime : undefined) : undefined;
      if (normalizedTime && !validTime) return;
      setCustomEvents((prev) => prev.map((event) => (event.id === editingDateId ? { ...event, date: editingDateValue, title, time: validTime } : event)));
      cancelEditingDate();
      return;
    }
    if (editingFixedType === 'myBirthday' && fixedAnnualEvents.some((event) => event.type === 'myBirthday' && event.id !== editingDateId)) return;
    if ((editingFixedType === 'birthday' || editingFixedType === 'other') && !title) return;
    const month = editingDateValue.slice(5, 7);
    const day = editingDateValue.slice(8, 10);
    setFixedAnnualEvents((prev) => prev.map((event) => (event.id === editingDateId ? { ...event, title, month, day, type: editingFixedType } : event)));
    cancelEditingDate();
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

  const builtInSpecialEvents = useMemo(() => {
    const visibleYears = monthDays.map((cell) => Number(cell.date.slice(0, 4)));
    const todayYear = Number(getTodayDateKey().slice(0, 4));
    return resolveBuiltInSpecialDaysForYears([...visibleYears, todayYear, todayYear + 1]);
  }, [monthDays]);

  const builtInEventsByDate = useMemo(() => {
    const map = new Map<string, Array<{ id: string; title: string; source: string }>>();
    builtInSpecialEvents.forEach((event) => {
      map.set(event.date, [...(map.get(event.date) || []), { id: event.id, title: event.title, source: event.source }]);
    });
    return map;
  }, [builtInSpecialEvents]);

  const selectedDayBuiltInEvents = builtInEventsByDate.get(selectedDate) || [];

  const eventMap = useMemo(() => {
    const map = new Map<string, Array<{ title: string; source: string }>>();
    customEvents.forEach((event) => {
      map.set(event.date, [...(map.get(event.date) || []), { title: event.title, source: 'Normal' }]);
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
    builtInSpecialEvents.forEach((event) => {
      map.set(event.date, [...(map.get(event.date) || []), { title: event.title, source: event.source }]);
    });
    return map;
  }, [builtInSpecialEvents, customEvents, fixedAnnualEvents, googleEvents, monthDays]);

  const allDatesList = useMemo(
    () => [
      ...customEvents.map((event) => ({
        id: event.id,
        kind: 'normal' as const,
        title: event.title,
        dateLabel: formatDateTurkish(event.date),
        dateValue: event.date,
        time: event.time || '',
      })),
      ...fixedAnnualEvents.map((event) => ({
        id: event.id,
        kind: 'fixed' as const,
        title: getFixedEventDisplayTitle(event.title, event.type),
        dateLabel: `Her yıl ${event.day.padStart(2, '0')}.${event.month.padStart(2, '0')}`,
        dateValue: `${new Date().getFullYear()}-${event.month.padStart(2, '0')}-${event.day.padStart(2, '0')}`,
        type: event.type || 'other',
      })),
    ].sort((a, b) => a.dateValue.localeCompare(b.dateValue) || a.title.localeCompare(b.title, 'tr')),
    [customEvents, fixedAnnualEvents]
  );

  const todayDateKey = getTodayDateKey();
  const after45DateKey = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const thisYear = new Date().getFullYear();
  const upcomingEvents = useMemo<Array<{ id: string; date: string; endDate?: string; title: string; time: string; source: string }>>(() => {
    const fixedMapped = fixedAnnualEvents.map((event) => ({
      id: `fixed-upcoming-${event.id}`,
      date: `${thisYear}-${event.month.padStart(2, '0')}-${event.day.padStart(2, '0')}`,
      time: '',
      title: getFixedEventDisplayTitle(event.title, event.type),
      source: getFixedEventTypeLabel(event.type),
    }));
    const googleMapped = googleEvents.map((event) => ({
      id: `google-upcoming-${event.id}`,
      date: event.date,
      time: '',
      title: event.title,
      source: 'Google' as const,
    }));
    const builtInMapped = collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([thisYear, thisYear + 1]))
      .filter((event) => event.date <= after45DateKey && (event.endDate || event.date) >= todayDateKey)
      .map((event) => ({
        id: `builtin-upcoming-${event.id}`,
        date: event.date,
        endDate: event.endDate,
        time: '',
        title: event.title,
        source: event.source,
      }));
    return [
      ...customEvents.map((event) => ({ id: event.id, date: event.date, title: event.title, time: event.time || '', source: 'Normal' })),
      ...fixedMapped,
      ...builtInMapped,
      ...googleMapped,
    ]
      .filter((event) => event.date >= todayDateKey && event.date <= after45DateKey)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''))
      .slice(0, 45);
  }, [after45DateKey, customEvents, fixedAnnualEvents, googleEvents, thisYear, todayDateKey]);
  const selectedDayTotal = selectedDayEvents.length + selectedDayGoogleEvents.length + selectedDayFixedEvents.length + selectedDayBuiltInEvents.length;
  const monthlyVisibleEvents = monthDays
    .filter((cell) => cell.isCurrentMonth)
    .reduce((total, cell) => total + (eventMap.get(cell.date)?.length || 0), 0);

  return (
    <section className="calendar-page">
      <p className="muted">Masaüstüne uygun modern görünümle tek seferlik ve sabit etkinlikleri yönet.</p>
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
          <button className="calendar-nav-btn" onClick={() => setDisplayMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))} aria-label="Önceki ay">‹</button>
          <strong>{displayMonth.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</strong>
          <button className="calendar-nav-btn" onClick={() => setDisplayMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))} aria-label="Sonraki ay">›</button>
        </div>
        <div className="row wrap calendar-panel-switches">
          <button className={calendarAction === 'event' ? 'primary-btn' : 'secondary-btn'} onClick={() => setCalendarAction((prev) => (prev === 'event' ? null : 'event'))}>Etkinlik Ekle</button>
        </div>
        {calendarAction ? (
          <div className="calendar-expand-panel">
            <div className="selected-day-label">Seçili Gün: {formatDateTurkish(selectedDate)}</div>
            <div className="row wrap">
              <input className="text-input slim" type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
              <input
                className="text-input slim"
                value={eventTitle}
                onChange={(event) => setEventTitle(event.target.value)}
                placeholder={eventKind === 'fixed' && fixedType === 'birthday' ? 'Kimin doğum günü?' : eventKind === 'fixed' && fixedType === 'myBirthday' ? 'Başlık (isteğe bağlı)' : 'Etkinlik başlığı'}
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
              <button className="primary-btn" onClick={() => {
                const isCreated = eventKind === 'fixed' ? addFixedEvent() : addCustomEvent();
                if (isCreated) setCalendarAction(null);
              }}>
                Ekle
              </button>
            </div>
            {eventKind === 'normal' ? (
              <>
                <div className="selected-day-label">Seçilen Saat: {eventTime || 'Saat seçilmedi (saatsiz etkinlik oluşur)'}</div>
                <div className="calendar-time-controls row wrap">
                  <input
                    className="text-input slim"
                    type="time"
                    step={60}
                    value={eventTime}
                    onChange={(event) => setEventTime(formatHourMinuteInput(event.target.value))}
                  />
                  {eventTime ? <button className="secondary-btn" onClick={() => setEventTime('')}>Saati Temizle</button> : null}
                </div>
                <div className="calendar-time-help">Dakikalı saat girebilirsin. Örn: 09:15</div>
              </>
            ) : null}
          </div>
        ) : null}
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
                onClick={() => {
                  const isSameDay = selectedDate === cell.date;
                  setSelectedDate(cell.date);
                  const nextMonth = new Date(`${cell.date}T00:00:00`);
                  setDisplayMonth(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1));
                  setCalendarAction(isSameDay ? 'event' : null);
                  setEventKind('normal');
                }}
              >
                <span>{cell.day}</span>
                {events.slice(0, 2).map((event, index) => (
                  <small key={`${cell.date}-${event.title}-${index}`} className="calendar-event-line">
                    <span className="calendar-event-title">{event.title}</span>
                    <span className={`${getSourceChipClassName(event.source)} calendar-event-chip`}>{event.source}</span>
                  </small>
                ))}
                {events.length > 2 ? <small>+{events.length - 2} etkinlik</small> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="two-col">
        <div className="card calendar-detail-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calendar" className="tool-icon" /></span><span>Seçili Gün Etkinlikleri</span></h3>
          <div className="list-wrap">
            {selectedDayEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{event.title}</strong>
                  <div className="muted">{event.time || 'Saat belirtilmedi'}</div>
                </div>
                <span className={getSourceChipClassName('Normal')}>Normal Etkinlik</span>
                <button className="danger-btn" onClick={() => setCustomEvents((prev) => prev.filter((item) => item.id !== event.id))}>Sil</button>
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
                  <div className="muted">Uygulama içinde gömülü özel gün</div>
                </div>
                <span className={getSourceChipClassName(event.source)}>{event.source}</span>
              </div>
            ))}
            {selectedDayFixedEvents.map((event) => (
              <div key={event.id} className="list-item">
                <div>
                  <strong>{getFixedEventDisplayTitle(event.title, event.type)}</strong>
                  <div className="muted">Yıllık sabit tarih</div>
                </div>
                <span className={getFixedEventChipClassName(event.type)}>{getFixedEventTypeLabel(event.type)}</span>
                <button className="danger-btn" onClick={() => setFixedAnnualEvents((prev) => prev.filter((item) => item.id !== event.id))}>Sil</button>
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
              {allDatesList.map((event) => {
                const isEditing = editingDateId === event.id;
                return (
                  <div key={`${event.kind}-${event.id}`} className={isEditing ? 'list-item vertical' : 'list-item'}>
                    {isEditing ? (
                      <>
                        <div className="row wrap">
                          <input className="text-input slim" type="date" value={editingDateValue} onChange={(currentEvent) => setEditingDateValue(currentEvent.target.value)} />
                          <input
                            className="text-input slim"
                            value={editingTitle}
                            onChange={(currentEvent) => setEditingTitle(currentEvent.target.value)}
                            placeholder={editingDateKind === 'fixed' && editingFixedType === 'birthday' ? 'Kimin doğum günü?' : editingDateKind === 'fixed' && editingFixedType === 'myBirthday' ? 'Başlık (isteğe bağlı)' : 'Başlık'}
                          />
                          {editingDateKind === 'normal' ? (
                            <input
                              className="text-input slim"
                              type="time"
                              step={60}
                              value={editingTime}
                              onChange={(currentEvent) => setEditingTime(formatHourMinuteInput(currentEvent.target.value))}
                            />
                          ) : (
                            <select className="text-input slim" value={editingFixedType} onChange={(currentEvent) => setEditingFixedType(currentEvent.target.value as 'birthday' | 'myBirthday' | 'other')}>
                              <option value="other">Diğer</option>
                              <option value="birthday">Doğum Günü</option>
                              <option value="myBirthday" disabled={fixedAnnualEvents.some((event) => event.type === 'myBirthday' && event.id !== editingDateId)}>Kendi Doğum Günüm</option>
                            </select>
                          )}
                        </div>
                        <div className="row wrap">
                          <span className={editingDateKind === 'normal' ? getSourceChipClassName('Kişisel') : getFixedEventChipClassName(editingFixedType)}>{editingDateKind === 'normal' ? 'Kişisel' : getFixedEventTypeLabel(editingFixedType)}</span>
                          <button className="primary-btn" onClick={saveEditingDate}>Kaydet</button>
                          <button className="secondary-btn" onClick={cancelEditingDate}>Vazgeç</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <strong>{event.dateLabel}</strong>
                          <div>{event.title}</div>
                          <div className="muted">{event.kind === 'normal' ? (event.time || 'Saat belirtilmedi') : getFixedEventTypeLabel(event.type)}</div>
                        </div>
                        <div className="row wrap">
                          <span className={event.kind === 'normal' ? getSourceChipClassName('Kişisel') : getFixedEventChipClassName(event.type)}>{event.kind === 'normal' ? 'Kişisel' : getFixedEventTypeLabel(event.type)}</span>
                          <button
                            className="secondary-btn"
                            onClick={() => {
                              if (event.kind === 'normal') {
                                const target = customEvents.find((item) => item.id === event.id);
                                if (target) startEditingCustomEvent(target);
                                return;
                              }
                              const target = fixedAnnualEvents.find((item) => item.id === event.id);
                              if (target) startEditingFixedEvent(target);
                            }}
                          >
                            Düzenle
                          </button>
                          <button
                            className="danger-btn"
                            onClick={() => {
                              if (event.kind === 'normal') {
                                setCustomEvents((prev) => prev.filter((item) => item.id !== event.id));
                                return;
                              }
                              setFixedAnnualEvents((prev) => prev.filter((item) => item.id !== event.id));
                            }}
                          >
                            Sil
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
              {allDatesList.length === 0 ? <p className="muted">Henüz tarih yok.</p> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="card">
        <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="clock" className="tool-icon" /></span><span>Yaklaşan Etkinlikler</span></h3>
        <div className="list-wrap">
          {upcomingEvents
            .map((event) => (
              <div key={`upcoming-${event.id}`} className="list-item">
                <div>
                  <strong>{event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : formatDateTimeTurkish(event.date, event.time)}</strong>
                  <div>{event.title}</div>
                </div>
                <span className={getSourceChipClassName(event.source)}>{getSourceChipLabel(event.source)}</span>
              </div>
            ))}
          {upcomingEvents.length === 0 ? <p className="muted">Önümüzdeki 45 günde etkinlik yok.</p> : null}
        </div>
      </div>
    </section>
  );
}
