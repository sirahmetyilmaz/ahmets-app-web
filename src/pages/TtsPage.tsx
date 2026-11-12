import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { TTS_SETTINGS_KEY, TTS_TEXT_KEY, copyText, saveJson } from '../app/shared';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import {
  TTS_CURRENT_TEXT_ID, TTS_HANDOFF_KEY, TTS_LIBRARY_KEY, TTS_LIBRARY_MAX_BYTES, TTS_LIBRARY_WARN_BYTES, TTS_MAX_BOOKMARKS,
  buildTextBlocks, clampPosition, countWords, deriveTitle, detectTextLanguage, estimateListenMinutes, findItemByText,
  findNextSentenceStart, findPreviousSentenceStart, formatKilobytes, formatSpeed, getActiveItem, getBookmarkOwnerId,
  getFallbackSpeechLang, getLanguageLabel, getProgressPercent, getSentenceStarts, getUtf8ByteLength, getVoicePreviewText,
  getVoicesForLanguage, getWordRangeAt, langBase, makeSnippet, makeTtsId, normalizeSpeed, parseTtsLibrary, parseTtsSettings,
  resolveBookmarkPosition, resolveVoice, serializeTtsLibrary, type TextLanguage, type TtsBookmark, type TtsLibrary, type TtsLibraryItem,
  type TtsSettings, type VoiceOption,
} from './tts/ttsCore';
import { useWebSpeech } from './tts/useWebSpeech';
import { TtsReader } from './tts/TtsReader';
import { TtsPlayerBar } from './tts/TtsPlayerBar';
import { TtsVoiceModal } from './tts/TtsVoiceModal';
import { TtsLibraryPanel, type ResolvedBookmark } from './tts/TtsLibraryPanel';

/**
 * '@TtsScreen:settings' is synced (every write is an upload): while speaking the position stays in a
 * ref and is written on pause/stop/finish/page hide/unmount, plus at most once a minute as a safety net.
 */
const POSITION_PERSIST_INTERVAL_MS = 60_000;
/** Device-local: the user chose "Otomatik" here, so the legacy shared `voice` is ignored on this device. */
const VOICE_AUTO_LOCAL_KEY = '@TtsLocal:voiceAuto';

const readVoiceAuto = () => {
  try {
    return localStorage.getItem(VOICE_AUTO_LOCAL_KEY) === '1';
  } catch {
    return false;
  }
};

const writeVoiceAuto = (auto: boolean) => {
  try {
    if (auto) localStorage.setItem(VOICE_AUTO_LOCAL_KEY, '1');
    else localStorage.removeItem(VOICE_AUTO_LOCAL_KEY);
  } catch {
    // Optional preference.
  }
};

/**
 * The legacy shared `voice` is used only when it exists here AND its language matches the text
 * language (ttsCore stays identical to the mobile copy, so the rule is applied before calling it),
 * and never after the user picked "Otomatik" on this device.
 */
const getUsableLegacyVoiceId = (options: VoiceOption[], settings: TtsSettings, textLanguage: TextLanguage, voiceAuto: boolean) => {
  if (voiceAuto || !settings.voice) return undefined;
  const legacy = options.find((voice) => voice.id === settings.voice) || options.find((voice) => voice.name === settings.voice);
  if (!legacy) return undefined;
  if (textLanguage && langBase(legacy.lang) !== textLanguage) return undefined;
  return settings.voice;
};
/** '@TtsScreen:text' is a synced document too (~900KB limit). */
const MAX_TEXT_BYTES = 700 * 1024;
const LARGE_TEXT_BYTES = 300 * 1024;

type LibraryState = { library: TtsLibrary; ok: boolean };

const readStoredLibrary = (): LibraryState => parseTtsLibrary(localStorage.getItem(TTS_LIBRARY_KEY));
const readStoredSettings = () => parseTtsSettings(localStorage.getItem(TTS_SETTINGS_KEY));

const getVoiceId = (voice: SpeechSynthesisVoice) => voice.voiceURI || voice.name;

const toVoiceOption = (voice: SpeechSynthesisVoice): VoiceOption => ({
  id: getVoiceId(voice),
  name: voice.name,
  lang: voice.lang,
  local: voice.localService,
  isDefault: voice.default,
  quality: /natural|neural|premium|enhanced|online/i.test(voice.name) ? 2 : /google/i.test(voice.name) ? 1 : 0,
});

const withoutActiveId = (library: TtsLibrary): TtsLibrary => {
  const next = { ...library };
  delete next.activeId;
  return next;
};

/** Item whose text is exactly the current text (active item first). */
const getLinkedItem = (library: TtsLibrary, text: string) => {
  const active = getActiveItem(library);
  if (active && active.text === text) return active;
  return findItemByText(library, text);
};

/**
 * Per-item progress: `lastPosition` (core field) plus an optional `speed` (extra field, kept by
 * parseTtsLibrary like any unknown field). Items without them start at 0 / use the global speed.
 */
const getItemSpeed = (item: TtsLibraryItem) =>
  (typeof item.speed === 'number' && Number.isFinite(item.speed) && item.speed > 0 ? normalizeSpeed(item.speed) : undefined);

/** A speed difference alone triggers a write only after the user changed the speed (`speedChanged`). */
const itemNeedsUpdate = (item: TtsLibraryItem, position: number, speed: number, speedChanged: boolean) =>
  (item.lastPosition || 0) !== position || (speedChanged && getItemSpeed(item) !== speed);

const withItemProgress = (item: TtsLibraryItem, position: number, speed: number): TtsLibraryItem =>
  ({ ...item, lastPosition: position, speed });

const moveCurrentBookmarks =(bookmarks: TtsBookmark[], text: string, toId: string) =>
  bookmarks.map((bookmark) =>
    bookmark.itemId === TTS_CURRENT_TEXT_ID && resolveBookmarkPosition(text, bookmark) !== null ? { ...bookmark, itemId: toId } : bookmark);

const readFileAsText = (file: File, encoding: string) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsText(file, encoding);
  });

const getVoiceCandidates = (voices: SpeechSynthesisVoice[], settings: TtsSettings, textLanguage: TextLanguage, voiceAuto: boolean) => {
  const options = voices.map(toVoiceOption);
  const resolved = resolveVoice(options, {
    preferredId: settings.voiceWeb,
    legacyId: getUsableLegacyVoiceId(options, settings, textLanguage, voiceAuto),
    textLanguage,
  });
  const byId = (id: string) => voices.find((voice) => getVoiceId(voice) === id);
  const list: Array<SpeechSynthesisVoice | undefined> = [];
  if (resolved.voice) list.push(byId(resolved.voice.id));
  const base = resolved.voice ? langBase(resolved.voice.lang) : textLanguage || 'tr';
  getVoicesForLanguage(options, base).slice(0, 3).forEach((option) => list.push(byId(option.id)));
  list.push(voices.find((voice) => voice.default));
  const unique: Array<SpeechSynthesisVoice | undefined> = [];
  list.forEach((voice) => {
    if (voice && !unique.includes(voice)) unique.push(voice);
  });
  unique.push(undefined);
  return unique;
};

export function TtsPage() {
  const { showToast } = useToast();
  const [text, setTextState] = useState(() => localStorage.getItem(TTS_TEXT_KEY) || '');
  const [settings, setSettingsState] = useState<TtsSettings>(() => readStoredSettings());
  const [libraryState, setLibraryState] = useState<LibraryState>(() => readStoredLibrary());
  const [position, setPositionState] = useState(() =>
    clampPosition(readStoredSettings().lastPosition, (localStorage.getItem(TTS_TEXT_KEY) || '').length));
  const [isEditing, setIsEditing] = useState(() => !(localStorage.getItem(TTS_TEXT_KEY) || '').trim());
  const [statusText, setStatusText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceAuto, setVoiceAuto] = useState(readVoiceAuto);
  const voiceAutoRef = useRef(voiceAuto);
  voiceAutoRef.current = voiceAuto;

  const textRef = useRef(text);
  const settingsRef = useRef(settings);
  const libraryRef = useRef(libraryState);
  const positionRef = useRef(position);
  const positionDirtyRef = useRef(false);
  const persistedAtRef = useRef(Date.now());
  /** Position moved since it was last written into the linked library item. */
  const itemPositionDirtyRef = useRef(false);
  /** The user changed the speed since the linked item was last written. */
  const itemSpeedDirtyRef = useRef(false);
  const editSnapshotRef = useRef<{ text: string; position: number } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const seekTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const textLanguageRef = useRef<TextLanguage>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  // ---------------------------------------------------------------- persistence helpers

  const setText = (next: string) => {
    textRef.current = next;
    setTextState(next);
    try {
      localStorage.setItem(TTS_TEXT_KEY, next);
    } catch {
      showToast({ message: 'Metin kaydedilemedi: tarayıcı depolaması dolu.', tone: 'error' });
    }
  };

  const updateSettings = (patch: Partial<TtsSettings>) => {
    const next: TtsSettings = { ...settingsRef.current, ...patch };
    (Object.keys(patch) as Array<keyof TtsSettings>).forEach((key) => {
      if (patch[key] === undefined) delete next[key];
    });
    settingsRef.current = next;
    setSettingsState(next);
    saveJson(TTS_SETTINGS_KEY, next);
  };

  // lastPosition lives in a synced key: word-by-word progress stays in a ref and is written at most every
  // POSITION_PERSIST_INTERVAL_MS, plus on pause/stop/seek/unmount/page hide.
  const commitPosition = () => {
    positionDirtyRef.current = false;
    persistedAtRef.current = Date.now();
    if (settingsRef.current.lastPosition !== positionRef.current) updateSettings({ lastPosition: positionRef.current });
  };

  const movePosition = (next: number, persist: 'now' | 'throttle' | 'none') => {
    positionRef.current = next;
    positionDirtyRef.current = true;
    itemPositionDirtyRef.current = true;
    if (mountedRef.current) setPositionState(next);
    if (persist === 'now' || (persist === 'throttle' && Date.now() - persistedAtRef.current >= POSITION_PERSIST_INTERVAL_MS)) {
      commitPosition();
    }
  };

  /** Writes the library (synchronously). Refuses unreadable data and growth past the sync limit. */
  const commitLibrary = (next: TtsLibrary, options: { quiet?: boolean } = {}) => {
    if (!libraryRef.current.ok) {
      if (!options.quiet) showToast({ message: 'Kayıtlı metinler okunamadığı için değişiklik yapılmadı.', tone: 'error' });
      return false;
    }
    const serialized = serializeTtsLibrary(next);
    const bytes = getUtf8ByteLength(serialized);
    const previousBytes = getUtf8ByteLength(serializeTtsLibrary(libraryRef.current.library));
    if (bytes > TTS_LIBRARY_MAX_BYTES && bytes > previousBytes) {
      if (!options.quiet) {
        showToast({ message: `Kütüphane senkron sınırına ulaştı (${formatKilobytes(bytes)}). Önce eski metinleri silin.`, tone: 'error' });
      }
      return false;
    }
    try {
      localStorage.setItem(TTS_LIBRARY_KEY, serialized);
    } catch {
      if (!options.quiet) showToast({ message: 'Tarayıcı depolaması dolu; kütüphane kaydedilemedi.', tone: 'error' });
      return false;
    }
    libraryRef.current = { library: next, ok: true };
    if (mountedRef.current) setLibraryState(libraryRef.current);
    return true;
  };

  /**
   * Saves the reading position into the linked library item. The library is one synced document,
   * so this runs only on pause/stop/finish/text switch/page hide/unmount (not on seeks) and only
   * when the position moved since the last write.
   */
  const syncItemPosition = () => {
    if (!itemPositionDirtyRef.current) return;
    if (!libraryRef.current.ok) return;
    const library = libraryRef.current.library;
    const linked = getLinkedItem(library, textRef.current);
    const speedChanged = itemSpeedDirtyRef.current;
    itemPositionDirtyRef.current = false;
    itemSpeedDirtyRef.current = false;
    if (!linked || !itemNeedsUpdate(linked, positionRef.current, settingsRef.current.speed, speedChanged)) return;
    commitLibrary({
      ...library,
      items: library.items.map((item) => (item.id === linked.id ? withItemProgress(item, positionRef.current, settingsRef.current.speed) : item)),
    }, { quiet: true });
  };

  const warnIfLarge = (bytes: number) => {
    if (bytes >= TTS_LIBRARY_WARN_BYTES) {
      showToast({ message: `Kütüphane ${formatKilobytes(bytes)} oldu. Senkron için ~900 KB sınırı var; eski metinleri silmeyi düşünün.`, tone: 'info' });
    }
  };

  // ---------------------------------------------------------------- speech engine

  const engine = useWebSpeech({
    getText: () => textRef.current,
    getRate: () => settingsRef.current.speed,
    getVoiceCandidates: () => getVoiceCandidates(voicesRef.current, settingsRef.current, textLanguageRef.current, voiceAutoRef.current),
    getFallbackLang: () => getFallbackSpeechLang(textLanguageRef.current),
    onProgress: (next) => movePosition(next, 'throttle'),
    onFinished: () => {
      movePosition(0, 'now');
      syncItemPosition();
      setStatusText('Okuma tamamlandı.');
    },
    onFailed: (message) => {
      setErrorText(message);
      commitPosition();
    },
  });
  voicesRef.current = engine.voices;

  const textLanguage = useMemo(() => detectTextLanguage(text), [text]);
  textLanguageRef.current = textLanguage;
  const voiceOptions = useMemo(() => engine.voices.map(toVoiceOption), [engine.voices]);
  const resolvedVoice = useMemo(
    () => resolveVoice(voiceOptions, {
      preferredId: settings.voiceWeb,
      legacyId: getUsableLegacyVoiceId(voiceOptions, settings, textLanguage, voiceAuto),
      textLanguage,
    }),
    [settings, textLanguage, voiceAuto, voiceOptions],
  );
  const blocks = useMemo(() => buildTextBlocks(text), [text]);
  const sentenceStarts = useMemo(() => getSentenceStarts(text), [text]);
  const wordCount = useMemo(() => countWords(text), [text]);
  const isActive = engine.status === 'speaking' || engine.status === 'starting';
  const library = libraryState.library;
  const libraryBytes = useMemo(() => getUtf8ByteLength(serializeTtsLibrary(library)), [library]);
  const activeItem = getActiveItem(library);
  const linkedItem = getLinkedItem(library, text);
  const saveState: 'linked' | 'modified' | 'unsaved' | 'empty' = !text.trim()
    ? 'empty'
    : linkedItem ? 'linked' : activeItem ? 'modified' : 'unsaved';
  const bookmarkOwnerId = getBookmarkOwnerId(library, text);

  const resolvedBookmarks: ResolvedBookmark[] = useMemo(() => library.bookmarks
    .filter((bookmark) => bookmark.itemId === (linkedItem ? linkedItem.id : bookmarkOwnerId))
    .map((bookmark) => ({ bookmark, position: resolveBookmarkPosition(text, bookmark) }))
    .filter((entry): entry is { bookmark: TtsBookmark; position: number } => entry.position !== null)
    .sort((left, right) => left.position - right.position)
    .map((entry) => ({
      ...entry,
      preview: `${text.slice(entry.position, entry.position + 80).replace(/\s+/g, ' ').trim()}…`,
      percent: getProgressPercent(entry.position, text.length),
    })), [bookmarkOwnerId, library.bookmarks, linkedItem, text]);
  const bookmarkPositions = useMemo(() => resolvedBookmarks.map((entry) => entry.position), [resolvedBookmarks]);

  // ---------------------------------------------------------------- lifecycle

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (seekTimerRef.current !== null) window.clearTimeout(seekTimerRef.current);
      // Flush the throttled position into the *stored* values (a cloud pull may have replaced them meanwhile),
      // but only while the stored text is still this instance's text: after a remount / a newer text from
      // another device this position belongs to a different text and must not be written.
      const flushed: string[] = [];
      try {
        if ((localStorage.getItem(TTS_TEXT_KEY) || '') !== textRef.current) return;
        if (positionDirtyRef.current) {
          const storedSettings = readStoredSettings();
          if (storedSettings.lastPosition !== positionRef.current) {
            saveJson(TTS_SETTINGS_KEY, { ...storedSettings, lastPosition: positionRef.current });
            flushed.push(TTS_SETTINGS_KEY);
          }
        }
        if (itemPositionDirtyRef.current) {
          const stored = readStoredLibrary();
          const linked = stored.ok ? getLinkedItem(stored.library, textRef.current) : null;
          if (stored.ok && linked && itemNeedsUpdate(linked, positionRef.current, settingsRef.current.speed, itemSpeedDirtyRef.current)) {
            localStorage.setItem(TTS_LIBRARY_KEY, serializeTtsLibrary({
              ...stored.library,
              items: stored.library.items.map((item) => (item.id === linked.id ? withItemProgress(item, positionRef.current, settingsRef.current.speed) : item)),
            }));
            flushed.push(TTS_LIBRARY_KEY);
          }
        }
      } catch {
        // Best effort: storage full / unavailable.
      } finally {
        // A new page instance (remount) read storage before this flush: let it pick the position up.
        if (flushed.length) window.setTimeout(() => notifyStorageRestored(flushed), 0);
      }
    };
  }, []);

  // Storage written outside this instance (late undo, flush of a replaced instance): reload from storage.
  useStorageRestoreListener([TTS_TEXT_KEY, TTS_SETTINGS_KEY, TTS_LIBRARY_KEY], (keys) => {
    if (keys.includes(TTS_LIBRARY_KEY)) {
      libraryRef.current = readStoredLibrary();
      setLibraryState(libraryRef.current);
    }
    if (!keys.includes(TTS_TEXT_KEY) && !keys.includes(TTS_SETTINGS_KEY)) return;
    let storedText = textRef.current;
    try {
      storedText = localStorage.getItem(TTS_TEXT_KEY) || '';
    } catch {
      return;
    }
    const storedSettings = readStoredSettings();
    const textChanged = storedText !== textRef.current;
    const active = engine.status === 'speaking' || engine.status === 'starting';
    if (active && !textChanged) {
      // Reading this very text right now: the live position is newer than the stored one.
      settingsRef.current = { ...storedSettings, lastPosition: settingsRef.current.lastPosition };
      setSettingsState(settingsRef.current);
      return;
    }
    if (active) engine.stop();
    textRef.current = storedText;
    setTextState(storedText);
    settingsRef.current = storedSettings;
    setSettingsState(storedSettings);
    const nextPosition = clampPosition(storedSettings.lastPosition, storedText.length);
    positionRef.current = nextPosition;
    positionDirtyRef.current = false;
    itemPositionDirtyRef.current = false;
    itemSpeedDirtyRef.current = false;
    setPositionState(nextPosition);
    if (textChanged) {
      editSnapshotRef.current = null;
      setIsEditing(!storedText.trim());
    }
  });

  useEffect(() => {
    const flush = () => {
      commitPosition();
      syncItemPosition();
    };
    const handleVisibility = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  });

  // Text arriving from "Metin Analizi → Sesli oku".
  useEffect(() => {
    const handoff = localStorage.getItem(TTS_HANDOFF_KEY);
    if (handoff === null) return;
    localStorage.removeItem(TTS_HANDOFF_KEY);
    if (!handoff.trim()) return;
    replaceText(handoff, { autoSavePrevious: true, message: 'Metin Analizi’nden gelen metin açıldı.' });
    // Runs once on mount.
  }, []);

  // Nothing to read: open the editor.
  useEffect(() => {
    if (!text.trim() && !isEditing) setIsEditing(true);
  }, [isEditing, text]);

  // ---------------------------------------------------------------- actions

  const startFrom = (start: number) => {
    setErrorText('');
    setStatusText('');
    const safe = start >= 0 && start < textRef.current.length ? start : 0;
    if (engine.start(safe)) movePosition(safe, 'now');
  };

  const pauseReading = (message?: string) => {
    if (engine.status === 'idle' && !isActive) return;
    engine.pause();
    commitPosition();
    syncItemPosition();
    if (message) setStatusText(message);
  };

  const handlePlayPause = () => {
    if (!engine.supported) return;
    if (isActive) {
      pauseReading('Duraklatıldı.');
      return;
    }
    if (!textRef.current.trim()) return;
    if (isEditing) finishEditing();
    startFrom(positionRef.current < textRef.current.length ? positionRef.current : 0);
  };

  const handleStop = () => {
    engine.stop();
    commitPosition();
    syncItemPosition();
    setStatusText(positionRef.current > 0 ? 'Durduruldu. Kaldığın yer saklandı.' : 'Durduruldu.');
  };

  const handleRestart = () => {
    if (isActive) {
      startFrom(0);
      return;
    }
    movePosition(0, 'now');
    setStatusText('Başa dönüldü.');
  };

  const seekTo = (target: number, options: { autoplay?: boolean; debounce?: boolean } = {}) => {
    const length = textRef.current.length;
    const clamped = clampPosition(target, length);
    const snapped = getWordRangeAt(textRef.current, clamped)?.start ?? clamped;
    if (options.debounce) {
      // Slider drag: move the cursor now, restart / persist once the drag settles.
      const restart = isActive || Boolean(options.autoplay);
      movePosition(snapped, 'none');
      if (seekTimerRef.current !== null) window.clearTimeout(seekTimerRef.current);
      seekTimerRef.current = window.setTimeout(() => {
        seekTimerRef.current = null;
        if (restart) {
          startFrom(positionRef.current);
          return;
        }
        commitPosition();
      }, 300);
      return;
    }
    if (isActive || options.autoplay) {
      startFrom(snapped);
      return;
    }
    movePosition(snapped, 'now');
  };

  const handlePrevSentence = () => seekTo(findPreviousSentenceStart(sentenceStarts, positionRef.current));
  const handleNextSentence = () => {
    const next = findNextSentenceStart(sentenceStarts, positionRef.current);
    if (next === null) {
      setStatusText('Son cümledesin.');
      return;
    }
    seekTo(next);
  };

  const handleSpeedChange = (speed: number) => {
    if (speed === settingsRef.current.speed) return;
    updateSettings({ speed });
    // Remembered per saved text; written with the position on pause/stop/switch/page hide.
    itemPositionDirtyRef.current = true;
    itemSpeedDirtyRef.current = true;
    engine.restartIfActive();
  };

  const handleVoiceSelect = (id: string | undefined) => {
    // "Otomatik" (undefined) must really be automatic: the legacy shared voice is ignored from now on.
    const auto = id === undefined;
    writeVoiceAuto(auto);
    voiceAutoRef.current = auto;
    setVoiceAuto(auto);
    updateSettings({ voiceWeb: id });
    engine.restartIfActive();
  };

  const handleVoicePreview = (id: string) => {
    const voice = engine.voices.find((item) => getVoiceId(item) === id);
    if (voice) engine.preview(voice, getVoicePreviewText(voice.lang), settingsRef.current.speed);
  };

  // ---- editing

  const beginEditing = () => {
    if (isActive) pauseReading();
    editSnapshotRef.current = { text: textRef.current, position: positionRef.current };
    setIsEditing(true);
    window.setTimeout(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      const caret = Math.min(positionRef.current, textarea.value.length);
      textarea.setSelectionRange(caret, caret);
    }, 0);
  };

  function finishEditing() {
    const textarea = textareaRef.current;
    const caret = textarea ? textarea.selectionStart : positionRef.current;
    editSnapshotRef.current = null;
    setIsEditing(false);
    // The caret becomes the start point; caret at the very end means "from the beginning".
    movePosition(caret >= textRef.current.length ? 0 : clampPosition(caret, textRef.current.length), 'now');
  }

  const cancelEditing = () => {
    const snapshot = editSnapshotRef.current;
    editSnapshotRef.current = null;
    if (snapshot) {
      setText(snapshot.text);
      movePosition(clampPosition(snapshot.position, snapshot.text.length), 'now');
    }
    setIsEditing(false);
  };

  const handleEditorChange = (value: string) => {
    if (getUtf8ByteLength(value) > MAX_TEXT_BYTES) {
      showToast({ message: `Metin çok uzun (senkron sınırı). En fazla ~${formatKilobytes(MAX_TEXT_BYTES)}.`, tone: 'error' });
      return;
    }
    setText(value);
  };

  // ---- replacing the whole text (import, paste, library, handoff)

  function replaceText(newText: string, options: { position?: number; activeId?: string; autoSavePrevious?: boolean; message: string }) {
    const previousText = textRef.current;
    const previousPosition = positionRef.current;
    const previousActiveId = libraryRef.current.library.activeId;
    if (getUtf8ByteLength(newText) > MAX_TEXT_BYTES) {
      showToast({ message: `Metin çok uzun (${formatKilobytes(getUtf8ByteLength(newText))}). En fazla ~${formatKilobytes(MAX_TEXT_BYTES)} okunabilir.`, tone: 'error' });
      return;
    }
    engine.stop();
    commitPosition();
    syncItemPosition();
    let savedPrevious = false;
    if (options.autoSavePrevious && previousText.trim() && previousText !== newText && !findItemByText(libraryRef.current.library, previousText)) {
      const current = libraryRef.current.library;
      const now = Date.now();
      const id = makeTtsId();
      const item: TtsLibraryItem = { id, title: deriveTitle(previousText), text: previousText, lastPosition: previousPosition, createdAt: now, updatedAt: now };
      savedPrevious = commitLibrary({ ...current, items: [item, ...current.items], bookmarks: moveCurrentBookmarks(current.bookmarks, previousText, id) }, { quiet: true });
    }
    const afterSave = libraryRef.current.library;
    const nextLibrary = options.activeId ? { ...afterSave, activeId: options.activeId } : withoutActiveId(afterSave);
    if (nextLibrary.activeId !== afterSave.activeId) commitLibrary(nextLibrary, { quiet: true });
    editSnapshotRef.current = null;
    setIsEditing(false);
    setErrorText('');
    setStatusText('');
    setText(newText);
    movePosition(clampPosition(options.position ?? 0, newText.length), 'now');
    // Opening a text is not progress: the opened item's stored position must not be rewritten on mere open.
    itemPositionDirtyRef.current = false;
    itemSpeedDirtyRef.current = false;
    if (getUtf8ByteLength(newText) >= LARGE_TEXT_BYTES) {
      showToast({ message: 'Metin oldukça uzun; senkron biraz yavaşlayabilir.', tone: 'info' });
    }
    const canUndo = Boolean(previousText.trim()) && !savedPrevious;
    showToast({
      message: savedPrevious ? `${options.message} Önceki metin kütüphaneye kaydedildi.` : options.message,
      tone: 'success',
      action: canUndo ? {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current) {
            if (textRef.current !== newText) return;
            engine.stop();
            setText(previousText);
            movePosition(clampPosition(previousPosition, previousText.length), 'now');
            const latest = libraryRef.current.library;
            if (previousActiveId && latest.items.some((item) => item.id === previousActiveId)) {
              commitLibrary({ ...latest, activeId: previousActiveId }, { quiet: true });
            }
            return;
          }
          // The toast outlived the page: write storage directly, only if nothing changed meanwhile.
          if ((localStorage.getItem(TTS_TEXT_KEY) || '') !== newText) return;
          localStorage.setItem(TTS_TEXT_KEY, previousText);
          saveJson(TTS_SETTINGS_KEY, { ...readStoredSettings(), lastPosition: previousPosition });
          notifyStorageRestored([TTS_TEXT_KEY, TTS_SETTINGS_KEY]);
        },
      } : undefined,
    });
  }

  const handleImportClick = () => fileInputRef.current?.click();

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_TEXT_BYTES * 1.5) {
      showToast({ message: `Dosya çok büyük (${formatKilobytes(file.size)}).`, tone: 'error' });
      return;
    }
    try {
      let content = await readFileAsText(file, 'utf-8');
      // Old Turkish files are often Windows-1254; retry when UTF-8 decoding produced replacement characters.
      if (content.includes('�')) {
        try {
          const legacy = await readFileAsText(file, 'windows-1254');
          if (!legacy.includes('�')) content = legacy;
        } catch {
          // keep the UTF-8 result
        }
      }
      content = content.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
      if (!content.trim()) {
        showToast({ message: 'Dosya boş görünüyor.', tone: 'error' });
        return;
      }
      replaceText(content, { message: `“${file.name}” içe aktarıldı.` });
    } catch {
      showToast({ message: 'Dosya okunamadı.', tone: 'error' });
    }
  };

  const handlePaste = async () => {
    if (!navigator.clipboard?.readText) {
      showToast({ message: 'Tarayıcı panoya erişime izin vermiyor. “Düzenle”ye girip Ctrl+V ile yapıştırın.', tone: 'error' });
      return;
    }
    try {
      const clip = (await navigator.clipboard.readText()).replace(/\r\n?/g, '\n');
      if (!clip.trim()) {
        showToast({ message: 'Pano boş.', tone: 'info' });
        return;
      }
      replaceText(clip, { message: 'Panodaki metin yapıştırıldı.' });
    } catch {
      showToast({ message: 'Panoya erişilemedi. “Düzenle”ye girip Ctrl+V ile yapıştırın.', tone: 'error' });
    }
  };

  const handleCopy = async () => {
    try {
      await copyText(textRef.current);
      showToast({ message: 'Metin kopyalandı.', tone: 'success' });
    } catch {
      showToast({ message: 'Metin kopyalanamadı.', tone: 'error' });
    }
  };

  const handleClear = () => {
    const previousText = textRef.current;
    if (!previousText) return;
    const previousPosition = positionRef.current;
    const previousActiveId = libraryRef.current.library.activeId;
    engine.stop();
    syncItemPosition();
    setText('');
    movePosition(0, 'now');
    if (previousActiveId) commitLibrary(withoutActiveId(libraryRef.current.library), { quiet: true });
    editSnapshotRef.current = null;
    setStatusText('');
    setErrorText('');
    showToast({
      message: 'Metin temizlendi.',
      action: {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current) {
            if (textRef.current) return;
            setText(previousText);
            movePosition(clampPosition(previousPosition, previousText.length), 'now');
            setIsEditing(false);
            const latest = libraryRef.current.library;
            if (previousActiveId && latest.items.some((item) => item.id === previousActiveId)) {
              commitLibrary({ ...latest, activeId: previousActiveId }, { quiet: true });
            }
            return;
          }
          if (!localStorage.getItem(TTS_TEXT_KEY)) {
            localStorage.setItem(TTS_TEXT_KEY, previousText);
            saveJson(TTS_SETTINGS_KEY, { ...readStoredSettings(), lastPosition: previousPosition });
            notifyStorageRestored([TTS_TEXT_KEY, TTS_SETTINGS_KEY]);
          }
        },
      },
    });
  };

  // ---- library

  const saveAsNew = () => {
    const current = libraryRef.current.library;
    const value = textRef.current;
    if (!value.trim()) return;
    const now = Date.now();
    const id = makeTtsId();
    const item: TtsLibraryItem = { id, title: deriveTitle(value), text: value, lastPosition: positionRef.current, speed: settingsRef.current.speed, createdAt: now, updatedAt: now };
    const next: TtsLibrary = { ...current, items: [item, ...current.items], bookmarks: moveCurrentBookmarks(current.bookmarks, value, id), activeId: id };
    if (commitLibrary(next)) {
      showToast({ message: `“${item.title}” kaydedildi.`, tone: 'success' });
      warnIfLarge(getUtf8ByteLength(serializeTtsLibrary(next)));
    }
  };

  const saveChanges = () => {
    const current = libraryRef.current.library;
    const active = getActiveItem(current);
    const value = textRef.current;
    if (!active || !value.trim()) {
      saveAsNew();
      return;
    }
    const next: TtsLibrary = {
      ...current,
      items: current.items.map((item) => (item.id === active.id ? { ...item, text: value, lastPosition: positionRef.current, updatedAt: Date.now() } : item)),
      bookmarks: moveCurrentBookmarks(current.bookmarks, value, active.id),
    };
    if (commitLibrary(next)) {
      showToast({ message: `“${active.title}” güncellendi.`, tone: 'success' });
      warnIfLarge(getUtf8ByteLength(serializeTtsLibrary(next)));
    }
  };

  const openItem = (id: string) => {
    const item = libraryRef.current.library.items.find((entry) => entry.id === id);
    if (!item) return;
    if (getLinkedItem(libraryRef.current.library, textRef.current)?.id === id) {
      if (libraryRef.current.library.activeId !== id) commitLibrary({ ...libraryRef.current.library, activeId: id }, { quiet: true });
      return;
    }
    replaceText(item.text, { position: item.lastPosition || 0, activeId: item.id, autoSavePrevious: true, message: `“${item.title}” açıldı.` });
    applyItemSpeed(item);
  };

  /** Resumes the text at its own speed (items saved before per-item speed keep the global speed). */
  const applyItemSpeed = (item: TtsLibraryItem) => {
    const itemSpeed = getItemSpeed(item);
    if (textRef.current !== item.text || itemSpeed === undefined || itemSpeed === settingsRef.current.speed) return;
    updateSettings({ speed: itemSpeed });
  };

  /** "Baştan başla": opens the item at 0 and stores 0 as its position (explicit user action). */
  const restartItem = (id: string) => {
    const item = libraryRef.current.library.items.find((entry) => entry.id === id);
    if (!item) return;
    if (getLinkedItem(libraryRef.current.library, textRef.current)?.id === id) {
      if (isActive) startFrom(0);
      else {
        engine.stop();
        movePosition(0, 'now');
      }
      itemPositionDirtyRef.current = true;
      syncItemPosition();
      setStatusText('Başa dönüldü.');
      return;
    }
    replaceText(item.text, { position: 0, activeId: item.id, autoSavePrevious: true, message: `“${item.title}” baştan açıldı.` });
    if (textRef.current !== item.text) return;
    applyItemSpeed(item);
    itemPositionDirtyRef.current = true;
    syncItemPosition();
  };

  const renameItem = (id: string, title: string) => {
    const current = libraryRef.current.library;
    commitLibrary({ ...current, items: current.items.map((item) => (item.id === id ? { ...item, title, updatedAt: Date.now() } : item)) });
  };

  const deleteItem = (id: string) => {
    const current = libraryRef.current.library;
    const item = current.items.find((entry) => entry.id === id);
    if (!item) return;
    const removedBookmarks = current.bookmarks.filter((bookmark) => bookmark.itemId === id);
    const wasActive = current.activeId === id;
    const base: TtsLibrary = {
      ...current,
      items: current.items.filter((entry) => entry.id !== id),
      bookmarks: current.bookmarks.filter((bookmark) => bookmark.itemId !== id),
    };
    if (!commitLibrary(wasActive ? withoutActiveId(base) : base)) return;
    showToast({
      message: `“${item.title}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => {
          const latestState = mountedRef.current ? libraryRef.current : readStoredLibrary();
          if (!latestState.ok) return;
          const latest = latestState.library;
          if (latest.items.some((entry) => entry.id === item.id)) return;
          const existingBookmarkIds = new Set(latest.bookmarks.map((bookmark) => bookmark.id));
          const restored: TtsLibrary = {
            ...latest,
            items: [...latest.items, item],
            bookmarks: [...latest.bookmarks, ...removedBookmarks.filter((bookmark) => !existingBookmarkIds.has(bookmark.id))],
          };
          const currentText = mountedRef.current ? textRef.current : localStorage.getItem(TTS_TEXT_KEY) || '';
          if (wasActive && !latest.activeId && currentText === item.text) restored.activeId = item.id;
          if (mountedRef.current) commitLibrary(restored);
          else {
            localStorage.setItem(TTS_LIBRARY_KEY, serializeTtsLibrary(restored));
            notifyStorageRestored(TTS_LIBRARY_KEY);
          }
        },
      },
    });
  };

  // ---- bookmarks

  const addBookmark = () => {
    const value = textRef.current;
    if (!value.trim()) return;
    const current = libraryRef.current.library;
    const at = getWordRangeAt(value, positionRef.current < value.length ? positionRef.current : 0)?.start ?? 0;
    if (resolvedBookmarks.some((entry) => Math.abs(entry.position - at) < 2)) {
      showToast({ message: 'Bu konumda zaten bir yer imi var.', tone: 'info' });
      return;
    }
    const owner = linkedItem ? linkedItem.id : bookmarkOwnerId;
    // Drop stale bookmarks of earlier unsaved texts.
    const kept = current.bookmarks.filter((bookmark) => bookmark.itemId !== TTS_CURRENT_TEXT_ID || owner !== TTS_CURRENT_TEXT_ID || resolveBookmarkPosition(value, bookmark) !== null);
    if (kept.length >= TTS_MAX_BOOKMARKS) {
      showToast({ message: 'Yer imi sınırına ulaşıldı. Eski yer imlerini silin.', tone: 'error' });
      return;
    }
    const bookmark: TtsBookmark = { id: makeTtsId(), itemId: owner, position: at, snippet: makeSnippet(value, at), createdAt: Date.now() };
    if (commitLibrary({ ...current, bookmarks: [...kept, bookmark] })) {
      showToast({ message: `Yer imi eklendi (%${getProgressPercent(at, value.length)}).`, tone: 'success' });
    }
  };

  const deleteBookmark = (id: string) => {
    const current = libraryRef.current.library;
    const bookmark = current.bookmarks.find((entry) => entry.id === id);
    if (!bookmark) return;
    if (!commitLibrary({ ...current, bookmarks: current.bookmarks.filter((entry) => entry.id !== id) })) return;
    showToast({
      message: 'Yer imi silindi.',
      action: {
        label: 'Geri al',
        onAction: () => {
          const latestState = mountedRef.current ? libraryRef.current : readStoredLibrary();
          if (!latestState.ok || latestState.library.bookmarks.some((entry) => entry.id === id)) return;
          const restored = { ...latestState.library, bookmarks: [...latestState.library.bookmarks, bookmark] };
          if (mountedRef.current) commitLibrary(restored);
          else {
            localStorage.setItem(TTS_LIBRARY_KEY, serializeTtsLibrary(restored));
            notifyStorageRestored(TTS_LIBRARY_KEY);
          }
        },
      },
    });
  };

  // ---------------------------------------------------------------- render

  const progressPercent = getProgressPercent(position, text.length);
  const canResume = position > 0 && position < text.length;
  const highlightStart = isActive || engine.status === 'paused' || canResume
    ? (isActive && engine.currentRange ? engine.currentRange.start : (canResume ? position : -1))
    : -1;
  const effectiveVoice = resolvedVoice.voice;
  const voiceLabel = effectiveVoice
    ? `${settings.voiceWeb ? '' : 'Otomatik · '}${effectiveVoice.name}`
    : engine.voices.length ? 'Varsayılan ses' : 'Sesler yükleniyor…';
  const voiceMismatch = Boolean(
    settings.voiceWeb && effectiveVoice && textLanguage && resolvedVoice.source === 'preferred' && langBase(effectiveVoice.lang) !== textLanguage,
  );
  const listenMinutes = estimateListenMinutes(wordCount, settings.speed);
  const engineStatusText = engine.status === 'starting'
    ? 'Okuma hazırlanıyor…'
    : engine.status === 'speaking'
      ? `Okunuyor · ${formatSpeed(settings.speed)}`
      : statusText;

  return (
    <section className="tts-page">
      <header className="tts-header">
        <div className="tts-header-title">
          <h1>Metin Okuma</h1>
          <p className="home-help-text">
            {text.trim()
              ? `${wordCount.toLocaleString('tr-TR')} kelime · ${text.length.toLocaleString('tr-TR')} karakter · ~${listenMinutes} dk dinleme`
              : 'Metni yaz, yapıştır ya da .txt dosyası içe aktar.'}
            {linkedItem ? ` · “${linkedItem.title}”` : ''}
          </p>
        </div>
        <div className="tts-toolbar" role="toolbar" aria-label="Metin işlemleri">
          {isEditing ? (
            <>
              <button type="button" className="primary-btn home-btn slim" onClick={finishEditing} disabled={!text.trim()}>Bitti</button>
              {editSnapshotRef.current ? <button type="button" className="secondary-btn home-btn slim" onClick={cancelEditing}>İptal</button> : null}
            </>
          ) : (
            <button type="button" className="secondary-btn home-btn slim" onClick={beginEditing}>Düzenle</button>
          )}
          <button type="button" className="secondary-btn home-btn slim" onClick={handleImportClick}>.txt içe aktar</button>
          <button type="button" className="secondary-btn home-btn slim" onClick={() => void handlePaste()}>Panodan yapıştır</button>
          <button type="button" className="secondary-btn home-btn slim" onClick={() => void handleCopy()} disabled={!text.trim()}>Kopyala</button>
          <button type="button" className="secondary-btn home-btn slim tts-danger-soft" onClick={handleClear} disabled={!text}>Temizle</button>
          <input ref={fileInputRef} type="file" accept=".txt,text/plain" hidden onChange={(event) => void handleImportFile(event)} />
        </div>
      </header>

      {!engine.supported ? <div className="warning">Bu tarayıcı metin okuma (Web Speech) desteği sunmuyor.</div> : null}

      <div className="tts-layout">
        <div className="tts-main">
          <div className="card tts-reader-card">
            {isEditing ? (
              <textarea
                ref={textareaRef}
                className="editor tts-editor"
                value={text}
                onChange={(event) => handleEditorChange(event.target.value)}
                placeholder="Okutulacak metni yazın veya yapıştırın. İmlecin olduğu yer, okumanın başlangıç noktası olur."
                aria-label="Okutulacak metin"
              />
            ) : (
              <TtsReader
                text={text}
                blocks={blocks}
                highlightStart={highlightStart}
                live={isActive}
                bookmarkPositions={bookmarkPositions}
                onWordActivate={(wordStart) => seekTo(wordStart, { autoplay: true })}
              />
            )}
            {voiceMismatch && effectiveVoice ? (
              <div className="tts-hint">
                Metin {getLanguageLabel(textLanguage || 'tr')} görünüyor, seçili ses {getLanguageLabel(langBase(effectiveVoice.lang))}.
                <button type="button" className="home-text-btn" onClick={() => handleVoiceSelect(undefined)}>Otomatik sese geç</button>
              </div>
            ) : null}
          </div>
          <TtsPlayerBar
            status={engine.status}
            disabled={!engine.supported || !text.trim()}
            progressPercent={progressPercent}
            canResume={canResume}
            speed={settings.speed}
            voiceLabel={voiceLabel}
            statusText={engineStatusText}
            errorText={errorText}
            onPlayPause={handlePlayPause}
            onStop={handleStop}
            onRestart={handleRestart}
            onPrevSentence={handlePrevSentence}
            onNextSentence={handleNextSentence}
            onSeekPercent={(percent) => seekTo(Math.round((percent / 100) * textRef.current.length), { debounce: true })}
            onSpeedChange={handleSpeedChange}
            onOpenVoices={() => setVoiceModalOpen(true)}
            onAddBookmark={addBookmark}
          />
        </div>
        <TtsLibraryPanel
          items={library.items}
          writable={libraryState.ok}
          sizeBytes={libraryBytes}
          activeId={linkedItem?.id ?? activeItem?.id}
          saveState={saveState}
          bookmarks={resolvedBookmarks}
          onSaveCurrent={saveChanges}
          onSaveAsNew={saveAsNew}
          onOpen={openItem}
          onRestartItem={restartItem}
          livePosition={position}
          onRename={renameItem}
          onDelete={deleteItem}
          onJumpBookmark={(target) => seekTo(target)}
          onDeleteBookmark={deleteBookmark}
        />
      </div>

      <TtsVoiceModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        voices={voiceOptions}
        selectedId={settings.voiceWeb && voiceOptions.some((voice) => voice.id === settings.voiceWeb) ? settings.voiceWeb : undefined}
        effectiveId={effectiveVoice?.id}
        textLanguage={textLanguage}
        previewDisabled={isActive}
        onSelect={handleVoiceSelect}
        onPreview={handleVoicePreview}
      />
    </section>
  );
}
