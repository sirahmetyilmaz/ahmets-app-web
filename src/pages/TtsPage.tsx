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

export function TtsPage() {
  const [text, setText] = useState(() => localStorage.getItem(TTS_TEXT_KEY) || '');
  const [settings, setSettings] = useState<TtsPersistedSettings>(() => loadJson<TtsPersistedSettings>(TTS_SETTINGS_KEY, { speed: 1, voice: undefined, lastPosition: 0 }));
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ttsStatus, setTtsStatus] = useState('');
  const [ttsError, setTtsError] = useState('');
  const [currentWordRange, setCurrentWordRange] = useState<{ charIndex: number; charLength: number } | null>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [isEditingText, setIsEditingText] = useState(false);
  const [textBeforeEdit, setTextBeforeEdit] = useState('');
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const currentWordRef = useRef<HTMLSpanElement | null>(null);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const textCharCount = text.length;
  const textWordCount = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const estimatedListenMinutes = textWordCount === 0 ? 0 : Math.max(1, Math.round((textWordCount / 150) / settings.speed));
  const speechStopRequestedRef = useRef(false);
  const speechRetryTimerRef = useRef<number | null>(null);
  const speechStartGuardRef = useRef<number | null>(null);
  const speechBoundaryGuardRef = useRef<number | null>(null);
  const speechKeepAliveRef = useRef<number | null>(null);
  const currentChunkIndexRef = useRef(0);
  const currentChunkOffsetRef = useRef(0);
  const speechChunksRef = useRef<Array<{ text: string; offset: number }>>([]);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const manualPauseRequestedRef = useRef(false);
  const backgroundResumePendingRef = useRef(false);
  const textRef = useRef(text);
  const settingsRef = useRef(settings);
  const isSpeakingRef = useRef(isSpeaking);
  const isPausedRef = useRef(isPaused);

  useEffect(() => {
    localStorage.setItem(TTS_TEXT_KEY, text);
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    saveJson(TTS_SETTINGS_KEY, settings);
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    if (!speechSupported) return;
    let voicePollAttempts = 0;
    const loadVoices = () => {
      const nextVoices = window.speechSynthesis.getVoices();
      if (nextVoices.length > 0) setVoices(nextVoices);
    };
    loadVoices();
    const pollVoices = window.setInterval(() => {
      voicePollAttempts += 1;
      loadVoices();
      if (window.speechSynthesis.getVoices().length > 0 || voicePollAttempts >= 10) window.clearInterval(pollVoices);
    }, 250);
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.clearInterval(pollVoices);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [speechSupported]);

  useEffect(() => {
    if (!settings.voice && voices.length > 0) {
      const defaultVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
      if (defaultVoice) {
        setSettings((prev) => ({ ...prev, voice: defaultVoice.name }));
      }
    }
  }, [settings.voice, voices]);

  useEffect(() => () => {
    if (speechRetryTimerRef.current !== null) window.clearTimeout(speechRetryTimerRef.current);
    if (speechStartGuardRef.current !== null) window.clearTimeout(speechStartGuardRef.current);
    if (speechBoundaryGuardRef.current !== null) window.clearTimeout(speechBoundaryGuardRef.current);
    if (speechKeepAliveRef.current !== null) window.clearInterval(speechKeepAliveRef.current);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = () => {
      localStorage.setItem(TTS_TEXT_KEY, textRef.current);
      saveJson(TTS_SETTINGS_KEY, settingsRef.current);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  useEffect(() => {
    if (settings.lastPosition <= text.length) return;
    setSettings((prev) => ({ ...prev, lastPosition: text.length }));
  }, [settings.lastPosition, text.length]);

  useEffect(() => {
    if (!isSpeaking || !currentWordRef.current) return;
    currentWordRef.current.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }, [currentWordRange, isSpeaking]);

  const startSpeechSession = (requestedPosition?: number, reason?: string) => {
    if (!speechSupported || !textRef.current.trim()) return;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    const startPosition = typeof requestedPosition === 'number'
      ? requestedPosition
      : (settingsRef.current.lastPosition > 0 && settingsRef.current.lastPosition < textRef.current.length ? settingsRef.current.lastPosition : selection.start);
    const safePosition = startPosition >= 0 && startPosition < textRef.current.length ? startPosition : 0;
    speechStopRequestedRef.current = true;
    window.speechSynthesis.cancel();
    speechStopRequestedRef.current = false;
    manualPauseRequestedRef.current = false;
    backgroundResumePendingRef.current = false;
    setCurrentWordRange(null);
    setIsEditingText(false);
    const nextChunks = buildSpeechChunks(textRef.current, safePosition);
    if (nextChunks.length === 0) return;
    speechChunksRef.current = nextChunks;
    pushTtsDebugLog(`Chunk üretildi: ${nextChunks.length} parça.${reason ? ` Neden: ${reason}` : ''}`);
    setTtsError('');
    setTtsStatus('Okuma hazırlanıyor...');
    speechRetryTimerRef.current = window.setTimeout(() => {
      pushTtsDebugLog('İlk chunk gecikmeli olarak başlatılıyor.');
      speakChunk(0);
    }, 180);
  };

  useEffect(() => {
    if (!speechSupported) return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (isSpeakingRef.current) {
          backgroundResumePendingRef.current = true;
          pushTtsDebugLog('Sekme arka plana geçti. Tarayıcı TTS akışını durdurabilir.');
        }
        return;
      }
      if (backgroundResumePendingRef.current && !manualPauseRequestedRef.current && textRef.current.trim()) {
        pushTtsDebugLog('Sekme geri geldi. Okuma kaldığı yerden yeniden başlatılıyor.');
        startSpeechSession(settingsRef.current.lastPosition, 'Sekme geri geldi');
        return;
      }
      if (!manualPauseRequestedRef.current) window.speechSynthesis.resume();
    };
    const handleFocus = () => {
      if (backgroundResumePendingRef.current && !manualPauseRequestedRef.current && textRef.current.trim()) {
        pushTtsDebugLog('Pencere odaklandı. Okuma kaldığı yerden yeniden başlatılıyor.');
        startSpeechSession(settingsRef.current.lastPosition, 'Pencere odaklandı');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [selection.start, speechSupported]);

  const resolveVoice = () => {
    if (!settings.voice) return voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
    return voices.find((item) => item.name === settings.voice || item.voiceURI === settings.voice) || voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr')) || voices[0];
  };

  const describeVoice = (voice?: SpeechSynthesisVoice) => {
    if (!voice) return 'Tarayıcı varsayılanı';
    return `${voice.name} (${voice.lang})${voice.localService ? ' [local]' : ''}${voice.default ? ' [default]' : ''}`;
  };

  const pushTtsDebugLog = (_message: string) => {};

  const resolveVoiceCandidates = () => {
    const selectedVoice = resolveVoice();
    const turkishLocalVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr') && item.localService);
    const turkishVoice = voices.find((item) => item.lang.toLocaleLowerCase('tr-TR').startsWith('tr'));
    const defaultLocalVoice = voices.find((item) => item.default && item.localService) || voices.find((item) => item.localService);
    const defaultVoice = voices.find((item) => item.default) || voices[0];
    const candidates = [selectedVoice, turkishLocalVoice, turkishVoice, defaultLocalVoice, defaultVoice, undefined];
    const seen = new Set<string>();
    return candidates.filter((voice) => {
      const key = voice ? `${voice.voiceURI || voice.name}-${voice.lang}` : '__default__';
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const persistLastPosition = (nextPosition: number) => {
    setSettings((prev) => {
      const nextSettings = { ...prev, lastPosition: nextPosition };
      saveJson(TTS_SETTINGS_KEY, nextSettings);
      return nextSettings;
    });
  };

  const stopSpeaking = (resetToZero = false) => {
    if (!speechSupported) return;
    pushTtsDebugLog(`Durdur çağrıldı. resetToZero=${resetToZero ? 'evet' : 'hayır'}`);
    speechStopRequestedRef.current = true;
    manualPauseRequestedRef.current = false;
    backgroundResumePendingRef.current = false;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    if (speechKeepAliveRef.current !== null) {
      window.clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    currentUtteranceRef.current = null;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
    setCurrentWordRange(null);
    if (resetToZero) {
      setSelection({ start: 0, end: 0 });
      setSettings((prev) => ({ ...prev, lastPosition: 0 }));
    }
  };

  const buildSpeechChunks = (value: string, startPosition: number) => {
    const source = value.slice(startPosition);
    const chunks = chunkSpeechText(source, 900);
    let offset = startPosition;
    return chunks.map((chunk) => {
      const entry = { text: chunk, offset };
      offset += chunk.length;
      return entry;
    });
  };

  const speakChunk = (index: number, voiceCandidateIndex = 0) => {
    if (!speechSupported) return;
    const chunkEntry = speechChunksRef.current[index];
    if (!chunkEntry || speechStopRequestedRef.current) return;
    const voiceCandidates = resolveVoiceCandidates();
    const selectedVoice = voiceCandidates[Math.min(voiceCandidateIndex, Math.max(voiceCandidates.length - 1, 0))];
    pushTtsDebugLog(`Chunk ${index + 1}/${speechChunksRef.current.length} için ses denemesi: ${describeVoice(selectedVoice)}`);
    currentChunkIndexRef.current = index;
    currentChunkOffsetRef.current = chunkEntry.offset;
    const utterance = new SpeechSynthesisUtterance(chunkEntry.text);
    utterance.rate = settings.speed;
    utterance.pitch = 1;
    utterance.volume = 1;
    if (selectedVoice) {
      utterance.lang = selectedVoice.lang || 'tr-TR';
      utterance.voice = selectedVoice;
    } else {
      utterance.lang = 'tr-TR';
    }
    currentUtteranceRef.current = utterance;

    utterance.onstart = () => {
      pushTtsDebugLog(`onstart alındı. Ses: ${describeVoice(selectedVoice)}`);
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
      }
      speechKeepAliveRef.current = window.setInterval(() => {
        if (speechStopRequestedRef.current || isPausedRef.current) return;
        window.speechSynthesis.resume();
      }, 800);
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
      }
      speechBoundaryGuardRef.current = window.setTimeout(() => {
        if (speechStopRequestedRef.current) return;
        if (currentChunkIndexRef.current !== index) return;
        const synth = window.speechSynthesis;
        synth.resume();
        if (!synth.speaking && !synth.pending && voiceCandidateIndex < voiceCandidates.length - 1) {
          pushTtsDebugLog('Boundary guard sessiz kaldı, yeni ses adayı deneniyor.');
          speakChunk(index, voiceCandidateIndex + 1);
          return;
        }
        speechBoundaryGuardRef.current = null;
      }, 1800);
      setIsSpeaking(true);
      setIsPaused(false);
      setTtsError('');
      setTtsStatus(`Okunuyor ${index + 1}/${speechChunksRef.current.length}`);
    };
    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      pushTtsDebugLog(`onboundary alındı. charIndex=${event.charIndex}`);
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      const charIndex = currentChunkOffsetRef.current + event.charIndex;
      const charLength = typeof event.charLength === 'number' && event.charLength > 0 ? event.charLength : 1;
      setCurrentWordRange({ charIndex, charLength });
      setSelection({ start: charIndex, end: charIndex });
      persistLastPosition(charIndex);
    };
    utterance.onerror = (event: Event & { error?: string }) => {
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      const errorCode = String(event.error || '').toLocaleLowerCase('tr-TR');
      pushTtsDebugLog(`onerror alındı. code=${errorCode || 'unknown'} ses=${describeVoice(selectedVoice)}`);
      if (speechStopRequestedRef.current) return;
      if (manualPauseRequestedRef.current && (errorCode === 'interrupted' || errorCode === 'canceled')) {
        pushTtsDebugLog('Manuel duraklatma sırasında gelen interrupted/canceled hatası yok sayıldı.');
        return;
      }
      if (document.hidden && (errorCode === 'interrupted' || errorCode === 'canceled')) {
        backgroundResumePendingRef.current = true;
        setIsSpeaking(false);
        setIsPaused(false);
        setTtsStatus('Sekme arka planda durdu. Geri dönünce otomatik devam edecek.');
        pushTtsDebugLog('Arka plan kesintisi algılandı; görünür olunca otomatik devam edilecek.');
        return;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
        speechKeepAliveRef.current = null;
      }
      if (voiceCandidateIndex < voiceCandidates.length - 1) {
        pushTtsDebugLog(`Bir sonraki ses adayına geçiliyor. Hata=${errorCode || 'unknown'}`);
        speechRetryTimerRef.current = window.setTimeout(() => speakChunk(index, voiceCandidateIndex + 1), 180);
        return;
      }
      currentUtteranceRef.current = null;
      setIsSpeaking(false);
      setIsPaused(false);
      setTtsStatus('');
      setTtsError('Metin okuma başlatılamadı. Tarayıcı ses ayarını veya seçili sesi kontrol edin.');
      setCurrentWordRange(null);
    };
    utterance.onend = () => {
      pushTtsDebugLog(`onend alındı. Chunk ${index + 1} tamamlandı.`);
      if (speechStartGuardRef.current !== null) {
        window.clearTimeout(speechStartGuardRef.current);
        speechStartGuardRef.current = null;
      }
      if (speechBoundaryGuardRef.current !== null) {
        window.clearTimeout(speechBoundaryGuardRef.current);
        speechBoundaryGuardRef.current = null;
      }
      if (speechKeepAliveRef.current !== null) {
        window.clearInterval(speechKeepAliveRef.current);
        speechKeepAliveRef.current = null;
      }
      if (speechStopRequestedRef.current) return;
      if (index < speechChunksRef.current.length - 1) {
        speechRetryTimerRef.current = window.setTimeout(() => speakChunk(index + 1, 0), 30);
        return;
      }
      currentUtteranceRef.current = null;
      setIsSpeaking(false);
      setIsPaused(false);
      setCurrentWordRange(null);
      setTtsStatus('Okuma tamamlandı.');
      setSettings((prev) => ({ ...prev, lastPosition: 0 }));
      setSelection({ start: 0, end: 0 });
    };

    const synth = window.speechSynthesis;
    synth.resume();
    pushTtsDebugLog(`speechSynthesis.speak çağrıldı. speaking=${synth.speaking} pending=${synth.pending} paused=${synth.paused}`);
    synth.speak(utterance);
    speechStartGuardRef.current = window.setTimeout(() => {
      if (speechStopRequestedRef.current || isPausedRef.current) return;
      if (currentChunkIndexRef.current !== index) return;
      if (synth.speaking || synth.pending) return;
      if (voiceCandidateIndex < voiceCandidates.length - 1) {
        pushTtsDebugLog('Başlangıç guard tetiklendi, yeni ses adayı deneniyor.');
        speakChunk(index, voiceCandidateIndex + 1);
        return;
      }
      pushTtsDebugLog('Başlangıç guard başarısız: hiçbir ses konuşmayı başlatmadı.');
      setIsSpeaking(false);
      setTtsStatus('');
      setTtsError('Metin okuma başlatılamadı. Tarayıcı ses ayarını veya seçili sesi kontrol edin.');
    }, 1200);
  };

  const handleSpeak = () => {
    if (!speechSupported || !text.trim()) return;
    if (isPausedRef.current && speechChunksRef.current.length > 0) {
      pushTtsDebugLog('Resume çağrıldı.');
      speechStopRequestedRef.current = false;
      manualPauseRequestedRef.current = false;
      backgroundResumePendingRef.current = false;
      window.speechSynthesis.resume();
      setIsPaused(false);
      setIsSpeaking(true);
      setTtsError('');
      setTtsStatus(`Okunuyor ${currentChunkIndexRef.current + 1}/${speechChunksRef.current.length}`);
      return;
    }
    pushTtsDebugLog(`Yeni okuma başlatılıyor. Metin uzunluğu=${text.length}, son konum=${settings.lastPosition}`);
    startSpeechSession(undefined, 'Kullanıcı başlattı');
  };

  const handlePause = () => {
    if (!speechSupported) return;
    if (!isSpeakingRef.current) return;
    pushTtsDebugLog('Pause çağrıldı.');
    manualPauseRequestedRef.current = true;
    backgroundResumePendingRef.current = false;
    speechStopRequestedRef.current = false;
    if (speechRetryTimerRef.current !== null) {
      window.clearTimeout(speechRetryTimerRef.current);
      speechRetryTimerRef.current = null;
    }
    if (speechStartGuardRef.current !== null) {
      window.clearTimeout(speechStartGuardRef.current);
      speechStartGuardRef.current = null;
    }
    if (speechBoundaryGuardRef.current !== null) {
      window.clearTimeout(speechBoundaryGuardRef.current);
      speechBoundaryGuardRef.current = null;
    }
    if (speechKeepAliveRef.current !== null) {
      window.clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    window.speechSynthesis.pause();
    setIsPaused(true);
    setIsSpeaking(false);
    setTtsStatus('Okuma duraklatıldı.');
    persistLastPosition(settingsRef.current.lastPosition);
  };

  const handleStop = () => {
    stopSpeaking(true);
    setTtsStatus('Okuma durduruldu.');
  };

  const handleToggleEditMode = () => {
    if (isSpeaking) stopSpeaking(false);
    if (!isEditingText) {
      setTextBeforeEdit(text);
      setIsEditingText(true);
      window.setTimeout(() => textInputRef.current?.focus(), 0);
      return;
    }
    setIsEditingText(false);
  };

  const handleSaveEdit = () => {
    setIsEditingText(false);
    persistLastPosition(selection.start);
  };

  const handleCancelEdit = () => {
    setText(textBeforeEdit);
    setIsEditingText(false);
    setCurrentWordRange(null);
  };

  const handleClearText = () => {
    if (!text.trim()) return;
    if (!window.confirm('Tüm metni silmek istediğinize emin misiniz?')) return;
    stopSpeaking(true);
    setText('');
    setTextBeforeEdit('');
    setTtsStatus('');
    setTtsError('');
  };

  const renderSpokenText = () => {
    if (!currentWordRange || !text) return <p className="tts-display-text">{text || 'Metin burada görünecek.'}</p>;
    const before = text.slice(0, currentWordRange.charIndex);
    const current = text.slice(currentWordRange.charIndex, currentWordRange.charIndex + currentWordRange.charLength);
    const after = text.slice(currentWordRange.charIndex + currentWordRange.charLength);
    return (
      <p className="tts-display-text">
        {before}
        <span ref={currentWordRef} className="tts-highlight">{current}</span>
        {after}
      </p>
    );
  };

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Karakter</span>
          <strong>{textCharCount}</strong>
          <small>Metnin toplam karakter uzunluğu</small>
        </div>
        <div className="utility-summary-card">
          <span>Kelime</span>
          <strong>{textWordCount}</strong>
          <small>Hızlı uzunluk ve yoğunluk ölçümü</small>
        </div>
        <div className="utility-summary-card">
          <span>Tahmini süre</span>
          <strong>{estimatedListenMinutes} dk</strong>
          <small>{settings.speed.toFixed(1)}x hız ve {voices.length} ses</small>
        </div>
      </div>
      <div className="card tts-reader-shell">
        {!speechSupported ? <div className="warning">Bu tarayıcı metin okuma API desteği sunmuyor.</div> : null}
        {ttsStatus ? <div className="ok">{ttsStatus}</div> : null}
        {ttsError ? <div className="error">{ttsError}</div> : null}
        <div className="tts-stats-row muted">
          <span>Konum: {settings.lastPosition}</span>
          <span>{isEditingText ? 'Düzenleme modu açık' : isPaused ? 'Duraklatıldı' : 'Okuma modu'}</span>
        </div>
        <div className="row wrap tts-control-row">
          <label className="row">
            <span>Hız</span>
            <input type="range" min="0.25" max="2" step="0.05" value={settings.speed} onChange={(event) => setSettings((prev) => ({ ...prev, speed: Number(event.target.value) }))} />
            <strong>{settings.speed.toFixed(2)}x</strong>
          </label>
          <select className="text-input slim" value={settings.voice || ''} onChange={(event) => setSettings((prev) => ({ ...prev, voice: event.target.value || undefined }))}>
            <option value="">Varsayılan Ses</option>
            {voices.map((voice) => (
              <option key={`${voice.lang}-${voice.name}`} value={voice.name}>{voice.name} ({voice.lang})</option>
            ))}
          </select>
          {!isEditingText ? <button className="secondary-btn" onClick={handleToggleEditMode}>Düzenle</button> : null}
          {isEditingText ? <button className="primary-btn" onClick={handleSaveEdit}>Düzenlemeyi Kaydet</button> : null}
          {isEditingText ? <button className="secondary-btn" onClick={handleCancelEdit}>İptal</button> : null}
          {!isEditingText ? <button className="primary-btn" onClick={handleSpeak} disabled={(isSpeaking && !isPaused) || !text.trim()}>{isPaused ? 'Devam Et' : 'Başlat / Devam Et'}</button> : null}
          {!isEditingText ? <button className="secondary-btn" onClick={handlePause} disabled={!text.trim() || (!isSpeaking && !isPaused)}>{isPaused ? 'Sürdür' : 'Duraklat'}</button> : null}
          {!isEditingText ? <button className="secondary-btn" onClick={handleStop} disabled={!text.trim()}>Bitir</button> : null}
          <button className="secondary-btn" onClick={() => void copyText(text)} disabled={!text.trim()}>Metni Kopyala</button>
          <button className="secondary-btn" onClick={handleClearText} disabled={!text.trim()}>Temizle</button>
        </div>
        {isEditingText ? (
          <textarea
            ref={textInputRef}
            className="editor tts-editor"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onSelect={(event) => setSelection({ start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })}
            placeholder="Okutulacak metni yazın"
          />
        ) : (
          <div className="tts-preview-panel">{isSpeaking ? renderSpokenText() : <p className="tts-display-text">{text || 'Metin burada görünecek.'}</p>}</div>
        )}
      </div>
    </section>
  );
}
