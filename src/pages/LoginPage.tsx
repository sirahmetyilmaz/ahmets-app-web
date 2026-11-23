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
  const [info, setInfo] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const location = useLocation();
  const returnTo = (location.state as { from?: string } | undefined)?.from || '/home';

  if (user) {
    return <Navigate to={returnTo} replace />;
  }

  const submit = async (mode: 'login' | 'register') => {
    // Prevent double requests (double click / repeated Enter) while one is in flight.
    if (submittingRef.current) return;
    setError('');
    setInfo('');
    if (mode === 'register' && !userName.trim()) {
      setError('Ana sayfada görünecek adınızı yazın.');
      return;
    }
    if (mode === 'register' && !acceptedLegal) {
      setError('Kayıt için Aydınlatma Metni ve Kullanım Koşulları onayını işaretleyin.');
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(email, password, userName);
      navigate(returnTo, { replace: true });
    } catch (e: unknown) {
      setError(mapFirebaseAuthError(e));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (submittingRef.current) return;
    const normalizedEmail = email.trim();
    setInfo('');
    if (!normalizedEmail) {
      setError('Şifre sıfırlama için önce e-posta girin.');
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await resetPassword(normalizedEmail);
      setError('');
      setInfo('Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.');
    } catch (e: unknown) {
      setError(mapFirebaseAuthError(e));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const switchMode = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setError('');
    setInfo('');
  };

  const isLogin = authMode === 'login';
  const eyeIcon = showPassword ? (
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
  );

  return (
    <div className="auth-wrap">
      <div className="auth-layout">
        <div className="auth-card">
          <div className="auth-brand">
            <img className="auth-brand-icon" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={48} height={48} />
            <div className="auth-brand-text">
              <strong>Ahmet&apos;s Web</strong>
              <span>{isLogin ? 'Tekrar hoş geldin 👋' : 'Hesabını birkaç saniyede oluştur'}</span>
            </div>
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="Oturum modu">
            <button type="button" role="tab" aria-selected={isLogin} className={isLogin ? 'auth-mode-tab active' : 'auth-mode-tab'} onClick={() => switchMode('login')}>Giriş Yap</button>
            <button type="button" role="tab" aria-selected={!isLogin} className={!isLogin ? 'auth-mode-tab active' : 'auth-mode-tab'} onClick={() => switchMode('register')}>Kayıt Ol</button>
          </div>

          {!firebaseEnabled ? <div className="warning">Firebase yapılandırması eksik. .env dosyasına VITE_FIREBASE alanlarını ekleyin.</div> : null}

          <form
            className="auth-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit(authMode);
            }}
          >
            {!isLogin ? (
              <label className="auth-field">
                <span className="auth-field-label">Adın</span>
                <input className="text-input" type="text" name="name" autoComplete="name" value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="Ana sayfada böyle görünecek" maxLength={40} />
              </label>
            ) : null}
            <label className="auth-field">
              <span className="auth-field-label">E-posta</span>
              <input className="text-input" type="email" name="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@mail.com" />
            </label>
            <div className="auth-field">
              <span className="auth-field-head">
                <label className="auth-field-label" htmlFor="auth-password">Şifre</label>
                {isLogin ? <button type="button" className="link-btn" onClick={() => void handleForgotPassword()} disabled={isSubmitting}>Şifremi unuttum</button> : null}
              </span>
              <div className="password-field">
                <input
                  id="auth-password"
                  className="text-input password-input"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isLogin ? 'Şifren' : 'En az 6 karakter'}
                />
                <button type="button" className="eye-btn" onClick={() => setShowPassword((prev) => !prev)} aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}>{eyeIcon}</button>
              </div>
            </div>
            {!isLogin ? (
              <label className="auth-consent">
                <input type="checkbox" checked={acceptedLegal} onChange={(e) => setAcceptedLegal(e.target.checked)} />
                <span>
                  <a href={`${import.meta.env.BASE_URL}gizlilik`} target="_blank" rel="noopener noreferrer">Aydınlatma Metni</a>’ni okudum ve{' '}
                  <a href={`${import.meta.env.BASE_URL}kosullar`} target="_blank" rel="noopener noreferrer">Kullanım Koşulları</a>’nı kabul ediyorum.
                  Girdiğim verilerin (ilaç gibi sağlıkla ilgili bilgiler dahil) hizmet için yurt dışındaki sunucularda işlenmesine açık rıza veriyorum.
                </span>
              </label>
            ) : null}
            {error ? <div className="error auth-message" role="alert">{error}</div> : null}
            {info ? <div className="ok" role="status">{info}</div> : null}
            <button type="submit" className="primary-btn full auth-submit" disabled={isSubmitting} aria-busy={isSubmitting}>
              {isSubmitting ? (isLogin ? 'Giriş yapılıyor...' : 'Hesap oluşturuluyor...') : (isLogin ? 'Giriş Yap' : 'Hesabımı oluştur')}
            </button>
            {!isLogin ? <p className="auth-hint">Kayıttan sonra e-postana bir doğrulama bağlantısı gelecek.</p> : null}
          </form>
          <p className="auth-legal-links">
            <Link to="/gizlilik">Gizlilik</Link> · <Link to="/kosullar">Kullanım Koşulları</Link>
          </p>
        </div>

        <div className="auth-showcase">
          <h1 className="auth-showcase-title">Günlük işlerin tek yerde.</h1>
          <p className="auth-showcase-copy">Takvim, notlar, sinema ve kitap listen, çeviri, hesaplayıcılar ve daha fazlası. Telefonda ve bilgisayarda aynı veriler.</p>
          <ul className="auth-features">
            <li><ToolIcon name="panel" className="tool-icon" /><span><strong>{tools.length} araç</strong> tek ekranda</span></li>
            <li><ToolIcon name="cloud" className="tool-icon" /><span><strong>Bulut senkronu</strong> web ve mobil arasında</span></li>
            <li><ToolIcon name="archive" className="tool-icon" /><span><strong>Otomatik yedek</strong> ile geri dönüş</span></li>
          </ul>
        </div>
      </div>
    </div>
  );
}