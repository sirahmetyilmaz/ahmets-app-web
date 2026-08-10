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

export function CeviriPage() {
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
