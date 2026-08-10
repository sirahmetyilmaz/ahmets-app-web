import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../authContext';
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

import { ToolPage } from './Tooling';
import { AhmetGptPage } from '../pages/AhmetGptPage';
import { ArsivPage } from '../pages/ArsivPage';
import { BackupsPage } from '../pages/BackupsPage';
import { CeviriPage } from '../pages/CeviriPage';
import { CekilisPage } from '../pages/CekilisPage';
import { HomePage } from '../pages/HomePage';
import { KitaplikPage } from '../pages/KitaplikPage';
import { KrediKartiAsgariPage, KrediKartiGecikmePage, TaksitliNakitAvansPage } from '../pages/FinancePages';
import { MetinAnalizPage } from '../pages/MetinAnalizPage';
import { NotDefteriPage } from '../pages/NotDefteriPage';
import { OrtalamaPage } from '../pages/OrtalamaPage';
import { SinemaPage } from '../pages/SinemaPage';
import { TakvimPage } from '../pages/TakvimPage';
import { TtsPage } from '../pages/TtsPage';

export function ProtectedLayout() {
  const { user, loading, logout, resetPassword, syncNow, syncing, updateProfileName, lastSyncAt, pendingSyncCount, syncError, isOnline } = useAuth();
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
    try {
      await logout();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Çıkış yapılamadı.');
    }
  };

  const handleProfileNameChange = async () => {
    const currentName = localStorage.getItem(HOME_USER_NAME_KEY) || user?.displayName || '';
    const nextName = window.prompt('Ana sayfada görünecek adınız', currentName);
    if (nextName === null) return;
    const normalizedName = nextName.trim().replace(/\s+/g, ' ');
    if (!normalizedName) {
      window.alert('Ad alanı boş olamaz.');
      return;
    }

    try {
      await updateProfileName(normalizedName);
      setAccountMenuOpen(false);
      window.alert('Adınız güncellendi.');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Adınız güncellenemedi.';
      window.alert(message);
    }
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
            <Link
              to="/yedekler"
              className={`sync-status-box ${syncError || !isOnline ? 'warning' : ''}`}
              title="Senkron merkezini aç"
            >
              <span className="sync-status-line">
                <span className="sync-status-dot" />
                {isOnline ? (pendingSyncCount > 0 ? `${pendingSyncCount} değişiklik bekliyor` : 'Bulutla güncel') : 'Çevrimdışı'}
              </span>
              <span>{syncError || (lastSyncAt ? `Son senkron: ${new Date(lastSyncAt).toLocaleString('tr-TR')}` : 'Henüz senkron bilgisi yok')}</span>
            </Link>
            <div className="account-menu-wrap" ref={accountMenuRef}>
              <button onClick={() => setAccountMenuOpen((prev) => !prev)} className={accountMenuOpen ? 'secondary-btn account-menu-trigger open' : 'secondary-btn account-menu-trigger'}>
                <span>Hesap</span>
                <span className="account-menu-chevron">▾</span>
              </button>
              {accountMenuOpen ? (
                <div className="account-menu-panel">
                  <div className="account-menu-name">{localStorage.getItem(HOME_USER_NAME_KEY) || user?.displayName || 'Ad belirlenmedi'}</div>
                  <div className="account-menu-email">{user?.email || 'Oturum açık'}</div>
                  <button onClick={() => void handleProfileNameChange()} className="account-menu-item">Adı Düzenle</button>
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
            <Route path="/yedekler" element={<BackupsPage />} />
            <Route path="/takvim" element={<TakvimPage />} />
            <Route path="/arsiv" element={<ArsivPage />} />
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
              .filter((tool) => !['/home', '/yedekler', '/takvim', '/arsiv', '/ortalama', '/tts', '/cekilis', '/sinema', '/kitaplik', '/metinanaliz', '/kredi-karti-asgari', '/kredi-karti-gecikme', '/taksitli-nakit-avans', '/ceviri', '/ahmetgpt', '/notdefteri'].includes(tool.path))
              .map((tool) => (
                <Route key={tool.path} path={tool.path} element={<ToolPage tool={tool} />} />
              ))}
          </Routes>
        </div>
      </main>
    </div>
  );
}
