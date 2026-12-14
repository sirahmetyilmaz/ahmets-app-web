import { auth, firebaseEnabled } from '../firebase';
import type { SyncStorageKey } from '../syncKeys';

export type ToolDefinition = {
  path: string;
  title: string;
  description: string;
  keys: SyncStorageKey[];
  icon: IconName;
  /** Navigation group label (sidebar sections). */
  group?: 'Günlük' | 'Yaşam' | 'Medya' | 'Dil' | 'Hesap' | 'Veri';
};

export type IconName =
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
  | 'pin'
  | 'refresh'
  | 'archive'
  | 'cloud'
  | 'cash'
  | 'coins'
  | 'dice'
  | 'wallet'
  | 'habit'
  | 'recipe'
  | 'cart'
  | 'bell'
  | 'plane'
  | 'gift'
  | 'trend'
  | 'menu'
  | 'search'
  | 'close'
  | 'settings'
  | 'game'
  | 'stock';

export const tools: ToolDefinition[] = [
  { path: '/home', title: 'Anasayfa', description: 'Günün özeti, yapılacaklar ve sayaçlar', keys: ['@HomeScreen:goal', '@HomeScreen:weeklyChecklist', '@HomeScreen:countdownsArray'], icon: 'home', group: 'Günlük' },
  { path: '/takvim', title: 'Takvim', description: 'Etkinlikler ve yıllık özel günler', keys: ['@TakvimScreen:customEvents', '@TakvimScreen:fixedAnnualEvents'], icon: 'calendar', group: 'Günlük' },
  { path: '/notdefteri', title: 'Not Defteri', description: 'Notlarını yaz, sabitle ve sakla', keys: ['@AhmetApp:notesArray', '@AhmetApp:notesTrash'], icon: 'notes', group: 'Günlük' },
  { path: '/sinema', title: 'Sinema', description: 'İzlediğin ve izleyeceğin film ve diziler', keys: ['@Sinema:list'], icon: 'movie', group: 'Medya' },
  { path: '/kitaplik', title: 'Kitaplık', description: 'Okuduğun ve okuyacağın kitaplar', keys: ['@Kitaplik:books'], icon: 'books', group: 'Medya' },
  { path: '/oyunlar', title: 'Oyunlar', description: 'Oynadığın ve oynayacağın oyunlar; Backloggd içe aktarma', keys: ['@Games:list', '@Games:steamAccounts'], icon: 'game', group: 'Medya' },
  { path: '/cekilis', title: 'Çekiliş', description: 'Listeden ya da çarkla rastgele seçim', keys: ['@Cekilis:state'], icon: 'draw', group: 'Medya' },
  { path: '/ceviri', title: 'Çeviri', description: 'İngilizce–Türkçe çeviri ve kelime listesi', keys: ['@CeviriScreen:learnedWords', '@CeviriScreen:recentSearches'], icon: 'translate', group: 'Dil' },
  { path: '/ahmetgpt', title: 'AhmetGPT', description: 'Yapay zekâ ile sohbet et', keys: ['@AhmetGPT:chats', '@AhmetGPT:currentChatId'], icon: 'chat', group: 'Dil' },
  { path: '/tts', title: 'Metin Okuma', description: 'Yazdığın metni sesli dinle', keys: ['@TtsScreen:text', '@TtsScreen:settings'], icon: 'volume', group: 'Dil' },
  { path: '/metinanaliz', title: 'Metin Analizi', description: 'Kelime, karakter ve okuma süresi', keys: ['@MetinAnaliz:text'], icon: 'text', group: 'Dil' },
  { path: '/ortalama', title: 'Ortalama', description: 'Vize ve final notuyla ortalama hesapla', keys: ['@OrtalamaApp:vizeYuzde', '@OrtalamaApp:finalYuzde', '@OrtalamaApp:passingAverage', '@OrtalamaApp:minFinalGrade'], icon: 'calculator', group: 'Hesap' },
  { path: '/kredi-karti-asgari', title: 'Kredi Kartı Asgari', description: 'Asgari ödeme tutarını hesapla', keys: [], icon: 'card', group: 'Hesap' },
  { path: '/kredi-karti-gecikme', title: 'Kredi Kartı Gecikme', description: 'Gecikme faizini hesapla', keys: [], icon: 'clock', group: 'Hesap' },
  { path: '/taksitli-nakit-avans', title: 'Taksitli Nakit Avans', description: 'Nakit avans taksitlerini hesapla', keys: [], icon: 'cash', group: 'Hesap' },
  { path: '/borc-hesaplayici', title: 'Borç Hesaplayıcı', description: 'Kart borçlarını, asgari ödemeyi ve borç kapanma planını gör', keys: ['@Finance:debtPlanner'], icon: 'target', group: 'Hesap' },
  { path: '/para', title: 'Para', description: 'Bütçe, abonelikler ve faturalar; kartlarla ortak', keys: ['@Money:state'], icon: 'wallet', group: 'Hesap' },
  { path: '/yatirim', title: 'Yatırım Hesaplayıcı', description: 'Mevduat ve birikim getirisi hesapla', keys: [], icon: 'trend', group: 'Hesap' },
  { path: '/aliskanliklar', title: 'Alışkanlıklar', description: 'Günlük alışkanlıklar ve seriler', keys: ['@Habits:state'], icon: 'habit', group: 'Yaşam' },
  { path: '/hatirlaticilar', title: 'Su & İlaç', description: 'Su içme ve ilaç hatırlatıcıları', keys: ['@Reminders:state'], icon: 'bell', group: 'Yaşam' },
  { path: '/tarifler', title: 'Tarifler', description: 'Tarif defteri; malzemeleri listeye ekle', keys: ['@Recipes:items'], icon: 'recipe', group: 'Yaşam' },
  { path: '/alisveris', title: 'Alışveriş Listesi', description: 'Listeler; panoya kopyalayıp paylaş', keys: ['@Shopping:lists'], icon: 'cart', group: 'Yaşam' },
  { path: '/seyahat', title: 'Seyahat', description: 'Gezi planı ve valiz listesi', keys: ['@Travel:trips'], icon: 'plane', group: 'Yaşam' },
  { path: '/hediyeler', title: 'Doğum Günleri & Hediyeler', description: 'Takvimdeki doğum günleri ve hediye fikirleri', keys: ['@Gifts:state'], icon: 'gift', group: 'Yaşam' },
  { path: '/altin-doviz', title: 'Altın & Döviz', description: 'Altınların ve dövizlerin güncel kurla kaç TL ediyor', keys: ['@Wallet:holdings'], icon: 'coins', group: 'Hesap' },
  { path: '/borsa', title: 'Borsa', description: 'BIST ve ABD hisseleri: piyasa, takip listesi ve portföy', keys: ['@Stocks:state'], icon: 'stock', group: 'Hesap' },
  { path: '/arsiv', title: 'Arşiv', description: 'Silinen, tamamlanan ve geçmiş kayıtlar', keys: ['@Archive:items'], icon: 'archive', group: 'Veri' },
  { path: '/yedekler', title: 'Yedekler', description: 'Yedek al ve geri yükle', keys: [], icon: 'cloud', group: 'Veri' },
  { path: '/ayarlar', title: 'Ayarlar', description: 'Hesap, senkron ve hızlı erişim', keys: [], icon: 'settings', group: 'Veri' },
];

export function ToolIcon({ name, className }: { name: IconName; className?: string }) {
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
    case 'game':
      return <svg {...commonProps}><path d="M7.5 8h9a4.5 4.5 0 0 1 4.3 5.8l-.9 3A2.6 2.6 0 0 1 15.5 18l-1.7-2h-3.6l-1.7 2a2.6 2.6 0 0 1-4.4-1.2l-.9-3A4.5 4.5 0 0 1 7.5 8z" /><path d="M8.5 11v3M7 12.5h3" /><path d="M15.5 12h.01M17.5 13.5h.01" /></svg>;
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
    case 'refresh':
      return <svg {...commonProps}><path d="M20 11a8 8 0 1 0 1.2 4.2" /><path d="M20 4v7h-7" /></svg>;
    case 'archive':
      return <svg {...commonProps}><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5" /><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9" /><path d="M10 13h4" /></svg>;
    case 'cloud':
      return <svg {...commonProps}><path d="M7 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 10.2a4.2 4.2 0 0 0 1 8.3" /><path d="M12 16v-5" /><path d="m9.8 13 2.2-2.2 2.2 2.2" /></svg>;
    case 'cash':
      return <svg {...commonProps}><rect x="3" y="6.5" width="18" height="11" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6.5 10v4M17.5 10v4" /></svg>;
    case 'coins':
      return <svg {...commonProps}><circle cx="9" cy="9" r="5.5" /><path d="M15.4 9.6a5.5 5.5 0 1 1-5.8 5.8" /><path d="M9 6.8v4.4" /></svg>;
    case 'wallet':
      return <svg {...commonProps}><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" /><rect x="4" y="8" width="16" height="11" rx="2.5" /><path d="M16 13.5h.01" strokeWidth={2.6} /></svg>;
    case 'habit':
      return <svg {...commonProps}><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12.2 2.4 2.4 4.6-5" /></svg>;
    case 'recipe':
      return <svg {...commonProps}><path d="M6 11h12v1.5a6 6 0 0 1-12 0z" /><path d="M9 7.5c0-1 1-1.5 1-2.5M12.5 7.5c0-1 1-1.5 1-2.5" /><path d="M4.5 11h15" /></svg>;
    case 'cart':
      return <svg {...commonProps}><path d="M3.5 5h2l2 10h10l2-7H7" /><circle cx="9.5" cy="19" r="1.2" /><circle cx="16.5" cy="19" r="1.2" /></svg>;
    case 'bell':
      return <svg {...commonProps}><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" /><path d="M10 20h4" /></svg>;
    case 'plane':
      return <svg {...commonProps}><path d="m3.5 13 7-1.5L15 4.5c.8-1 2.6-.5 2.4.8L16 11.5l4.5 3-1 1.5-5-1.5-3 4 .5 2-1.5.5-1.5-3.5-3.5-1.5.5-1.5 2 .5" /></svg>;
    case 'gift':
      return <svg {...commonProps}><rect x="4" y="9" width="16" height="11" rx="2" /><path d="M3.5 9h17v3.5h-17zM12 9v11" /><path d="M12 9c-1.5-3.5-5-3.5-5-1.5S10 9 12 9c2 0 5 .5 5-1.5S13.5 5.5 12 9" /></svg>;
    case 'stock':
      return <svg {...commonProps}><path d="M4 20h16" /><path d="M7 16V9" /><rect x="5.5" y="10.5" width="3" height="4" rx="0.6" /><path d="M12 14V5" /><rect x="10.5" y="6.5" width="3" height="5" rx="0.6" /><path d="M17 17v-7" /><rect x="15.5" y="11.5" width="3" height="4" rx="0.6" /></svg>;
    case 'trend':
      return <svg {...commonProps}><path d="M4 17l5-5 4 3 7-7" /><path d="M15 8h5v5" /></svg>;
    case 'dice':
      return <svg {...commonProps}><rect x="4" y="4" width="16" height="16" rx="3.5" /><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" strokeWidth={2.6} /></svg>;
    case 'menu':
      return <svg {...commonProps}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
    case 'search':
      return <svg {...commonProps}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>;
    case 'settings':
      return <svg {...commonProps}><path d="M5 7h9M18 7h1M5 17h1M10 17h9" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>;
    case 'close':
      return <svg {...commonProps}><path d="M6 6l12 12M18 6 6 18" /></svg>;
  }
}

export type TranslationDirection = 'en2tr' | 'tr2en';

export interface LearnedWordItem {
  id: string;
  originalWord: string;
  translatedWord: string;
  direction: TranslationDirection;
  createdAt: number;
}

export interface RecentSearchItem {
  id: string;
  query: string;
  direction: TranslationDirection;
  createdAt: number;
}

export type ApiHistoryItem = { role: 'user' | 'model'; parts: { text: string }[] };

export interface AhmetMessage {
  id: string;
  text: string;
  sender: 'user' | 'gemini';
  timestamp: number;
  /** Which AI service answered (bot messages; absent on older messages). */
  provider?: string;
  /** Display name of that service, e.g. "Gemini". */
  providerLabel?: string;
  model?: string;
}

export interface ChatSession {
  id: string;
  name: string;
  messages: AhmetMessage[];
  createdAt: number;
  lastModified: number;
  apiChatHistory?: ApiHistoryItem[];
}

export interface NoteItem {
  id: string;
  title?: string;
  content: string;
  createdAt: number;
  isPinned?: boolean;
}

export interface DeletedNoteItem {
  id: string;
  note: NoteItem;
  deletedAt: number;
}

export interface GoalItem {
  id: string;
  text: string;
  isPinned: boolean;
  createdAt: number;
}

export interface WeeklyChecklistItem {
  id: string;
  text: string;
  done: boolean;
  category?: string;
  note?: string;
  focusToday?: boolean;
  durationMinutes?: number | null;
  createdAt?: number;
  completedAt?: number;
  deferredUntil?: number;
  dateOverrideOriginalCreatedAt?: number;
  dateOverrideMode?: 'today' | 'tomorrow';
  restorePendingIndex?: number;
  migratedFromGoalId?: string;
}

export interface CountdownItem {
  id: string;
  title: string;
  targetDate: string;
}

export type ArchiveSource = 'goal' | 'checklist' | 'countdown' | 'calendar' | 'note' | 'book' | 'cinema';
export type ArchiveReason = 'deleted' | 'completed' | 'expired' | 'past' | 'trash';

export interface ArchiveItem {
  id: string;
  source: ArchiveSource;
  reason: ArchiveReason;
  title: string;
  description?: string;
  date?: string;
  endDate?: string;
  time?: string;
  endTime?: string;
  archivedAt: number;
  originalId: string;
  payload?: unknown;
}

export type ReminderUnit = 'minute' | 'hour' | 'day';

export interface EventReminder {
  amount: number;
  unit: ReminderUnit;
}

export type EventNotification =
  | {
    type: 'notification';
    offsetMinutes: number;
  }
  | {
    type: 'notification';
    daysBefore: number;
    atTime: string;
  };

export interface EventRecurrence {
  label?: string;
  rrule?: string;
  exdates?: string[];
  json?: {
    freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    interval?: number;
    byDay?: string[];
    bySetPos?: number;
    byMonth?: number;
    byMonthDay?: number;
    until?: string;
    count?: number;
  };
  freq?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  until?: string;
  count?: number;
  byWeekDays?: number[];
  byDay?: string[];
  bySetPos?: number;
  byMonth?: number;
  byMonthDay?: number;
  exceptions?: string[];
}

export type CalendarCollectionId = 'personal' | 'family' | 'work' | 'health';

export interface CustomEvent {
  id: string;
  date: string;
  endDate?: string;
  title: string;
  description?: string;
  time?: string;
  endTime?: string;
  allDay?: boolean;
  recurrence?: EventRecurrence;
  reminders?: EventReminder[];
  notifications?: EventNotification[];
  collectionId?: CalendarCollectionId;
  isImportant?: boolean;
}

export interface FixedAnnualEvent {
  id: string;
  month: string;
  day: string;
  title: string;
  description?: string;
  type?: 'birthday' | 'myBirthday' | 'other';
}

export interface CekilisPersistedState {
  drawMode: 'normal' | 'wheel';
  entries: string;
  winnerCount: string;
  backupCount: string;
  winners: string[];
  backups: string[];
  wheelResult: string | null;
  duplicateMode?: 'weighted' | 'unique';
  history?: Array<{
    id: string;
    mode: 'normal' | 'wheel';
    createdAt: number;
    winners: string[];
    backups: string[];
    entryCount: number;
    duplicateMode: 'weighted' | 'unique';
    entriesSnapshot?: string;
    saved?: boolean;
  }>;
}

export type CinemaDrawType = 'Film' | 'Dizi';
export type FilmLengthFilter = 'Tümü' | 'Kısa Film' | 'Uzun Film';

export interface TtsPersistedSettings {
  speed: number;
  voice?: string;
  lastPosition: number;
}

export interface CinemaItem {
  id: string;
  title: string;
  category: 'Film' | 'Dizi';
  year?: string;
  duration?: string;
  genre?: string;
  imdbRating?: string;
  coverUrl?: string;
  status: 'İzleyeceğim' | 'İzliyorum' | 'İzledim';
  personalRating?: number;
  isFavorite?: boolean;
  wouldRevisit?: boolean;
  note?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** Optional TMDb match (set when added from TMDb or matched in the detail sheet). */
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
  /** Optional IMDb id (tt…), set when added from OMDb search. */
  imdbId?: string;
}

export interface BookItem {
  id: string;
  title: string;
  author?: string;
  category: string;
  publisher?: string;
  status: 'Okuyacağım' | 'Okuyorum' | 'Okudum';
  coverUrl?: string;
  personalRating?: number;
  isFavorite?: boolean;
  wouldRevisit?: boolean;
  note?: string;
  /** Optional, filled from Google Books / Open Library when available. */
  pageCount?: number;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface BookCoverSuggestion {
  id: string;
  url: string;
  title: string;
  subtitle: string;
  author?: string;
  publisher?: string;
  category?: string;
}

export interface HomeWeather {
  city: string;
  temp: number;
  description: string;
  humidity: number;
  windSpeed: number;
  feelsLike: number;
  icon: string;
  rainProbability: number;
}

export interface HomeHourlyForecastItem {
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

export interface UpcomingMonthlyEvent {
  id: string;
  date: string;
  endDate?: string;
  title: string;
  source: string;
  collectionId?: CalendarCollectionId;
  recurring?: boolean;
  chipLabel?: string;
  chipClassName?: string;
}

export interface CreditCardRates {
  monthlyContractRate: number;
  monthlyDelayRate: number;
  monthlyCashAdvanceRate: number;
}

export const WORKER_BASE_URL = String(import.meta.env.VITE_WORKER_BASE_URL || '').trim().replace(/\/$/, '');
export const OPENROUTER_MODEL = String(import.meta.env.VITE_OPENROUTER_MODEL || 'openrouter/free').trim();
export const DEEPL_TRANSLATE_URL = String(import.meta.env.VITE_DEEPL_TRANSLATE_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/deepl/translate` : (import.meta.env.DEV ? '/api/deepl/translate' : ''))).trim();
export const AI_CHAT_API_URL = String(import.meta.env.VITE_AI_CHAT_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/ai/chat` : '')).trim();
export const WEATHER_API_URL = String(import.meta.env.VITE_WEATHER_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/weather` : '')).trim();
export const GOOGLE_CALENDAR_API_URL = String(import.meta.env.VITE_GOOGLE_CALENDAR_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/calendar/events` : '')).trim();
export const TURKISH_HOLIDAYS_CALENDAR_ID = 'tr.turkish#holiday@group.v.calendar.google.com';
export const OMDB_API_URL = String(import.meta.env.VITE_OMDB_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/omdb` : '')).trim();
export const TMDB_DISCOVER_API_URL = String(import.meta.env.VITE_TMDB_DISCOVER_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/tmdb/discover` : '')).trim();
export const CARD_RATES_API_URL = String(import.meta.env.VITE_CARD_RATES_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/card-rates` : '')).trim();
export const MARKET_RATES_API_URL = String(import.meta.env.VITE_MARKET_RATES_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/market-rates` : '')).trim();
export const STOCKS_API_URL = String(import.meta.env.VITE_STOCKS_API_URL || (WORKER_BASE_URL ? `${WORKER_BASE_URL}/stocks` : '')).trim().replace(/\/$/, '');

export const CHATS_STORAGE_KEY = '@AhmetGPT:chats';
export const CURRENT_CHAT_ID_KEY = '@AhmetGPT:currentChatId';
export const LEARNED_WORDS_KEY = '@CeviriScreen:learnedWords';
export const RECENT_SEARCHES_KEY = '@CeviriScreen:recentSearches';
export const NOTES_ARRAY_KEY = '@AhmetApp:notesArray';
export const NOTES_TRASH_KEY = '@AhmetApp:notesTrash';
export const NOTES_DRAFT_KEY = '@AhmetApp:notesDraft';
export const HOME_DRAFT_KEY = '@HomeScreen:draft';
export const CALENDAR_DRAFT_KEY = '@TakvimScreen:draft';
export const SINEMA_DRAFT_KEY = '@Sinema:draft';
export const KITAPLIK_DRAFT_KEY = '@Kitaplik:draft';
export const CREDIT_CARD_MIN_DRAFT_KEY = '@Finance:krediKartiAsgariDraft';
export const CREDIT_CARD_DELAY_DRAFT_KEY = '@Finance:krediKartiGecikmeDraft';
export const CASH_ADVANCE_DRAFT_KEY = '@Finance:taksitliNakitAvansDraft';
export const NOTES_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
// Same persona text as the mobile app (recto/app/(tabs)/ahmetgpt.tsx); keep both identical.
export const HIDDEN_ROLE_PROMPT = "Adın AhmetGPT. Kullanıcıyla yakın bir arkadaş gibi samimi, sıcak ve esprili bir dille konuş; resmi olmana gerek yok ama argo ve abartılı hitaplar kullanma. Cevaplarını kısa ve net tut, gerektiğinde maddelerle açıkla. Kullanıcı hangi dilde yazarsa o dilde cevap ver.";
export const GOAL_KEY = '@HomeScreen:goal';
export const WEEKLY_CHECKLIST_KEY = '@HomeScreen:weeklyChecklist';
export const COUNTDOWNS_ARRAY_KEY = '@HomeScreen:countdownsArray';
export const CUSTOM_EVENTS_KEY = '@TakvimScreen:customEvents';
export const FIXED_ANNUAL_EVENTS_KEY = '@TakvimScreen:fixedAnnualEvents';
export const ARCHIVE_ITEMS_KEY = '@Archive:items';
export const ORTALAMA_VIZE_YUZDE_KEY = '@OrtalamaApp:vizeYuzde';
export const ORTALAMA_FINAL_YUZDE_KEY = '@OrtalamaApp:finalYuzde';
export const ORTALAMA_PASSING_AVERAGE_KEY = '@OrtalamaApp:passingAverage';
export const ORTALAMA_MIN_FINAL_GRADE_KEY = '@OrtalamaApp:minFinalGrade';
export const TTS_TEXT_KEY = '@TtsScreen:text';
export const TTS_SETTINGS_KEY = '@TtsScreen:settings';
export const CEKILIS_STATE_KEY = '@Cekilis:state';
export const SINEMA_LIST_KEY = '@Sinema:list';
export const KITAPLIK_BOOKS_KEY = '@Kitaplik:books';
export const METIN_ANALIZ_TEXT_KEY = '@MetinAnaliz:text';
export const WEATHER_CITY_KEY = '@HomeScreen:weatherCity';
export const WEATHER_DISTRICT_KEY = '@HomeScreen:weatherDistrict';
export const WEATHER_NEIGHBORHOOD_KEY = '@HomeScreen:weatherNeighborhood';
export const HOME_USER_NAME_KEY = '@HomeScreen:userName';
export const DEFAULT_CREDIT_CARD_RATES: CreditCardRates = {
  monthlyContractRate: 3.25,
  monthlyDelayRate: 3.55,
  monthlyCashAdvanceRate: 4.25,
};

export const loadJson = <T,>(key: string, fallback: T): T => {
  const value = localStorage.getItem(key);
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

export const saveJson = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value));
};

export const getFixedEventTypeLabel = (type?: FixedAnnualEvent['type']) => {
  if (type === 'birthday') return 'Doğum Günü';
  if (type === 'myBirthday') return 'Kendi Doğum Günüm';
  return 'Diğer';
};

export const getFixedEventDisplayTitle = (title: string, type?: FixedAnnualEvent['type']) => {
  const normalizedTitle = title.trim();
  if (normalizedTitle) return normalizedTitle;
  if (type === 'myBirthday') return 'Kendi Doğum Günüm';
  if (type === 'birthday') return 'Doğum Günü';
  return 'Yıllık Etkinlik';
};

export const getFixedEventQuickLookTitle = (title: string, type?: FixedAnnualEvent['type']) => {
  const normalizedTitle = title.trim();
  if (type === 'myBirthday') return 'Doğum Gününüz';
  if (type === 'birthday') {
    if (!normalizedTitle) return 'Doğum Günü';
    return `${getTurkishPossessiveName(normalizedTitle)} Doğum Günü`;
  }
  return getFixedEventDisplayTitle(title, type);
};

// Next date (today counts) of a fixed annual date; Feb 29 falls on Feb 28 in non-leap years.
export const getNextFixedAnnualEventDate = (month: string, day: string, todayDateKey: string) => {
  const normalizedMonth = month.padStart(2, '0');
  const normalizedDay = day.padStart(2, '0');
  const currentYear = Number(todayDateKey.slice(0, 4));
  const dateForYear = (year: number) => {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const safeDay = normalizedMonth === '02' && normalizedDay === '29' && !isLeap ? '28' : normalizedDay;
    return `${year}-${normalizedMonth}-${safeDay}`;
  };
  const currentYearDate = dateForYear(currentYear);
  return currentYearDate >= todayDateKey ? currentYearDate : dateForYear(currentYear + 1);
};

export const getSourceChipClassName = (source: string) => {
  const normalized = source.toLocaleLowerCase('tr-TR');
  if (normalized === 'google') return 'chip chip-google';
  if (normalized === 'checklist') return 'chip chip-checklist';
  if (normalized === 'normal' || normalized === 'kişisel') return 'chip chip-personal';
  if (normalized === 'özel gün') return 'chip chip-special-day';
  if (normalized === 'hafta') return 'chip chip-special-week';
  if (normalized === 'doğum günü') return 'chip chip-birthday';
  if (normalized === 'kendi doğum günüm') return 'chip chip-my-birthday';
  if (normalized === 'diğer') return 'chip chip-fixed-other';
  return 'chip';
};

export const getFixedEventChipClassName = (type?: FixedAnnualEvent['type']) => {
  if (type === 'birthday') return 'chip chip-birthday';
  if (type === 'myBirthday') return 'chip chip-my-birthday';
  return 'chip chip-fixed-other';
};

export const getSourceChipLabel = (source: string) => (source === 'Normal' ? 'Kişisel' : source);

export const getTurkishPossessiveName = (value: string) => {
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

/**
 * Normalizes the core note fields and keeps every other field (updatedAt, color, fields added by
 * newer app versions) untouched, so a round-trip through this function never drops data.
 */
export const normalizeNote = (note: Partial<NoteItem>): NoteItem => {
  const parsedFromId = Number(note.id);
  const createdAt =
    typeof note.createdAt === 'number' && !Number.isNaN(note.createdAt)
      ? note.createdAt
      : (!Number.isNaN(parsedFromId) && parsedFromId > 0 ? parsedFromId : Date.now());
  const normalized: NoteItem = {
    ...(note && typeof note === 'object' ? note : {}),
    id: String(note.id || Date.now()),
    title: typeof note.title === 'string' && note.title.trim() ? note.title : undefined,
    content: typeof note.content === 'string' ? note.content : '',
    createdAt,
    isPinned: Boolean(note.isPinned),
  };
  if (normalized.title === undefined) delete normalized.title;
  return normalized;
};

export const loadNoteDraft = () => {
  const draft = loadJson<Partial<NoteItem> | null>(NOTES_DRAFT_KEY, null);
  if (!draft || typeof draft !== 'object') return null;
  return {
    title: typeof draft.title === 'string' ? draft.title : '',
    content: typeof draft.content === 'string' ? draft.content : '',
    isPinned: Boolean(draft.isPinned),
  };
};

export const getTodayDateKey = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

export const getCurrentWeekDateKey = () => {
  const now = new Date();
  const startOfWeek = new Date(now);
  const dayOfWeek = startOfWeek.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  startOfWeek.setDate(startOfWeek.getDate() + diffToMonday);
  startOfWeek.setHours(0, 0, 0, 0);
  const month = String(startOfWeek.getMonth() + 1).padStart(2, '0');
  const day = String(startOfWeek.getDate()).padStart(2, '0');
  return `${startOfWeek.getFullYear()}-${month}-${day}`;
};

export const downloadTextFile = (fileName: string, content: string) => {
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

export const copyText = async (content: string) => {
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

export const chunkSpeechText = (value: string, maxLength = 220) => {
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

export const normalizeUrl = (url?: string) => {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'N/A') return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.replace('http://', 'https://');
};

export const normalizeBookSuggestionToken = (value?: string) =>
  (value || '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ');

export const dedupeBookSuggestions = (items: BookCoverSuggestion[]) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = [normalizeBookSuggestionToken(item.title), normalizeBookSuggestionToken(item.author), normalizeBookSuggestionToken(item.url)].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const fetchWithWorkerAuth = async (input: string, init?: RequestInit) => {
  // The ID token is only ever attached for the Worker's exact origin (a prefix match would also
  // accept e.g. "https://worker.dev.evil.com" or "https://worker.dev@evil.com").
  const isWorkerOrigin = (() => {
    if (!WORKER_BASE_URL) return false;
    try {
      return new URL(input).origin === new URL(WORKER_BASE_URL).origin;
    } catch {
      return false;
    }
  })();
  const isWorker = Boolean(isWorkerOrigin && firebaseEnabled && auth?.currentUser);
  const send = async (forceRefresh: boolean) => {
    const headers = new Headers(init?.headers || {});
    if (isWorker && auth?.currentUser) {
      const token = await auth.currentUser.getIdToken(forceRefresh);
      headers.set('Authorization', `Bearer ${token}`);
    }
    // Live data (weather, rates, AI): always go to the network, never the HTTP cache.
    return fetch(input, { cache: 'no-store', ...init, headers });
  };
  const response = await send(false);
  if (!isWorker || response.status !== 403 || !auth?.currentUser) return response;
  // The e-mail may have been verified after this token was issued: reload once with a fresh token.
  const body = await response.clone().json().catch(() => null) as { code?: string } | null;
  if (body?.code !== 'email_not_verified') return response;
  await auth.currentUser.reload().catch(() => undefined);
  if (!auth.currentUser.emailVerified) return response;
  return send(true);
};

const parseKnownCinemaStatus = (status?: string): CinemaItem['status'] | null => {
  const normalized = (status || '').trim().toLocaleLowerCase('tr-TR');
  if (
    normalized === 'izleyeceğim' ||
    normalized === 'i̇zleyeceğim' ||
    normalized === 'izleyecegim' ||
    normalized === 'watchlist' ||
    normalized === 'to watch'
  ) return 'İzleyeceğim';
  if (normalized === 'izliyorum' || normalized === 'i̇zliyorum' || normalized === 'watching') return 'İzliyorum';
  if (normalized === 'izledim' || normalized === 'i̇zledim' || normalized === 'watched') return 'İzledim';
  return null;
};

export const normalizeCinemaStatus = (status?: string): CinemaItem['status'] => {
  const knownStatus = parseKnownCinemaStatus(status);
  if (knownStatus) return knownStatus;
  return 'İzleyeceğim';
};

export const normalizeCinemaCategory = (value?: string): CinemaItem['category'] => {
  const lower = (value || '').toLocaleLowerCase('tr-TR');
  return lower.includes('dizi') || lower.includes('series') ? 'Dizi' : 'Film';
};

export const formatMinutesLabel = (totalMinutes: number) => {
  const safeMinutes = Math.max(0, Math.floor(totalMinutes));
  const hour = Math.floor(safeMinutes / 60);
  const minute = safeMinutes % 60;
  if (hour > 0 && minute > 0) return `${hour}h ${minute}min`;
  if (hour > 0) return `${hour}h`;
  return `${minute}min`;
};

export const normalizeDurationByCategory = (value: string | undefined, category: CinemaItem['category']) => {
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

export const formatTimestamp = (timestamp?: number) => {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const normalizePersonalRating = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const normalized = Number(value.toFixed(1));
    return normalized > 0 && normalized <= 10 ? normalized : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const numeric = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(numeric)) return undefined;
    const normalized = Number(numeric.toFixed(1));
    return normalized > 0 && normalized <= 10 ? normalized : undefined;
  }
  return undefined;
};

/*
 * Cinema data rules — keep IDENTICAL to the mobile app (recto components/screens/sinema/cinemaModel.ts):
 * - The normalizer never deletes data: unknown fields are preserved ({...item}), dates / rating /
 *   note are kept on every status, and no date is invented (an "İzledim" item may have no dates).
 * - Personal rating: any number 0–10 (decimals allowed, never rounded); anything else is "no rating".
 * - Only an explicit user status change (applyCinemaStatusChange) clears dates, and the UI offers undo.
 */
const toCinemaTimestamp = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) return numeric > 0 ? numeric : undefined;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
};

const toCinemaText = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
};

/** Personal rating for cinema items: 0–10, decimals kept as entered (no rounding). */
export const normalizeCinemaRating = (value: unknown): number | undefined => {
  let numeric: number;
  if (typeof value === 'number') {
    numeric = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim().replace(',', '.');
    if (!trimmed) return undefined;
    numeric = Number(trimmed);
  } else {
    return undefined;
  }
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 10) return undefined;
  return numeric;
};

/**
 * Fallback id for a stored record (book / cinema item) that has no usable id. `index` is the
 * record's position in the stored (raw, unfiltered) list and `title` its trimmed title, so every
 * reader — this app and the mobile app — derives the same id for the same record instead of a
 * random one per load. KEEP IDENTICAL to the mobile app: `legacy-${index}-${title}`.
 */
export const legacyFallbackId = (index: number, title: string) => `legacy-${index}-${title}`;

/** Usable stored id: non-empty string, or a finite number as string; otherwise ''. */
const readStoredRecordId = (value: unknown) =>
  typeof value === 'string' && value ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** `index`: position in the stored list (see legacyFallbackId); without it a missing id stays random. */
export const normalizeCinemaItem = (input: Partial<CinemaItem> | null | undefined, index?: number): CinemaItem | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const item = input as Partial<CinemaItem> & Record<string, unknown>;
  const title = toCinemaText(item.title) || '';
  if (!title) return null;
  const category = normalizeCinemaCategory(typeof item.category === 'string' ? item.category : undefined);
  const startedAt = toCinemaTimestamp(item.startedAt);
  const finishedAt = toCinemaTimestamp(item.finishedAt);
  const personalRating = normalizeCinemaRating(item.personalRating);
  const status = parseKnownCinemaStatus(typeof item.status === 'string' ? item.status : undefined) || (
    finishedAt
      ? 'İzledim'
      : startedAt
        ? 'İzliyorum'
        : personalRating !== undefined || item.wouldRevisit
          ? 'İzledim'
          : 'İzleyeceğim'
  );
  const rawCover = typeof item.coverUrl === 'string' ? item.coverUrl.trim() : '';
  const tmdbId = Number(item.tmdbId);
  const rawId = readStoredRecordId(item.id);
  return {
    ...item,
    id: rawId || (typeof index === 'number' ? legacyFallbackId(index, title) : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
    title,
    category,
    year: toCinemaText(item.year),
    duration: normalizeDurationByCategory(toCinemaText(item.duration), category),
    genre: toCinemaText(item.genre),
    imdbRating: toCinemaText(item.imdbRating),
    coverUrl: normalizeUrl(rawCover) || (rawCover && rawCover !== 'N/A' ? rawCover : undefined),
    status,
    personalRating,
    isFavorite: Boolean(item.isFavorite),
    wouldRevisit: Boolean(item.wouldRevisit),
    note: toCinemaText(item.note),
    createdAt: toCinemaTimestamp(item.createdAt) ?? Date.now(),
    startedAt,
    finishedAt,
    tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : undefined,
    tmdbType: item.tmdbType === 'movie' || item.tmdbType === 'tv' ? item.tmdbType : undefined,
    imdbId: toCinemaText(item.imdbId),
  };
};

/**
 * Explicit status change by the user. "İzleyeceğim" clears both dates, "İzliyorum" clears the
 * finish date (and starts today when no start date exists), "İzledim" finishes today when no
 * finish date exists. Rating, note and every other field are kept. Callers offer undo when
 * dates were cleared (see cinemaDatesDropped).
 */
export const applyCinemaStatusChange = (item: CinemaItem, status: CinemaItem['status'], now = Date.now()): CinemaItem => {
  if (status === item.status) return item;
  if (status === 'İzleyeceğim') return { ...item, status, startedAt: undefined, finishedAt: undefined };
  if (status === 'İzliyorum') return { ...item, status, startedAt: item.startedAt ?? now, finishedAt: undefined };
  return { ...item, status, finishedAt: item.finishedAt ?? now };
};

export const cinemaDatesDropped = (previous: CinemaItem, next: CinemaItem) =>
  Boolean((previous.startedAt && !next.startedAt) || (previous.finishedAt && !next.finishedAt));

export const nextCinemaStatus = (status: CinemaItem['status']): CinemaItem['status'] => {
  if (status === 'İzleyeceğim') return 'İzliyorum';
  if (status === 'İzliyorum') return 'İzledim';
  return 'İzleyeceğim';
};

/*
 * Kitaplık data rules — keep IDENTICAL to the mobile app (recto: components/screens/kitaplik/KitaplikScreenModel.ts).
 * - The normalizer never deletes user data: unknown fields are kept, dates are kept for every status.
 * - Only an explicit status change (inferDatesByBookStatus) clears dates; the UI offers "Geri al".
 * - The single legacy inference both apps share: an "Okuyorum" book without a start date gets "now".
 *   "Okudum" books never get invented dates (imports keep whatever dates they had).
 */

/** Fixes text that was stored with a broken UTF-8 → Latin-1 round trip by an old build. */
export const repairBookMojibake = (value: string) =>
  value
    .replace(/ÄŸ/g, 'ğ')
    .replace(/Ä±/g, 'ı')
    .replace(/Ä°/g, 'İ')
    .replace(/ÅŸ/g, 'ş')
    .replace(/ÅŽ/g, 'Ş')
    .replace(/Ã¼/g, 'ü')
    .replace(/Ãœ/g, 'Ü')
    .replace(/Ã¶/g, 'ö')
    .replace(/Ã–/g, 'Ö')
    .replace(/Ã§/g, 'ç')
    .replace(/Ã‡/g, 'Ç');

/** Recognizes a status word (TR/EN, with or without Turkish characters); null when it is not one. */
export const parseKnownBookStatus = (value?: unknown): BookItem['status'] | null => {
  if (typeof value !== 'string') return null;
  const normalized = repairBookMojibake(value).trim().toLocaleLowerCase('tr-TR');
  if (!normalized) return null;
  if (['okuyacağım', 'okuyacagim', 'okunacak', 'to read', 'to-read', 'want to read'].includes(normalized)) return 'Okuyacağım';
  if (['okuyorum', 'okunuyor', 'reading', 'currently reading'].includes(normalized)) return 'Okuyorum';
  if (['okudum', 'okundu', 'read', 'finished'].includes(normalized)) return 'Okudum';
  return null;
};

export const normalizeBookStatus = (status?: string): BookItem['status'] => parseKnownBookStatus(status) || 'Okuyacağım';

/**
 * Dates after an EXPLICIT status change (status chip, form, Anasayfa "Okumaya başla").
 * Never called while loading data. To-read clears both dates, reading keeps/sets the start and
 * clears the finish, read keeps the start and keeps/sets the finish.
 */
export const inferDatesByBookStatus = (status: BookItem['status'], startedAt?: number, finishedAt?: number, now = Date.now()) => {
  if (status === 'Okudum') return { startedAt, finishedAt: finishedAt || now };
  if (status === 'Okuyorum') return { startedAt: startedAt || now, finishedAt: undefined };
  return { startedAt: undefined, finishedAt: undefined };
};

const normalizeBookTimestamp = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

const normalizeBookCoverUrl = (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/^[`"']+|[`"']+$/g, '').trim();
  if (!trimmed || trimmed === 'N/A' || !/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.replace(/^http:\/\//i, 'https://');
};

export const normalizeBookPageCount = (value: unknown) => {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.trim()) : NaN;
  if (!Number.isFinite(numeric)) return undefined;
  const rounded = Math.round(numeric);
  return rounded > 0 && rounded <= 100000 ? rounded : undefined;
};

/** `index`: position in the stored list (see legacyFallbackId); without it a missing id stays random. */
export const normalizeBook = (book: Partial<BookItem>, index?: number): BookItem | null => {
  if (!book || typeof book !== 'object') return null;
  const title = typeof book.title === 'string' ? book.title.trim() : '';
  if (!title) return null;
  const status = normalizeBookStatus(book.status);
  const startedAt = normalizeBookTimestamp(book.startedAt);
  const finishedAt = normalizeBookTimestamp(book.finishedAt);
  const rawId = readStoredRecordId((book as { id?: unknown }).id);
  return {
    // Unknown / newer fields (from the mobile app or a later version) are always kept.
    ...book,
    id: rawId || (typeof index === 'number' ? legacyFallbackId(index, title) : `${Date.now()}-${Math.random()}`),
    title,
    author: typeof book.author === 'string' ? book.author.trim() || undefined : undefined,
    category: typeof book.category === 'string' && book.category.trim() ? repairBookMojibake(book.category.trim()) : 'Genel',
    publisher: typeof book.publisher === 'string' ? book.publisher.trim() || undefined : undefined,
    status,
    coverUrl: normalizeBookCoverUrl(book.coverUrl),
    // Kept regardless of status so a status change never destroys the user's rating (one decimal).
    personalRating: normalizePersonalRating(book.personalRating),
    isFavorite: Boolean(book.isFavorite),
    wouldRevisit: Boolean(book.wouldRevisit),
    note: typeof book.note === 'string' ? book.note.trim() || undefined : undefined,
    pageCount: normalizeBookPageCount(book.pageCount),
    createdAt: normalizeBookTimestamp(book.createdAt) || Date.now(),
    startedAt: status === 'Okuyorum' && !startedAt ? Date.now() : startedAt,
    finishedAt,
  };
};

export const getNextBookStatus = (status: BookItem['status']): BookItem['status'] => {
  if (status === 'Okuyacağım') return 'Okuyorum';
  if (status === 'Okuyorum') return 'Okudum';
  return 'Okuyacağım';
};

export const parseDurationToMinutes = (duration?: string) => {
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

export const getGreetingByHour = (userName: string) => {
  const normalizedName = userName.trim() || 'Ahmet';
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 10) return `Günaydın ${normalizedName}!\nUmarım günün harika geçer.`;
  if (hour >= 10 && hour < 14) return `Tünaydın ${normalizedName}!\nEnerjini yüksek tut, harika bir gün seni bekliyor.`;
  if (hour >= 14 && hour < 18) return `İyi günler ${normalizedName}!\nUmarım günün şu ana kadar keyifli geçmiştir.`;
  if (hour >= 18 && hour < 24) return `İyi akşamlar ${normalizedName}!\nGünün yorgunluğunu atma zamanı.`;
  return `İyi geceler ${normalizedName}!\nTatlı rüyalar, yarın yeni bir gün.`;
};

export const getSeasonInfo = (date = new Date()) => {
  const month = date.getMonth() + 1;
  if (month === 12 || month <= 2) return 'Kış';
  if (month >= 3 && month <= 5) return 'İlkbahar';
  if (month >= 6 && month <= 8) return 'Yaz';
  return 'Sonbahar';
};

export const getOutfitSuggestion = (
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

export const formatHourMinuteInput = (value: string) => {
  const digits = value.replace(/[^\d]/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
};

export const isValidHourMinute = (value: string) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);

export const toMinuteValue = (value: string) => {
  if (!isValidHourMinute(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};

export const formatDateTurkish = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
  });

export const formatDateRangeTurkish = (startDate: string, endDate?: string) => {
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

export const formatDateTimeTurkish = (date: string, time?: string) => {
  const normalizedDate = new Date(`${date}T00:00:00`);
  const dayMonth = normalizedDate.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long' }).toLocaleLowerCase('tr-TR');
  const normalizedTime = time && /^([01]\d|2[0-3]):([0-5]\d)(-([01]\d|2[0-3]):([0-5]\d))?$/.test(time) ? time : '';
  return normalizedTime ? `${dayMonth} ${normalizedTime}` : dayMonth;
};

export const getDailyStableIndex = (length: number, seed: string) => {
  if (length <= 0) return -1;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = ((hash * 31) + seed.charCodeAt(index)) >>> 0;
  }
  return hash % length;
};

export const pickDailyStableItem = <T,>(items: T[], seed: string) => {
  const index = getDailyStableIndex(items.length, seed);
  return index >= 0 ? items[index] : null;
};

export const normalizeLocationText = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^./, (char) => char.toLocaleUpperCase('tr-TR'));

export const buildLocationLabel = (city: string, district: string, neighborhood: string) => {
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

export const mapFirebaseAuthError = (error: unknown) => {
  const code = (error as { code?: string })?.code || '';
  if (code.includes('auth/invalid-email')) return 'E-posta adresi geçersiz görünüyor.';
  if (code.includes('auth/weak-password')) return 'Şifre en az 6 karakter olmalı.';
  if (code.includes('auth/email-already-in-use')) return 'Bu e-postayla zaten bir hesap var. Giriş yapmayı ya da “Şifremi Unuttum”u dene.';
  if (code.includes('auth/invalid-credential')) return 'E-posta veya şifre hatalı.';
  if (code.includes('auth/too-many-requests')) return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.';
  if (code.includes('auth/network-request-failed')) return 'Ağ bağlantısı başarısız. İnternetinizi kontrol edin.';
  return 'İşlem sırasında bir hata oluştu.';
};

export type CreditCardRatesSource = 'online' | 'default';

export interface CreditCardRatesResult {
  rates: CreditCardRates;
  /** 'online' when rates came from the worker or TCMB; 'default' when every source failed. */
  source: CreditCardRatesSource;
}

const toPositiveRate = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/** Like fetchCreditCardRates but also reports whether the rates are online or the built-in defaults. */
export const fetchCreditCardRatesWithSource = async (): Promise<CreditCardRatesResult> => {
  const fallback: CreditCardRatesResult = { rates: { ...DEFAULT_CREDIT_CARD_RATES }, source: 'default' };
  if (CARD_RATES_API_URL) {
    try {
      const response = await fetchWithWorkerAuth(CARD_RATES_API_URL);
      if (response.ok) {
        const data = await response.json();
        const hasAnyRate = ['monthlyContractRate', 'monthlyDelayRate', 'monthlyCashAdvanceRate'].some((field) => {
          const parsed = Number(data?.[field]);
          return Number.isFinite(parsed) && parsed > 0;
        });
        if (hasAnyRate) {
          const rates = {
            monthlyContractRate: toPositiveRate(data?.monthlyContractRate, DEFAULT_CREDIT_CARD_RATES.monthlyContractRate),
            monthlyDelayRate: toPositiveRate(data?.monthlyDelayRate, DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate),
            monthlyCashAdvanceRate: toPositiveRate(data?.monthlyCashAdvanceRate, DEFAULT_CREDIT_CARD_RATES.monthlyCashAdvanceRate),
          };
          // New workers say where the numbers came from; older ones return the defaults with 200,
          // so identical-to-default values must not be reported as "online".
          const isDefaultSet = data?.source === 'default' || (data?.source !== 'tcmb'
            && rates.monthlyContractRate === DEFAULT_CREDIT_CARD_RATES.monthlyContractRate
            && rates.monthlyDelayRate === DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate
            && rates.monthlyCashAdvanceRate === DEFAULT_CREDIT_CARD_RATES.monthlyCashAdvanceRate);
          return { rates, source: isDefaultSet ? 'default' : 'online' };
        }
      }
    } catch {
      // Worker geçici olarak ulaşılamazsa TCMB ve ardından varsayılan oranlara düş.
    }
  }
  try {
    const tcmbResponse = await fetch('https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Bankacilik+Verileri/Kredi_Karti_Islemlerinde_Uygulanacak_Azami_Faiz_Oranlari');
    if (!tcmbResponse.ok) return fallback;
    const html = await tcmbResponse.text();
    const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (const row of rows) {
      if (!/\d{1,2}[./]\d{1,2}[./]\d{4}/.test(row)) continue;
      const cleaned = row.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      const values = cleaned.match(/\d+,\d+/g) || [];
      if (values.length < 8) continue;
      const parsed = values.map((item) => Number(item.replace(',', '.')));
      if (parsed.some((item) => !Number.isFinite(item))) continue;
      if ([parsed[1], parsed[2], parsed[7]].some((item) => !(item > 0 && item <= 20))) continue;
      return {
        rates: {
          monthlyContractRate: parsed[1],
          monthlyDelayRate: parsed[2],
          monthlyCashAdvanceRate: parsed[7],
        },
        source: 'online',
      };
    }
  } catch {
    return fallback;
  }
  return fallback;
};

/** Backward-compatible wrapper: returns only the rates (defaults when offline). */
export const fetchCreditCardRates = async (): Promise<CreditCardRates> => (await fetchCreditCardRatesWithSource()).rates;
