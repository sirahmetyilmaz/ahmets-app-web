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

export function LoginPage() {
  const { login, register, resetPassword, user } = useAuth();
  const navigate = useNavigate();
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userName, setUserName] = useState('');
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
      if (mode === 'register' && !userName.trim()) {
        const message = 'Ana sayfada görünecek adınızı yazın.';
        setError(message);
        window.alert(message);
        return;
      }
      if (mode === 'login') await login(email, password);
      else await register(email, password, userName);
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
          <div className="auth-mode-tabs" role="tablist" aria-label="Oturum modu">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              className={authMode === 'login' ? 'auth-mode-tab active' : 'auth-mode-tab'}
              onClick={() => {
                setAuthMode('login');
                setError('');
              }}
            >
              Giriş Yap
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'register'}
              className={authMode === 'register' ? 'auth-mode-tab active' : 'auth-mode-tab'}
              onClick={() => {
                setAuthMode('register');
                setError('');
              }}
            >
              Kayıt Ol
            </button>
          </div>
          <h2 className="auth-title">{authMode === 'login' ? 'Giriş Yap' : 'Kayıt Ol'}</h2>
          <p className="auth-subtitle">
            {authMode === 'login'
              ? 'Verilerini buluta kaydetmek için hesabınla devam et.'
              : 'Yeni hesabını oluştur, verilerin cihazlar arasında senkron kalsın.'}
          </p>
          {!firebaseEnabled ? <div className="warning">Firebase yapılandırması eksik. .env dosyasına VITE_FIREBASE alanlarını ekleyin.</div> : null}
          <input
            className="text-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta"
          />
          {authMode === 'register' ? (
            <input
              className="text-input"
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder="Adınız"
              maxLength={40}
            />
          ) : null}
          <div className="password-field">
            <input
              className="text-input password-input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Şifre"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  submit(authMode);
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
          {authMode === 'login' ? (
            <div className="row wrap auth-forgot-row">
              <button className="link-btn" onClick={() => void handleForgotPassword()}>Şifremi Unuttum</button>
            </div>
          ) : null}
          {error ? <div className="error">{error}</div> : null}
          <button className="primary-btn full" onClick={() => submit(authMode)}>
            {authMode === 'login' ? 'Giriş Yap' : 'Kayıt Ol'}
          </button>
          <button
            className="secondary-btn full auth-register-btn"
            onClick={() => {
              setAuthMode((prev) => (prev === 'login' ? 'register' : 'login'));
              setError('');
            }}
          >
            {authMode === 'login' ? 'Yeni hesap oluştur' : 'Zaten hesabım var'}
          </button>
        </div>
      </div>
    </div>
  );
}
