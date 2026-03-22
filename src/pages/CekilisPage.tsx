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

export function CekilisPage() {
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
