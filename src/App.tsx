import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from './auth';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from './builtInSpecialDays';
import { auth, firebaseEnabled } from './firebase';
import type { SyncStorageKey } from './syncKeys';

type ToolDefinition = {
  path: string;
  title: string;
  description: string;
  keys: SyncStorageKey[];
  icon: IconName;
};

type IconName =
  | 'home'
  | 'panel'
  | 'calendar'
  | 'translate'
  | 'chat'
  | 'notes'
  | 'volume'
  | 'movie'
  | 'draw'
  | 'books'
  | 'calculator'
  | 'text'
  | 'card'
  | 'clock'
  | 'target'
  | 'check'
  | 'trash'
  | 'spark'
  | 'weather'
  | 'thermo'
  | 'drop'
  | 'wind'
  | 'rain'
  | 'leaf'
  | 'outfit'
  | 'route'
  | 'pin';

const tools: ToolDefinition[] = [
  { path: '/home', title: 'Anasayfa', description: 'Hedefler, checklist ve sayaçlar', keys: ['@HomeScreen:goal', '@HomeScreen:weeklyChecklist', '@HomeScreen:countdownsArray'], icon: 'home' },
  { path: '/takvim', title: 'Takvim', description: 'Takvim olayları ve sabit tarih yönetimi', keys: ['@TakvimScreen:customEvents', '@TakvimScreen:fixedAnnualEvents'], icon: 'calendar' },
  { path: '/ceviri', title: 'Çeviri', description: 'Çeviri geçmişi ve öğrenilen kelimeler', keys: ['@CeviriScreen:learnedWords', '@CeviriScreen:recentSearches'], icon: 'translate' },
  { path: '/ahmetgpt', title: 'AhmetGPT', description: 'Sohbet oturumları ve aktif sohbet bilgisi', keys: ['@AhmetGPT:chats', '@AhmetGPT:currentChatId'], icon: 'chat' },
  { path: '/notdefteri', title: 'Not Defteri', description: 'Notlar ve çöp kutusu kayıtları', keys: ['@AhmetApp:notesArray', '@AhmetApp:notesTrash'], icon: 'notes' },
  { path: '/sinema', title: 'Sinema', description: 'Film listesi yönetimi', keys: ['@Sinema:list'], icon: 'movie' },
  { path: '/kitaplik', title: 'Kitaplık', description: 'Kitaplık verileri', keys: ['@Kitaplik:books'], icon: 'books' },
  { path: '/cekilis', title: 'Çekiliş', description: 'Çekiliş araç durumu', keys: ['@Cekilis:state'], icon: 'draw' },
  { path: '/tts', title: 'Metin Okuma', description: 'TTS metni ve ses ayarları', keys: ['@TtsScreen:text', '@TtsScreen:settings'], icon: 'volume' },
  { path: '/metinanaliz', title: 'Metin Analizi', description: 'Analiz metni', keys: ['@MetinAnaliz:text'], icon: 'text' },
  { path: '/ortalama', title: 'Ortalama', description: 'Vize final ve geçme notu ayarları', keys: ['@OrtalamaApp:vizeYuzde', '@OrtalamaApp:finalYuzde', '@OrtalamaApp:passingAverage', '@OrtalamaApp:minFinalGrade'], icon: 'calculator' },
  { path: '/kredi-karti-asgari', title: 'Kredi Kartı Asgari', description: 'Asgari ödeme aracı verileri', keys: [], icon: 'card' },
  { path: '/kredi-karti-gecikme', title: 'Kredi Kartı Gecikme', description: 'Gecikme faizi aracı verileri', keys: [], icon: 'clock' },
  { path: '/taksitli-nakit-avans', title: 'Taksitli Nakit Avans', description: 'Nakit avans hesap aracı verileri', keys: [], icon: 'card' },
];

function ToolIcon({ name, className }: { name: IconName; className?: string }) {
  const commonProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (name) {
    case 'home':
      return <svg {...commonProps}><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10.5V20h13V10.5" /><path d="M9.5 20v-5h5v5" /></svg>;
    case 'panel':
      return (
        <svg {...commonProps}>
          <rect x="4" y="5" width="16" height="14" rx="4" />
          <path d="M10 6.2v11.6" />
          <path d="M7.2 8.8h.01M7.2 12h.01M7.2 15.2h.01" />
        </svg>
      );
    case 'calendar':
      return <svg {...commonProps}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>;
    case 'translate':
      return <svg {...commonProps}><path d="M5 7h8" /><path d="M9 5v2c0 3-1.8 5.7-4.5 7.3" /><path d="M7 11c.9 1.8 2.5 3.5 4.8 5" /><path d="M14 7h5" /><path d="M16.5 7l3 10" /><path d="M14.8 13h3.4" /></svg>;
    case 'chat':
      return <svg {...commonProps}><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z" /></svg>;
    case 'notes':
      return <svg {...commonProps}><path d="M7 4h8l4 4v12H7z" /><path d="M15 4v4h4" /><path d="M10 13h6M10 17h6" /></svg>;
    case 'volume':
      return <svg {...commonProps}><path d="M5 10v4h4l5 4V6l-5 4z" /><path d="M18 9a4.5 4.5 0 0 1 0 6" /><path d="M20.5 6.5a8 8 0 0 1 0 11" /></svg>;
    case 'movie':
      return <svg {...commonProps}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M7 5l3 14M14 5l3 14M3 10h18" /></svg>;
    case 'draw':
      return <svg {...commonProps}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M3.5 12h17" /><path d="M6.5 6.5l11 11" /></svg>;
    case 'books':
      return <svg {...commonProps}><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h11v17H7a2.5 2.5 0 0 0-2.5 2.5" /><path d="M7 3v17" /><path d="M10 7h5" /></svg>;
    case 'calculator':
      return <svg {...commonProps}><rect x="6" y="3.5" width="12" height="17" rx="2.5" /><path d="M9 8.5h6M9 12.5h2M13 12.5h2M9 16.5h2M13 16.5h2" /></svg>;
    case 'text':
      return <svg {...commonProps}><path d="M4 6h16" /><path d="M8 6v12" /><path d="M12 12h8" /><path d="M12 18h6" /></svg>;
    case 'card':
      return <svg {...commonProps}><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M3 10h18" /><path d="M7 14h4" /></svg>;
    case 'clock':
      return <svg {...commonProps}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5l3 2" /></svg>;
    case 'target':
      return <svg {...commonProps}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" /></svg>;
    case 'check':
      return <svg {...commonProps}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8 12 2.5 2.5L16 9" /></svg>;
    case 'trash':
      return <svg {...commonProps}><path d="M5 7h14" /><path d="M9 7V5h6v2" /><path d="M8 7v11h8V7" /><path d="M11 11v4M13 11v4" /></svg>;
    case 'spark':
      return <svg {...commonProps}><path d="m12 4 1.5 4.5L18 10l-4.5 1.5L12 16l-1.5-4.5L6 10l4.5-1.5z" /></svg>;
    case 'weather':
      return <svg {...commonProps}><path d="M7 18h9.5a3.5 3.5 0 1 0-.7-6.93A5.5 5.5 0 0 0 5.3 9.6 3.7 3.7 0 0 0 7 18" /><path d="M9 7.5 10 5" /><path d="M15 7.5 16 5" /></svg>;
    case 'thermo':
      return <svg {...commonProps}><path d="M10 6a2 2 0 1 1 4 0v7.2a4 4 0 1 1-4 0Z" /><path d="M12 10.5v5" /></svg>;
    case 'drop':
      return <svg {...commonProps}><path d="M12 4.5c2 3 4.5 5.7 4.5 8.3a4.5 4.5 0 1 1-9 0C7.5 10.2 10 7.5 12 4.5Z" /></svg>;
    case 'wind':
      return <svg {...commonProps}><path d="M4 9h10a2 2 0 1 0-2-2" /><path d="M3 13h14a2.5 2.5 0 1 1-2.5 2.5" /><path d="M5 17h8" /></svg>;
    case 'rain':
      return <svg {...commonProps}><path d="M7 15h9.5a3.5 3.5 0 1 0-.7-6.93A5.5 5.5 0 0 0 5.3 6.6 3.7 3.7 0 0 0 7 15" /><path d="m9 17-1 3" /><path d="m13 17-1 3" /><path d="m17 17-1 3" /></svg>;
    case 'leaf':
      return <svg {...commonProps}><path d="M18 5c-5 .2-10 2.7-12 8 4.5 1.5 9.7-.4 12-8Z" /><path d="M6 19c2-3 4.7-5.3 8-7" /></svg>;
    case 'outfit':
      return <svg {...commonProps}><path d="M9.5 6 12 5l2.5 1 2.5-.2 1.2 3-2.2 1.7-1.4-1.3V19h-5.2V9.2L8.1 10.5 6 8.8l1.2-3z" /></svg>;
    case 'route':
      return <svg {...commonProps}><circle cx="12.5" cy="5" r="1.4" /><path d="M12.5 7.2 11 10.5l2.2 1.6" /><path d="M11 10.5 9 13.5" /><path d="M11.2 10.7 12 14.6" /><path d="M12 14.6 9.8 18.5" /><path d="M12.1 10.4 15.2 9" /></svg>;
    case 'pin':
      return <svg {...commonProps}><path d="m8 6.5 8 0" /><path d="m9 6.5 1.2 4.6" /><path d="m15 6.5-1.2 4.6" /><path d="M12 11.1v8.4" /><path d="m9.8 11.1 2.2 1.8 2.2-1.8" /></svg>;
  }
}

type TranslationDirection = 'en2tr' | 'tr2en';

interface LearnedWordItem {
  id: string;
  originalWord: string;
  translatedWord: string;
  direction: TranslationDirection;
  createdAt: number;
}

interface RecentSearchItem {
  id: string;
  query: string;
  direction: TranslationDirection;
  createdAt: number;
}

type ApiHistoryItem = { role: 'user' | 'model'; parts: { text: string }[] };

interface AhmetMessage {
  id: string;
  text: string;
  sender: 'user' | 'gemini';
  timestamp: number;
}

interface ChatSession {
  id: string;
  name: string;
  messages: AhmetMessage[];
  createdAt: number;
  lastModified: number;
  apiChatHistory?: ApiHistoryItem[];
}

interface NoteItem {
  id: string;
  title?: string;
  content: string;
  createdAt: number;
  isPinned?: boolean;
}

interface DeletedNoteItem {
  id: string;
  note: NoteItem;
  deletedAt: number;
}

interface GoalItem {
  id: string;
  text: string;
  isPinned: boolean;
  createdAt: number;
}

interface WeeklyChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

interface CountdownItem {
  id: string;
  title: string;
  targetDate: string;
}

interface CustomEvent {
  id: string;
  date: string;
  title: string;
  time?: string;
  isImportant?: boolean;
}

interface FixedAnnualEvent {
  id: string;
  month: string;
  day: string;
  title: string;
  type?: 'birthday' | 'myBirthday' | 'other';
}

interface CekilisPersistedState {
  drawMode: 'normal' | 'wheel';
  entries: string;
  winnerCount: string;
  backupCount: string;
  winners: string[];
  backups: string[];
  wheelResult: string | null;
}

type CinemaDrawType = 'Film' | 'Dizi';
type FilmLengthFilter = 'Tümü' | 'Kısa Film' | 'Uzun Film';

interface TtsPersistedSettings {
  speed: number;
  voice?: string;
  lastPosition: number;
}

interface CinemaItem {
  id: string;
  title: string;
  category: 'Film' | 'Dizi';
  year?: string;
  duration?: string;
  genre?: string;
  imdbRating?: string;
  coverUrl?: string;
  status: 'İzleyeceğim' | 'İzliyorum' | 'İzledim';
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

interface BookItem {
  id: string;
  title: string;
  author?: string;
  category: string;
  publisher?: string;
  status: 'Okuyacağım' | 'Okuyorum' | 'Okudum';
  coverUrl?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

interface BookCoverSuggestion {
  id: string;
  url: string;
  title: string;
  subtitle: string;
  author?: string;
  publisher?: string;
  category?: string;
}

interface HomeWeather {
  city: string;
  temp: number;
  description: string;
  humidity: number;
  windSpeed: number;
  feelsLike: number;
  icon: string;
  rainProbability: number;
}

interface HomeHourlyForecastItem {
  dt: number;
  time: string;
  temp: string;
  description: string;
  icon: string;
  feelsLike: number;
  windSpeed: number;
  humidity: number;
  rainProbability: number;
  outfitSuggestion: string;
}

interface UpcomingMonthlyEvent {
  id: string;
  date: string;
  endDate?: string;
  title: string;
  source: string;
}

interface CreditCardRates {
  monthlyContractRate: number;
  monthlyDelayRate: number;
  monthlyCashAdvanceRate: number;
}

const WORKER_BASE_URL = String(import.meta.env.VITE_WORKER_BASE_URL || '').trim().replace(/\/$/, '');
const OPENROUTER_MODEL = String(import.meta.env.VITE_OPENROUTER_MODEL || 'openrouter/free').trim();
const DEEPL_TRANSLATE_URL = String(import.meta.env.VITE_DEEPL_TRANSLATE_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/deepl/translate` : (import.meta.env.DEV ? '/api/deepl/translate' : ''))).trim();
const AI_CHAT_API_URL = String(import.meta.env.VITE_AI_CHAT_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/ai/chat` : '')).trim();
const WEATHER_API_URL = String(import.meta.env.VITE_WEATHER_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/weather` : '')).trim();
const GOOGLE_CALENDAR_API_URL = String(import.meta.env.VITE_GOOGLE_CALENDAR_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/calendar/events` : '')).trim();
const TURKISH_HOLIDAYS_CALENDAR_ID = 'tr.turkish#holiday@group.v.calendar.google.com';
const OMDB_API_URL = String(import.meta.env.VITE_OMDB_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/omdb` : '')).trim();
const CARD_RATES_API_URL = String(import.meta.env.VITE_CARD_RATES_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/card-rates` : '')).trim();

const CHATS_STORAGE_KEY = '@AhmetGPT:chats';
const CURRENT_CHAT_ID_KEY = '@AhmetGPT:currentChatId';
const LEARNED_WORDS_KEY = '@CeviriScreen:learnedWords';
const RECENT_SEARCHES_KEY = '@CeviriScreen:recentSearches';
const NOTES_ARRAY_KEY = '@AhmetApp:notesArray';
const NOTES_TRASH_KEY = '@AhmetApp:notesTrash';
const NOTES_DRAFT_KEY = '@AhmetApp:notesDraft';
const HOME_DRAFT_KEY = '@HomeScreen:draft';
const CALENDAR_DRAFT_KEY = '@TakvimScreen:draft';
const SINEMA_DRAFT_KEY = '@Sinema:draft';
const KITAPLIK_DRAFT_KEY = '@Kitaplik:draft';
const CREDIT_CARD_MIN_DRAFT_KEY = '@Finance:krediKartiAsgariDraft';
const CREDIT_CARD_DELAY_DRAFT_KEY = '@Finance:krediKartiGecikmeDraft';
const CASH_ADVANCE_DRAFT_KEY = '@Finance:taksitliNakitAvansDraft';
const NOTES_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HIDDEN_ROLE_PROMPT = "Sana bir rol vereceğim. Sen benim en kankamsın. Adın AhmetGPT. Benimle konuşurken samimi, biraz argolu ve esprili bir dil kullanabilirsin.";
const GOAL_KEY = '@HomeScreen:goal';
const WEEKLY_CHECKLIST_KEY = '@HomeScreen:weeklyChecklist';
const COUNTDOWNS_ARRAY_KEY = '@HomeScreen:countdownsArray';
const CUSTOM_EVENTS_KEY = '@TakvimScreen:customEvents';
const FIXED_ANNUAL_EVENTS_KEY = '@TakvimScreen:fixedAnnualEvents';
const ORTALAMA_VIZE_YUZDE_KEY = '@OrtalamaApp:vizeYuzde';
const ORTALAMA_FINAL_YUZDE_KEY = '@OrtalamaApp:finalYuzde';
const ORTALAMA_PASSING_AVERAGE_KEY = '@OrtalamaApp:passingAverage';
const ORTALAMA_MIN_FINAL_GRADE_KEY = '@OrtalamaApp:minFinalGrade';
const TTS_TEXT_KEY = '@TtsScreen:text';
const TTS_SETTINGS_KEY = '@TtsScreen:settings';
const CEKILIS_STATE_KEY = '@Cekilis:state';
const SINEMA_LIST_KEY = '@Sinema:list';
const KITAPLIK_BOOKS_KEY = '@Kitaplik:books';
const METIN_ANALIZ_TEXT_KEY = '@MetinAnaliz:text';
const WEATHER_CITY_KEY = '@HomeScreen:weatherCity';
const WEATHER_DISTRICT_KEY = '@HomeScreen:weatherDistrict';
const WEATHER_NEIGHBORHOOD_KEY = '@HomeScreen:weatherNeighborhood';
const HOME_USER_NAME_KEY = '@HomeScreen:userName';
const DEFAULT_CREDIT_CARD_RATES: CreditCardRates = {
  monthlyContractRate: 3.25,
  monthlyDelayRate: 3.55,
  monthlyCashAdvanceRate: 4.25,
};

const loadJson = <T,>(key: string, fallback: T): T => {
  const value = localStorage.getItem(key);
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const saveJson = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value));
};

const getFixedEventTypeLabel = (type?: FixedAnnualEvent['type']) => {
  if (type === 'birthday') return 'Doğum Günü';
  if (type === 'myBirthday') return 'Kendi Doğum Günüm';
  return 'Diğer';
};

const getFixedEventDisplayTitle = (title: string, type?: FixedAnnualEvent['type']) => {
  const normalizedTitle = title.trim();
  if (normalizedTitle) return normalizedTitle;
  if (type === 'myBirthday') return 'Kendi Doğum Günüm';
  if (type === 'birthday') return 'Doğum Günü';
  return 'Yıllık Etkinlik';
};

const getFixedEventQuickLookTitle = (title: string, type?: FixedAnnualEvent['type']) => {
  const normalizedTitle = title.trim();
  if (type === 'myBirthday') return 'Doğum Gününüz';
  if (type === 'birthday') {
    if (!normalizedTitle) return 'Doğum Günü';
    return `${getTurkishPossessiveName(normalizedTitle)} Doğum Günü`;
  }
  return getFixedEventDisplayTitle(title, type);
};

const getNextFixedAnnualEventDate = (month: string, day: string, todayDateKey: string) => {
  const normalizedMonth = month.padStart(2, '0');
  const normalizedDay = day.padStart(2, '0');
  const currentYear = Number(todayDateKey.slice(0, 4));
  const currentYearDate = `${currentYear}-${normalizedMonth}-${normalizedDay}`;
  return currentYearDate > todayDateKey ? currentYearDate : `${currentYear + 1}-${normalizedMonth}-${normalizedDay}`;
};

const getSourceChipClassName = (source: string) => {
  const normalized = source.toLocaleLowerCase('tr-TR');
  if (normalized === 'google') return 'chip chip-google';
  if (normalized === 'normal' || normalized === 'kişisel') return 'chip chip-personal';
  if (normalized === 'özel gün') return 'chip chip-special-day';
  if (normalized === 'hafta') return 'chip chip-special-week';
  if (normalized === 'doğum günü') return 'chip chip-birthday';
  if (normalized === 'kendi doğum günüm') return 'chip chip-my-birthday';
  if (normalized === 'diğer') return 'chip chip-fixed-other';
  return 'chip';
};

const getFixedEventChipClassName = (type?: FixedAnnualEvent['type']) => {
  if (type === 'birthday') return 'chip chip-birthday';
  if (type === 'myBirthday') return 'chip chip-my-birthday';
  return 'chip chip-fixed-other';
};

const getSourceChipLabel = (source: string) => (source === 'Normal' ? 'Kişisel' : source);

const getTurkishPossessiveName = (value: string) => {
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) return '';
  const lower = normalized.toLocaleLowerCase('tr-TR');
  const vowels = 'aeıioöuü';
  let lastVowel = 'i';
  for (let index = lower.length - 1; index >= 0; index -= 1) {
    const char = lower[index];
    if (vowels.includes(char)) {
      lastVowel = char;
      break;
    }
  }
  const harmony =
    lastVowel === 'a' || lastVowel === 'ı'
      ? 'ın'
      : lastVowel === 'o' || lastVowel === 'u'
        ? 'un'
        : lastVowel === 'ö' || lastVowel === 'ü'
          ? 'ün'
          : 'in';
  const lastChar = lower[lower.length - 1] || '';
  const suffix = vowels.includes(lastChar) ? `n${harmony}` : harmony;
  return `${normalized}'${suffix}`;
};

const normalizeNote = (note: Partial<NoteItem>): NoteItem => {
  const parsedFromId = Number(note.id);
  const createdAt =
    typeof note.createdAt === 'number' && !Number.isNaN(note.createdAt)
      ? note.createdAt
      : (!Number.isNaN(parsedFromId) && parsedFromId > 0 ? parsedFromId : Date.now());
  return {
    id: String(note.id || Date.now()),
    title: typeof note.title === 'string' && note.title.trim() ? note.title : undefined,
    content: typeof note.content === 'string' ? note.content : '',
    createdAt,
    isPinned: Boolean(note.isPinned),
  };
};

const loadNoteDraft = () => {
  const draft = loadJson<Partial<NoteItem> | null>(NOTES_DRAFT_KEY, null);
  if (!draft || typeof draft !== 'object') return null;
  return {
    title: typeof draft.title === 'string' ? draft.title : '',
    content: typeof draft.content === 'string' ? draft.content : '',
    isPinned: Boolean(draft.isPinned),
  };
};

const getTodayDateKey = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

const downloadTextFile = (fileName: string, content: string) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};

const copyText = async (content: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(content);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = content;
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
};

const chunkSpeechText = (value: string, maxLength = 220) => {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) return [] as string[];
  if (normalized.length <= maxLength) return [normalized];

  const sentenceParts = normalized.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [normalized];
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (text: string) => {
    const trimmed = text.trim();
    if (trimmed) chunks.push(trimmed);
  };

  sentenceParts.forEach((part) => {
    const trimmedPart = part.trim();
    if (!trimmedPart) return;
    if (trimmedPart.length > maxLength) {
      const words = trimmedPart.split(' ');
      let wordChunk = '';
      words.forEach((word) => {
        const candidate = wordChunk ? `${wordChunk} ${word}` : word;
        if (candidate.length > maxLength) {
          pushChunk(wordChunk);
          wordChunk = word;
        } else {
          wordChunk = candidate;
        }
      });
      pushChunk(wordChunk);
      return;
    }
    const candidate = current ? `${current} ${trimmedPart}` : trimmedPart;
    if (candidate.length > maxLength) {
      pushChunk(current);
      current = trimmedPart;
      return;
    }
    current = candidate;
  });

  pushChunk(current);
  return chunks;
};

const normalizeUrl = (url?: string) => {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'N/A') return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.replace('http://', 'https://');
};

const normalizeBookSuggestionToken = (value?: string) =>
  (value || '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ');

const dedupeBookSuggestions = (items: BookCoverSuggestion[]) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = [normalizeBookSuggestionToken(item.title), normalizeBookSuggestionToken(item.author), normalizeBookSuggestionToken(item.url)].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const fetchWithWorkerAuth = async (input: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers || {});
  if (WORKER_BASE_URL && input.startsWith(WORKER_BASE_URL) && firebaseEnabled && auth?.currentUser) {
    const token = await auth.currentUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
};

const normalizeCinemaStatus = (status?: string): CinemaItem['status'] => {
  const normalized = (status || '').trim().toLocaleLowerCase('tr-TR');
  if (normalized === 'izliyorum' || normalized === 'i̇zliyorum' || normalized === 'watching') return 'İzliyorum';
  if (normalized === 'izledim' || normalized === 'i̇zledim' || normalized === 'watched') return 'İzledim';
  return 'İzleyeceğim';
};

const normalizeCinemaCategory = (value?: string): CinemaItem['category'] => {
  const lower = (value || '').toLocaleLowerCase('tr-TR');
  return lower.includes('dizi') || lower.includes('series') ? 'Dizi' : 'Film';
};

const formatMinutesLabel = (totalMinutes: number) => {
  const safeMinutes = Math.max(0, Math.floor(totalMinutes));
  const hour = Math.floor(safeMinutes / 60);
  const minute = safeMinutes % 60;
  if (hour > 0 && minute > 0) return `${hour}h ${minute}min`;
  if (hour > 0) return `${hour}h`;
  return `${minute}min`;
};

const normalizeDurationByCategory = (value: string | undefined, category: CinemaItem['category']) => {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return undefined;
  const lower = raw.toLocaleLowerCase('tr-TR');
  if (category === 'Dizi') {
    const seasonMatch = lower.match(/(\d+)/);
    if (seasonMatch) {
      const seasonCount = Number(seasonMatch[1]);
      if (seasonCount > 0) return `${seasonCount} sezon`;
    }
    return raw;
  }
  const hourMatch = lower.match(/(\d+)\s*(h|sa|saat)/);
  const minuteMatch = lower.match(/(\d+)\s*(m|min|dk|dakika)/);
  const colonMatch = lower.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (colonMatch) return formatMinutesLabel((Number(colonMatch[1]) * 60) + Number(colonMatch[2]));
  if (hourMatch || minuteMatch) {
    const hour = hourMatch ? Number(hourMatch[1]) : 0;
    const minute = minuteMatch ? Number(minuteMatch[1]) : 0;
    return formatMinutesLabel((hour * 60) + minute);
  }
  const onlyNumber = lower.match(/^(\d+)$/);
  if (onlyNumber) return formatMinutesLabel(Number(onlyNumber[1]));
  return raw;
};

const formatTimestamp = (timestamp?: number) => {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const normalizeCinemaItem = (item: Partial<CinemaItem>): CinemaItem | null => {
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) return null;
  const category = normalizeCinemaCategory(item.category);
  const status = normalizeCinemaStatus(item.status);
  const startedAt = typeof item.startedAt === 'number' ? item.startedAt : undefined;
  const finishedAt = typeof item.finishedAt === 'number' ? item.finishedAt : undefined;
  return {
    id: typeof item.id === 'string' ? item.id : `${Date.now()}-${Math.random()}`,
    title,
    category,
    year: typeof item.year === 'string' ? item.year.trim() || undefined : undefined,
    duration: normalizeDurationByCategory(item.duration, category),
    genre: typeof item.genre === 'string' ? item.genre.trim() || undefined : undefined,
    imdbRating: typeof item.imdbRating === 'string' ? item.imdbRating.trim() || undefined : undefined,
    coverUrl: normalizeUrl(item.coverUrl),
    status,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    startedAt: status === 'İzleyeceğim' ? undefined : startedAt,
    finishedAt: status === 'İzledim' ? (startedAt && finishedAt && finishedAt < startedAt ? startedAt : finishedAt) : undefined,
  };
};

const nextCinemaStatus = (status: CinemaItem['status']): CinemaItem['status'] => {
  if (status === 'İzleyeceğim') return 'İzliyorum';
  if (status === 'İzliyorum') return 'İzledim';
  return 'İzleyeceğim';
};

const normalizeBookStatus = (status?: string): BookItem['status'] => {
  if (status === 'Okuyorum' || status === 'Okudum') return status;
  return 'Okuyacağım';
};

const inferDatesByBookStatus = (status: BookItem['status'], startedAt?: number, finishedAt?: number) => {
  if (status === 'Okudum') {
    return {
      startedAt,
      finishedAt: startedAt && finishedAt && finishedAt < startedAt ? startedAt : finishedAt,
    };
  }
  if (status === 'Okuyorum') {
    return {
      startedAt,
      finishedAt: undefined,
    };
  }
  return {
    startedAt: undefined,
    finishedAt: undefined,
  };
};

const normalizeBook = (book: Partial<BookItem>): BookItem | null => {
  const title = typeof book.title === 'string' ? book.title.trim() : '';
  if (!title) return null;
  const status = normalizeBookStatus(book.status);
  const inferredDates = inferDatesByBookStatus(status, typeof book.startedAt === 'number' ? book.startedAt : undefined, typeof book.finishedAt === 'number' ? book.finishedAt : undefined);
  return {
    id: typeof book.id === 'string' ? book.id : `${Date.now()}-${Math.random()}`,
    title,
    author: typeof book.author === 'string' ? book.author.trim() || undefined : undefined,
    category: typeof book.category === 'string' && book.category.trim() ? book.category.trim() : 'Genel',
    publisher: typeof book.publisher === 'string' ? book.publisher.trim() || undefined : undefined,
    status,
    coverUrl: normalizeUrl(book.coverUrl),
    createdAt: typeof book.createdAt === 'number' ? book.createdAt : Date.now(),
    startedAt: inferredDates.startedAt,
    finishedAt: inferredDates.finishedAt,
  };
};

const getNextBookStatus = (status: BookItem['status']): BookItem['status'] => {
  if (status === 'Okuyacağım') return 'Okuyorum';
  if (status === 'Okuyorum') return 'Okudum';
  return 'Okuyacağım';
};

const parseDurationToMinutes = (duration?: string) => {
  if (!duration) return undefined;
  const lower = duration.toLocaleLowerCase('tr-TR').trim();
  const hourMatch = lower.match(/(\d+)\s*(h|sa|saat)/);
  const minuteMatch = lower.match(/(\d+)\s*(m|min|dk|dakika)/);
  const colonMatch = lower.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (colonMatch) return (Number(colonMatch[1]) * 60) + Number(colonMatch[2]);
  if (hourMatch || minuteMatch) {
    const hour = hourMatch ? Number(hourMatch[1]) : 0;
    const minute = minuteMatch ? Number(minuteMatch[1]) : 0;
    return (hour * 60) + minute;
  }
  const onlyNumber = lower.match(/^(\d+)$/);
  if (onlyNumber) return Number(onlyNumber[1]);
  return undefined;
};

const getGreetingByHour = (userName: string) => {
  const normalizedName = userName.trim() || 'Ahmet';
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 10) return `Günaydın ${normalizedName}!\nUmarım günün harika geçer.`;
  if (hour >= 10 && hour < 14) return `Tünaydın ${normalizedName}!\nEnerjini yüksek tut, harika bir gün seni bekliyor.`;
  if (hour >= 14 && hour < 18) return `İyi günler ${normalizedName}!\nUmarım günün şu ana kadar keyifli geçmiştir.`;
  if (hour >= 18 && hour < 24) return `İyi akşamlar ${normalizedName}!\nGünün yorgunluğunu atma zamanı.`;
  return `İyi geceler ${normalizedName}!\nTatlı rüyalar, yarın yeni bir gün.`;
};

const getSeasonInfo = (date = new Date()) => {
  const month = date.getMonth() + 1;
  if (month === 12 || month <= 2) return 'Kış';
  if (month >= 3 && month <= 5) return 'İlkbahar';
  if (month >= 6 && month <= 8) return 'Yaz';
  return 'Sonbahar';
};

const getOutfitSuggestion = (
  tempText: string | undefined,
  description: string | undefined,
  feelsLike?: number,
  windSpeed?: number,
  humidity?: number,
  rainProbability?: number
) => {
  if (!tempText || !description) return 'Öneri yapılamıyor.';
  const tempValue = Number(tempText.replace('°C', ''));
  const effectiveTemp = Number.isFinite(feelsLike) ? Number(feelsLike) : tempValue;
  let suggestion = '';
  if (effectiveTemp < 0) suggestion = 'Çok soğuk. Termal içlik + kalın kazak + kışlık mont, bere ve eldiven.';
  else if (effectiveTemp < 8) suggestion = 'Soğuk. Kalın üst + mont, kapalı ayakkabı tercih et.';
  else if (effectiveTemp < 13) suggestion = 'Serin. Uzun kollu + hırka/ince mont iyi olur.';
  else if (effectiveTemp < 18) suggestion = 'Bahar geçişi. Katmanlı giyin: tişört + gömlek/hırka + ince ceket.';
  else if (effectiveTemp < 24) suggestion = 'Rahat. İnce üst ve hafif pantolon uygun.';
  else suggestion = 'Sıcak. Nefes alan ince kumaşlar tercih et.';
  const desc = description.toLocaleLowerCase('tr-TR');
  if (desc.includes('yağmur') || desc.includes('çise') || desc.includes('rain') || Number(rainProbability || 0) >= 0.35) {
    suggestion += ' Yağış ihtimali var: şemsiye veya su geçirmez ince ceket ekle.';
  }
  if (desc.includes('rüzgar') || desc.includes('fırtına') || desc.includes('wind') || Number(windSpeed || 0) >= 7) {
    suggestion += ' Rüzgar için ince ama koruyucu dış katman ekle.';
  }
  if (Number(humidity || 0) >= 75 && effectiveTemp >= 16) {
    suggestion += ' Nem yüksek: terletmeyen, nefes alan kumaş seç.';
  }
  return suggestion.trim();
};

const formatHourMinuteInput = (value: string) => {
  const digits = value.replace(/[^\d]/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
};

const isValidHourMinute = (value: string) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);

const toMinuteValue = (value: string) => {
  if (!isValidHourMinute(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};

const formatDateTurkish = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
  });

const formatDateRangeTurkish = (startDate: string, endDate?: string) => {
  if (!endDate || endDate === startDate) return formatDateTurkish(startDate);

  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return formatDateTurkish(startDate);

  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${start.getDate()}-${end.getDate()} ${end.toLocaleDateString('tr-TR', { month: 'long' })}`;
  }

  if (start.getFullYear() === end.getFullYear()) {
    return `${formatDateTurkish(startDate)} - ${formatDateTurkish(endDate)}`;
  }

  return `${start.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })} - ${end.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
};

const formatDateTimeTurkish = (date: string, time?: string) => {
  const normalizedDate = new Date(`${date}T00:00:00`);
  const dayMonth = normalizedDate.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long' }).toLocaleLowerCase('tr-TR');
  const normalizedTime = time && /^([01]\d|2[0-3]):([0-5]\d)(-([01]\d|2[0-3]):([0-5]\d))?$/.test(time) ? time : '';
  return normalizedTime ? `${dayMonth} ${normalizedTime}` : dayMonth;
};

const getDailyStableIndex = (length: number, seed: string) => {
  if (length <= 0) return -1;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = ((hash * 31) + seed.charCodeAt(index)) >>> 0;
  }
  return hash % length;
};

const pickDailyStableItem = <T,>(items: T[], seed: string) => {
  const index = getDailyStableIndex(items.length, seed);
  return index >= 0 ? items[index] : null;
};

const normalizeLocationText = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^./, (char) => char.toLocaleUpperCase('tr-TR'));

const buildLocationLabel = (city: string, district: string, neighborhood: string) => {
  const rawParts = [city, district, neighborhood].map((item) => normalizeLocationText(item)).filter(Boolean);
  const seen = new Set<string>();
  const uniqueParts: string[] = [];
  rawParts.forEach((part) => {
    const normalized = part
      .toLocaleLowerCase('tr-TR')
      .replace(/\bmahallesi\b/g, '')
      .replace(/\bmah\.\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    uniqueParts.push(part);
  });
  return uniqueParts.join(' / ');
};

const mapFirebaseAuthError = (error: unknown) => {
  const code = (error as { code?: string })?.code || '';
  if (code.includes('auth/invalid-email')) return 'E-posta adresi geçersiz görünüyor.';
  if (code.includes('auth/weak-password')) return 'Şifre en az 6 karakter olmalı.';
  if (code.includes('auth/email-already-in-use')) return 'Bu e-posta zaten kullanımda.';
  if (code.includes('auth/invalid-credential')) return 'E-posta veya şifre hatalı.';
  if (code.includes('auth/too-many-requests')) return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.';
  if (code.includes('auth/network-request-failed')) return 'Ağ bağlantısı başarısız. İnternetinizi kontrol edin.';
  return 'İşlem sırasında bir hata oluştu.';
};

const fetchCreditCardRates = async (): Promise<CreditCardRates> => {
  if (CARD_RATES_API_URL) {
    try {
      const response = await fetchWithWorkerAuth(CARD_RATES_API_URL);
      if (response.ok) {
        const data = await response.json();
        return {
          monthlyContractRate: Number(data?.monthlyContractRate || DEFAULT_CREDIT_CARD_RATES.monthlyContractRate),
          monthlyDelayRate: Number(data?.monthlyDelayRate || DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate),
          monthlyCashAdvanceRate: Number(data?.monthlyCashAdvanceRate || DEFAULT_CREDIT_CARD_RATES.monthlyCashAdvanceRate),
        };
      }
    } catch {
      // Worker gecici olarak ulasilamazsa son care fallback'i koru.
    }
  }
  try {
    const tcmbResponse = await fetch('https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Bankacilik+Verileri/Kredi_Karti_Islemlerinde_Uygulanacak_Azami_Faiz_Oranlari');
    if (!tcmbResponse.ok) return DEFAULT_CREDIT_CARD_RATES;
    const html = await tcmbResponse.text();
    const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (const row of rows) {
      if (!/\d{1,2}\/\d{1,2}\/\d{4}/.test(row)) continue;
      const cleaned = row.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      const values = cleaned.match(/\d+,\d+/g) || [];
      if (values.length < 8) continue;
      const parsed = values.map((item) => Number(item.replace(',', '.')));
      if (parsed.some((item) => !Number.isFinite(item))) continue;
      return {
        monthlyContractRate: parsed[1],
        monthlyDelayRate: parsed[2],
        monthlyCashAdvanceRate: parsed[7],
      };
    }
  } catch {
    return DEFAULT_CREDIT_CARD_RATES;
  }
  return DEFAULT_CREDIT_CARD_RATES;
};

function ProtectedLayout() {
  const { user, loading, logout, resetPassword, syncNow, syncing } = useAuth();
  const location = useLocation();
  const currentTool = tools.find((tool) => tool.path === location.pathname) || tools[0];
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!accountMenuRef.current) return;
      if (accountMenuRef.current.contains(event.target as Node)) return;
      setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const handlePasswordChange = async () => {
    const email = user?.email?.trim();
    if (!email) {
      window.alert('Şifre değiştirme bağlantısı için oturum e-postası bulunamadı.');
      return;
    }
    try {
      await resetPassword(email);
      setAccountMenuOpen(false);
      window.alert('Şifre değiştirme bağlantısı e-posta adresinize gönderildi.');
    } catch (error: unknown) {
      const message = mapFirebaseAuthError(error);
      window.alert(message);
    }
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await logout();
  };

  if (loading) {
    return <div className="centered">Yükleniyor...</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Link to="/home" className="brand-home-link" aria-label="Anasayfaya git">
            <div className="logo-frame brand-mark">
              <span className="sidebar-logo" role="img" aria-label="Logo" />
            </div>
          </Link>
        </div>
        <div className="sidebar-section-label">Araçlar</div>
        <nav className="sidebar-nav">
          {tools.map((tool) => (
            <Link key={tool.path} to={tool.path} className={location.pathname === tool.path ? 'nav-link active' : 'nav-link'}>
              <span className="nav-link-head">
                <span className="nav-link-icon"><ToolIcon name={tool.icon} className="tool-icon" /></span>
                <span className="nav-link-title">{tool.title}</span>
              </span>
              <span className="nav-link-description">{tool.description}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-actions">
            <button onClick={() => syncNow()} className="secondary-btn" disabled={syncing}>
              {syncing ? 'Senkronlanıyor...' : 'Şimdi Senkronla'}
            </button>
            <div className="account-menu-wrap" ref={accountMenuRef}>
              <button onClick={() => setAccountMenuOpen((prev) => !prev)} className={accountMenuOpen ? 'secondary-btn account-menu-trigger open' : 'secondary-btn account-menu-trigger'}>
                <span>Hesap</span>
                <span className="account-menu-chevron">▾</span>
              </button>
              {accountMenuOpen ? (
                <div className="account-menu-panel">
                  <div className="account-menu-email">{user?.email || 'Oturum açık'}</div>
                  <button onClick={() => void handlePasswordChange()} className="account-menu-item">Şifre Değiştir</button>
                  <button onClick={() => void handleLogout()} className="account-menu-item danger">Çıkış Yap</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </aside>
      <main className="content">
        <div className="content-inner">
          <div className="page-banner">
            <div className="page-banner-icon"><ToolIcon name={currentTool.icon} className="tool-icon" /></div>
            <div>
              <div className="page-banner-title">{currentTool.title}</div>
              <p className="page-banner-copy">{currentTool.description}</p>
            </div>
          </div>
          <Routes>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/takvim" element={<TakvimPage />} />
            <Route path="/ortalama" element={<OrtalamaPage />} />
            <Route path="/tts" element={<TtsPage />} />
            <Route path="/cekilis" element={<CekilisPage />} />
            <Route path="/sinema" element={<SinemaPage />} />
            <Route path="/kitaplik" element={<KitaplikPage />} />
            <Route path="/metinanaliz" element={<MetinAnalizPage />} />
            <Route path="/kredi-karti-asgari" element={<KrediKartiAsgariPage />} />
            <Route path="/kredi-karti-gecikme" element={<KrediKartiGecikmePage />} />
            <Route path="/taksitli-nakit-avans" element={<TaksitliNakitAvansPage />} />
            <Route path="/ceviri" element={<CeviriPage />} />
            <Route path="/ahmetgpt" element={<AhmetGptPage />} />
            <Route path="/notdefteri" element={<NotDefteriPage />} />
            {tools
              .filter((tool) => !['/home', '/takvim', '/ortalama', '/tts', '/cekilis', '/sinema', '/kitaplik', '/metinanaliz', '/kredi-karti-asgari', '/kredi-karti-gecikme', '/taksitli-nakit-avans', '/ceviri', '/ahmetgpt', '/notdefteri'].includes(tool.path))
              .map((tool) => (
                <Route key={tool.path} path={tool.path} element={<ToolPage tool={tool} />} />
              ))}
          </Routes>
        </div>
      </main>
    </div>
  );
}

function OrtalamaPage() {
  const [vize, setVize] = useState('');
  const [final, setFinal] = useState('');
  const [vizeYuzde, setVizeYuzde] = useState(() => localStorage.getItem(ORTALAMA_VIZE_YUZDE_KEY) ?? '40');
  const [finalYuzde, setFinalYuzde] = useState(() => localStorage.getItem(ORTALAMA_FINAL_YUZDE_KEY) ?? '60');
  const [passingAverage, setPassingAverage] = useState(() => localStorage.getItem(ORTALAMA_PASSING_AVERAGE_KEY) ?? '60');
  const [minFinalGrade, setMinFinalGrade] = useState(() => localStorage.getItem(ORTALAMA_MIN_FINAL_GRADE_KEY) ?? '50');
  const [result, setResult] = useState('');

  useEffect(() => localStorage.setItem(ORTALAMA_VIZE_YUZDE_KEY, vizeYuzde), [vizeYuzde]);
  useEffect(() => localStorage.setItem(ORTALAMA_FINAL_YUZDE_KEY, finalYuzde), [finalYuzde]);
  useEffect(() => localStorage.setItem(ORTALAMA_PASSING_AVERAGE_KEY, passingAverage), [passingAverage]);
  useEffect(() => localStorage.setItem(ORTALAMA_MIN_FINAL_GRADE_KEY, minFinalGrade), [minFinalGrade]);

  const midtermValue = Number(vize);
  const finalValue = Number(final);
  const midtermWeight = Number(vizeYuzde) / 100;
  const finalWeight = Number(finalYuzde) / 100;
  const weightedAveragePreview =
    Number.isFinite(midtermValue) && Number.isFinite(finalValue) && Number.isFinite(midtermWeight) && Number.isFinite(finalWeight)
      ? (midtermValue * midtermWeight) + (finalValue * finalWeight)
      : null;
  const requiredFinalForPass =
    Number.isFinite(midtermValue) && Number.isFinite(midtermWeight) && Number.isFinite(finalWeight) && finalWeight > 0
      ? Math.max(Number(minFinalGrade) || 0, (Number(passingAverage) - (midtermValue * midtermWeight)) / finalWeight)
      : null;

  const calculate = () => {
    const midterm = midtermValue;
    const finalGrade = finalValue;
    const passLimit = Number(passingAverage);
    const minFinal = Number(minFinalGrade || 0);
    if ([midterm, finalGrade, midtermWeight, finalWeight, passLimit].some((item) => Number.isNaN(item))) {
      setResult('Lütfen tüm not ve ayar alanlarını geçerli sayılarla doldurun.');
      return;
    }
    if (midterm < 0 || midterm > 100 || finalGrade < 0 || finalGrade > 100) {
      setResult('Notlar 0-100 aralığında olmalı.');
      return;
    }
    const avg = (midterm * midtermWeight) + (finalGrade * finalWeight);
    const passed = avg >= passLimit && finalGrade >= minFinal;
    setResult(`Ortalama: ${avg.toFixed(2)} — ${passed ? 'GEÇTİNİZ 🎉' : 'KALDINIZ 😔'}`);
  };

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Anlık ortalama</span>
          <strong>{weightedAveragePreview === null ? '--' : weightedAveragePreview.toFixed(2)}</strong>
          <small>Girilen notlara göre canlı önizleme</small>
        </div>
        <div className="utility-summary-card">
          <span>Geçmek için final</span>
          <strong>{requiredFinalForPass === null ? '--' : `${Math.max(0, requiredFinalForPass).toFixed(1)}`}</strong>
          <small>Geçme koşulu ve minimum final birlikte hesaplanır</small>
        </div>
        <div className="utility-summary-card">
          <span>Geçme eşiği</span>
          <strong>{passingAverage || '60'}</strong>
          <small>Opsiyonel minimum final: {minFinalGrade || 'Yok'}</small>
        </div>
      </div>
      <div className="two-col">
        <div className="card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calculator" className="tool-icon" /></span><span>Notlar</span></h3>
          <p className="muted">Buraya ders notlarını giriyorsun. Sağdaki ayarlarla hesaplama ağırlığı belirlenir.</p>
          <div className="row wrap">
            <input className="text-input slim" value={vize} onChange={(e) => setVize(e.target.value)} placeholder="Vize Notu" />
            <input className="text-input slim" value={final} onChange={(e) => setFinal(e.target.value)} placeholder="Final Notu" />
            <button className="primary-btn" onClick={calculate}>Hesapla</button>
          </div>
          {result ? <div className="result-box">{result}</div> : null}
        </div>
        <div className="card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="spark" className="tool-icon" /></span><span>Ayarlar</span></h3>
          <p className="muted">Örn: Vize 40 / Final 60, geçme ortalaması 60, minimum final 50.</p>
          <div className="settings-form-grid">
            <label className="settings-field">
              <span>Vize etkisi</span>
              <small>Ortalamaya vizenin kaç puan etki ettiği yüzde olarak hesaplanır.</small>
              <input className="text-input" value={vizeYuzde} onChange={(e) => setVizeYuzde(e.target.value)} placeholder="Örnek: 40" />
            </label>
            <label className="settings-field">
              <span>Final etkisi</span>
              <small>Final notunun genel ortalamadaki ağırlığını belirler.</small>
              <input className="text-input" value={finalYuzde} onChange={(e) => setFinalYuzde(e.target.value)} placeholder="Örnek: 60" />
            </label>
            <label className="settings-field">
              <span>Geçme ortalaması</span>
              <small>Dersi geçebilmek için gereken toplam ortalama eşiği.</small>
              <input className="text-input" value={passingAverage} onChange={(e) => setPassingAverage(e.target.value)} placeholder="Örnek: 60" />
            </label>
            <label className="settings-field">
              <span>Minimum final notu</span>
              <small>Opsiyonel. Boş bırakırsan sadece genel ortalama eşiğine göre hesaplanır.</small>
              <input className="text-input" value={minFinalGrade} onChange={(e) => setMinFinalGrade(e.target.value)} placeholder="Örnek: 50" />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}

function TtsPage() {
  const [text, setText] = useState(() => localStorage.getItem(TTS_TEXT_KEY) || '');
  const [settings, setSettings] = useState<TtsPersistedSettings>(() => loadJson<TtsPersistedSettings>(TTS_SETTINGS_KEY, { speed: 1, voice: undefined, lastPosition: 0 }));
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ttsStatus, setTtsStatus] = useState('');
  const [ttsError, setTtsError] = useState('');
  const [currentWordRange, setCurrentWordRange] = useState<{ charIndex: number; charLength: number } | null>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [isEditingText, setIsEditingText] = useState(false);
  const [textBeforeEdit, setTextBeforeEdit] = useState('');
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const currentWordRef = useRef<HTMLSpanElement | null>(null);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const textCharCount = text.length;
  const textWordCount = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const estimatedListenMinutes = textWordCount === 0 ? 0 : Math.max(1, Math.round((textWordCount / 150) / settings.speed));
  const speechStopRequestedRef = useRef(false);
  const speechRetryTimerRef = useRef<number | null>(null);
  const speechStartGuardRef = useRef<number | null>(null);
  const speechBoundaryGuardRef = useRef<number | null>(null);
  const speechKeepAliveRef = useRef<number | null>(null);
  const currentChunkIndexRef = useRef(0);
  const currentChunkOffsetRef = useRef(0);
  const speechChunksRef = useRef<Array<{ text: string; offset: number }>>([]);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const manualPauseRequestedRef = useRef(false);
  const backgroundResumePendingRef = useRef(false);
  const textRef = useRef(text);
  const settingsRef = useRef(settings);
  const isSpeakingRef = useRef(isSpeaking);
  const isPausedRef = useRef(isPaused);

  useEffect(() => {
    localStorage.setItem(TTS_TEXT_KEY, text);
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    saveJson(TTS_SETTINGS_KEY, settings);
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    if (!speechSupported) return;
    let voicePollAttempts = 0;
    const loadVoices = () => {
      const nextVoices = window.speechSynthesis.getVoices();
      if (nextVoices.length > 0) setVoices(nextVoices);
    };
    loadVoices();
    const pollVoices = window.setInterval(() => {
      voicePollAttempts += 1;
      loadVoices();
      if (window.speechSynthesis.getVoices().length > 0 || voicePollAttempts >= 10) window.clearInterval(pollVoices);
    }, 250);
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.clearInterval(pollVoices);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [speechSupported]);

  useEffect(() => {
    if (!settings.voice && voices.length > 0) {
      const defaultVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
      if (defaultVoice) {
        setSettings((prev) => ({ ...prev, voice: defaultVoice.name }));
      }
    }
  }, [settings.voice, voices]);

  useEffect(() => () => {
    if (speechRetryTimerRef.current !== null) window.clearTimeout(speechRetryTimerRef.current);
    if (speechStartGuardRef.current !== null) window.clearTimeout(speechStartGuardRef.current);
    if (speechBoundaryGuardRef.current !== null) window.clearTimeout(speechBoundaryGuardRef.current);
    if (speechKeepAliveRef.current !== null) window.clearInterval(speechKeepAliveRef.current);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = () => {
      localStorage.setItem(TTS_TEXT_KEY, textRef.current);
      saveJson(TTS_SETTINGS_KEY, settingsRef.current);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  useEffect(() => {
    if (settings.lastPosition <= text.length) return;
    setSettings((prev) => ({ ...prev, lastPosition: text.length }));
  }, [settings.lastPosition, text.length]);

  useEffect(() => {
    if (!isSpeaking || !currentWordRef.current) return;
    currentWordRef.current.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }, [currentWordRange, isSpeaking]);

  const startSpeechSession = (requestedPosition?: number, reason?: string) => {
    if (!speechSupported || !textRef.current.trim()) return;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    const startPosition = typeof requestedPosition === 'number'
      ? requestedPosition
      : (settingsRef.current.lastPosition > 0 && settingsRef.current.lastPosition < textRef.current.length ? settingsRef.current.lastPosition : selection.start);
    const safePosition = startPosition >= 0 && startPosition < textRef.current.length ? startPosition : 0;
    speechStopRequestedRef.current = true;
    window.speechSynthesis.cancel();
    speechStopRequestedRef.current = false;
    manualPauseRequestedRef.current = false;
    backgroundResumePendingRef.current = false;
    setCurrentWordRange(null);
    setIsEditingText(false);
    const nextChunks = buildSpeechChunks(textRef.current, safePosition);
    if (nextChunks.length === 0) return;
    speechChunksRef.current = nextChunks;
    pushTtsDebugLog(`Chunk üretildi: ${nextChunks.length} parça.${reason ? ` Neden: ${reason}` : ''}`);
    setTtsError('');
    setTtsStatus('Okuma hazırlanıyor...');
    speechRetryTimerRef.current = window.setTimeout(() => {
      pushTtsDebugLog('İlk chunk gecikmeli olarak başlatılıyor.');
      speakChunk(0);
    }, 180);
  };

  useEffect(() => {
    if (!speechSupported) return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (isSpeakingRef.current) {
          backgroundResumePendingRef.current = true;
          pushTtsDebugLog('Sekme arka plana geçti. Tarayıcı TTS akışını durdurabilir.');
        }
        return;
      }
      if (backgroundResumePendingRef.current && !manualPauseRequestedRef.current && textRef.current.trim()) {
        pushTtsDebugLog('Sekme geri geldi. Okuma kaldığı yerden yeniden başlatılıyor.');
        startSpeechSession(settingsRef.current.lastPosition, 'Sekme geri geldi');
        return;
      }
      if (!manualPauseRequestedRef.current) window.speechSynthesis.resume();
    };
    const handleFocus = () => {
      if (backgroundResumePendingRef.current && !manualPauseRequestedRef.current && textRef.current.trim()) {
        pushTtsDebugLog('Pencere odaklandı. Okuma kaldığı yerden yeniden başlatılıyor.');
        startSpeechSession(settingsRef.current.lastPosition, 'Pencere odaklandı');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [selection.start, speechSupported]);

  const resolveVoice = () => {
    if (!settings.voice) return voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
    return voices.find((item) => item.name === settings.voice || item.voiceURI === settings.voice) || voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
  };

  const describeVoice = (voice?: SpeechSynthesisVoice) => {
    if (!voice) return 'Tarayıcı varsayılanı';
    return `${voice.name} (${voice.lang})${voice.localService ? ' [local]' : ''}${voice.default ? ' [default]' : ''}`;
  };

  const pushTtsDebugLog = (_message: string) => {};

  const resolveVoiceCandidates = () => {
    const selectedVoice = resolveVoice();
    const turkishLocalVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr') && item.localService);
    const turkishVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr'));
    const defaultLocalVoice = voices.find((item) => item.default && item.localService) || voices.find((item) => item.localService);
    const defaultVoice = voices.find((item) => item.default) || voices[0];
    const candidates = [selectedVoice, turkishLocalVoice, turkishVoice, defaultLocalVoice, defaultVoice, undefined];
    const seen = new Set<string>();
    return candidates.filter((voice) => {
      const key = voice ? `${voice.voiceURI || voice.name}-${voice.lang}` : '__default__';
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const persistLastPosition = (nextPosition: number) => {
    setSettings((prev) => {
      const nextSettings = { ...prev, lastPosition: nextPosition };
      saveJson(TTS_SETTINGS_KEY, nextSettings);
      return nextSettings;
    });
  };

  const stopSpeaking = (resetToZero = false) => {
    if (!speechSupported) return;
    pushTtsDebugLog(`Durdur çağrıldı. resetToZero=${resetToZero ? 'evet' : 'hayır'}`);
    speechStopRequestedRef.current = true;
    manualPauseRequestedRef.current = false;
    backgroundResumePendingRef.current = false;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    if (speechKeepAliveRef.current !== null) {
      window.clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    currentUtteranceRef.current = null;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
    setCurrentWordRange(null);
    if (resetToZero) {
      setSelection({ start: 0, end: 0 });
      setSettings((prev) => ({ ...prev, lastPosition: 0 }));
    }
  };

  const buildSpeechChunks = (value: string, startPosition: number) => {
    const source = value.slice(startPosition);
    const chunks = chunkSpeechText(source, 900);
    let offset = startPosition;
    return chunks.map((chunk) => {
      const entry = { text: chunk, offset };
      offset += chunk.length;
      return entry;
    });
  };

  const speakChunk = (index: number, voiceCandidateIndex = 0) => {
    if (!speechSupported) return;
    const chunkEntry = speechChunksRef.current[index];
    if (!chunkEntry || speechStopRequestedRef.current) return;
    const voiceCandidates = resolveVoiceCandidates();
    const selectedVoice = voiceCandidates[Math.min(voiceCandidateIndex, Math.max(voiceCandidates.length - 1, 0))];
    pushTtsDebugLog(`Chunk ${index + 1}/${speechChunksRef.current.length} için ses denemesi: ${describeVoice(selectedVoice)}`);
    currentChunkIndexRef.current = index;
    currentChunkOffsetRef.current = chunkEntry.offset;
    const utterance = new SpeechSynthesisUtterance(chunkEntry.text);
    utterance.rate = settings.speed;
    utterance.pitch = 1;
    utterance.volume = 1;
    if (selectedVoice) {
      utterance.lang = selectedVoice.lang || 'tr-TR';
      utterance.voice = selectedVoice;
    } else {
      utterance.lang = 'tr-TR';
    }
    currentUtteranceRef.current = utterance;

    utterance.onstart = () => {
      pushTtsDebugLog(`onstart alındı. Ses: ${describeVoice(selectedVoice)}`);
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
      }
      speechKeepAliveRef.current = window.setInterval(() => {
        if (speechStopRequestedRef.current || isPausedRef.current) return;
        window.speechSynthesis.resume();
      }, 800);
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
      }
      speechBoundaryGuardRef.current = window.setTimeout(() => {
        if (speechStopRequestedRef.current) return;
        if (currentChunkIndexRef.current !== index) return;
        const synth = window.speechSynthesis;
        synth.resume();
        if (!synth.speaking && !synth.pending && voiceCandidateIndex < voiceCandidates.length - 1) {
          pushTtsDebugLog('Boundary guard sessiz kaldı, yeni ses adayı deneniyor.');
          speakChunk(index, voiceCandidateIndex + 1);
          return;
        }
        speechBoundaryGuardRef.current = null;
      }, 1800);
      setIsSpeaking(true);
      setIsPaused(false);
      setTtsError('');
      setTtsStatus(`Okunuyor ${index + 1}/${speechChunksRef.current.length}`);
    };
    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      pushTtsDebugLog(`onboundary alındı. charIndex=${event.charIndex}`);
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      const charIndex = currentChunkOffsetRef.current + event.charIndex;
      const charLength = typeof event.charLength === 'number' && event.charLength > 0 ? event.charLength : 1;
      setCurrentWordRange({ charIndex, charLength });
      setSelection({ start: charIndex, end: charIndex });
      persistLastPosition(charIndex);
    };
    utterance.onerror = (event: Event & { error?: string }) => {
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      const errorCode = String(event.error || '').toLocaleLowerCase('tr-TR');
      pushTtsDebugLog(`onerror alındı. code=${errorCode || 'unknown'} ses=${describeVoice(selectedVoice)}`);
      if (speechStopRequestedRef.current) return;
      if (manualPauseRequestedRef.current && (errorCode === 'interrupted' || errorCode === 'canceled')) {
        pushTtsDebugLog('Manuel duraklatma sırasında gelen interrupted/canceled hatası yok sayıldı.');
        return;
      }
      if (document.hidden && (errorCode === 'interrupted' || errorCode === 'canceled')) {
        backgroundResumePendingRef.current = true;
        setIsSpeaking(false);
        setIsPaused(false);
        setTtsStatus('Sekme arka planda durdu. Geri dönünce otomatik devam edecek.');
        pushTtsDebugLog('Arka plan kesintisi algılandı; görünür olunca otomatik devam edilecek.');
        return;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
        speechKeepAliveRef.current = null;
      }
      if (voiceCandidateIndex < voiceCandidates.length - 1) {
        pushTtsDebugLog(`Bir sonraki ses adayına geçiliyor. Hata=${errorCode || 'unknown'}`);
        speechRetryTimerRef.current = window.setTimeout(() => speakChunk(index, voiceCandidateIndex + 1), 180);
        return;
      }
      currentUtteranceRef.current = null;
      setIsSpeaking(false);
      setIsPaused(false);
      setTtsStatus('');
      setTtsError('Metin okuma başlatılamadı. Tarayıcı ses ayarını veya seçili sesi kontrol edin.');
      setCurrentWordRange(null);
    };
    utterance.onend = () => {
      pushTtsDebugLog(`onend alındı. Chunk ${index + 1} tamamlandı.`);
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
        speechKeepAliveRef.current = null;
      }
      if (speechStopRequestedRef.current) return;
      if (index < speechChunksRef.current.length - 1) {
        speechRetryTimerRef.current = window.setTimeout(() => speakChunk(index + 1, 0), 30);
        return;
      }
      currentUtteranceRef.current = null;
      setIsSpeaking(false);
      setIsPaused(false);
      setCurrentWordRange(null);
      setTtsStatus('Okuma tamamlandı.');
      setSettings((prev) => ({ ...prev, lastPosition: 0 }));
      setSelection({ start: 0, end: 0 });
    };

    const synth = window.speechSynthesis;
    synth.resume();
    pushTtsDebugLog(`speechSynthesis.speak çağrıldı. speaking=${synth.speaking} pending=${synth.pending} paused=${synth.paused}`);
    synth.speak(utterance);
    speechStartGuardRef.current = window.setTimeout(() => {
      if (speechStopRequestedRef.current || isPausedRef.current) return;
      if (currentChunkIndexRef.current !== index) return;
      if (synth.speaking || synth.pending) return;
      if (voiceCandidateIndex < voiceCandidates.length - 1) {
        pushTtsDebugLog('Başlangıç guard tetiklendi, yeni ses adayı deneniyor.');
        speakChunk(index, voiceCandidateIndex + 1);
        return;
      }
      pushTtsDebugLog('Başlangıç guard başarısız: hiçbir ses konuşmayı başlatmadı.');
      setIsSpeaking(false);
      setTtsStatus('');
      setTtsError('Metin okuma başlatılamadı. Tarayıcı ses ayarını veya seçili sesi kontrol edin.');
    }, 1200);
  };

  const handleSpeak = () => {
    if (!speechSupported || !text.trim()) return;
    if (isPausedRef.current && speechChunksRef.current.length > 0) {
      pushTtsDebugLog('Resume çağrıldı.');
      speechStopRequestedRef.current = false;
      manualPauseRequestedRef.current = false;
      backgroundResumePendingRef.current = false;
      window.speechSynthesis.resume();
      setIsPaused(false);
      setIsSpeaking(true);
      setTtsError('');
      setTtsStatus(`Okunuyor ${currentChunkIndexRef.current + 1}/${speechChunksRef.current.length}`);
      return;
    }
    pushTtsDebugLog(`Yeni okuma başlatılıyor. Metin uzunluğu=${text.length}, son konum=${settings.lastPosition}`);
    startSpeechSession(undefined, 'Kullanıcı başlattı');
  };

  const handlePause = () => {
    if (!speechSupported) return;
    if (!isSpeakingRef.current) return;
    pushTtsDebugLog('Pause çağrıldı.');
    manualPauseRequestedRef.current = true;
    backgroundResumePendingRef.current = false;
    speechStopRequestedRef.current = false;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    if (speechKeepAliveRef.current !== null) {
      window.clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    window.speechSynthesis.pause();
    setIsPaused(true);
    setIsSpeaking(false);
    setTtsStatus('Okuma duraklatıldı.');
    persistLastPosition(settingsRef.current.lastPosition);
  };

  const handleStop = () => {
    stopSpeaking(true);
    setTtsStatus('Okuma durduruldu.');
  };

  const handleToggleEditMode = () => {
    if (isSpeaking) stopSpeaking(false);
    if (!isEditingText) {
      setTextBeforeEdit(text);
      setIsEditingText(true);
      window.setTimeout(() => textInputRef.current?.focus(), 0);
      return;
    }
    setIsEditingText(false);
  };

  const handleSaveEdit = () => {
    setIsEditingText(false);
    persistLastPosition(selection.start);
  };

  const handleCancelEdit = () => {
    setText(textBeforeEdit);
    setIsEditingText(false);
    setCurrentWordRange(null);
  };

  const handleClearText = () => {
    if (!text.trim()) return;
    if (!window.confirm('Tüm metni silmek istediğinize emin misiniz?')) return;
    stopSpeaking(true);
    setText('');
    setTextBeforeEdit('');
    setTtsStatus('');
    setTtsError('');
  };

  const renderSpokenText = () => {
    if (!currentWordRange || !text) return <p className="tts-display-text">{text || 'Metin burada görünecek.'}</p>;
    const before = text.slice(0, currentWordRange.charIndex);
    const current = text.slice(currentWordRange.charIndex, currentWordRange.charIndex + currentWordRange.charLength);
    const after = text.slice(currentWordRange.charIndex + currentWordRange.charLength);
    return (
      <p className="tts-display-text">
        {before}
        <span ref={currentWordRef} className="tts-highlight">{current}</span>
        {after}
      </p>
    );
  };

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Karakter</span>
          <strong>{textCharCount}</strong>
          <small>Metnin toplam karakter uzunluğu</small>
        </div>
        <div className="utility-summary-card">
          <span>Kelime</span>
          <strong>{textWordCount}</strong>
          <small>Hızlı uzunluk ve yoğunluk ölçümü</small>
        </div>
        <div className="utility-summary-card">
          <span>Tahmini süre</span>
          <strong>{estimatedListenMinutes} dk</strong>
          <small>{settings.speed.toFixed(1)}x hız ve {voices.length} ses</small>
        </div>
      </div>
      <div className="card tts-reader-shell">
        {!speechSupported ? <div className="warning">Bu tarayıcı metin okuma API desteği sunmuyor.</div> : null}
        {ttsStatus ? <div className="ok">{ttsStatus}</div> : null}
        {ttsError ? <div className="error">{ttsError}</div> : null}
        <div className="tts-stats-row muted">
          <span>Konum: {settings.lastPosition}</span>
          <span>{isEditingText ? 'Düzenleme modu açık' : isPaused ? 'Duraklatıldı' : 'Okuma modu'}</span>
        </div>
        <div className="row wrap tts-control-row">
          <label className="row">
            <span>Hız</span>
            <input type="range" min="0.25" max="2" step="0.05" value={settings.speed} onChange={(event) => setSettings((prev) => ({ ...prev, speed: Number(event.target.value) }))} />
            <strong>{settings.speed.toFixed(2)}x</strong>
          </label>
          <select className="text-input slim" value={settings.voice || ''} onChange={(event) => setSettings((prev) => ({ ...prev, voice: event.target.value || undefined }))}>
            <option value="">Varsayılan Ses</option>
            {voices.map((voice) => (
              <option key={`${voice.lang}-${voice.name}`} value={voice.name}>{voice.name} ({voice.lang})</option>
            ))}
          </select>
          {!isEditingText ? <button className="secondary-btn" onClick={handleToggleEditMode}>Düzenle</button> : null}
          {isEditingText ? <button className="primary-btn" onClick={handleSaveEdit}>Düzenlemeyi Kaydet</button> : null}
          {isEditingText ? <button className="secondary-btn" onClick={handleCancelEdit}>İptal</button> : null}
          {!isEditingText ? <button className="primary-btn" onClick={handleSpeak} disabled={(isSpeaking && !isPaused) || !text.trim()}>{isPaused ? 'Devam Et' : 'Başlat / Devam Et'}</button> : null}
          {!isEditingText ? <button className="secondary-btn" onClick={handlePause} disabled={!text.trim() || (!isSpeaking && !isPaused)}>{isPaused ? 'Sürdür' : 'Duraklat'}</button> : null}
          {!isEditingText ? <button className="secondary-btn" onClick={handleStop} disabled={!text.trim()}>Bitir</button> : null}
          <button className="secondary-btn" onClick={() => void copyText(text)} disabled={!text.trim()}>Metni Kopyala</button>
          <button className="secondary-btn" onClick={handleClearText} disabled={!text.trim()}>Temizle</button>
        </div>
        {isEditingText ? (
          <textarea
            ref={textInputRef}
            className="editor tts-editor"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onSelect={(event) => setSelection({ start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })}
            placeholder="Okutulacak metni yazın"
          />
        ) : (
          <div className="tts-preview-panel">{isSpeaking ? renderSpokenText() : <p className="tts-display-text">{text || 'Metin burada görünecek.'}</p>}</div>
        )}
      </div>
    </section>
  );
}

function CekilisPage() {
  const [state, setState] = useState<CekilisPersistedState>(() =>
    loadJson<CekilisPersistedState>(CEKILIS_STATE_KEY, {
      drawMode: 'normal',
      entries: '',
      winnerCount: '1',
      backupCount: '0',
      winners: [],
      backups: [],
      wheelResult: null,
    })
  );

  useEffect(() => {
    saveJson(CEKILIS_STATE_KEY, state);
  }, [state]);

  const parsedEntries = state.entries.split('\n').map((item) => item.trim()).filter(Boolean);
  const uniqueEntryCount = new Set(parsedEntries).size;
  const duplicateEntryCount = Math.max(0, parsedEntries.length - uniqueEntryCount);
  const [cinemaTypeFilter, setCinemaTypeFilter] = useState<CinemaDrawType>('Film');
  const [cinemaGenreFilter, setCinemaGenreFilter] = useState('Tümü');
  const [filmLengthFilter, setFilmLengthFilter] = useState<FilmLengthFilter>('Tümü');
  const [showCinemaImportPanel, setShowCinemaImportPanel] = useState(false);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);

  const wheelColors = ['#FFD700', '#FF6347', '#ADFF2F', '#40E0D0', '#EE82EE', '#FFA500', '#7FFF00', '#DC143C', '#00BFFF', '#FF69B4', '#32CD32', '#FF4500'];

  const waitingCinemaItems = useMemo(() => {
    const list = loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, []);
    if (!Array.isArray(list)) return [] as CinemaItem[];
    return list
      .map((item) => normalizeCinemaItem(item))
      .filter((item): item is CinemaItem => item !== null && item.status === 'İzleyeceğim');
  }, [state.entries, state.winners, state.backups]);

  const cinemaTypeCounts = useMemo(
    () => ({
      Film: waitingCinemaItems.filter((item) => item.category === 'Film').length,
      Dizi: waitingCinemaItems.filter((item) => item.category === 'Dizi').length,
    }),
    [waitingCinemaItems]
  );

  const cinemaGenreCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: waitingCinemaItems.filter((item) => item.category === cinemaTypeFilter).length };
    waitingCinemaItems
      .filter((item) => item.category === cinemaTypeFilter)
      .forEach((item) => {
        (item.genre || '')
          .split(',')
          .map((token) => token.trim())
          .filter(Boolean)
          .forEach((token) => {
            counts[token] = (counts[token] || 0) + 1;
          });
      });
    return counts;
  }, [cinemaTypeFilter, waitingCinemaItems]);

  const cinemaGenreOptions = useMemo(() => ['Tümü', ...Object.keys(cinemaGenreCounts).filter((key) => key !== 'Tümü')], [cinemaGenreCounts]);

  const cinemaFilmLengthCounts = useMemo(() => {
    const filteredItems = waitingCinemaItems.filter((item) => item.category === 'Film');
    const counts: Record<FilmLengthFilter, number> = { Tümü: filteredItems.length, 'Kısa Film': 0, 'Uzun Film': 0 };
    filteredItems.forEach((item) => {
      const minutes = parseDurationToMinutes(item.duration);
      if (!minutes) return;
      if (minutes < 105) counts['Kısa Film'] += 1;
      if (minutes > 105) counts['Uzun Film'] += 1;
    });
    return counts;
  }, [waitingCinemaItems]);

  const filteredCinemaPool = useMemo(() => {
    return waitingCinemaItems.filter((item) => {
      if (item.category !== cinemaTypeFilter) return false;
      if (cinemaGenreFilter !== 'Tümü') {
        const haystack = (item.genre || '').toLocaleLowerCase('tr-TR');
        if (!haystack.includes(cinemaGenreFilter.toLocaleLowerCase('tr-TR'))) return false;
      }
      if (cinemaTypeFilter === 'Film' && filmLengthFilter !== 'Tümü') {
        const minutes = parseDurationToMinutes(item.duration);
        if (!minutes) return false;
        if (filmLengthFilter === 'Kısa Film' && minutes >= 105) return false;
        if (filmLengthFilter === 'Uzun Film' && minutes <= 105) return false;
      }
      return true;
    });
  }, [cinemaGenreFilter, cinemaTypeFilter, filmLengthFilter, waitingCinemaItems]);

  useEffect(() => {
    setCinemaGenreFilter('Tümü');
    setFilmLengthFilter('Tümü');
  }, [cinemaTypeFilter]);

  const mapCinemaItemToEntryLine = (item: CinemaItem) => {
    const parts = [
      item.title.trim(),
      item.category ? `[${item.category}]` : '',
      item.year ? `(${item.year})` : '',
      item.genre ? `- ${item.genre}` : '',
      item.imdbRating ? `• IMDb ${item.imdbRating}` : '',
    ].filter(Boolean);
    return parts.join(' ');
  };

  const draw = () => {
    const entries = state.entries.split('\n').map((item) => item.trim()).filter(Boolean);
    const winnerCount = Math.max(1, Number(state.winnerCount) || 1);
    const backupCount = Math.max(0, Number(state.backupCount) || 0);
    const total = winnerCount + backupCount;
    if (entries.length < total) {
      setState((prev) => ({ ...prev, wheelResult: `Toplam ${total} kişi seçmek için en az ${total} giriş olmalı.` }));
      return;
    }
    const pool = [...entries];
    const chosen: string[] = [];
    while (chosen.length < total) {
      const index = Math.floor(Math.random() * pool.length);
      chosen.push(pool[index]);
      pool.splice(index, 1);
    }
    const winners = chosen.slice(0, winnerCount);
    const backups = chosen.slice(winnerCount);
    const winner = winners.length > 0 ? winners[0] : null;
    setState((prev) => ({
      ...prev,
      winners,
      backups,
      wheelResult: winner ? `Kazanan: ${winner}` : null,
    }));
  };

  const drawWheel = () => {
    const entries = state.entries.split('\n').map((item) => item.trim()).filter(Boolean);
    if (entries.length < 2) {
      setState((prev) => ({ ...prev, wheelResult: 'Çark için en az 2 giriş olmalı.' }));
      return;
    }
    const anglePerSector = 360 / entries.length;
    const winnerIndex = Math.floor(Math.random() * entries.length);
    const targetSectorMidAngle = (winnerIndex * anglePerSector) + (anglePerSector / 2);
    const finalRotationOffset = (360 - targetSectorMidAngle) % 360;
    const totalRotation = wheelRotation + (360 * (5 + Math.floor(Math.random() * 4))) + finalRotationOffset;
    setWheelSpinning(true);
    setState((prev) => ({ ...prev, drawMode: 'wheel', winners: [], backups: [], wheelResult: 'Çark dönüyor...' }));
    setWheelRotation(totalRotation);
    window.setTimeout(() => {
      const normalizedRotation = ((totalRotation % 360) + 360) % 360;
      let visualWinnerIndex = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      entries.forEach((_, index) => {
        const centerAngle = (index * anglePerSector) + (anglePerSector / 2);
        const rotatedCenter = (centerAngle + normalizedRotation) % 360;
        const distance = Math.min(Math.abs(rotatedCenter), Math.abs(360 - rotatedCenter));
        if (distance < bestDistance) {
          bestDistance = distance;
          visualWinnerIndex = index;
        }
      });
      const winner = entries[visualWinnerIndex];
      setWheelSpinning(false);
      setState((prev) => ({
        ...prev,
        drawMode: 'wheel',
        winners: [winner],
        backups: [],
        wheelResult: `🎡 Çark sonucu: ${winner}`,
      }));
    }, 5200);
  };

  const addCinemaEntries = () => {
    if (filteredCinemaPool.length === 0) {
      setState((prev) => ({ ...prev, wheelResult: 'Seçilen kriterlerde sinema kaydı bulunamadı.' }));
      return;
    }
    const currentEntries = state.entries.split('\n').map((item) => item.trim()).filter(Boolean);
    const importLines = filteredCinemaPool.map((item) => mapCinemaItemToEntryLine(item));
    const merged = Array.from(new Set([...currentEntries, ...importLines]));
    setState((prev) => ({
      ...prev,
      entries: merged.join('\n'),
      winners: [],
      backups: [],
      wheelResult: `${importLines.length} sinema kaydı çekiliş listesine aktarıldı.`,
    }));
    setShowCinemaImportPanel(false);
  };

  const exportEntries = async () => {
    const payload = parsedEntries.join('\n');
    await copyText(payload);
    downloadTextFile(`cekilis-listesi-${Date.now()}.txt`, payload);
    setState((prev) => ({ ...prev, wheelResult: 'Liste kopyalandı ve dışa aktarıldı.' }));
  };

  const wheelGradient = useMemo(() => {
    if (parsedEntries.length === 0) return '';
    const anglePerSector = 360 / parsedEntries.length;
    return `conic-gradient(${parsedEntries.map((_, index) => `${wheelColors[index % wheelColors.length]} ${index * anglePerSector}deg ${(index + 1) * anglePerSector}deg`).join(', ')})`;
  }, [parsedEntries]);

  const wheelMetrics = useMemo(() => {
    const entryCount = parsedEntries.length;
    const wheelSize = Math.min(860, Math.max(360, 360 + Math.max(0, entryCount - 12) * 5));
    const labelWidth = entryCount > 72 ? 68 : entryCount > 56 ? 74 : entryCount > 40 ? 82 : entryCount > 24 ? 92 : 100;
    const labelFontSize = entryCount > 72 ? 9.5 : entryCount > 56 ? 10 : entryCount > 40 ? 10.5 : entryCount > 24 ? 11 : 11.5;
    const maxLabelChars = entryCount > 72 ? 7 : entryCount > 56 ? 8 : entryCount > 40 ? 9 : entryCount > 24 ? 10 : 12;
    const radiusPercent = entryCount > 72 ? 40 : entryCount > 56 ? 39 : entryCount > 40 ? 37 : entryCount > 24 ? 35 : entryCount > 10 ? 32 : 30;
    return { wheelSize, labelWidth, labelFontSize, maxLabelChars, radiusPercent };
  }, [parsedEntries.length]);

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Katılımcı</span>
          <strong>{parsedEntries.length}</strong>
          <small>Listeye yazılmış toplam satır</small>
        </div>
        <div className="utility-summary-card">
          <span>Benzersiz kişi</span>
          <strong>{uniqueEntryCount}</strong>
          <small>Mükerrerleri hızlıca fark et</small>
        </div>
        <div className="utility-summary-card">
          <span>Sinema havuzu</span>
          <strong>{filteredCinemaPool.length}</strong>
          <small>{cinemaTypeFilter} için seçili filtre sonucu</small>
        </div>
        <div className="utility-summary-card">
          <span>Tekrar satır</span>
          <strong>{duplicateEntryCount}</strong>
          <small>Aynı isimleri temizlemek için ipucu</small>
        </div>
      </div>
      <div className="card">
        <div className="row wrap draw-toolbar">
          <label className="draw-count-field">
            <span>Asil sayısı</span>
            <input className="text-input tiny" value={state.winnerCount} onChange={(event) => setState((prev) => ({ ...prev, winnerCount: event.target.value }))} placeholder="1" />
          </label>
          <label className="draw-count-field">
            <span>Yedek sayısı</span>
            <input className="text-input tiny" value={state.backupCount} onChange={(event) => setState((prev) => ({ ...prev, backupCount: event.target.value }))} placeholder="0" />
          </label>
          <div className="draw-action-pair">
            <button className={state.drawMode === 'normal' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, drawMode: 'normal' }))}>Normal Çekiliş</button>
            <button className={state.drawMode === 'wheel' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, drawMode: 'wheel' }))}>Çarklı Çekiliş</button>
          </div>
          <button className="secondary-btn" onClick={() => setShowCinemaImportPanel((prev) => !prev)}>{showCinemaImportPanel ? 'Sinema Menüsünü Kapat' : 'Sinemadan Çekiliş Yap'}</button>
          <button
            className="secondary-btn"
            onClick={() =>
              setState({
                drawMode: 'normal',
                entries: '',
                winnerCount: '1',
                backupCount: '0',
                winners: [],
                backups: [],
                wheelResult: null,
              })
            }
          >
            Temizle
          </button>
        </div>
        <div className="row wrap draw-run-row">
          {state.drawMode === 'normal' ? <button className="primary-btn" onClick={draw} disabled={parsedEntries.length === 0}>Çekilişi Başlat</button> : null}
          {state.drawMode === 'wheel' ? <button className="primary-btn" onClick={drawWheel} disabled={wheelSpinning || parsedEntries.length < 2}>{wheelSpinning ? 'Çark dönüyor...' : 'Çarkı Çevir'}</button> : null}
        </div>
        {showCinemaImportPanel ? (
          <div className="draw-import-panel">
            <div className="panel-title">Sinemadan çekiliş listesi oluştur</div>
            <div className="chips-row filter-chip-row">
              {(['Film', 'Dizi'] as const).map((filter) => (
                <button key={filter} className={cinemaTypeFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCinemaTypeFilter(filter)}>
                  {filter} ({cinemaTypeCounts[filter] || 0})
                </button>
              ))}
            </div>
            <div className="chips-row filter-chip-row">
              {cinemaGenreOptions.map((filter) => (
                <button key={filter} className={cinemaGenreFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCinemaGenreFilter(filter)}>
                  {filter} ({cinemaGenreCounts[filter] || 0})
                </button>
              ))}
            </div>
            {cinemaTypeFilter === 'Film' ? (
              <div className="chips-row filter-chip-row">
                {(['Tümü', 'Kısa Film', 'Uzun Film'] as const).map((filter) => (
                  <button key={filter} className={filmLengthFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilmLengthFilter(filter)}>
                    {filter} ({cinemaFilmLengthCounts[filter] || 0})
                  </button>
                ))}
              </div>
            ) : null}
            <div className="row wrap draw-import-actions">
              <button className="secondary-btn" onClick={addCinemaEntries}>Seçili Filtreyi Listeye Aktar</button>
              <span className="muted">Hazır havuz: {filteredCinemaPool.slice(0, 4).map((item) => item.title).join(', ') || 'Henüz uygun kayıt yok.'}{filteredCinemaPool.length > 4 ? ` +${filteredCinemaPool.length - 4} kayıt` : ''}</span>
            </div>
          </div>
        ) : null}
        <textarea
          className="editor"
          value={state.entries}
          onChange={(event) => setState((prev) => ({ ...prev, entries: event.target.value }))}
          placeholder="Her satıra bir isim"
        />
        {state.wheelResult ? <div className="result-box">{state.wheelResult}</div> : null}
        {state.drawMode === 'wheel' && parsedEntries.length > 0 ? (
          <div
            className="wheel-stage"
            style={{
              '--wheel-size': `${wheelMetrics.wheelSize}px`,
              '--wheel-label-width': `${wheelMetrics.labelWidth}px`,
              '--wheel-label-font-size': `${wheelMetrics.labelFontSize}px`,
            } as React.CSSProperties}
          >
            <div className="wheel-pointer" />
            <div className="wheel-shell">
              <div className="wheel-face" style={{ background: wheelGradient, transform: `rotate(${wheelRotation}deg)` }}>
                {parsedEntries.map((entry, index) => {
                  const anglePerSector = 360 / parsedEntries.length;
                  const centerAngle = (index * anglePerSector) + (anglePerSector / 2) - 90;
                  const posX = 50 + (Math.cos((centerAngle * Math.PI) / 180) * wheelMetrics.radiusPercent);
                  const posY = 50 + (Math.sin((centerAngle * Math.PI) / 180) * wheelMetrics.radiusPercent);
                  return (
                    <span
                      key={`${entry}-${index}`}
                      className="wheel-segment-label"
                      style={{ left: `${posX}%`, top: `${posY}%` }}
                      title={entry}
                    >
                      <span>{entry.length > wheelMetrics.maxLabelChars ? `${entry.slice(0, Math.max(4, wheelMetrics.maxLabelChars - 1))}…` : entry}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <div className="two-col">
        <div className="card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="draw" className="tool-icon" /></span><span>Kazananlar</span></h3>
          <div className="list-wrap">
            {state.winners.map((item, index) => (
              <div key={`${item}-${index}`} className="list-item"><strong>{index + 1}. {item}</strong></div>
            ))}
            {state.winners.length === 0 ? <p className="muted">Henüz kazanan yok.</p> : null}
          </div>
        </div>
        <div className="card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="spark" className="tool-icon" /></span><span>Yedekler</span></h3>
          <div className="list-wrap">
            {state.backups.map((item, index) => (
              <div key={`${item}-${index}`} className="list-item"><strong>{index + 1}. {item}</strong></div>
            ))}
            {state.backups.length === 0 ? <p className="muted">Henüz yedek yok.</p> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function HomePage() {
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
  const countdownDateTimeInputRef = useRef<HTMLInputElement | null>(null);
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

  const addCountdown = () => {
    if (!countdownDateTime) return;
    const parsed = new Date(countdownDateTime);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) return;
    const title = countdownTitle.trim() || 'Yeni Geri Sayım';
    setCountdowns((prev) => [{ id: `${Date.now()}`, title, targetDate: parsed.toISOString() }, ...prev]);
    setCountdownTitle('');
    setCountdownDateTime('');
  };

  const openCountdownDatePicker = () => {
    const input = countdownDateTimeInputRef.current;
    if (!input) return;
    if ('showPicker' in input && typeof input.showPicker === 'function') {
      input.showPicker();
      return;
    }
    input.focus();
    input.click();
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
    }));
    const builtInMapped = collapseBuiltInSpecialDaysForList(resolveBuiltInSpecialDaysForYears([currentYear, currentYear + 1]))
      .filter((event) => event.date <= after30 && (event.endDate || event.date) >= todayMin)
      .map((event) => ({
        id: `builtin-${event.id}`,
        date: event.date,
        endDate: event.endDate,
        title: event.title,
        source: event.source,
      }));
    const customMapped = customEvents.map((event) => ({
      id: event.id,
      date: event.date,
      title: event.title,
      source: 'Normal',
    }));
    const googleMapped = googleEvents.map((event) => ({
      id: event.id,
      date: event.date,
      title: event.title,
      source: 'Google' as const,
    }));
    return [...customMapped, ...fixedMapped, ...builtInMapped, ...googleMapped]
      .filter((event) => event.date > todayMin && event.date <= after30)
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
        time: event.time || '',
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
  const monthSeed = todaySeed.slice(0, 7);
  const movieCandidates = loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, [])
    .filter((item): item is Partial<CinemaItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
    .filter((item) => item.status === 'İzleyeceğim' && item.category === 'Film')
    .sort((left, right) => left.title.localeCompare(right.title, 'tr'));
  const bookCandidates = loadJson<Partial<BookItem>[]>(KITAPLIK_BOOKS_KEY, [])
    .filter((item): item is Partial<BookItem> & { id: string; title: string } => typeof item?.id === 'string' && typeof item?.title === 'string')
    .filter((item) => item.status === 'Okuyacağım')
    .sort((left, right) => left.title.localeCompare(right.title, 'tr'));
  const dailyMovieSuggestion = pickDailyStableItem(movieCandidates, `${todaySeed}-movie`);
  const monthlyBookSuggestion = pickDailyStableItem(bookCandidates, `${monthSeed}-book`);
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
                <span className="home-hero-pick-label"><ToolIcon name="movie" className="tool-icon" /> Bugunun Filmi</span>
                <div className="home-hero-pick-body">
                  {dailyMovieSuggestion?.coverUrl ? (
                    <img className="home-hero-pick-cover" src={dailyMovieSuggestion.coverUrl} alt={dailyMovieSuggestion.title} loading="lazy" />
                  ) : (
                    <div className="home-hero-pick-cover placeholder"><ToolIcon name="movie" className="tool-icon" /></div>
                  )}
                  <div className="home-hero-pick-copy">
                    <strong>{dailyMovieSuggestion ? dailyMovieSuggestion.title : 'Izleyecegin film bulunmuyor'}</strong>
                    <small>{dailyMovieSuggestion ? `${dailyMovieSuggestion.year || 'Yil belirtilmedi'} • ${dailyMovieSuggestion.genre || 'Tur belirtilmedi'}` : 'Sinema aracindaki Izleyecegim listesinden gunluk oneriler burada gorunur.'}</small>
                  </div>
                </div>
              </div>
              <div className="home-hero-pick-card">
                <span className="home-hero-pick-label"><ToolIcon name="books" className="tool-icon" /> Ayin Kitabi</span>
                <div className="home-hero-pick-body">
                  {monthlyBookSuggestion?.coverUrl ? (
                    <img className="home-hero-pick-cover" src={monthlyBookSuggestion.coverUrl} alt={monthlyBookSuggestion.title} loading="lazy" />
                  ) : (
                    <div className="home-hero-pick-cover placeholder"><ToolIcon name="books" className="tool-icon" /></div>
                  )}
                  <div className="home-hero-pick-copy">
                    <strong>{monthlyBookSuggestion ? monthlyBookSuggestion.title : 'Okuyacagin kitap bulunmuyor'}</strong>
                    <small>{monthlyBookSuggestion ? `${monthlyBookSuggestion.author || 'Yazar belirtilmedi'} • ${monthlyBookSuggestion.category || 'Kategori belirtilmedi'}` : 'Kitaplik aracindaki Okuyacagim listesinden aylik oneriler burada gorunur.'}</small>
                  </div>
                </div>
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
                {nextPersonalEvent ? <span className={`${getSourceChipClassName(nextPersonalEvent.source)} home-spotlight-chip`}>{getSourceChipLabel(nextPersonalEvent.source)}</span> : null}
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
              <span className={getSourceChipClassName(event.source)}>{getSourceChipLabel(event.source)}</span>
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
                  <button className="danger-btn" onClick={() => setGoals((prev) => prev.filter((item) => item.id !== goal.id))}>Sil</button>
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
                <button className="danger-btn" onClick={() => setWeeklyChecklist((prev) => prev.filter((check) => check.id !== item.id))}>Sil</button>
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
              ref={countdownDateTimeInputRef}
              className="text-input slim countdown-picker-input"
              type="datetime-local"
              value={countdownDateTime}
              onChange={(event) => setCountdownDateTime(event.target.value)}
              min={new Date().toISOString().slice(0, 16)}
              aria-label="Geri sayım tarih ve saati"
            />
            <button className="icon-btn countdown-picker-btn" type="button" onClick={openCountdownDatePicker} aria-label="Takvimden tarih ve saat seç">
              <ToolIcon name="calendar" className="tool-icon" />
            </button>
          </div>
          <button className="primary-btn" onClick={addCountdown}>Geri Sayım Ekle</button>
        </div>
        <div className="list-wrap">
          {countdowns.map((countdown) => (
            <div key={countdown.id} className="list-item">
              <div>
                <strong>{countdown.title}</strong>
                <div className="muted">{getCountdownRemaining(countdown.targetDate)}</div>
              </div>
              <button className="danger-btn" onClick={() => setCountdowns((prev) => prev.filter((item) => item.id !== countdown.id))}>Sil</button>
            </div>
          ))}
          {countdowns.length === 0 ? <p className="muted">Henüz geri sayım yok.</p> : null}
        </div>
      </div>
    </section>
  );
}

function TakvimPage() {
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

function CeviriPage() {
  const [input, setInput] = useState('');
  const [direction, setDirection] = useState<TranslationDirection>('en2tr');
  const [result, setResult] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [learnedWords, setLearnedWords] = useState<LearnedWordItem[]>(() => loadJson<LearnedWordItem[]>(LEARNED_WORDS_KEY, []));
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>(() => loadJson<RecentSearchItem[]>(RECENT_SEARCHES_KEY, []));
  const autoTranslateTimeoutRef = useRef<number | null>(null);
  const translateRequestIdRef = useRef(0);

  useEffect(() => {
    saveJson(LEARNED_WORDS_KEY, learnedWords);
  }, [learnedWords]);

  useEffect(() => {
    saveJson(RECENT_SEARCHES_KEY, recentSearches);
  }, [recentSearches]);

  const learnedCurrent = (() => {
    const query = input.trim();
    if (!query || !result) return false;
    const original = direction === 'en2tr' ? query : result;
    const translated = direction === 'en2tr' ? result : query;
    return learnedWords.some((item) => item.originalWord === original && item.translatedWord === translated && item.direction === direction);
  })();

  const translateNow = async (query?: string, options?: { saveRecent?: boolean; requestId?: number }) => {
    const text = (query ?? input).trim();
    const shouldSaveRecent = options?.saveRecent ?? true;
    const requestId = options?.requestId;
    const isCurrentRequest = () => requestId === undefined || requestId === translateRequestIdRef.current;
    if (!text) {
      if (isCurrentRequest()) {
        setResult('');
        setError('');
        setIsLoading(false);
      }
      return;
    }
    if (!isCurrentRequest()) return;
    if (!DEEPL_TRANSLATE_URL) {
      setError('DeepL çeviri bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      setResult('');
      setIsLoading(false);
      return;
    }
    setError('');
    setIsLoading(true);
    const saveRecentSearch = () => {
      setRecentSearches((prev) => [
        { id: `${Date.now()}`, query: text, direction, createdAt: Date.now() },
        ...prev.filter((item) => item.query !== text || item.direction !== direction),
      ].slice(0, 12));
    };
    try {
      const sourceLang = direction === 'en2tr' ? 'EN' : 'TR';
      const targetLang = direction === 'en2tr' ? 'TR' : 'EN';
      const params = new URLSearchParams();
      params.append('text', text);
      params.append('target_lang', targetLang);
      params.append('source_lang', sourceLang);
      const response = await fetchWithWorkerAuth(DEEPL_TRANSLATE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: params.toString(),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.translations?.[0]?.text) {
        throw new Error((payload as { message?: string } | null)?.message || `Çeviri başarısız (${response.status})`);
      }
      const translated = String(payload.translations[0].text).trim();
      if (!translated) throw new Error('DeepL boş çeviri döndürdü.');
      if (isCurrentRequest()) {
        setResult(translated);
        if (shouldSaveRecent) saveRecentSearch();
      }
    } catch (e: unknown) {
      if (isCurrentRequest()) {
        const message = (e as { message?: string }).message || 'Çeviri işlemi başarısız.';
        const normalized = message.toLocaleLowerCase('tr-TR').includes('failed to fetch')
          ? 'DeepL bağlantısı kurulamadı. İnterneti ve API anahtarını kontrol edin.'
          : message;
        setError(normalized);
        setResult('');
      }
    } finally {
      if (isCurrentRequest()) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (autoTranslateTimeoutRef.current !== null) {
      window.clearTimeout(autoTranslateTimeoutRef.current);
      autoTranslateTimeoutRef.current = null;
    }
    const trimmed = input.trim();
    if (!trimmed) {
      translateRequestIdRef.current += 1;
      setResult('');
      setError('');
      setIsLoading(false);
      return;
    }
    const nextRequestId = translateRequestIdRef.current + 1;
    translateRequestIdRef.current = nextRequestId;
    autoTranslateTimeoutRef.current = window.setTimeout(() => {
      void translateNow(trimmed, { saveRecent: true, requestId: nextRequestId });
    }, 350);
    return () => {
      if (autoTranslateTimeoutRef.current !== null) {
        window.clearTimeout(autoTranslateTimeoutRef.current);
        autoTranslateTimeoutRef.current = null;
      }
    };
  }, [input, direction]);

  const toggleLearned = () => {
    const query = input.trim();
    if (!query || !result) return;
    const original = direction === 'en2tr' ? query : result;
    const translated = direction === 'en2tr' ? result : query;
    const exists = learnedWords.some((item) => item.originalWord === original && item.translatedWord === translated && item.direction === direction);
    if (exists) {
      setLearnedWords((prev) => prev.filter((item) => !(item.originalWord === original && item.translatedWord === translated && item.direction === direction)));
      return;
    }
    setLearnedWords((prev) => [
      {
        id: `${Date.now()}-${original}`,
        originalWord: original,
        translatedWord: translated,
        direction,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
  };

  return (
    <section>
      <p className="muted">Mobildeki öğrenilen kelimeler ve son aramalar ile uyumlu çalışır.</p>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Son aramalar</span>
          <strong>{recentSearches.length}</strong>
          <small>Hızlı geri çağırma için tutulur</small>
        </div>
        <div className="utility-summary-card">
          <span>Öğrenilenler</span>
          <strong>{learnedWords.length}</strong>
          <small>Sözlük listesine alınmış kayıtlar</small>
        </div>
        <div className="utility-summary-card">
          <span>Aktif yön</span>
          <strong>{direction === 'en2tr' ? 'EN → TR' : 'TR → EN'}</strong>
          <small>Yön değiştiğinde otomatik çeviri sürer</small>
        </div>
      </div>
      <div className="translation-direction-switch">
        <button
          className={direction === 'en2tr' ? 'translation-direction-btn active' : 'translation-direction-btn'}
          onClick={() => setDirection('en2tr')}
        >
          EN → TR
        </button>
        <button className="translation-direction-swap" onClick={() => setDirection((prev) => (prev === 'en2tr' ? 'tr2en' : 'en2tr'))} aria-label="Yönü değiştir">
          ↔
        </button>
        <button
          className={direction === 'tr2en' ? 'translation-direction-btn active' : 'translation-direction-btn'}
          onClick={() => setDirection('tr2en')}
        >
          TR → EN
        </button>
      </div>
      <div className="card">
        <textarea
          className="editor short-editor"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Çevrilecek metni yazın"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void translateNow();
            }
          }}
        />
        <div className="card-actions">
          <button className="primary-btn" onClick={() => void translateNow(undefined, { saveRecent: true })} disabled={isLoading}>
            {isLoading ? 'Çevriliyor...' : 'Çevir'}
          </button>
          <button className="secondary-btn" onClick={toggleLearned} disabled={!result}>{learnedCurrent ? 'Öğrenilenden Çıkar' : 'Öğrenilenlere Ekle'}</button>
          <button className="secondary-btn" onClick={() => void copyText(result)} disabled={!result}>Sonucu Kopyala</button>
        </div>
        {error ? <div className="error">{error}</div> : null}
        {result ? <div className="result-box">{result}</div> : null}
      </div>
      <div className="two-col">
        <div className="card">
          <div className="row wrap between">
            <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="clock" className="tool-icon" /></span><span>Son Aramalar</span></h3>
            <button className="secondary-btn" onClick={() => setRecentSearches([])}>Son Aramaları Temizle</button>
          </div>
          {recentSearches.length === 0 ? <p className="muted">Kayıt yok.</p> : recentSearches.map((item) => (
            <button key={item.id} className="list-item-btn" onClick={() => { setInput(item.query); setDirection(item.direction); }}>
              <span>{item.direction === 'en2tr' ? 'EN→TR' : 'TR→EN'}</span>
              <strong>{item.query}</strong>
            </button>
          ))}
        </div>
        <div className="card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="books" className="tool-icon" /></span><span>Öğrenilenler</span></h3>
          {learnedWords.length === 0 ? <p className="muted">Henüz kelime yok.</p> : learnedWords.map((item) => (
            <div key={item.id} className="list-item">
              <div>
                <strong>{item.originalWord}</strong>
                <div className="muted">{item.translatedWord}</div>
              </div>
              <button className="danger-btn" onClick={() => setLearnedWords((prev) => prev.filter((x) => x.id !== item.id))}>Sil</button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function AhmetGptPage() {
  const [chats, setChats] = useState<Record<string, ChatSession>>(() => loadJson<Record<string, ChatSession>>(CHATS_STORAGE_KEY, {}));
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => localStorage.getItem(CURRENT_CHAT_ID_KEY));
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (Object.keys(chats).length === 0) {
      const id = `chat-${Date.now()}`;
      const firstChat: ChatSession = { id, name: 'Yeni Sohbet', messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
      setChats({ [id]: firstChat });
      setCurrentChatId(id);
    }
  }, [chats]);

  useEffect(() => {
    if (Object.keys(chats).length > 0) {
      saveJson(CHATS_STORAGE_KEY, chats);
    }
  }, [chats]);

  useEffect(() => {
    if (currentChatId) {
      localStorage.setItem(CURRENT_CHAT_ID_KEY, currentChatId);
    }
  }, [currentChatId]);

  useEffect(() => {
    const node = messagesRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [currentChatId, isLoading, chats]);

  const currentChat = currentChatId ? chats[currentChatId] : null;

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || !currentChatId) return;
    if (!AI_CHAT_API_URL) {
      setError('AhmetGPT bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    setError('');
    const nextChats = { ...chats };
    const session = nextChats[currentChatId];
    if (!session) return;
    const userMessage: AhmetMessage = { id: `${Date.now()}-user`, text, sender: 'user', timestamp: Date.now() };
    const history = Array.isArray(session.apiChatHistory) ? [...session.apiChatHistory] : [];
    history.push({ role: 'user', parts: [{ text }] });
    session.messages = [...session.messages, userMessage];
    session.apiChatHistory = history;
    session.lastModified = Date.now();
    setChats(nextChats);
    setInput('');
    setIsLoading(true);
    try {
      const response = await fetchWithWorkerAuth(AI_CHAT_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: [{ role: 'system', content: HIDDEN_ROLE_PROMPT }, ...history.map((item) => ({ role: item.role === 'model' ? 'assistant' : 'user', content: item.parts[0]?.text || '' }))],
          temperature: 0.7,
          max_tokens: 2048,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error?.message || `İstek başarısız (${response.status})`);
      }
      const content = String(payload?.content || payload?.choices?.[0]?.message?.content || '').trim();
      if (!content) throw new Error('Boş yanıt döndü.');
      const botMessage: AhmetMessage = { id: `${Date.now()}-gemini`, text: content, sender: 'gemini', timestamp: Date.now() };
      const patched = { ...nextChats };
      const patchedSession = patched[currentChatId];
      if (!patchedSession) return;
      const patchedHistory = Array.isArray(patchedSession.apiChatHistory) ? [...patchedSession.apiChatHistory] : [];
      patchedHistory.push({ role: 'model', parts: [{ text: content }] });
      patchedSession.messages = [...patchedSession.messages, botMessage];
      patchedSession.apiChatHistory = patchedHistory;
      patchedSession.lastModified = Date.now();
      if (patchedSession.name === 'Yeni Sohbet') {
        patchedSession.name = content.substring(0, 30) + (content.length > 30 ? '...' : '');
      }
      setChats(patched);
    } catch (e: unknown) {
      setError((e as { message?: string }).message || 'Mesaj gönderilemedi.');
    } finally {
      setIsLoading(false);
    }
  };

  const startNewChat = () => {
    const id = `chat-${Date.now()}`;
    const newChat: ChatSession = { id, name: 'Yeni Sohbet', messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
    setChats((prev) => ({ ...prev, [id]: newChat }));
    setCurrentChatId(id);
  };

  const deleteChat = (chatId: string) => {
    if (!window.confirm('Bu sohbeti silmek istediğinize emin misiniz?')) return;
    setChats((prev) => {
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
    if (currentChatId === chatId) {
      const remain = Object.keys(chats).filter((id) => id !== chatId);
      setCurrentChatId(remain.length > 0 ? remain[0] : null);
    }
  };

  const orderedChats = Object.values(chats).sort((a, b) => b.lastModified - a.lastModified);

  return (
    <section>
      <div className={isSidebarOpen ? 'chat-shell' : 'chat-shell sidebar-closed'}>
        <aside className={isSidebarOpen ? 'chat-sidebar' : 'chat-sidebar collapsed'}>
          <div className="chat-sidebar-head">
            <div>
              <span className="sidebar-section-label">Sohbet alanı</span>
              <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="chat" className="tool-icon" /></span><span>Konuşmalar</span></h3>
            </div>
            <button
              className={isSidebarOpen ? 'chat-sidebar-toggle active' : 'chat-sidebar-toggle'}
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              aria-label={isSidebarOpen ? 'Sohbetleri gizle' : 'Sohbetleri göster'}
              aria-pressed={isSidebarOpen}
              title={isSidebarOpen ? 'Sohbetleri gizle' : 'Sohbetleri göster'}
            >
              <ToolIcon name="panel" className="tool-icon" />
            </button>
          </div>
          {isSidebarOpen ? (
            <>
              <div className="chat-sidebar-top">
                <button className="primary-btn full" onClick={startNewChat}>+ Yeni Sohbet</button>
                <div className="chat-sidebar-meta">Toplam {orderedChats.length} sohbet</div>
              </div>
              <div className="chat-list">
                {orderedChats.map((chat) => (
                  <div key={chat.id} className="chat-row">
                    <button className={chat.id === currentChatId ? 'chat-nav active' : 'chat-nav'} onClick={() => setCurrentChatId(chat.id)}>
                      <span className="chat-nav-title">{chat.name}</span>
                      <span className="chat-nav-meta">{chat.messages.length} mesaj • {new Date(chat.lastModified).toLocaleDateString('tr-TR')}</span>
                    </button>
                    <button className="chat-delete-btn" onClick={() => deleteChat(chat.id)} aria-label="Sohbeti sil">×</button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </aside>
        <div className="chat-main">
          <div className="chat-messages" ref={messagesRef}>
            {(currentChat?.messages || []).map((message) => (
              <div key={message.id} className={message.sender === 'user' ? 'bubble user' : 'bubble bot'}>
                <div>{message.text}</div>
                <small className="muted">{new Date(message.timestamp).toLocaleString('tr-TR')}</small>
              </div>
            ))}
            {(currentChat?.messages || []).length === 0 ? <div className="empty-state compact">Yeni sohbete kısa bir mesaj yazıp akışı başlat.</div> : null}
            {isLoading ? <div className="muted">Ahmet yazıyor...</div> : null}
          </div>
          <div className="chat-input-row">
            <textarea
              className="editor short-editor"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Mesajını yaz..."
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
            />
            <button className="primary-btn" onClick={() => void sendMessage()} disabled={isLoading || !input.trim()}>
              {isLoading ? 'Gönderiliyor...' : 'Gönder'}
            </button>
          </div>
          {error ? <div className="error">{error}</div> : null}
        </div>
      </div>
    </section>
  );
}

function NotDefteriPage() {
  const [notes, setNotes] = useState<NoteItem[]>(() => loadJson<Partial<NoteItem>[]>(NOTES_ARRAY_KEY, []).map(normalizeNote));
  const [trash, setTrash] = useState<DeletedNoteItem[]>(() => loadJson<DeletedNoteItem[]>(NOTES_TRASH_KEY, []));
  const [title, setTitle] = useState(() => loadNoteDraft()?.title || '');
  const [content, setContent] = useState(() => loadNoteDraft()?.content || '');
  const [isPinnedDraft, setIsPinnedDraft] = useState(() => loadNoteDraft()?.isPinned || false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const composerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveJson(NOTES_ARRAY_KEY, notes);
  }, [notes]);

  useEffect(() => {
    saveJson(NOTES_TRASH_KEY, trash);
  }, [trash]);

  useEffect(() => {
    if (editingId) {
      localStorage.removeItem(NOTES_DRAFT_KEY);
      return;
    }
    if (!title.trim() && !content.trim() && !isPinnedDraft) {
      localStorage.removeItem(NOTES_DRAFT_KEY);
      return;
    }
    saveJson(NOTES_DRAFT_KEY, { title, content, isPinned: isPinnedDraft });
  }, [title, content, isPinnedDraft, editingId]);

  useEffect(() => {
    const now = Date.now();
    setTrash((prev) => prev.filter((item) => item.deletedAt + NOTES_TRASH_RETENTION_MS > now));
  }, []);

  const submit = () => {
    const body = content.trim();
    if (!body) return;
    if (editingId) {
      setNotes((prev) => prev.map((note) => (note.id === editingId ? { ...note, title: title.trim() || undefined, content: body, isPinned: isPinnedDraft } : note)));
      setEditingId(null);
    } else {
      const item: NoteItem = {
        id: `${Date.now()}`,
        title: title.trim() || undefined,
        content: body,
        createdAt: Date.now(),
        isPinned: isPinnedDraft,
      };
      setNotes((prev) => [item, ...prev]);
    }
    setTitle('');
    setContent('');
    setIsPinnedDraft(false);
    localStorage.removeItem(NOTES_DRAFT_KEY);
  };

  const editNote = (note: NoteItem) => {
    setEditingId(note.id);
    setTitle(note.title || '');
    setContent(note.content);
    setIsPinnedDraft(Boolean(note.isPinned));
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const moveToTrash = (id: string) => {
    const target = notes.find((note) => note.id === id);
    if (!target) return;
    setTrash((currentTrash) => [{ id: `trash-${target.id}-${Date.now()}`, note: normalizeNote(target), deletedAt: Date.now() }, ...currentTrash]);
    setNotes((prev) => prev.filter((note) => note.id !== id));
  };

  const restoreNote = (trashId: string) => {
    const target = trash.find((item) => item.id === trashId);
    if (!target) return;
    setNotes((prev) => [normalizeNote({ ...target.note, id: `${Date.now()}` }), ...prev]);
    setTrash((prev) => prev.filter((item) => item.id !== trashId));
  };

  const filtered = notes
    .filter((item) => {
      const query = search.trim().toLocaleLowerCase('tr-TR');
      if (!query) return true;
      return (item.title || '').toLocaleLowerCase('tr-TR').includes(query) || item.content.toLocaleLowerCase('tr-TR').includes(query);
    })
    .sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return b.createdAt - a.createdAt;
    });
  const pinnedNotesCount = notes.filter((item) => item.isPinned).length;
  const editingNote = editingId ? notes.find((item) => item.id === editingId) || null : null;

  return (
    <section className="notes-page">
      <div className="notes-summary-grid">
        <div className="notes-summary-card accent">
          <span>Toplam not</span>
          <strong>{notes.length}</strong>
          <small>Aktif çalışma alanındaki kayıtlar</small>
        </div>
        <div className="notes-summary-card">
          <span>Sabitlenen</span>
          <strong>{pinnedNotesCount}</strong>
          <small>Üstte tutulan hızlı erişim notları</small>
        </div>
        <div className="notes-summary-card">
          <span>Çöp kutusu</span>
          <strong>{trash.length}</strong>
          <small>30 gün dolmadan geri alınabilir</small>
        </div>
      </div>
      <div className="card notes-composer-card" ref={composerRef}>
        <div className="notes-composer-head">
          <div>
            <span className={editingId ? 'notes-mode-badge editing' : 'notes-mode-badge'}>{editingId ? 'Düzenleme modu' : 'Yeni not'}</span>
            <h3>{editingId ? (editingNote?.title || 'Başlıksız not') : 'Yeni not oluştur'}</h3>
            <p className="muted">{editingId ? 'Seçtiğin not doğrudan aşağıdaki editörde güncellenir.' : 'Hızlı not eklemek için başlık ve içerik alanını doldur. Yazdıkların taslak olarak korunur.'}</p>
          </div>
          {editingId ? <div className="notes-edit-meta">{editingNote ? new Date(editingNote.createdAt).toLocaleString('tr-TR') : ''}</div> : null}
        </div>
        <div className="notes-editor-grid">
          <div className="notes-editor-fields">
            <input className="text-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Başlık (opsiyonel)" />
            <textarea className="editor short-editor notes-editor-area" value={content} onChange={(event) => setContent(event.target.value)} placeholder="Not içeriği" />
            <label className={isPinnedDraft ? 'notes-pin-toggle active' : 'notes-pin-toggle'}>
              <input type="checkbox" checked={isPinnedDraft} onChange={(event) => setIsPinnedDraft(event.target.checked)} />
              <span className="notes-pin-icon"><ToolIcon name="pin" className="tool-icon" /></span>
              <span>{editingId ? 'Bu notu sabit tut' : 'Oluştururken sabitle'}</span>
            </label>
            <div className="card-actions">
              <button className="primary-btn" onClick={submit}>{editingId ? 'Notu Güncelle' : 'Not Ekle'}</button>
              {editingId ? <button className="secondary-btn" onClick={() => { setEditingId(null); setTitle(''); setContent(''); setIsPinnedDraft(false); }}>Düzenlemeyi İptal Et</button> : null}
            </div>
          </div>
          <div className="notes-editor-preview">
            <span className="sidebar-section-label">Canlı önizleme</span>
            {isPinnedDraft ? <div className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabitlenecek</span></div> : null}
            <strong>{title.trim() || 'Başlıksız Not'}</strong>
            <p>{content.trim() || 'Not içeriği burada görünecek.'}</p>
          </div>
        </div>
      </div>
      <div className="two-col">
        <div className="card notes-list-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="notes" className="tool-icon" /></span><span>Notlar</span></h3>
          <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Notlarda ara..." />
          <div className="list-wrap">
            {filtered.map((note) => (
              <div key={note.id} className={note.isPinned ? `list-item vertical note-card pinned${editingId === note.id ? ' active-edit' : ''}` : `list-item vertical note-card${editingId === note.id ? ' active-edit' : ''}`}>
                <div>
                  <div className="note-card-head">
                    <strong>{note.title || 'Başlıksız Not'}</strong>
                    {note.isPinned ? <span className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabit</span></span> : null}
                  </div>
                  <div className="muted">{new Date(note.createdAt).toLocaleString('tr-TR')}</div>
                  <div>{note.content}</div>
                </div>
                <div className="row">
                  <button className="secondary-btn" onClick={() => setNotes((prev) => prev.map((item) => item.id === note.id ? { ...item, isPinned: !item.isPinned } : item))}>
                    {note.isPinned ? 'Sabiti Kaldır' : 'Sabitle'}
                  </button>
                  <button className="secondary-btn" onClick={() => editNote(note)}>Düzenle</button>
                  <button className="danger-btn" onClick={() => moveToTrash(note.id)}>Sil</button>
                </div>
              </div>
            ))}
            {filtered.length === 0 ? <div className="empty-state compact">Aramana uyan not bulunamadı.</div> : null}
          </div>
        </div>
        <div className="card notes-trash-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="trash" className="tool-icon" /></span><span>Çöp Kutusu</span></h3>
          <div className="list-wrap">
            {trash.length === 0 ? <p className="muted">Çöp kutusu boş.</p> : trash.map((item) => (
              <div key={item.id} className="list-item note-trash-item">
                <div>
                  <strong>{item.note.title || 'Başlıksız Not'}</strong>
                  <div className="muted">{new Date(item.deletedAt).toLocaleString('tr-TR')}</div>
                  <div>{item.note.content}</div>
                </div>
                <div className="row">
                  <button className="secondary-btn" onClick={() => restoreNote(item.id)}>Geri Yükle</button>
                  <button
                    className="danger-btn"
                    onClick={() => {
                      if (!window.confirm('Bu notu kalıcı olarak silmek istediğinize emin misiniz?')) return;
                      setTrash((prev) => prev.filter((trashItem) => trashItem.id !== item.id));
                    }}
                  >
                    Kalıcı Sil
                  </button>
                </div>
              </div>
            ))}
          </div>
          {trash.length > 0 ? (
            <button
              className="danger-btn full"
              onClick={() => {
                if (!window.confirm('Çöp kutusundaki tüm notları kalıcı olarak silmek istediğinize emin misiniz?')) return;
                setTrash([]);
              }}
            >
              Çöp Kutusunu Boşalt
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function SinemaPage() {
  const cinemaDraft = useMemo(
    () =>
      loadJson<Partial<{
        title: string;
        category: CinemaItem['category'];
        year: string;
        duration: string;
        genre: string;
        imdbRating: string;
        coverUrl: string;
        statusInput: CinemaItem['status'];
        bulkInput: string;
        showForm: boolean;
      }>>(SINEMA_DRAFT_KEY, {}),
    []
  );
  const [items, setItems] = useState<CinemaItem[]>(() => loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, []).map(normalizeCinemaItem).filter((item): item is CinemaItem => item !== null));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | CinemaItem['status']>('Tümü');
  const [categoryFilter, setCategoryFilter] = useState<'Tümü' | CinemaItem['category']>('Tümü');
  const [genreFilter, setGenreFilter] = useState('Tümü');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'imdbDesc' | 'imdbAsc' | 'yearDesc' | 'yearAsc'>('newest');
  const [showForm, setShowForm] = useState(() => Boolean(cinemaDraft.showForm || cinemaDraft.title || cinemaDraft.bulkInput));
  const [title, setTitle] = useState(() => cinemaDraft.title || '');
  const [category, setCategory] = useState<CinemaItem['category']>(() => cinemaDraft.category || 'Film');
  const [year, setYear] = useState(() => cinemaDraft.year || '');
  const [duration, setDuration] = useState(() => cinemaDraft.duration || '');
  const [genre, setGenre] = useState(() => cinemaDraft.genre || '');
  const [imdbRating, setImdbRating] = useState(() => cinemaDraft.imdbRating || '');
  const [coverUrl, setCoverUrl] = useState(() => cinemaDraft.coverUrl || '');
  const [statusInput, setStatusInput] = useState<CinemaItem['status']>(() => cinemaDraft.statusInput || 'İzleyeceğim');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bulkInput, setBulkInput] = useState(() => cinemaDraft.bulkInput || '');
  const [bulkStatus, setBulkStatus] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{ id: string; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi' }>>([]);
  const [formStatus, setFormStatus] = useState('');
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [dateModalMode, setDateModalMode] = useState<'start' | 'finish' | null>(null);
  const [dateModalItemId, setDateModalItemId] = useState<string | null>(null);
  const [dateModalValue, setDateModalValue] = useState('');

  useEffect(() => {
    saveJson(SINEMA_LIST_KEY, items);
  }, [items]);
  useEffect(() => {
    saveJson(SINEMA_DRAFT_KEY, { title, category, year, duration, genre, imdbRating, coverUrl, statusInput, bulkInput, showForm });
  }, [bulkInput, category, coverUrl, duration, genre, imdbRating, showForm, statusInput, title, year]);

  const genreFilters = useMemo(() => {
    const tokens = new Set<string>(['Tümü']);
    items.forEach((item) => {
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => tokens.add(token));
    });
    return Array.from(tokens);
  }, [items]);

  const { statusCounts, categoryCounts, genreCounts } = useMemo(() => {
    const nextStatusCounts: Record<string, number> = { Tümü: items.length };
    const nextCategoryCounts: Record<string, number> = { Tümü: items.length, Film: 0, Dizi: 0 };
    const nextGenreCounts: Record<string, number> = { Tümü: items.length };
    ['İzleyeceğim', 'İzliyorum', 'İzledim'].forEach((status) => { nextStatusCounts[status] = 0; });
    items.forEach((item) => {
      nextStatusCounts[item.status] = (nextStatusCounts[item.status] || 0) + 1;
      nextCategoryCounts[item.category] = (nextCategoryCounts[item.category] || 0) + 1;
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => {
        nextGenreCounts[token] = (nextGenreCounts[token] || 0) + 1;
      });
    });
    return { statusCounts: nextStatusCounts, categoryCounts: nextCategoryCounts, genreCounts: nextGenreCounts };
  }, [items]);

  const filtered = [...items]
    .filter((item) => (statusFilter === 'Tümü' ? true : item.status === statusFilter))
    .filter((item) => (categoryFilter === 'Tümü' ? true : item.category === categoryFilter))
    .filter((item) => (genreFilter === 'Tümü' ? true : (item.genre || '').toLocaleLowerCase('tr-TR').includes(genreFilter.toLocaleLowerCase('tr-TR'))))
    .filter((item) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [item.title, item.year, item.genre, item.duration, item.imdbRating].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'tr');
      if (sortBy === 'imdbDesc') return Number(b.imdbRating || 0) - Number(a.imdbRating || 0);
      if (sortBy === 'imdbAsc') return Number(a.imdbRating || 0) - Number(b.imdbRating || 0);
      if (sortBy === 'yearDesc') return Number((b.year || '').match(/\d{4}/)?.[0] || 0) - Number((a.year || '').match(/\d{4}/)?.[0] || 0);
      if (sortBy === 'yearAsc') return Number((a.year || '').match(/\d{4}/)?.[0] || 0) - Number((b.year || '').match(/\d{4}/)?.[0] || 0);
      return b.createdAt - a.createdAt;
    });

  const resetForm = () => {
    setTitle('');
    setCategory('Film');
    setYear('');
    setDuration('');
    setGenre('');
    setImdbRating('');
    setCoverUrl('');
    setStatusInput('İzleyeceğim');
    setEditingId(null);
    setSuggestions([]);
  };

  const timestampToInputValue = (value?: number) => {
    if (!value) return '';
    const date = new Date(value);
    const pad = (num: number) => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const inputValueToTimestamp = (value: string) => {
    if (!value) return undefined;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const isDuplicate = (candidateTitle: string, candidateYear?: string, candidateCategory?: CinemaItem['category']) =>
    items.some((item) => item.id !== editingId && item.title.toLocaleLowerCase('tr-TR') === candidateTitle.toLocaleLowerCase('tr-TR') && (item.year || '') === (candidateYear || '') && item.category === candidateCategory);

  const saveItem = () => {
    const normalized = normalizeCinemaItem({
      id: editingId || `${Date.now()}`,
      title,
      category,
      year,
      duration,
      genre,
      imdbRating,
      coverUrl,
      status: statusInput,
      createdAt: editingId ? items.find((item) => item.id === editingId)?.createdAt || Date.now() : Date.now(),
      startedAt: editingId ? items.find((item) => item.id === editingId)?.startedAt : undefined,
      finishedAt: editingId ? items.find((item) => item.id === editingId)?.finishedAt : undefined,
    });
    if (!normalized) {
      setFormStatus('Lütfen film veya dizi adını girin.');
      return;
    }
    if (isDuplicate(normalized.title, normalized.year, normalized.category)) {
      setFormStatus('Aynı isim, yıl ve kategori ile başka bir kayıt zaten var.');
      return;
    }
    setItems((prev) => editingId ? prev.map((item) => item.id === editingId ? normalized : item) : [normalized, ...prev]);
    resetForm();
    setShowForm(false);
    setFormStatus('Kayıt güncellendi.');
  };

  const loadSuggestions = async () => {
    const q = title.trim();
    if (q.length < 2) {
      setFormStatus('Öneri için en az 2 karakter yazın.');
      return;
    }
    if (!OMDB_API_URL) {
      setFormStatus('Film önerileri bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    try {
      setFormStatus('');
      const response = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ s: q }).toString()}`);
      const payload = await response.json();
      const rows = Array.isArray(payload?.Search) ? payload.Search : [];
      const mapped: Array<{ id: string; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi' }> = rows.slice(0, 12).map((row: { imdbID: string; Title: string; Year?: string; Poster?: string; Type?: string }) => ({
        id: row.imdbID,
        title: row.Title,
        year: row.Year,
        poster: normalizeUrl(row.Poster === 'N/A' ? undefined : row.Poster),
        type: row.Type === 'series' ? 'Dizi' : 'Film',
      }));
      const dedupedSuggestions: Array<{ id: string; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi' }> = [];
      const seenSuggestionIds = new Set<string>();
      mapped.forEach((item: { id: string; title: string; year?: string; poster?: string; type: 'Film' | 'Dizi' }) => {
        if (seenSuggestionIds.has(item.id)) return;
        seenSuggestionIds.add(item.id);
        dedupedSuggestions.push(item);
      });
      setSuggestions(dedupedSuggestions);
      setFormStatus(mapped.length === 0 ? 'Sonuç bulunamadı.' : `${mapped.length} öneri listelendi.`);
    } catch {
      setFormStatus('Öneriler alınamadı. API veya bağlantıyı kontrol edin.');
    }
  };

  const applySuggestion = async (id: string) => {
    const suggestion = suggestions.find((item) => item.id === id);
    if (!suggestion) return;
    setTitle(suggestion.title);
    setCategory(suggestion.type);
    setYear(suggestion.year || '');
    if (suggestion.poster) setCoverUrl(suggestion.poster);
    try {
      if (!OMDB_API_URL) return;
      const detailResponse = await fetchWithWorkerAuth(`${OMDB_API_URL}?${new URLSearchParams({ i: id }).toString()}`);
      const detail = await detailResponse.json();
      if (typeof detail?.Genre === 'string' && detail.Genre !== 'N/A') setGenre(detail.Genre);
      if (suggestion.type === 'Dizi') {
        if (typeof detail?.totalSeasons === 'string' && detail.totalSeasons !== 'N/A') {
          setDuration(normalizeDurationByCategory(detail.totalSeasons, 'Dizi') || `${detail.totalSeasons} sezon`);
        }
      } else if (typeof detail?.Runtime === 'string' && detail.Runtime !== 'N/A') {
        setDuration(normalizeDurationByCategory(detail.Runtime, suggestion.type) || detail.Runtime);
      }
      if (typeof detail?.imdbRating === 'string' && detail.imdbRating !== 'N/A') setImdbRating(detail.imdbRating);
      if (typeof detail?.Poster === 'string' && detail.Poster !== 'N/A') setCoverUrl(normalizeUrl(detail.Poster) || '');
      setFormStatus('Detaylar forma işlendi.');
    } catch {
      setFormStatus('Kapak geldi ama detaylar alınamadı.');
    }
  };

  const parseBulkLine = (line: string): CinemaItem | null => normalizeCinemaItem({
    id: `${Date.now()}-${Math.random()}`,
    ...(() => {
      const parts = line.split(/\s*[|\t;]\s*/).map((part) => part.trim());
      const normalizedCategory = parts[1] === 'Dizi' ? 'Dizi' : 'Film';
      const normalizedStatus = parts[6] === 'İzliyorum' || parts[6] === 'İzledim' ? parts[6] : 'İzleyeceğim';
      return {
        title: parts[0],
        category: normalizedCategory,
        year: parts[2],
        duration: parts[3],
        genre: parts[4],
        imdbRating: parts[5],
        status: normalizedStatus,
        coverUrl: parts[7],
        createdAt: Date.now(),
      };
    })(),
  });

  const handleBulkImport = () => {
    const parsedItems = bulkInput.split('\n').map((line) => parseBulkLine(line)).filter((item): item is CinemaItem => item !== null);
    if (parsedItems.length === 0) {
      setBulkStatus('İçe aktarılacak satır bulunamadı.');
      return;
    }
    const existingKeys = new Set(items.map((item) => `${item.title.toLocaleLowerCase('tr-TR')}|${item.year || ''}|${item.category}`));
    const uniqueItems = parsedItems.filter((item) => !existingKeys.has(`${item.title.toLocaleLowerCase('tr-TR')}|${item.year || ''}|${item.category}`));
    setItems((prev) => [...uniqueItems, ...prev]);
    setBulkInput('');
    setBulkStatus(`${uniqueItems.length} kayıt eklendi.`);
  };

  const handleBulkDeleteFiltered = () => {
    if (filtered.length === 0) return;
    if (!window.confirm(`${filtered.length} kaydı silmek istediğinize emin misiniz?`)) return;
    const filteredIds = new Set(filtered.map((item) => item.id));
    setItems((prev) => prev.filter((item) => !filteredIds.has(item.id)));
  };

  const handleBulkDeleteAll = () => {
    if (items.length === 0) return;
    if (!window.confirm(`Listedeki ${items.length} kaydı silmek istediğinize emin misiniz?`)) return;
    setItems([]);
    setGenreFilter('Tümü');
    setStatusFilter('Tümü');
    setCategoryFilter('Tümü');
    setSearch('');
  };

  const handleExport = async () => {
    const payload = filtered.map((item) => [item.title, item.category, item.year || '', item.duration || '', item.genre || '', item.imdbRating || '', item.status, item.coverUrl || ''].join(' | ')).join('\n');
    await copyText(payload);
    downloadTextFile(`sinema-export-${Date.now()}.txt`, payload);
  };

  const handleMarkStarted = (id: string) => {
    const item = items.find((entry) => entry.id === id);
    if (item?.startedAt) {
      setItems((prev) => prev.map((entry) => entry.id === id ? normalizeCinemaItem({ ...entry, startedAt: undefined, finishedAt: undefined, status: 'İzleyeceğim' }) || entry : entry));
      return;
    }
    setDateModalMode('start');
    setDateModalItemId(id);
    setDateModalValue(timestampToInputValue(item?.startedAt || Date.now()));
    setDateModalOpen(true);
  };

  const handleMarkFinished = (id: string) => {
    const item = items.find((entry) => entry.id === id);
    if (item?.finishedAt) {
      setItems((prev) => prev.map((entry) => entry.id === id ? normalizeCinemaItem({ ...entry, finishedAt: undefined, status: entry.startedAt ? 'İzliyorum' : 'İzleyeceğim' }) || entry : entry));
      return;
    }
    setDateModalMode('finish');
    setDateModalItemId(id);
    setDateModalValue(timestampToInputValue(item?.finishedAt || Date.now()));
    setDateModalOpen(true);
  };

  const applyPickedCinemaDate = () => {
    const pickedTimestamp = inputValueToTimestamp(dateModalValue);
    if (!dateModalItemId || !dateModalMode || !pickedTimestamp) {
      setDateModalOpen(false);
      return;
    }
    setItems((prev) => prev.map((item) => {
      if (item.id !== dateModalItemId) return item;
      if (dateModalMode === 'start') {
        return normalizeCinemaItem({
          ...item,
          startedAt: pickedTimestamp,
          finishedAt: item.finishedAt && item.finishedAt < pickedTimestamp ? pickedTimestamp : item.finishedAt,
          status: item.status === 'İzleyeceğim' ? 'İzliyorum' : item.status,
        }) || item;
      }
      return normalizeCinemaItem({
        ...item,
        startedAt: item.startedAt,
        finishedAt: pickedTimestamp,
        status: 'İzledim',
      }) || item;
    }));
    setDateModalOpen(false);
    setDateModalMode(null);
    setDateModalItemId(null);
  };

  const watchLaterCount = items.filter((item) => item.status === 'İzleyeceğim').length;
  const watchingCount = items.filter((item) => item.status === 'İzliyorum').length;
  const watchedCount = items.filter((item) => item.status === 'İzledim').length;

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Toplam kayıt</span>
          <strong>{items.length}</strong>
          <small>Film ve dizi arşivi birlikte sayılır</small>
        </div>
        <div className="utility-summary-card">
          <span>İzlenecek</span>
          <strong>{watchLaterCount + watchingCount}</strong>
          <small>{watchingCount} tanesi aktif takipte</small>
        </div>
        <div className="utility-summary-card">
          <span>Tamamlanan</span>
          <strong>{watchedCount}</strong>
          <small>İzledim durumuna alınmış kayıtlar</small>
        </div>
      </div>
      <div className="card">
        <div className="media-toolbar">
          <button className="primary-btn toolbar-btn-primary" onClick={() => { setShowForm((prev) => !prev); if (showForm) resetForm(); }}>
            {showForm ? 'Yeni Kayıt Bölümünü Kapat' : 'Yeni Kayıt'}
          </button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleExport} disabled={filtered.length === 0}>Dışa Aktar</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0}>Filtredekileri Sil</button>
          <button className="danger-btn toolbar-btn-danger" onClick={handleBulkDeleteAll} disabled={items.length === 0}>Tümünü Sil</button>
        </div>
        {showForm ? (
          <div className="list-wrap">
            <div className="row wrap">
              <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Film/Dizi adı" />
              <select className="text-input slim" value={category} onChange={(event) => setCategory(event.target.value as CinemaItem['category'])}><option value="Film">Film</option><option value="Dizi">Dizi</option></select>
              <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as CinemaItem['status'])}><option value="İzleyeceğim">İzleyeceğim</option><option value="İzliyorum">İzliyorum</option><option value="İzledim">İzledim</option></select>
              <input className="text-input slim" value={year} onChange={(event) => setYear(event.target.value)} placeholder={category === 'Dizi' ? 'Yayın aralığı' : 'Yıl'} />
              <input className="text-input slim" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder={category === 'Dizi' ? 'Sezon (3 sezon)' : 'Süre (1h 30min)'} />
              <input className="text-input slim" value={genre} onChange={(event) => setGenre(event.target.value)} placeholder="Tür" />
              <input className="text-input slim" value={imdbRating} onChange={(event) => setImdbRating(event.target.value)} placeholder="IMDb" />
              <input className="text-input slim" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="Kapak URL" />
              <button className="secondary-btn" onClick={() => void loadSuggestions()}>Kapak/Detay Öner</button>
              <button className="primary-btn" onClick={saveItem}>{editingId ? 'Kaydet' : 'Ekle'}</button>
            </div>
            {formStatus ? <div className="muted">{formStatus}</div> : null}
            {suggestions.length > 0 ? (
              <div className="suggestion-grid">
                {suggestions.map((suggestion) => (
                  <button key={suggestion.id} className="suggestion-card" onClick={() => void applySuggestion(suggestion.id)}>
                    {suggestion.poster ? <img src={suggestion.poster} alt={suggestion.title} className="mini-cover" /> : <div className="mini-cover fallback-cover">?</div>}
                    <div>{suggestion.title}</div>
                    <small className="muted">{suggestion.year || suggestion.type}</small>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="panel-title">PC’den Toplu Ekle</div>
            <textarea className="editor short-editor" value={bulkInput} onChange={(event) => setBulkInput(event.target.value)} placeholder="Ad | Film/Dizi | Yıl | Süre | Tür | IMDb | Durum | KapakURL" />
            <div className="row wrap">
              <button className="primary-btn" onClick={handleBulkImport}>Toplu Ekle</button>
              {bulkStatus ? <span className="muted">{bulkStatus}</span> : null}
            </div>
          </div>
        ) : null}
      </div>
      <div className="card">
        <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ara..." />
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'İzleyeceğim', 'İzliyorum', 'İzledim'] as const).map((filter) => (
            <button key={filter} className={statusFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setStatusFilter(filter)}>{filter} ({statusCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'Film', 'Dizi'] as const).map((filter) => (
            <button key={filter} className={categoryFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCategoryFilter(filter)}>{filter} ({categoryCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {genreFilters.map((filter) => (
            <button key={filter} className={genreFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setGenreFilter(filter)}>{filter} ({genreCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="row wrap filter-sort-row">
          <select className="text-input slim" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="newest">Eklenme: Yeni → Eski</option><option value="oldest">Eklenme: Eski → Yeni</option><option value="yearDesc">Yapım Yılı: Yeni → Eski</option><option value="yearAsc">Yapım Yılı: Eski → Yeni</option><option value="title">Ada Göre</option><option value="imdbDesc">IMDb Yüksek → Düşük</option><option value="imdbAsc">IMDb Düşük → Yüksek</option></select>
        </div>
        <div className="list-wrap">
          {filtered.map((item) => (
            <div key={item.id} className="list-item vertical cinema-card-item">
              <div className="row media-card-main">
                {item.coverUrl ? <img src={item.coverUrl} alt={item.title} className="cover-img" /> : <div className="cover-img fallback-cover">🎬</div>}
                <div className="meta-stack">
                  <strong>{item.title}</strong>
                  <div className="muted">{item.category} • {item.status} • {item.year || '-'}</div>
                  <div className="muted">{item.genre || '-'} • {item.duration || '-'} • IMDb {item.imdbRating || '-'}</div>
                  <div className="muted">Başlama: {formatTimestamp(item.startedAt)} • Bitiş: {formatTimestamp(item.finishedAt)}</div>
                </div>
              </div>
              <div className="row wrap media-card-actions">
                <button className="secondary-btn action-btn-meta" onClick={() => { setEditingId(item.id); setShowForm(true); setTitle(item.title); setCategory(item.category); setYear(item.year || ''); setDuration(item.duration || ''); setGenre(item.genre || ''); setImdbRating(item.imdbRating || ''); setCoverUrl(item.coverUrl || ''); setStatusInput(item.status); }}>Düzenle</button>
                <button className={`secondary-btn action-btn-main status-cycle-btn ${item.status === 'İzleyeceğim' ? 'is-waiting' : item.status === 'İzliyorum' ? 'is-active' : 'is-done'}`} onClick={() => setItems((prev) => prev.map((row) => row.id === item.id ? normalizeCinemaItem({ ...row, status: nextCinemaStatus(row.status) }) || row : row))}>{item.status}</button>
                <button className={`${item.startedAt ? 'chip-action watching' : 'chip-action waiting'} action-btn-state`} onClick={() => handleMarkStarted(item.id)}>{item.startedAt ? 'Başlamayı Sil' : 'Başlama'}</button>
                <button className={`${item.finishedAt ? 'chip-action watched' : 'chip-action waiting'} action-btn-state`} onClick={() => handleMarkFinished(item.id)}>{item.finishedAt ? 'Bitişi Sil' : 'Bitiş'}</button>
                <button className="danger-btn action-btn-danger" onClick={() => { if (!window.confirm('Bu kaydı silmek istediğinize emin misiniz?')) return; setItems((prev) => prev.filter((row) => row.id !== item.id)); }}>Sil</button>
              </div>
            </div>
          ))}
          {filtered.length === 0 ? <div className="empty-state compact">Seçili filtrelerde kayıt bulunamadı.</div> : null}
        </div>
      </div>
      {dateModalOpen ? (
        <div className="inline-modal-overlay" onClick={() => setDateModalOpen(false)}>
          <div className="inline-modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>{dateModalMode === 'start' ? 'Başlama tarihini seç' : 'Bitiş tarihini seç'}</h3>
            <input className="text-input" type="datetime-local" value={dateModalValue} onChange={(event) => setDateModalValue(event.target.value)} />
            <div className="row wrap">
              <button className="secondary-btn" onClick={() => setDateModalOpen(false)}>Vazgeç</button>
              <button className="primary-btn" onClick={applyPickedCinemaDate}>Kaydet</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function KitaplikPage() {
  const kitaplikDraft = useMemo(
    () =>
      loadJson<Partial<{
        title: string;
        author: string;
        category: string;
        publisher: string;
        coverUrl: string;
        manualStartedAtInput: string;
        manualFinishedAtInput: string;
        statusInput: BookItem['status'];
        bulkInput: string;
        coverLanguageFilter: 'all' | 'tur' | 'eng';
        showForm: boolean;
      }>>(KITAPLIK_DRAFT_KEY, {}),
    []
  );
  const [books, setBooks] = useState<BookItem[]>(() => {
    const raw = loadJson<Partial<BookItem>[]>(KITAPLIK_BOOKS_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.map((book) => normalizeBook(book)).filter((book): book is BookItem => book !== null);
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | BookItem['status']>('Tümü');
  const [categoryFilter, setCategoryFilter] = useState('Tümü');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'author'>('newest');
  const [showForm, setShowForm] = useState(() => Boolean(kitaplikDraft.showForm || kitaplikDraft.title || kitaplikDraft.bulkInput));
  const [title, setTitle] = useState(() => kitaplikDraft.title || '');
  const [author, setAuthor] = useState(() => kitaplikDraft.author || '');
  const [category, setCategory] = useState(() => kitaplikDraft.category || 'Genel');
  const [publisher, setPublisher] = useState(() => kitaplikDraft.publisher || '');
  const [coverUrl, setCoverUrl] = useState(() => kitaplikDraft.coverUrl || '');
  const [manualStartedAtInput, setManualStartedAtInput] = useState(() => kitaplikDraft.manualStartedAtInput || '');
  const [manualFinishedAtInput, setManualFinishedAtInput] = useState(() => kitaplikDraft.manualFinishedAtInput || '');
  const [statusInput, setStatusInput] = useState<BookItem['status']>(() => kitaplikDraft.statusInput || 'Okuyacağım');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bulkInput, setBulkInput] = useState(() => kitaplikDraft.bulkInput || '');
  const [bulkStatus, setBulkStatus] = useState('');
  const [coverSuggestions, setCoverSuggestions] = useState<BookCoverSuggestion[]>([]);
  const [formStatus, setFormStatus] = useState('');
  const [coverLanguageFilter, setCoverLanguageFilter] = useState<'all' | 'tur' | 'eng'>(() => kitaplikDraft.coverLanguageFilter || 'all');
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [dateModalMode, setDateModalMode] = useState<'start' | 'finish' | null>(null);
  const [dateModalBookId, setDateModalBookId] = useState<string | null>(null);
  const [dateModalValue, setDateModalValue] = useState('');

  useEffect(() => {
    saveJson(KITAPLIK_BOOKS_KEY, books);
  }, [books]);
  useEffect(() => {
    saveJson(KITAPLIK_DRAFT_KEY, {
      title,
      author,
      category,
      publisher,
      coverUrl,
      manualStartedAtInput,
      manualFinishedAtInput,
      statusInput,
      bulkInput,
      coverLanguageFilter,
      showForm,
    });
  }, [author, bulkInput, category, coverLanguageFilter, coverUrl, manualFinishedAtInput, manualStartedAtInput, publisher, showForm, statusInput, title]);

  const timestampToInputValue = (value?: number) => {
    if (!value) return '';
    const date = new Date(value);
    const pad = (num: number) => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const inputValueToTimestamp = (value: string) => {
    if (!value) return undefined;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const resetForm = () => {
    setTitle('');
    setAuthor('');
    setCategory('Genel');
    setPublisher('');
    setCoverUrl('');
    setManualStartedAtInput('');
    setManualFinishedAtInput('');
    setStatusInput('Okuyacağım');
    setEditingId(null);
    setCoverSuggestions([]);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: books.length };
    books.forEach((book) => {
      book.category
        .split('/')
        .map((token) => token.trim())
        .filter(Boolean)
        .forEach((token) => {
          counts[token] = (counts[token] || 0) + 1;
        });
    });
    return counts;
  }, [books]);

  const categoryFilters = useMemo(() => ['Tümü', ...Object.keys(categoryCounts).filter((key) => key !== 'Tümü')], [categoryCounts]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: books.length, Okuyacağım: 0, Okuyorum: 0, Okudum: 0 };
    books.forEach((book) => {
      counts[book.status] = (counts[book.status] || 0) + 1;
    });
    return counts;
  }, [books]);

  const filtered = [...books]
    .filter((item) => (statusFilter === 'Tümü' ? true : item.status === statusFilter))
    .filter((item) => {
      if (categoryFilter === 'Tümü') return true;
      return item.category
        .split('/')
        .map((token) => token.trim().toLocaleLowerCase('tr-TR'))
        .includes(categoryFilter.toLocaleLowerCase('tr-TR'));
    })
    .filter((item) => {
      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;
      return [item.title, item.author, item.category, item.publisher].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'tr');
      if (sortBy === 'author') return (a.author || '').localeCompare(b.author || '', 'tr');
      return b.createdAt - a.createdAt;
    });

  const isDuplicateBook = (candidateTitle: string, candidateAuthor?: string) =>
    books.some(
      (book) =>
        book.id !== editingId &&
        book.title.toLocaleLowerCase('tr-TR') === candidateTitle.toLocaleLowerCase('tr-TR') &&
        (book.author || '').toLocaleLowerCase('tr-TR') === (candidateAuthor || '').toLocaleLowerCase('tr-TR')
    );

  const saveBook = () => {
    const normalized = normalizeBook({
      id: editingId || `${Date.now()}`,
      title,
      author,
      category,
      publisher,
      coverUrl,
      status: statusInput,
      createdAt: editingId ? books.find((book) => book.id === editingId)?.createdAt || Date.now() : Date.now(),
      startedAt: inputValueToTimestamp(manualStartedAtInput),
      finishedAt: inputValueToTimestamp(manualFinishedAtInput),
    });
    if (!normalized) {
      setFormStatus('Lütfen kitap adını girin.');
      return;
    }
    if (isDuplicateBook(normalized.title, normalized.author)) {
      setFormStatus('Aynı kitap ve yazar ile başka bir kayıt zaten var.');
      return;
    }
    setBooks((prev) => (editingId ? prev.map((book) => (book.id === editingId ? normalized : book)) : [normalized, ...prev]));
    resetForm();
    setShowForm(false);
    setFormStatus('Kayıt güncellendi.');
  };

  const suggestCover = async () => {
    const q = title.trim();
    if (q.length < 2) {
      setFormStatus('Öneri için en az 2 karakter yazın.');
      return;
    }
    try {
      const normalizedAuthor = author.trim();
      const language = coverLanguageFilter === 'all' ? '' : coverLanguageFilter;
      const [googleResult, openLibraryResult] = await Promise.allSettled([
        (async () => {
          const params = new URLSearchParams({
            q: normalizedAuthor ? `intitle:${q} inauthor:${normalizedAuthor}` : `intitle:${q}`,
            maxResults: '12',
            printType: 'books',
          });
          if (language) params.append('langRestrict', language);
          const response = await fetch(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`);
          const payload = await response.json();
          const items = Array.isArray(payload?.items) ? payload.items : [];
          return items
            .map((item: { id?: string; volumeInfo?: { title?: string; authors?: string[]; categories?: string[]; publishedDate?: string; publisher?: string; imageLinks?: { thumbnail?: string; smallThumbnail?: string } } }) => {
              const info = item?.volumeInfo;
              const imageUrl = normalizeUrl(info?.imageLinks?.thumbnail || info?.imageLinks?.smallThumbnail);
              if (!info?.title || !imageUrl) return null;
              const authorName = Array.isArray(info.authors) ? info.authors[0] : undefined;
              const publisherName = typeof info.publisher === 'string' ? info.publisher : undefined;
              const categoryName = Array.isArray(info.categories) ? info.categories[0] : undefined;
              const publishedYear = typeof info.publishedDate === 'string' ? info.publishedDate.slice(0, 4) : undefined;
              return {
                id: String(item.id || imageUrl),
                url: imageUrl,
                title: String(info.title),
                subtitle: ['Google Books', authorName, publisherName, publishedYear].filter(Boolean).join(' • '),
                author: authorName,
                publisher: publisherName,
                category: categoryName,
              } satisfies BookCoverSuggestion;
            })
            .filter((item: BookCoverSuggestion | null): item is BookCoverSuggestion => item !== null);
        })(),
        (async () => {
          const params = new URLSearchParams({ title: q, limit: '12' });
          if (normalizedAuthor) params.append('author', normalizedAuthor);
          if (language) params.append('language', language);
          const response = await fetch(`https://openlibrary.org/search.json?${params.toString()}`);
          const payload = await response.json();
          const docs = Array.isArray(payload?.docs) ? payload.docs : [];
          return docs
            .map((doc: { key?: string; title?: string; author_name?: string[]; cover_i?: number; first_publish_year?: number; publisher?: string[]; subject?: string[] }) => {
              if (!doc?.cover_i) return null;
              const authorName = Array.isArray(doc.author_name) ? doc.author_name[0] : undefined;
              const publisherName = Array.isArray(doc.publisher) ? doc.publisher[0] : undefined;
              const categoryName = Array.isArray(doc.subject) ? doc.subject[0] : undefined;
              return {
                id: String(doc.key || doc.cover_i),
                url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`,
                title: String(doc.title || ''),
                subtitle: ['Open Library', authorName, publisherName, doc.first_publish_year].filter(Boolean).join(' • '),
                author: authorName,
                publisher: publisherName,
                category: categoryName,
              } satisfies BookCoverSuggestion;
            })
            .filter((item: BookCoverSuggestion | null): item is BookCoverSuggestion => item !== null);
        })(),
      ]);

      const googleRows = googleResult.status === 'fulfilled' ? googleResult.value : [];
      const openLibraryRows = openLibraryResult.status === 'fulfilled' ? openLibraryResult.value : [];
      const rows = dedupeBookSuggestions([...googleRows, ...openLibraryRows]);
      setCoverSuggestions(rows);
      setFormStatus(rows.length === 0 ? 'Kapak bulunamadı.' : `${rows.length} öneri bulundu. Google Books ve Open Library birlikte tarandı.`);
    } catch {
      setFormStatus('Kapak önerileri alınamadı.');
    }
  };

  const parseBulkBookLine = (line: string): Partial<BookItem> | null => {
    const trimmed = line.trim();
    if (!trimmed) return null;
    const parts = trimmed.split(/\s*[|\t;]\s*/).map((part) => part.trim());
    if (!parts[0]) return null;
    return { title: parts[0], author: parts[1] || undefined, category: parts[2] || 'Genel', publisher: parts[3] || undefined, status: parts[4] === 'Okuyorum' || parts[4] === 'Okudum' ? parts[4] : 'Okuyacağım', coverUrl: parts[5] || undefined };
  };

  const handleBulkImport = () => {
    const parsedItems = bulkInput.split('\n').map(parseBulkBookLine).filter((item): item is Partial<BookItem> => item !== null);
    if (parsedItems.length === 0) {
      setBulkStatus('İçe aktarılacak satır bulunamadı.');
      return;
    }
    const existingKeys = new Set(books.map((book) => `${book.title.toLocaleLowerCase('tr-TR')}|${(book.author || '').toLocaleLowerCase('tr-TR')}`));
    const nextBooks = parsedItems
      .map((item, index) =>
        normalizeBook({
          id: `${Date.now()}-${index}`,
          title: item.title,
          author: item.author,
          category: item.category,
          publisher: item.publisher,
          status: item.status,
          coverUrl: item.coverUrl,
          createdAt: Date.now() + index,
        })
      )
      .filter((item): item is BookItem => item !== null)
      .filter((item) => !existingKeys.has(`${item.title.toLocaleLowerCase('tr-TR')}|${(item.author || '').toLocaleLowerCase('tr-TR')}`));
    setBooks((prev) => [...nextBooks, ...prev]);
    setBulkInput('');
    setBulkStatus(`${nextBooks.length} kayıt eklendi.`);
  };

  const handleBulkDeleteFiltered = () => {
    if (filtered.length === 0) return;
    if (!window.confirm(`${filtered.length} kitabı silmek istediğinize emin misiniz?`)) return;
    const ids = new Set(filtered.map((book) => book.id));
    setBooks((prev) => prev.filter((book) => !ids.has(book.id)));
  };

  const handleDeleteAll = () => {
    if (books.length === 0) return;
    if (!window.confirm(`Kitaplıktaki ${books.length} kaydı silmek istediğinize emin misiniz?`)) return;
    setBooks([]);
    setStatusFilter('Tümü');
    setCategoryFilter('Tümü');
    setSearch('');
  };

  const handleExport = async () => {
    const payload = filtered.map((book) => [book.title, book.author || '', book.category, book.publisher || '', book.status, book.coverUrl || ''].join(' | ')).join('\n');
    await copyText(payload);
    downloadTextFile(`kitaplik-export-${Date.now()}.txt`, payload);
  };

  const openBookDateModal = (mode: 'start' | 'finish', id: string) => {
    const book = books.find((item) => item.id === id);
    if (mode === 'start' && book?.startedAt) {
      setBooks((prev) => prev.map((item) => item.id === id ? normalizeBook({ ...item, startedAt: undefined, finishedAt: undefined, status: 'Okuyacağım' }) || item : item));
      return;
    }
    if (mode === 'finish' && book?.finishedAt) {
      setBooks((prev) => prev.map((item) => item.id === id ? normalizeBook({ ...item, finishedAt: undefined, status: item.startedAt ? 'Okuyorum' : 'Okuyacağım' }) || item : item));
      return;
    }
    setDateModalMode(mode);
    setDateModalBookId(id);
    setDateModalValue(timestampToInputValue(mode === 'start' ? (book?.startedAt || Date.now()) : (book?.finishedAt || Date.now())));
    setDateModalOpen(true);
  };

  const applyPickedBookDate = () => {
    const pickedTimestamp = inputValueToTimestamp(dateModalValue);
    if (!dateModalBookId || !dateModalMode || !pickedTimestamp) {
      setDateModalOpen(false);
      return;
    }
    setBooks((prev) => prev.map((book) => {
      if (book.id !== dateModalBookId) return book;
      if (dateModalMode === 'start') {
        return normalizeBook({
          ...book,
          startedAt: pickedTimestamp,
          finishedAt: book.finishedAt && book.finishedAt < pickedTimestamp ? pickedTimestamp : book.finishedAt,
          status: book.status === 'Okuyacağım' ? 'Okuyorum' : book.status,
        }) || book;
      }
      return normalizeBook({
        ...book,
        startedAt: book.startedAt,
        finishedAt: pickedTimestamp,
        status: 'Okudum',
      }) || book;
    }));
    setDateModalOpen(false);
    setDateModalMode(null);
    setDateModalBookId(null);
  };

  const cycleBookStatus = (id: string) => {
    setBooks((prev) => prev.map((book) => (book.id === id ? normalizeBook({ ...book, status: getNextBookStatus(book.status) }) || book : book)));
  };

  const queuedBooksCount = books.filter((book) => book.status === 'Okuyacağım').length;
  const readingBooksCount = books.filter((book) => book.status === 'Okuyorum').length;
  const completedBooksCount = books.filter((book) => book.status === 'Okudum').length;

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Toplam kitap</span>
          <strong>{books.length}</strong>
          <small>Arşive eklenen tüm kayıtlar</small>
        </div>
        <div className="utility-summary-card">
          <span>Okuma sırası</span>
          <strong>{queuedBooksCount + readingBooksCount}</strong>
          <small>{readingBooksCount} tanesi aktif okunuyor</small>
        </div>
        <div className="utility-summary-card">
          <span>Tamamlanan</span>
          <strong>{completedBooksCount}</strong>
          <small>Okudum durumuna alınmış kayıtlar</small>
        </div>
      </div>
      <div className="card">
        <div className="media-toolbar">
          <button className="primary-btn toolbar-btn-primary" onClick={() => { setShowForm((prev) => !prev); if (showForm) resetForm(); }}>{showForm ? 'Yeni Kayıt Bölümünü Kapat' : 'Yeni Kayıt'}</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleExport} disabled={filtered.length === 0}>Dışa Aktar</button>
          <button className="secondary-btn toolbar-btn-secondary" onClick={handleBulkDeleteFiltered} disabled={filtered.length === 0}>Filtredekileri Sil</button>
          <button className="danger-btn toolbar-btn-danger" onClick={handleDeleteAll} disabled={books.length === 0}>Tümünü Sil</button>
        </div>
        {showForm ? (
          <div className="list-wrap">
            <div className="row wrap">
              <input className="text-input slim" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Kitap adı" />
              <input className="text-input slim" value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Yazar" />
              <input className="text-input slim" value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Kategori" />
              <input className="text-input slim" value={publisher} onChange={(event) => setPublisher(event.target.value)} placeholder="Yayınevi" />
              <input className="text-input slim" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="Kapak URL" />
              <select className="text-input slim" value={statusInput} onChange={(event) => setStatusInput(event.target.value as BookItem['status'])}><option value="Okuyacağım">Okuyacağım</option><option value="Okuyorum">Okuyorum</option><option value="Okudum">Okudum</option></select>
              <select className="text-input slim" value={coverLanguageFilter} onChange={(event) => setCoverLanguageFilter(event.target.value as 'all' | 'tur' | 'eng')}><option value="all">Kapak dili: Tümü</option><option value="tur">Kapak dili: TR</option><option value="eng">Kapak dili: EN</option></select>
              <input className="text-input slim" type="datetime-local" value={manualStartedAtInput} onChange={(event) => setManualStartedAtInput(event.target.value)} placeholder="Başlama" />
              <input className="text-input slim" type="datetime-local" value={manualFinishedAtInput} onChange={(event) => setManualFinishedAtInput(event.target.value)} placeholder="Bitiş" />
              <button className="secondary-btn" onClick={() => void suggestCover()}>Kapak/Detay Öner</button>
              <button className="primary-btn" onClick={saveBook}>{editingId ? 'Kaydet' : 'Ekle'}</button>
            </div>
            {formStatus ? <div className="muted">{formStatus}</div> : null}
            {coverSuggestions.length > 0 ? (
              <div className="suggestion-grid">
                {coverSuggestions.map((item) => (
                  <button key={item.id} className="suggestion-card" onClick={() => { setCoverUrl(item.url); setTitle((prev) => prev || item.title); setAuthor((prev) => prev || item.author || ''); setPublisher((prev) => prev || item.publisher || ''); setCategory((prev) => prev || item.category || 'Genel'); }}>
                    <img src={item.url} alt={item.title} className="mini-cover" />
                    <div>{item.title}</div>
                    <small className="muted">{item.subtitle || item.author || '-'}</small>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="panel-title">PC’den Toplu Ekle</div>
            <textarea className="editor short-editor" value={bulkInput} onChange={(event) => setBulkInput(event.target.value)} placeholder="Kitap | Yazar | Kategori | Yayınevi | Durum | KapakURL" />
            <div className="row wrap">
              <button className="primary-btn" onClick={handleBulkImport}>Toplu Ekle</button>
              {bulkStatus ? <span className="muted">{bulkStatus}</span> : null}
            </div>
          </div>
        ) : null}
      </div>
      <div className="card">
        <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ara..." />
        <div className="chips-row filter-chip-row">
          {(['Tümü', 'Okuyacağım', 'Okuyorum', 'Okudum'] as const).map((filter) => (
            <button key={filter} className={statusFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setStatusFilter(filter)}>{filter} ({statusCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="chips-row filter-chip-row">
          {categoryFilters.map((filter) => (
            <button key={filter} className={categoryFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setCategoryFilter(filter)}>{filter} ({categoryCounts[filter] || 0})</button>
          ))}
        </div>
        <div className="row wrap filter-sort-row">
          <select className="text-input slim" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="newest">Yeni → Eski</option><option value="oldest">Eski → Yeni</option><option value="title">Ada Göre</option><option value="author">Yazara Göre</option></select>
        </div>
        <div className="list-wrap">
          {filtered.map((book) => (
            <div key={book.id} className="list-item vertical book-card-item">
              <div className="row media-card-main">
                {book.coverUrl ? <img src={book.coverUrl} alt={book.title} className="cover-img" /> : <div className="cover-img fallback-cover">📚</div>}
                <div className="meta-stack">
                  <strong>{book.title}</strong>
                  <div className="muted">{book.author || '-'} • {book.category}</div>
                  <div className="muted">{book.publisher || '-'} • {book.status}</div>
                  <div className="muted">Eklenme: {formatTimestamp(book.createdAt)}</div>
                  <div className="muted">Başlama: {formatTimestamp(book.startedAt)} • Bitiş: {formatTimestamp(book.finishedAt)}</div>
                </div>
              </div>
              <div className="row wrap media-card-actions">
                <button className="secondary-btn action-btn-meta" onClick={() => { setEditingId(book.id); setShowForm(true); setTitle(book.title); setAuthor(book.author || ''); setCategory(book.category); setPublisher(book.publisher || ''); setCoverUrl(book.coverUrl || ''); setStatusInput(book.status); setManualStartedAtInput(timestampToInputValue(book.startedAt)); setManualFinishedAtInput(timestampToInputValue(book.finishedAt)); }}>Düzenle</button>
                <button className={`secondary-btn action-btn-main status-cycle-btn ${book.status === 'Okuyacağım' ? 'is-waiting' : book.status === 'Okuyorum' ? 'is-active' : 'is-done'}`} onClick={() => cycleBookStatus(book.id)}>{book.status}</button>
                <button className={`${book.startedAt ? 'chip-action watching' : 'chip-action waiting'} action-btn-state`} onClick={() => openBookDateModal('start', book.id)}>{book.startedAt ? 'Başlamayı Sil' : 'Başlama'}</button>
                <button className={`${book.finishedAt ? 'chip-action watched' : 'chip-action waiting'} action-btn-state`} onClick={() => openBookDateModal('finish', book.id)}>{book.finishedAt ? 'Bitişi Sil' : 'Bitiş'}</button>
                <button className="danger-btn action-btn-danger" onClick={() => { if (!window.confirm('Bu kitabı silmek istediğinize emin misiniz?')) return; setBooks((prev) => prev.filter((row) => row.id !== book.id)); }}>Sil</button>
              </div>
            </div>
          ))}
          {filtered.length === 0 ? <div className="empty-state compact">Seçili filtrelerde kitap bulunamadı.</div> : null}
        </div>
      </div>
      {dateModalOpen ? (
        <div className="inline-modal-overlay" onClick={() => setDateModalOpen(false)}>
          <div className="inline-modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>{dateModalMode === 'start' ? 'Başlama tarihini seç' : 'Bitiş tarihini seç'}</h3>
            <input className="text-input" type="datetime-local" value={dateModalValue} onChange={(event) => setDateModalValue(event.target.value)} />
            <div className="row wrap">
              <button className="secondary-btn" onClick={() => setDateModalOpen(false)}>Vazgeç</button>
              <button className="primary-btn" onClick={applyPickedBookDate}>Kaydet</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function MetinAnalizPage() {
  const [text, setText] = useState(() => localStorage.getItem(METIN_ANALIZ_TEXT_KEY) || '');

  useEffect(() => {
    localStorage.setItem(METIN_ANALIZ_TEXT_KEY, text);
  }, [text]);

  const charCount = text.length;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const charCountNoSpaces = text.replace(/\s/g, '').length;
  const paragraphCount = text.trim() ? text.trim().split(/\n+/).length : 0;
  const lineCount = text ? text.split(/\n/).length : 0;
  const readingMinutes = wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / 200));

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent"><span>Okuma süresi</span><strong>{readingMinutes} dk</strong><small>Yaklaşık sessiz okuma temposu</small></div>
        <div className="utility-summary-card"><span>Satır</span><strong>{lineCount}</strong><small>Manuel satır kırılımları dahil</small></div>
        <div className="utility-summary-card"><span>Paragraf</span><strong>{paragraphCount}</strong><small>Boş satıra göre gruplanır</small></div>
      </div>
      <div className="card">
        <textarea className="editor" value={text} onChange={(event) => setText(event.target.value)} placeholder="Metninizi buraya yazınız..." />
        <div className="row wrap">
          <button className="secondary-btn" onClick={() => void copyText(text)} disabled={!text}>Kopyala</button>
          <button className="danger-btn subtle-danger-btn" onClick={() => setText('')}>Toplu Sil</button>
        </div>
      </div>
      <div className="two-col">
        <div className="card"><strong>{charCount}</strong><div className="muted">Karakter Sayısı</div></div>
        <div className="card"><strong>{wordCount}</strong><div className="muted">Sözcük Sayısı</div></div>
        <div className="card"><strong>{charCountNoSpaces}</strong><div className="muted">Boşluksuz Karakter</div></div>
        <div className="card"><strong>{paragraphCount}</strong><div className="muted">Paragraf Sayısı</div></div>
      </div>
    </section>
  );
}

function KrediKartiAsgariPage() {
  const creditCardMinDraft = useMemo(() => loadJson<Partial<{ donemBorcu: string; kartLimiti: string }>>(CREDIT_CARD_MIN_DRAFT_KEY, {}), []);
  const [donemBorcu, setDonemBorcu] = useState(() => creditCardMinDraft.donemBorcu || '');
  const [kartLimiti, setKartLimiti] = useState(() => creditCardMinDraft.kartLimiti || '');
  const [asgariOdeme, setAsgariOdeme] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    saveJson(CREDIT_CARD_MIN_DRAFT_KEY, { donemBorcu, kartLimiti });
  }, [donemBorcu, kartLimiti]);

  const hesapla = () => {
    const borc = Number(donemBorcu);
    const limit = Number(kartLimiti);
    if (!Number.isFinite(borc) || borc <= 0) {
      setAsgariOdeme(null);
      setStatus('Lütfen geçerli bir dönem borcu giriniz.');
      return;
    }
    if (!Number.isFinite(limit) || limit <= 0) {
      setAsgariOdeme(null);
      setStatus('Lütfen geçerli bir kart limiti giriniz.');
      return;
    }
    if (limit < borc) {
      setAsgariOdeme(null);
      setStatus('Kart limiti, dönem borcundan az olamaz.');
      return;
    }
    if (limit > 999999) {
      setAsgariOdeme(null);
      setStatus('Kart limiti 999.999 TL’den fazla olamaz.');
      return;
    }
    const raw = limit <= 50000 ? borc * 0.2 : borc * 0.4;
    setAsgariOdeme(`₺${Math.min(raw, borc).toFixed(2)}`);
    setStatus('');
  };

  return (
    <section>
      <div className="card">
        <div className="finance-form-grid">
          <label className="settings-field">
            <span>Dönem borcu</span>
            <small>Ekstrede görünen toplam dönem borcunu TL olarak girin.</small>
            <input className="text-input" value={donemBorcu} onChange={(event) => setDonemBorcu(event.target.value)} placeholder="Örn: 15000" />
          </label>
          <label className="settings-field">
            <span>Kart limiti</span>
            <small>Asgari ödeme oranı 50.000 TL sınırına göre değişir.</small>
            <input className="text-input" value={kartLimiti} onChange={(event) => setKartLimiti(event.target.value)} placeholder="Örn: 20000" />
          </label>
        </div>
        <div className="finance-action-row">
          <button className="secondary-btn" onClick={() => { setDonemBorcu(''); setKartLimiti(''); setAsgariOdeme(null); setStatus(''); }}>Temizle</button>
          <button className="primary-btn" onClick={hesapla}>Hesapla</button>
        </div>
        {status ? <div className="muted">{status}</div> : null}
        {asgariOdeme ? (
          <div className="finance-result-card centered-result">
            <div className="finance-result-title">Asgari Ödeme Tutarınız</div>
            <div className="finance-result-hero">{asgariOdeme}</div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function KrediKartiGecikmePage() {
  const creditCardDelayDraft = useMemo(
    () => loadJson<Partial<{ anapara: string; gun: string; aylikAkdiFaiz: string; aylikGecikmeFaizi: string }>>(CREDIT_CARD_DELAY_DRAFT_KEY, {}),
    []
  );
  const [anapara, setAnapara] = useState(() => creditCardDelayDraft.anapara || '');
  const [gun, setGun] = useState(() => creditCardDelayDraft.gun || '');
  const [aylikAkdiFaiz, setAylikAkdiFaiz] = useState(() => creditCardDelayDraft.aylikAkdiFaiz || '5.00');
  const [aylikGecikmeFaizi, setAylikGecikmeFaizi] = useState(() => creditCardDelayDraft.aylikGecikmeFaizi || '3.55');
  const [result, setResult] = useState<{ faiz: string; kkdf: string; bsmv: string; toplam: string } | null>(null);
  const [ratesInfo, setRatesInfo] = useState('Varsayılan oranlar kullanılıyor.');
  const [status, setStatus] = useState('');

  useEffect(() => {
    saveJson(CREDIT_CARD_DELAY_DRAFT_KEY, { anapara, gun, aylikAkdiFaiz, aylikGecikmeFaizi });
  }, [anapara, aylikAkdiFaiz, aylikGecikmeFaizi, gun]);

  const oranlariYukle = async () => {
    try {
      const rates = await fetchCreditCardRates();
      setAylikAkdiFaiz(rates.monthlyContractRate.toFixed(2));
      setAylikGecikmeFaizi(rates.monthlyDelayRate.toFixed(2));
      setRatesInfo('Oranlar çevrimiçi kaynaktan güncellendi.');
    } catch {
      setAylikAkdiFaiz(DEFAULT_CREDIT_CARD_RATES.monthlyContractRate.toFixed(2));
      setAylikGecikmeFaizi(DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate.toFixed(2));
      setRatesInfo('Çevrimiçi oran alınamadı, varsayılan oranlar kullanıldı.');
    }
  };

  useEffect(() => {
    if (!creditCardDelayDraft.aylikAkdiFaiz && !creditCardDelayDraft.aylikGecikmeFaizi) {
      void oranlariYukle();
    }
  }, []);

  const hesapla = () => {
    const principal = Number(anapara);
    const day = Number(gun);
    const monthlyContractRate = Number(aylikAkdiFaiz) / 100;
    const monthlyDelayRate = Number(aylikGecikmeFaizi) / 100;
    if (!Number.isFinite(principal) || principal <= 0) {
      setResult(null);
      setStatus('Lütfen geçerli bir ödenmeyen anapara tutarı giriniz.');
      return;
    }
    if (!Number.isFinite(day) || day <= 0) {
      setResult(null);
      setStatus('Lütfen geçerli bir gecikme gün sayısı giriniz.');
      return;
    }
    if (!Number.isFinite(monthlyContractRate) || monthlyContractRate < 0) {
      setResult(null);
      setStatus('Lütfen geçerli bir aylık akdi faiz oranı giriniz.');
      return;
    }
    if (!Number.isFinite(monthlyDelayRate) || monthlyDelayRate < 0) {
      setResult(null);
      setStatus('Lütfen geçerli bir aylık gecikme faizi oranı giriniz.');
      return;
    }
    const faiz = principal * (monthlyDelayRate / 30) * day;
    const kkdf = faiz * 0.15;
    const bsmv = faiz * 0.15;
    const toplam = faiz + kkdf + bsmv;
    setResult({ faiz: `₺${faiz.toFixed(2)}`, kkdf: `₺${kkdf.toFixed(2)}`, bsmv: `₺${bsmv.toFixed(2)}`, toplam: `₺${toplam.toFixed(2)}` });
    setStatus('');
  };

  return (
    <section>
      <div className="card">
        <div className="finance-form-grid">
          <label className="settings-field">
            <span>Ödenmeyen anapara</span>
            <small>Gecikmeye giren ana borç tutarını TL olarak yazın.</small>
            <input className="text-input" value={anapara} onChange={(event) => setAnapara(event.target.value)} placeholder="Örn: 1000" />
          </label>
          <label className="settings-field">
            <span>Gecikme gün sayısı</span>
            <small>Borcun kaç gün geciktiğini tam sayı olarak girin.</small>
            <input className="text-input" value={gun} onChange={(event) => setGun(event.target.value)} placeholder="Örn: 15" />
          </label>
          <label className="settings-field">
            <span>Aylık akdi faiz oranı</span>
            <small>Referans amaçlı gösterilir; mobil akıştaki alanla uyumludur.</small>
            <input className="text-input" value={aylikAkdiFaiz} onChange={(event) => setAylikAkdiFaiz(event.target.value)} placeholder="Örn: 5.00" />
          </label>
          <label className="settings-field">
            <span>Aylık gecikme faizi oranı</span>
            <small>Hesaplamada kullanılan ana gecikme faiz oranıdır.</small>
            <input className="text-input" value={aylikGecikmeFaizi} onChange={(event) => setAylikGecikmeFaizi(event.target.value)} placeholder="Örn: 5.30" />
          </label>
        </div>
        <div className="finance-action-row">
          <button className="secondary-btn" onClick={() => { setAnapara(''); setGun(''); setResult(null); setStatus(''); }}>Temizle</button>
          <button className="secondary-btn" onClick={() => void oranlariYukle()}>Oranları Güncelle</button>
          <button className="primary-btn" onClick={hesapla}>Hesapla</button>
        </div>
        <div className="finance-rate-status">{ratesInfo}</div>
        {status ? <div className="muted">{status}</div> : null}
        {result ? (
          <div className="finance-result-card">
            <div className="finance-result-title">Hesaplama Sonuçları</div>
            <div className="finance-result-row"><span>Hesaplanan gecikme faizi</span><strong>{result.faiz}</strong></div>
            <div className="finance-result-row"><span>KKDF (%15)</span><strong>{result.kkdf}</strong></div>
            <div className="finance-result-row"><span>BSMV (%15)</span><strong>{result.bsmv}</strong></div>
            <div className="finance-result-row total"><span>Toplam gecikme bedeli</span><strong>{result.toplam}</strong></div>
          </div>
        ) : null}
        <p className="finance-disclaimer">Not: Faiz oranları ve vergiler güncel mevzuata göre değişiklik gösterebilir. Bu hesaplama aracı yalnızca bilgilendirme amaçlıdır.</p>
      </div>
    </section>
  );
}

function TaksitliNakitAvansPage() {
  const cashAdvanceDraft = useMemo(() => loadJson<Partial<{ tutar: string; taksit: string; aylikFaiz: string }>>(CASH_ADVANCE_DRAFT_KEY, {}), []);
  const [tutar, setTutar] = useState(() => cashAdvanceDraft.tutar || '');
  const [taksit, setTaksit] = useState(() => cashAdvanceDraft.taksit || '');
  const [aylikFaiz, setAylikFaiz] = useState(() => cashAdvanceDraft.aylikFaiz || '4.25');
  const [result, setResult] = useState<{ aylikTaksit: string; toplamFaiz: string; kkdf: string; bsmv: string; toplam: string } | null>(null);
  const [ratesInfo, setRatesInfo] = useState('Varsayılan oranlar kullanılıyor.');
  const [status, setStatus] = useState('');

  useEffect(() => {
    saveJson(CASH_ADVANCE_DRAFT_KEY, { tutar, taksit, aylikFaiz });
  }, [aylikFaiz, taksit, tutar]);

  const oranlariYukle = async () => {
    try {
      const rates = await fetchCreditCardRates();
      setAylikFaiz(rates.monthlyCashAdvanceRate.toFixed(2));
      setRatesInfo('Oranlar çevrimiçi kaynaktan güncellendi.');
    } catch {
      setAylikFaiz(DEFAULT_CREDIT_CARD_RATES.monthlyCashAdvanceRate.toFixed(2));
      setRatesInfo('Çevrimiçi oran alınamadı, varsayılan oranlar kullanıldı.');
    }
  };

  useEffect(() => {
    if (!cashAdvanceDraft.aylikFaiz) {
      void oranlariYukle();
    }
  }, []);

  const hesapla = () => {
    const principal = Number(tutar);
    const count = Number(taksit);
    const r = Number(aylikFaiz) / 100;
    if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(count) || count <= 0 || !Number.isFinite(r) || r < 0) {
      setResult(null);
      setStatus('Tutar, taksit ve faiz alanlarını doğru doldurun.');
      return;
    }
    const monthlyNominal = r === 0 ? principal / count : principal * ((r * Math.pow(1 + r, count)) / (Math.pow(1 + r, count) - 1));
    const totalNominal = monthlyNominal * count;
    const interest = totalNominal - principal;
    const kkdf = interest * 0.15;
    const bsmv = interest * 0.15;
    const total = principal + interest + kkdf + bsmv;
    const monthlyWithTax = total / count;
    setResult({ aylikTaksit: `₺${monthlyWithTax.toFixed(2)}`, toplamFaiz: `₺${interest.toFixed(2)}`, kkdf: `₺${kkdf.toFixed(2)}`, bsmv: `₺${bsmv.toFixed(2)}`, toplam: `₺${total.toFixed(2)}` });
    setStatus('');
  };

  return (
    <section>
      <div className="card">
        <div className="finance-form-grid">
          <label className="settings-field">
            <span>Nakit avans tutarı</span>
            <small>Kredi kartından çekilecek toplam nakit avans tutarı.</small>
            <input className="text-input" value={tutar} onChange={(event) => setTutar(event.target.value)} placeholder="Örn: 5000" />
          </label>
          <label className="settings-field">
            <span>Taksit sayısı</span>
            <small>Geri ödemenin kaç ayda tamamlanacağını belirtir.</small>
            <input className="text-input" value={taksit} onChange={(event) => setTaksit(event.target.value)} placeholder="Örn: 12" />
          </label>
          <label className="settings-field">
            <span>Aylık faiz oranı</span>
            <small>Güncel orana göre düzenlenebilir veya manuel değiştirilebilir.</small>
            <input className="text-input" value={aylikFaiz} onChange={(event) => setAylikFaiz(event.target.value)} placeholder="Örn: 5.00" />
          </label>
        </div>
        <div className="finance-action-row">
          <button className="secondary-btn" onClick={() => { setTutar(''); setTaksit(''); setResult(null); setStatus(''); }}>Temizle</button>
          <button className="secondary-btn" onClick={() => void oranlariYukle()}>Oranları Güncelle</button>
          <button className="primary-btn" onClick={hesapla}>Hesapla</button>
        </div>
        <div className="finance-rate-status">{ratesInfo}</div>
        {status ? <div className="muted">{status}</div> : null}
        {result ? (
          <div className="finance-result-card">
            <div className="finance-result-title">Hesaplama Sonuçları</div>
            <div className="finance-result-row"><span>Aylık taksit tutarı</span><strong>{result.aylikTaksit}</strong></div>
            <div className="finance-result-row"><span>Toplam faiz tutarı</span><strong>{result.toplamFaiz}</strong></div>
            <div className="finance-result-row"><span>KKDF (%15)</span><strong>{result.kkdf}</strong></div>
            <div className="finance-result-row"><span>BSMV (%15)</span><strong>{result.bsmv}</strong></div>
            <div className="finance-result-row total"><span>Toplam geri ödeme</span><strong>{result.toplam}</strong></div>
          </div>
        ) : null}
        <p className="finance-disclaimer">Not: Faiz oranları ve vergiler güncel mevzuata göre değişiklik gösterebilir. Bu hesaplama aracı yalnızca bilgilendirme amaçlıdır.</p>
      </div>
    </section>
  );
}

function ToolPage({ tool }: { tool: ToolDefinition }) {
  return (
    <section>
      <p className="muted">{tool.description}</p>
      {tool.keys.length > 0 ? (
        <div className="card-list">
          {tool.keys.map((key) => (
            <StorageEditor key={key} storageKey={key} />
          ))}
        </div>
      ) : (
        <div className="card empty-state">Bu modül için kaydedilmiş ayrı bir veri bloğu yok. İşlev tarafı çalışıyor; ileride özel arayüz kartı eklenebilir.</div>
      )}
    </section>
  );
}

function StorageEditor({ storageKey }: { storageKey: SyncStorageKey }) {
  const initialValue = useMemo(() => localStorage.getItem(storageKey) || '', [storageKey]);
  const [value, setValue] = useState(initialValue);
  const [status, setStatus] = useState('');

  const save = () => {
    try {
      if (value.trim()) {
        JSON.parse(value);
      }
      localStorage.setItem(storageKey, value);
      setStatus('Kaydedildi');
    } catch {
      setStatus('JSON formatı hatalı');
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <strong>{storageKey}</strong>
      </div>
      <textarea
        className="editor"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setStatus('');
        }}
      />
      <div className="card-actions">
        <button onClick={save} className="primary-btn">Kaydet</button>
        {status ? <span className="muted">{status}</span> : null}
      </div>
    </div>
  );
}

function LoginPage() {
  const { login, register, resetPassword, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const location = useLocation();
  const returnTo = (location.state as { from?: string } | undefined)?.from || '/home';

  if (user) {
    return <Navigate to={returnTo} replace />;
  }

  const submit = async (mode: 'login' | 'register') => {
    try {
      setError('');
      if (mode === 'login') await login(email, password);
      else await register(email, password);
      navigate(returnTo, { replace: true });
    } catch (e: unknown) {
      const message = mapFirebaseAuthError(e);
      setError(message);
      window.alert(message);
    }
  };

  const handleForgotPassword = async () => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      const message = 'Şifre sıfırlama için önce e-posta girin.';
      setError(message);
      window.alert(message);
      return;
    }
    try {
      await resetPassword(normalizedEmail);
      const message = 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.';
      setError('');
      window.alert(message);
    } catch (e: unknown) {
      const message = mapFirebaseAuthError(e);
      setError(message);
      window.alert(message);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-layout">
        <div className="auth-showcase">
          <h1 className="auth-showcase-title">Araçlarını tek ekranda daha derli toplu kullan.</h1>
          <p className="auth-showcase-copy">
            Hedefler, takvim, notlar ve yardımcı araçlar tek bir akış içinde. Giriş yaptıktan sonra verilerin bulutla senkron kalır.
          </p>
          <div className="auth-showcase-grid">
            <div className="auth-showcase-card">
              <strong>14 modül</strong>
              <span>Dağınık sekmeler yerine tek navigasyon içinde toplanmış kullanım.</span>
            </div>
            <div className="auth-showcase-card">
              <strong>Anlık senkron</strong>
              <span>Yerel veriler buluta düzenli olarak taşınır ve farklı cihazlarda korunur.</span>
            </div>
            <div className="auth-showcase-card wide">
              <strong>Odaklı düzen</strong>
              <span>Koyu ama derinlikli yüzeyler, güçlü başlık hiyerarşisi ve daha temiz form alanlarıyla kullanım yükü azaltıldı.</span>
            </div>
          </div>
        </div>
        <div className="auth-card">
          <div className="auth-lang-toggle">
            <button className="lang-chip active">TR</button>
            <button className="lang-chip">EN</button>
          </div>
          <div className="logo-frame login-logo-frame">
            <span className="login-logo" role="img" aria-label="Logo" />
          </div>
          <h2 className="auth-title">Giriş Yap</h2>
          <p className="auth-subtitle">Verilerini buluta kaydetmek için hesabınla devam et.</p>
          {!firebaseEnabled ? <div className="warning">Firebase yapılandırması eksik. .env dosyasına VITE_FIREBASE alanlarını ekleyin.</div> : null}
          <input
            className="text-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta"
          />
          <div className="password-field">
            <input
              className="text-input password-input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Şifre"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  submit('login');
                }
              }}
            />
            <button className="eye-btn" onClick={() => setShowPassword((prev) => !prev)} aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}>
              {showPassword ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C7 20 2.73 16.11 1 12c.92-2.2 2.5-4.1 4.52-5.55" />
                  <path d="M10.58 10.58A2 2 0 1 0 13.42 13.42" />
                  <path d="M1 1l22 22" />
                  <path d="M9.88 5.09A10.94 10.94 0 0 1 12 4c5 0 9.27 3.89 11 8a10.95 10.95 0 0 1-3.08 4.36" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
          <div className="row wrap auth-forgot-row">
            <button className="link-btn" onClick={() => void handleForgotPassword()}>Şifremi Unuttum</button>
          </div>
          {error ? <div className="error">{error}</div> : null}
          <button className="primary-btn full" onClick={() => submit('login')}>Giriş Yap</button>
          <button className="secondary-btn full auth-register-btn" onClick={() => submit('register')}>Kayıt Ol</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/*" element={<ProtectedLayout />} />
    </Routes>
  );
}
