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

export function KrediKartiAsgariPage() {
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

export function KrediKartiGecikmePage() {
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

export function TaksitliNakitAvansPage() {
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
