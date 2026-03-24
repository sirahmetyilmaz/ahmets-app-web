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

export function HomePage() {
  const hourlyScrollRef = useRef<HTMLDivElement | null>(null);
  const hourlyDragStartXRef = useRef(0);
  const hourlyDragStartScrollRef = useRef(0);
  const hourlyDraggingRef = useRef(false);
  const homeDraft = useMemo(
    () =>
      loadJson<Partial<{
        goalInput: string;
        checklistInput: string;
        countdownTitle: string;
        countdownDateTime: string;
        weatherInput: string;
        districtInput: string;
        neighborhoodInput: string;
      }>>(HOME_DRAFT_KEY, {}),
    []
  );
  const [canScrollHourlyLeft, setCanScrollHourlyLeft] = useState(false);
  const [canScrollHourlyRight, setCanScrollHourlyRight] = useState(false);
  const [userName] = useState(() => localStorage.getItem(HOME_USER_NAME_KEY) || 'Ahmet');
  const [goalInput, setGoalInput] = useState(() => homeDraft.goalInput || '');
  const [goals, setGoals] = useState<GoalItem[]>(() => {
    const raw = loadJson<unknown[]>(GOAL_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item, index) => {
        if (typeof item === 'string') {
          return { id: `migrated-${Date.now()}-${index}`, text: item, isPinned: false, createdAt: Date.now() } as GoalItem;
        }
        const typed = item as Partial<GoalItem>;
        if (typeof typed?.text !== 'string' || !typed.text.trim()) return null;
        return {
          id: String(typed.id || `goal-${Date.now()}-${index}`),
          text: typed.text.trim(),
          isPinned: Boolean(typed.isPinned),
          createdAt: typeof typed.createdAt === 'number' ? typed.createdAt : Date.now(),
        } as GoalItem;
      })
      .filter((item): item is GoalItem => item !== null);
  });
  const [checklistInput, setChecklistInput] = useState(() => homeDraft.checklistInput || '');
  const [weeklyChecklist, setWeeklyChecklist] = useState<WeeklyChecklistItem[]>(() => {
    const raw = loadJson<Partial<WeeklyChecklistItem>[]>(WEEKLY_CHECKLIST_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item, index) => {
        if (typeof item?.text !== 'string' || !item.text.trim()) return null;
        return {
          id: String(item.id || `weekly-${Date.now()}-${index}`),
          text: item.text.trim(),
          done: Boolean(item.done),
        } as WeeklyChecklistItem;
      })
      .filter((item): item is WeeklyChecklistItem => item !== null);
  });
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

  useEffect(() => saveJson(GOAL_KEY, goals), [goals]);
  useEffect(() => saveJson(WEEKLY_CHECKLIST_KEY, weeklyChecklist), [weeklyChecklist]);
  useEffect(() => saveJson(COUNTDOWNS_ARRAY_KEY, countdowns), [countdowns]);
  useEffect(() => {
    saveJson(HOME_DRAFT_KEY, {
      goalInput,
      checklistInput,
      countdownTitle,
      countdownDateTime,
      weatherInput,
      districtInput,
      neighborhoodInput,
    });
  }, [checklistInput, countdownDateTime, countdownTitle, districtInput, goalInput, neighborhoodInput, weatherInput]);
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

  const sortedGoals = [...goals].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return b.createdAt - a.createdAt;
  });

  const addGoal = () => {
    const text = goalInput.trim();
    if (!text) return;
    setGoals((prev) => [{ id: `${Date.now()}`, text, isPinned: false, createdAt: Date.now() }, ...prev]);
    setGoalInput('');
  };

  const addChecklist = () => {
    const text = checklistInput.trim();
    if (!text) return;
    setWeeklyChecklist((prev) => [{ id: `weekly-${Date.now()}`, text, done: false }, ...prev]);
    setChecklistInput('');
  };

  const deleteGoal = (goal: GoalItem) => {
    appendArchiveItems(createArchiveItem({
      source: 'goal',
      reason: 'deleted',
      title: goal.text,
      originalId: goal.id,
      payload: goal,
    }));
    setGoals((prev) => prev.filter((item) => item.id !== goal.id));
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

  const todayMin = new Date().toISOString().slice(0, 10);
  const after30 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const upcomingMonthlyEvents = useMemo(() => {
    const customEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, []);
    const fixedEvents = loadJson<FixedAnnualEvent[]>(FIXED_ANNUAL_EVENTS_KEY, []);
    const currentYear = new Date().getFullYear();
    const fixedMapped = fixedEvents.map((event) => ({
      id: `fixed-${event.id}`,
      date: `${currentYear}-${event.month.padStart(2, '0')}-${event.day.padStart(2, '0')}`,
      title: getFixedEventDisplayTitle(event.title, event.type),
      source: getFixedEventTypeLabel(event.type),
      chipLabel: getFixedEventTypeLabel(event.type),
      chipClassName: getSourceChipClassName(getFixedEventTypeLabel(event.type)),
    }));
    const builtInMapped = collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([currentYear, currentYear + 1]))
      .filter((event) => event.date <= after30 && (event.endDate || event.date) >= todayMin)
      .map((event) => ({
        id: `builtin-${event.id}`,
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
      const collectionMeta = getHomeCalendarCollectionMeta(event.collectionId);
      return [{
        id: event.id,
        date: occurrenceDate,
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
      title: event.title,
      source: 'Google' as const,
      chipLabel: 'Google',
      chipClassName: getSourceChipClassName('Google'),
    }));
    return [...customMapped, ...fixedMapped, ...builtInMapped, ...googleMapped]
      .filter((event) => event.date >= todayMin && event.date <= after30)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 20) as UpcomingMonthlyEvent[];
  }, [googleEvents, todayMin, after30]);
  const todaySpecialEvents = useMemo(() => {
    const todayDateKey = getTodayDateKey();
    const customEvents = loadJson<CustomEvent[]>(CUSTOM_EVENTS_KEY, [])
      .filter((event) => event.date === todayDateKey)
      .map((event) => ({
        id: `normal-${event.id}`,
        date: event.date,
        title: event.title,
        time: formatHomeCustomEventTime(event),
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
    const builtInTodayEvents = resolveBuiltInSpecialDaysForYears([new Date().getFullYear()])
      .filter((event) => event.date === todayDateKey)
      .map((event) => ({
        id: `builtin-${event.id}`,
        date: event.date,
        title: event.title,
        time: '',
        source: event.source,
        celebrationText: '',
      }));
    return [...customEvents, ...fixedEvents, ...builtInTodayEvents, ...googleTodayEvents]
      .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'tr'));
  }, [googleEvents]);

  const updateHourlyScrollState = () => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    setCanScrollHourlyLeft(node.scrollLeft > 8);
    setCanScrollHourlyRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 8);
  };

  useEffect(() => {
    updateHourlyScrollState();
  }, [hourlyForecast]);

  const scrollHourlyForecast = (direction: 'left' | 'right') => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    node.scrollBy({ left: direction === 'right' ? 360 : -360, behavior: 'smooth' });
    window.setTimeout(updateHourlyScrollState, 220);
  };
  const locationLabel = buildLocationLabel(weather?.city || weatherInput, weatherDistrict, weatherNeighborhood);
  const completedChecklistCount = weeklyChecklist.filter((item) => item.done).length;
  const pinnedGoalCount = sortedGoals.filter((goal) => goal.isPinned).length;
  const nextCountdown = [...countdowns].sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime())[0] || null;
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
  const nextGoogleEvent = upcomingMonthlyEvents.find((event) => event.source === 'Google' && event.date > todayMin) || null;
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
                <div className="home-hero-special-empty">Bugün için takvimde öne çıkan kayıt görünmüyor.</div>
              )}
            </div>
            <div className="home-hero-metric">
              <span>Bugün odak</span>
              <strong>{sortedGoals.length}</strong>
              <small>{pinnedGoalCount} sabit hedef</small>
            </div>
            <div className="home-hero-metric">
              <span>Checklist</span>
              <strong>{weeklyChecklist.length === 0 ? '0%' : `%${Math.round((completedChecklistCount / weeklyChecklist.length) * 100)}`}</strong>
              <small>{completedChecklistCount} tamamlanan madde</small>
            </div>
            <div className="home-hero-metric">
              <span>Sonraki sayaç</span>
              <strong>{nextCountdown ? getCountdownRemaining(nextCountdown.targetDate) : '--'}</strong>
              <small>{nextCountdown ? nextCountdown.title : 'Aktif geri sayım yok'}</small>
            </div>
            <div className="home-hero-picks">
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
            <div className="home-spotlight-item">
              <span className="home-spotlight-label">Sıradaki kişisel etkinlik</span>
              <div className="home-spotlight-main">
                <strong>{nextPersonalEvent ? nextPersonalEvent.title : 'Yaklaşan kişisel etkinlik yok'}</strong>
                <div className="row wrap">
                  {nextPersonalEvent ? <span className={`${nextPersonalEvent.chipClassName || getSourceChipClassName(nextPersonalEvent.source)} home-spotlight-chip`}>{nextPersonalEvent.chipLabel || getSourceChipLabel(nextPersonalEvent.source)}</span> : null}
                  {nextPersonalEvent?.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                </div>
              </div>
              <small>{nextPersonalEvent ? formatDateRangeTurkish(nextPersonalEvent.date, nextPersonalEvent.endDate) : 'Kendi eklediğiniz normal etkinlikler burada görünür.'}</small>
            </div>
            <div className="home-spotlight-item">
              <span className="home-spotlight-label">Sıradaki yıllık sabit etkinlik</span>
              <div className="home-spotlight-main">
                <strong>{nextFixedAnnualEvent ? nextFixedAnnualEvent.title : 'Yaklaşan yıllık sabit etkinlik yok'}</strong>
                {nextFixedAnnualEvent ? <span className={`${getSourceChipClassName(nextFixedAnnualEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextFixedAnnualEvent.source)}</span> : null}
              </div>
              <small>{nextFixedAnnualEvent ? formatDateTurkish(nextFixedAnnualEvent.date) : 'Diğer, doğum günü ve kendi doğum günü kayıtları burada görünür.'}</small>
            </div>
            <div className="home-spotlight-item">
              <span className="home-spotlight-label">Sıradaki Google etkinliği</span>
              <div className="home-spotlight-main">
                <strong>{nextGoogleEvent ? nextGoogleEvent.title : 'Yaklaşan Google etkinliği yok'}</strong>
                {nextGoogleEvent ? <span className={`${getSourceChipClassName(nextGoogleEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextGoogleEvent.source)}</span> : null}
              </div>
              <small>{nextGoogleEvent ? formatDateTurkish(nextGoogleEvent.date) : 'Google takviminden gelen etkinlikler burada görünür.'}</small>
            </div>
            <div className="home-spotlight-item">
              <span className="home-spotlight-label">Sıradaki özel gün / hafta</span>
              <div className="home-spotlight-main">
                <strong>{nextBuiltInSpecialEvent ? nextBuiltInSpecialEvent.title : 'Yaklaşan özel gün veya hafta yok'}</strong>
                {nextBuiltInSpecialEvent ? <span className={`${getSourceChipClassName(nextBuiltInSpecialEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextBuiltInSpecialEvent.source)}</span> : null}
              </div>
              <small>{nextBuiltInSpecialEvent ? formatDateRangeTurkish(nextBuiltInSpecialEvent.date, nextBuiltInSpecialEvent.endDate) : 'Sistem içi özel gün ve hafta kayıtları burada görünür.'}</small>
            </div>
          </div>
        </div>
      </div>
      <div className="home-overview-grid">
        <div className="home-overview-card">
          <span>Odak hedefleri</span>
          <strong>{sortedGoals.length}</strong>
          <small>{pinnedGoalCount} tanesi sabitlenmiş durumda</small>
        </div>
        <div className="home-overview-card">
          <span>Checklist ilerleme</span>
          <strong>{weeklyChecklist.length === 0 ? '0%' : `%${Math.round((completedChecklistCount / weeklyChecklist.length) * 100)}`}</strong>
          <small>{completedChecklistCount}/{weeklyChecklist.length} madde tamamlandı</small>
        </div>
        <div className="home-overview-card accent">
          <span>Yaklaşan etkinlik</span>
          <strong>{upcomingMonthlyEvents.length}</strong>
          <small>Önümüzdeki 30 gün içindeki kayıtlar</small>
        </div>
      </div>
      <div className="card home-events-card">
        <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calendar" className="tool-icon" /></span><span>30 Gün İçindeki Etkinlikler</span></h3>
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
      <div className="two-col">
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
                    onChange={() => setWeeklyChecklist((prev) => prev.map((check) => check.id === item.id ? { ...check, done: !check.done } : check))}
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
