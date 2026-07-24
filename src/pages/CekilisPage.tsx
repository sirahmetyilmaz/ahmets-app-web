import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  getDailyStableIndex, pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates
} from '../app/shared';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';

type CekilisHistoryItem = NonNullable<CekilisPersistedState['history']>[number];
const MAX_UNSAVED_DRAW_HISTORY = 10;

const normalizeDrawCountInput = (value: string, min: number, max: number) => {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number)) return String(min);
  return String(Math.min(max, Math.max(min, number)));
};

const getWheelPoint = (center: number, radius: number, angle: number) => {
  const radian = ((angle - 90) * Math.PI) / 180;
  return {
    x: center + (radius * Math.cos(radian)),
    y: center + (radius * Math.sin(radian)),
  };
};

const getWheelSlicePath = (startAngle: number, endAngle: number) => {
  const center = 500;
  const outerRadius = 492;
  const innerRadius = 132;
  const outerStart = getWheelPoint(center, outerRadius, startAngle);
  const outerEnd = getWheelPoint(center, outerRadius, endAngle);
  const innerEnd = getWheelPoint(center, innerRadius, endAngle);
  const innerStart = getWheelPoint(center, innerRadius, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${innerStart.x} ${innerStart.y}`,
    `L ${outerStart.x} ${outerStart.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    'Z',
  ].join(' ');
};

export function CekilisPage() {
  const [state, setState] = useState<CekilisPersistedState>(() =>
    ({
      drawMode: 'normal',
      entries: '',
      winnerCount: '1',
      backupCount: '0',
      winners: [],
      backups: [],
      wheelResult: null,
      duplicateMode: 'weighted',
      history: [],
      ...loadJson<Partial<CekilisPersistedState>>(CEKILIS_STATE_KEY, {}),
    })
  );

  useEffect(() => {
    saveJson(CEKILIS_STATE_KEY, state);
  }, [state]);

  const parsedEntries = state.entries.split('\n').map((item) => item.trim()).filter(Boolean);
  const duplicateMode = state.duplicateMode || 'weighted';
  const drawEntries = duplicateMode === 'unique' ? Array.from(new Set(parsedEntries)) : parsedEntries;
  const uniqueEntryCount = new Set(parsedEntries).size;
  const duplicateEntryCount = Math.max(0, parsedEntries.length - uniqueEntryCount);
  const drawHistory = state.history || [];
  const savedHistory = drawHistory.filter((item) => item.saved);
  const unsavedHistory = drawHistory.filter((item) => !item.saved);
  const hasCurrentResult = state.winners.length > 0 || state.backups.length > 0;
  const [cinemaTypeFilter, setCinemaTypeFilter] = useState<CinemaDrawType>('Film');
  const [cinemaGenreFilter, setCinemaGenreFilter] = useState('Tümü');
  const [filmLengthFilter, setFilmLengthFilter] = useState<FilmLengthFilter>('Tümü');
  const [showCinemaImportPanel, setShowCinemaImportPanel] = useState(false);
  const [confirmClearMode, setConfirmClearMode] = useState<'results' | 'all' | null>(null);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);
  const [wheelWinnerModal, setWheelWinnerModal] = useState<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const wheelTickTimerRef = useRef<number | null>(null);

  const wheelColors = ['#2d8cff', '#1eb45c', '#ffd247', '#ef4444'];

  const playWheelTone = (frequency: number, duration: number, volume: number, type: OscillatorType = 'square') => {
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) return;
      const context = audioContextRef.current || new AudioContextConstructor();
      audioContextRef.current = context;
      if (context.state === 'suspended') void context.resume();

      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, context.currentTime);
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(volume, context.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + duration + 0.02);
    } catch {
      // Audio is best-effort; browsers may block or pause it.
    }
  };

  const startWheelTickSound = (durationMs = 5200) => {
    if (wheelTickTimerRef.current !== null) window.clearTimeout(wheelTickTimerRef.current);
    let tick = 0;
    const startedAt = performance.now();

    const scheduleTick = () => {
      const elapsed = performance.now() - startedAt;
      const progress = Math.min(1, elapsed / durationMs);
      const delay = 42 + (progress ** 2.15 * 285);
      tick += 1;
      const frequency = 780 - (progress * 260) + (tick % 2 === 0 ? 24 : -24);
      const volume = Math.max(0.018, 0.045 - (progress * 0.022));
      playWheelTone(frequency, 0.026, volume, 'square');

      if (progress < 0.985) {
        wheelTickTimerRef.current = window.setTimeout(scheduleTick, delay);
      }
    };

    scheduleTick();
  };

  const stopWheelTickSound = () => {
    if (wheelTickTimerRef.current !== null) {
      window.clearTimeout(wheelTickTimerRef.current);
      wheelTickTimerRef.current = null;
    }
  };

  const playWheelWinSound = () => {
    playWheelTone(740, 0.08, 0.06, 'triangle');
    window.setTimeout(() => playWheelTone(930, 0.1, 0.055, 'triangle'), 90);
    window.setTimeout(() => playWheelTone(1180, 0.16, 0.05, 'triangle'), 190);
  };

  useEffect(() => {
    return () => {
      stopWheelTickSound();
    };
  }, []);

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

  const createHistoryItem = (mode: 'normal' | 'wheel', winners: string[], backups: string[], entryCount: number): CekilisHistoryItem => ({
    id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode,
    createdAt: Date.now(),
    winners,
    backups,
    entryCount,
    duplicateMode,
    entriesSnapshot: state.entries,
    saved: false,
  });

  const appendHistoryItem = (history: CekilisHistoryItem[] | undefined, item: CekilisHistoryItem) => {
    const nextHistory = [item, ...(history || [])];
    const unsavedItems = nextHistory.filter((entry) => !entry.saved).slice(0, MAX_UNSAVED_DRAW_HISTORY);
    const savedItems = nextHistory.filter((entry) => entry.saved);
    return [...unsavedItems, ...savedItems].sort((left, right) => right.createdAt - left.createdAt);
  };

  const draw = () => {
    const winnerCount = Math.max(1, Number(state.winnerCount) || 1);
    const backupCount = Math.max(0, Number(state.backupCount) || 0);
    const total = winnerCount + backupCount;
    if (drawEntries.length < total) {
      setState((prev) => ({ ...prev, wheelResult: `Toplam ${total} kişi seçmek için en az ${total} giriş olmalı.` }));
      return;
    }
    const pool = [...drawEntries];
    const chosen: string[] = [];
    while (chosen.length < total) {
      const index = Math.floor(Math.random() * pool.length);
      chosen.push(pool[index]);
      pool.splice(index, 1);
    }
    const winners = chosen.slice(0, winnerCount);
    const backups = chosen.slice(winnerCount);
    const winner = winners.length > 0 ? winners[0] : null;
    const historyItem = createHistoryItem('normal', winners, backups, drawEntries.length);
    setState((prev) => ({
      ...prev,
      winners,
      backups,
      wheelResult: winner ? `Kazanan: ${winner}` : null,
      history: appendHistoryItem(prev.history, historyItem),
    }));
  };

  const drawWheel = () => {
    if (wheelSpinning) return;
    const entries = drawEntries;
    if (entries.length < 2) {
      setState((prev) => ({ ...prev, wheelResult: 'Çark için en az 2 giriş olmalı.' }));
      return;
    }
    const anglePerSector = 360 / entries.length;
    const winnerIndex = Math.floor(Math.random() * entries.length);
    const targetSectorMidAngle = (winnerIndex * anglePerSector) + (anglePerSector / 2);
    const finalRotationOffset = (360 - targetSectorMidAngle) % 360;
    const currentRotationOffset = ((wheelRotation % 360) + 360) % 360;
    const correctionRotation = (finalRotationOffset - currentRotationOffset + 360) % 360;
    const totalRotation = wheelRotation + (360 * (5 + Math.floor(Math.random() * 4))) + correctionRotation;
    const spinDurationMs = 5200;
    setWheelSpinning(true);
    setWheelWinnerModal(null);
    startWheelTickSound(spinDurationMs);
    setState((prev) => ({ ...prev, drawMode: 'wheel', winners: [], backups: [], wheelResult: 'Çark dönüyor...' }));
    setWheelRotation(totalRotation);
    window.setTimeout(() => {
      const winner = entries[winnerIndex];
      const historyItem = createHistoryItem('wheel', [winner], [], entries.length);
      setWheelSpinning(false);
      stopWheelTickSound();
      playWheelWinSound();
      setWheelWinnerModal(winner);
      setState((prev) => ({
        ...prev,
        drawMode: 'wheel',
        winners: [winner],
        backups: [],
        wheelResult: `🎡 Çark sonucu: ${winner}`,
        history: appendHistoryItem(prev.history, historyItem),
      }));
    }, spinDurationMs);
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

  const toggleHistorySaved = (id: string) => {
    setState((prev) => ({
      ...prev,
      history: (prev.history || []).map((item) => item.id === id ? { ...item, saved: !item.saved } : item),
    }));
  };

  const deleteHistoryItem = (id: string) => {
    setState((prev) => ({
      ...prev,
      history: (prev.history || []).filter((item) => item.id !== id),
    }));
  };

  const clearUnsavedHistory = () => {
    setState((prev) => ({
      ...prev,
      history: (prev.history || []).filter((item) => item.saved),
    }));
  };

  const removeWheelWinnerFromEntries = () => {
    if (!wheelWinnerModal) return;
    let removed = false;
    const nextEntries = state.entries
      .split('\n')
      .filter((item) => {
        if (!removed && item.trim() === wheelWinnerModal) {
          removed = true;
          return false;
        }
        return true;
      })
      .join('\n');

    setState((prev) => ({
      ...prev,
      entries: nextEntries,
      winners: [],
      backups: [],
      wheelResult: removed ? 'Kazanan listeden silindi.' : prev.wheelResult,
    }));
    setWheelWinnerModal(null);
  };

  const restoreHistoryEntries = (item: CekilisHistoryItem) => {
    const fallbackEntries = [...item.winners, ...item.backups].filter(Boolean).join('\n');
    const entries = item.entriesSnapshot?.trim() ? item.entriesSnapshot : fallbackEntries;
    if (!entries) return;
    setState((prev) => ({
      ...prev,
      drawMode: item.mode,
      entries,
      winners: [],
      backups: [],
      wheelResult: 'Kayitli cekilis listeye geri alindi.',
    }));
  };

  const clearResults = () => {
    setState((prev) => ({ ...prev, winners: [], backups: [], wheelResult: null }));
    setConfirmClearMode(null);
  };

  const clearEverything = () => {
    setState({
      drawMode: 'normal',
      entries: '',
      winnerCount: '1',
      backupCount: '0',
      winners: [],
      backups: [],
      wheelResult: null,
      duplicateMode,
      history: state.history || [],
    });
    setConfirmClearMode(null);
  };

  const wheelGradient = useMemo(() => {
    if (drawEntries.length === 0) return '';
    const anglePerSector = 360 / drawEntries.length;
    return `conic-gradient(${drawEntries.map((_, index) => `${wheelColors[index % wheelColors.length]} ${index * anglePerSector}deg ${(index + 1) * anglePerSector}deg`).join(', ')})`;
  }, [drawEntries]);

  const wheelMetrics = useMemo(() => {
    const entryCount = drawEntries.length;
    const wheelSize = Math.min(940, Math.max(360, 360 + Math.max(0, Math.min(entryCount, 120) - 12) * 5.4));
    const svgLabelX = entryCount > 90 ? 294 : entryCount > 64 ? 282 : entryCount > 40 ? 246 : entryCount > 24 ? 214 : 168;
    const svgFontSize = entryCount > 90 ? 11 : entryCount > 64 ? 11.8 : entryCount > 40 ? 13.6 : entryCount > 24 ? 16 : 22;
    const svgTextLength = entryCount > 90 ? 166 : entryCount > 64 ? 180 : entryCount > 40 ? 224 : entryCount > 24 ? 276 : 360;
    const maxLabelChars = entryCount > 90 ? 20 : entryCount > 64 ? 22 : entryCount > 40 ? 28 : entryCount > 24 ? 34 : 48;
    return { wheelSize, svgLabelX, svgFontSize, svgTextLength, maxLabelChars };
  }, [drawEntries.length]);

  return (
    <section className="draw-page">
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Katılımcı</span>
          <strong>{drawEntries.length}</strong>
          <small>{duplicateMode === 'unique' ? 'Tekrarlar tek kişi sayılıyor' : 'Tekrarlar ekstra hak sayılıyor'}</small>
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
      <div className="draw-workspace">
        <div className="card draw-list-card">
          <div className="home-section-head">
            <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="draw" className="tool-icon" /></span><span>Katılımcı Listesi</span></h3>
            <div className="row wrap">
              <button className="secondary-btn" onClick={() => { void exportEntries(); }} disabled={parsedEntries.length === 0}>Listeyi dışa aktar</button>
              <button className="secondary-btn" onClick={() => setShowCinemaImportPanel((prev) => !prev)}>{showCinemaImportPanel ? 'Aktarımı kapat' : 'Sinema listesinden aktar'}</button>
            </div>
          </div>
        {showCinemaImportPanel ? (
          <div className="draw-import-panel">
            <div className="panel-title">Sinema listesinden katılımcı aktar</div>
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
        <div className="draw-editor-shell">
          <textarea
            className="editor draw-entry-editor"
            value={state.entries}
            onChange={(event) => setState((prev) => ({ ...prev, entries: event.target.value }))}
            placeholder="Her satira bir isim"
          />
          {state.entries.trim() ? (
            <button className="draw-clear-editor-btn" type="button" onClick={() => setConfirmClearMode('all')} aria-label="Listeyi temizle" title="Listeyi temizle">x</button>
          ) : null}
        </div>
        </div>

        <div className="card draw-control-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="spark" className="tool-icon" /></span><span>Çekiliş Kontrolü</span></h3>
          <div className="draw-action-pair">
            <button className={state.drawMode === 'normal' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, drawMode: 'normal' }))}>Normal</button>
            <button className={state.drawMode === 'wheel' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, drawMode: 'wheel' }))}>Çark</button>
          </div>
          <div className="draw-settings-grid">
            <label className="draw-count-field">
              <span>Asil</span>
              <input className="text-input tiny" inputMode="numeric" value={state.winnerCount} onChange={(event) => setState((prev) => ({ ...prev, winnerCount: event.target.value.replace(/[^\d]/g, '') }))} onBlur={(event) => setState((prev) => ({ ...prev, winnerCount: normalizeDrawCountInput(event.target.value, 1, Math.max(1, drawEntries.length)) }))} placeholder="1" />
            </label>
            <label className="draw-count-field">
              <span>Yedek</span>
              <input className="text-input tiny" inputMode="numeric" value={state.backupCount} onChange={(event) => setState((prev) => ({ ...prev, backupCount: event.target.value.replace(/[^\d]/g, '') }))} onBlur={(event) => setState((prev) => ({ ...prev, backupCount: normalizeDrawCountInput(event.target.value, 0, Math.max(0, drawEntries.length - 1)) }))} placeholder="0" />
            </label>
          </div>
          <div className="draw-duplicate-toggle">
            <button className={duplicateMode === 'weighted' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, duplicateMode: 'weighted' }))}>Tekrarlar hak</button>
            <button className={duplicateMode === 'unique' ? 'primary-btn' : 'secondary-btn'} onClick={() => setState((prev) => ({ ...prev, duplicateMode: 'unique' }))}>Tek kişi say</button>
          </div>
          <div className="draw-run-row">
            {state.drawMode === 'normal' ? <button className="primary-btn" onClick={draw} disabled={drawEntries.length === 0}>Çekilişi Başlat</button> : null}
            {state.drawMode === 'wheel' ? <div className="draw-wheel-hint">Cark modu asagidaki sahneden yonetilir.</div> : null}
          </div>
          <div className="draw-secondary-actions">
            <button className="secondary-btn" onClick={() => setConfirmClearMode('results')}>Sonuclari temizle</button>
          </div>
          {state.drawMode === 'normal' && hasCurrentResult ? (
            <div className="draw-result-spotlight">
              <span>Sonuc</span>
              <strong>{state.winners.join(', ') || 'Kazanan yok'}</strong>
              {state.backups.length ? <small>Yedek: {state.backups.join(', ')}</small> : null}
            </div>
          ) : state.drawMode === 'normal' && state.wheelResult ? <div className="result-box">{state.wheelResult}</div> : null}
        </div>
      </div>

      {state.drawMode === 'wheel' && drawEntries.length > 0 ? (
        <div className="card draw-wheel-card">
          <div className="draw-wheel-head">
            <div>
              <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="draw" className="tool-icon" /></span><span>Cark Sahnesi</span></h3>
              <p className="muted">{drawEntries.length} katilimci carkta. Isimler numaraya donusmeden listelenir.</p>
            </div>
          </div>
          <div
            className="wheel-layout"
            style={{
              '--wheel-size': `${wheelMetrics.wheelSize}px`,
            } as React.CSSProperties}
          >
            <div className="wheel-stage">
              <div className="wheel-pointer" />
              <div className="wheel-shell">
                <div className="wheel-face" style={{ transform: `rotate(${wheelRotation}deg)` }}>
                  <svg className="wheel-svg" viewBox="0 0 1000 1000" aria-label="Cekilis carki">
                    {drawEntries.map((entry, index) => {
                      const anglePerSector = 360 / drawEntries.length;
                      const startAngle = index * anglePerSector;
                      const endAngle = (index + 1) * anglePerSector;
                      const centerAngle = startAngle + (anglePerSector / 2);
                      const label = entry.length > wheelMetrics.maxLabelChars ? `${entry.slice(0, Math.max(2, wheelMetrics.maxLabelChars - 1))}...` : entry;

                      return (
                        <g key={`slice-${entry}-${index}`}>
                          <path className="wheel-slice" d={getWheelSlicePath(startAngle, endAngle)} fill={wheelColors[index % wheelColors.length]} />
                          <text
                            className="wheel-slice-label"
                            x={wheelMetrics.svgLabelX}
                            y="6"
                            fontSize={wheelMetrics.svgFontSize}
                            textLength={wheelMetrics.svgTextLength}
                            lengthAdjust="spacingAndGlyphs"
                            transform={`translate(500 500) rotate(${centerAngle - 90})`}
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}
                    <circle className="wheel-center-shadow" cx="500" cy="500" r="144" />
                    <circle
                      className="wheel-center-cap"
                      cx="500"
                      cy="500"
                      r="124"
                      role="button"
                      tabIndex={0}
                      aria-label="Carki cevir"
                      onClick={drawWheel}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          drawWheel();
                        }
                      }}
                    />
                  </svg>
                  {drawEntries.map((entry, index) => {
                    const anglePerSector = 360 / drawEntries.length;
                    const centerAngle = (index * anglePerSector) + (anglePerSector / 2);
                    const label = entry;
                    return (
                      <span
                        key={`${entry}-${index}`}
                        className="wheel-segment-label"
                        style={{ '--wheel-label-rotation': `${centerAngle}deg` } as React.CSSProperties}
                        title={`${index + 1}. ${entry}`}
                      >
                        <span>{label.length > wheelMetrics.maxLabelChars ? `${label.slice(0, Math.max(2, wheelMetrics.maxLabelChars - 1))}…` : label}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="wheel-side-panel">
              <button className="primary-btn wheel-spin-btn" onClick={drawWheel} disabled={wheelSpinning || drawEntries.length < 2}>{wheelSpinning ? 'Cark donuyor...' : 'Carki Cevir'}</button>
              {hasCurrentResult ? (
                <div className="wheel-result-card">
                  <span>Cark Sonucu</span>
                  <strong>{state.winners.join(', ')}</strong>
                </div>
              ) : state.wheelResult ? <div className="wheel-status">{state.wheelResult}</div> : null}
              <div className="wheel-name-cloud">
                {drawEntries.map((entry, index) => (
                  <span key={`wheel-name-${entry}-${index}`}>{entry}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {state.drawMode === 'normal' ? <div className="draw-results-grid">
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
      </div> : null}
      <div className="card draw-history-card">
        <div className="home-section-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="calendar" className="tool-icon" /></span><span>Çekiliş Geçmişi</span></h3>
          <div className="draw-history-head-actions">
            <span className="chip">{savedHistory.length} kayitli</span>
            <button className="secondary-btn slim" onClick={clearUnsavedHistory} disabled={unsavedHistory.length === 0}>Kayitsizlari Temizle</button>
          </div>
        </div>
        <div className="list-wrap">
          {drawHistory.map((item) => (
            <div key={item.id} className={`list-item draw-history-item ${item.saved ? 'saved' : ''}`}>
              <div>
                <strong>{item.mode === 'wheel' ? 'Çarklı çekiliş' : 'Normal çekiliş'} • {new Date(item.createdAt).toLocaleString('tr-TR')}</strong>
                <div className="muted">{item.winners.join(', ') || 'Kazanan yok'}{item.backups.length ? ` • Yedek: ${item.backups.join(', ')}` : ''}</div>
                <small className="muted">{item.entryCount} katılımcı • {item.duplicateMode === 'unique' ? 'tekrarlar tek kişi' : 'tekrarlar ekstra hak'}</small>
              </div>
              <div className="draw-history-actions"><button className="secondary-btn" onClick={() => restoreHistoryEntries(item)}>Listeye Al</button><button className={item.saved ? 'primary-btn' : 'secondary-btn'} onClick={() => toggleHistorySaved(item.id)}>{item.saved ? 'Kayitli' : 'Kaydet'}</button><button className="subtle-danger-btn" onClick={() => deleteHistoryItem(item.id)}>Sil</button></div>
            </div>
          ))}
          {drawHistory.length === 0 ? <p className="muted">Henüz çekiliş geçmişi yok.</p> : null}
        </div>
      </div>
      {wheelWinnerModal ? (
        <div className="wheel-winner-overlay" onClick={() => setWheelWinnerModal(null)}>
          <div className="wheel-confetti-layer" aria-hidden="true">
            {Array.from({ length: 84 }).map((_, index) => (
              <span
                key={`confetti-${index}`}
                className="wheel-confetti-piece"
                style={{
                  '--confetti-x': `${(index * 37) % 100}%`,
                  '--confetti-delay': `${(index % 14) * 0.07}s`,
                  '--confetti-duration': `${2.2 + (index % 9) * 0.18}s`,
                  '--confetti-rotate': `${(index * 29) % 360}deg`,
                } as React.CSSProperties}
              />
            ))}
          </div>
          <div className="wheel-winner-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="wheel-winner-ribbon">Bir kazananimiz var!</div>
            <strong>{wheelWinnerModal}</strong>
            <div className="wheel-winner-actions">
              <button className="secondary-btn" onClick={() => setWheelWinnerModal(null)}>Kapat</button>
              <button className="subtle-danger-btn" onClick={removeWheelWinnerFromEntries}>Sil</button>
              <button className="primary-btn" onClick={() => { setWheelWinnerModal(null); drawWheel(); }} disabled={wheelSpinning}>Tekrar cevir</button>
            </div>
          </div>
        </div>
      ) : null}
      {confirmClearMode ? (
        <div className="inline-modal-overlay" onClick={() => setConfirmClearMode(null)}>
          <div className="inline-modal-card" onClick={(event) => event.stopPropagation()}>
            <h3>{confirmClearMode === 'all' ? 'Liste temizlensin mi?' : 'Sonuçlar temizlensin mi?'}</h3>
            <p className="muted">{confirmClearMode === 'all' ? 'Katılımcı listesi ve ekrandaki sonuçlar temizlenir. Geçmiş korunur.' : 'Sadece mevcut kazanan/yedek sonucu temizlenir.'}</p>
            <div className="row wrap">
              <button className={confirmClearMode === 'all' ? 'danger-btn' : 'primary-btn'} onClick={confirmClearMode === 'all' ? clearEverything : clearResults}>Onayla</button>
              <button className="secondary-btn" onClick={() => setConfirmClearMode(null)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
