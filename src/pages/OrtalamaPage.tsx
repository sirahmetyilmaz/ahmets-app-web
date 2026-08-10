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

export function OrtalamaPage() {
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
