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

export function MetinAnalizPage() {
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
