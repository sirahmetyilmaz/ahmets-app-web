import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CEKILIS_STATE_KEY, ToolIcon, copyText, downloadTextFile, saveJson } from '../app/shared';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import {
  CEKILIS_LABELED_SLICE_LIMIT,
  CEKILIS_MAX_WEIGHT,
  CEKILIS_SPIN_DURATION_MS,
  CEKILIS_SPIN_EXTRA_TURNS,
  appendNamesToText,
  buildCandidates,
  capHistory,
  computeSpinTarget,
  computeWheelSlices,
  countLegacyCinemaLines,
  createDrawId,
  formatChancePercent,
  getSliceIndexAtRotation,
  getTotalWeight,
  mod360,
  normalizeNameKey,
  parseCountInput,
  parseEntries,
  parseLegacyCinemaLine,
  pickWeightedIndex,
  pickWeightedUnique,
  removeNamesFromText,
  setNameWeightInText,
  simplifyLegacyCinemaLines,
  spinEasing,
  type CekilisCandidate,
  type WheelSlice,
} from './cekilis/cekilisCore';
import { CekilisCinemaImport, type CinemaImportPick } from './cekilis/CekilisCinemaImport';
import { CekilisHistoryList } from './cekilis/CekilisHistoryList';
import { CekilisWheel } from './cekilis/CekilisWheel';
import {
  isCekilisStateUnreadable,
  loadCekilisState,
  registerCekilisLiveState,
  setCekilisSpinActive,
  updateCekilisState,
  type CekilisHistoryItem,
  type CekilisState,
} from './cekilis/cekilisState';

// Device-local preference (intentionally NOT a synced key and not part of the synced state).
const CEKILIS_SOUND_ENABLED_KEY = '@Cekilis:soundEnabled';
const MIN_TICK_INTERVAL_MS = 38;

const loadSoundEnabled = () => {
  try {
    return localStorage.getItem(CEKILIS_SOUND_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
};

const prefersReducedMotion = () => {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return false;
  }
};

type SpinRun = {
  drawId: string;
  candidates: CekilisCandidate[];
  slices: WheelSlice[];
  from: number;
  to: number;
  startedAt: number;
  duration: number;
  lastIndex: number;
  lastTickAt: number;
  raf: number | null;
  fallback: number | null;
};

type ClearMode = 'list' | null;

const formatResultText = (state: CekilisState) => {
  const date = new Date(state.lastDrawAt || Date.now()).toLocaleString('tr-TR');
  const lines = [`Çekiliş sonucu (${state.lastDrawMode === 'wheel' ? 'çark' : 'normal'}) · ${date}`];
  if (state.winners.length === 1) lines.push(`Kazanan: ${state.winners[0]}`);
  else if (state.winners.length > 1) {
    lines.push('Kazananlar:');
    state.winners.forEach((name, index) => lines.push(`${index + 1}. ${name}`));
  }
  if (state.backups.length) {
    lines.push('Yedekler:');
    state.backups.forEach((name, index) => lines.push(`${index + 1}. ${name}`));
  }
  return lines.join('\n');
};

/** Rotation that shows `key`'s slice under the pointer (used to restore the wheel after a remount). */
const getRestingRotation = (candidates: CekilisCandidate[], key: string | null) => {
  if (!key) return 0;
  const index = candidates.findIndex((item) => item.key === key);
  if (index < 0) return 0;
  const slices = computeWheelSlices(candidates.map((item) => item.weight));
  return mod360(-slices[index].mid);
};

export function CekilisPage() {
  const { showToast } = useToast();
  const [state, setState] = useState<CekilisState>(loadCekilisState);
  const [spin, setSpin] = useState<{ drawId: string; candidates: CekilisCandidate[] } | null>(null);
  const [revealKey, setRevealKey] = useState(0);
  const [celebrate, setCelebrate] = useState(0);
  const [entriesView, setEntriesView] = useState<'list' | 'weights'>('list');
  const [showCinemaImport, setShowCinemaImport] = useState(false);
  const [clearMode, setClearMode] = useState<ClearMode>(null);
  const [pendingRestoreItem, setPendingRestoreItem] = useState<CekilisHistoryItem | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(loadSoundEnabled);
  const [announcement, setAnnouncement] = useState('');

  const soundEnabledRef = useRef(soundEnabled);
  const audioContextRef = useRef<AudioContext | null>(null);
  const spinRunRef = useRef<SpinRun | null>(null);
  const faceRef = useRef<HTMLDivElement | null>(null);
  const tickerRef = useRef<HTMLSpanElement | null>(null);
  const timersRef = useRef<number[]>([]);

  const spinning = spin !== null;
  const duplicateMode = state.duplicateMode || 'weighted';
  const parsedLines = useMemo(() => parseEntries(state.entries), [state.entries]);
  const candidates = useMemo(() => buildCandidates(parsedLines, duplicateMode), [parsedLines, duplicateMode]);
  const totalWeight = getTotalWeight(candidates);
  const duplicateLineCount = parsedLines.length - buildCandidates(parsedLines, 'unique').length;
  const hasCustomWeights = parsedLines.some((line) => line.explicitWeight);
  const legacyCinemaLineCount = useMemo(() => countLegacyCinemaLines(state.entries), [state.entries]);
  const existingKeys = useMemo(() => new Set(candidates.map((item) => item.key)), [candidates]);
  const wheelCandidates = spin ? spin.candidates : candidates;
  const history = useMemo(
    () => (state.history || []).filter((item) => item && typeof item === 'object' && typeof item.id === 'string'),
    [state.history],
  );
  const savedCount = history.filter((item) => item.saved).length;
  const unsavedCount = history.length - savedCount;

  const winnerCount = Math.max(1, parseCountInput(state.winnerCount, 1));
  const backupCount = Math.max(0, parseCountInput(state.backupCount, 0));
  const requestedTotal = winnerCount + backupCount;
  const normalShortage = state.drawMode === 'normal' && candidates.length > 0 && requestedTotal > candidates.length;

  const resultHidden = spinning && spin?.drawId === state.lastDrawId;
  const hasResult = !resultHidden && state.winners.length > 0;
  const winnerKey = hasResult && state.lastDrawMode === 'wheel' && state.drawMode === 'wheel' ? normalizeNameKey(state.winners[0]) : null;
  const highlightKey = winnerKey && candidates.some((item) => item.key === winnerKey) ? winnerKey : null;

  const [rotation, setRotation] = useState(() => {
    if (state.lastDrawMode !== 'wheel' || !state.winners[0]) return 0;
    return getRestingRotation(buildCandidates(parseEntries(state.entries), state.duplicateMode || 'weighted'), normalizeNameKey(state.winners[0]));
  });
  const rotationRef = useRef(rotation);

  // ---------------------------------------------------------------------------------------
  // Persistence + lifecycle
  // ---------------------------------------------------------------------------------------

  // Saved only when the state really differs from what is stored (opening the page never writes),
  // and never over a stored state that could not be read.
  const [stateUnreadable] = useState(isCekilisStateUnreadable);
  const lastSavedJsonRef = useRef<string | null>(null);
  if (lastSavedJsonRef.current === null) lastSavedJsonRef.current = JSON.stringify(state);
  useEffect(() => {
    if (stateUnreadable) return;
    const json = JSON.stringify(state);
    if (json === lastSavedJsonRef.current) return;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(CEKILIS_STATE_KEY);
    } catch {
      stored = null;
    }
    if (json !== stored) saveJson(CEKILIS_STATE_KEY, state);
    lastSavedJsonRef.current = json;
  }, [state, stateUnreadable]);
  useEffect(() => {
    if (stateUnreadable) showToast({ message: 'Kayıtlı çekiliş verisi okunamadı; korumak için bu sayfadaki değişiklikler kaydedilmiyor.', tone: 'error' });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unregister = registerCekilisLiveState((updater) => setState(updater));
    const timers = timersRef.current;
    return () => {
      const run = spinRunRef.current;
      if (run) {
        if (run.raf !== null) cancelAnimationFrame(run.raf);
        if (run.fallback !== null) window.clearTimeout(run.fallback);
        spinRunRef.current = null;
      }
      timers.forEach((timer) => window.clearTimeout(timer));
      unregister();
      // Queued "Geri al" updates now go straight to storage (the result itself was saved at spin start).
      setCekilisSpinActive(false);
      void audioContextRef.current?.close().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem(CEKILIS_SOUND_ENABLED_KEY, soundEnabled ? 'true' : 'false');
    } catch {
      // Preference is best-effort.
    }
  }, [soundEnabled]);

  const idleTickerText = hasResult && state.lastDrawMode === 'wheel' ? state.winners[0] : wheelCandidates.length >= 2 ? 'Çevirmeye hazır' : 'En az 2 katılımcı gerekli';
  // The ticker text is written imperatively during a spin (60 fps without React renders).
  useLayoutEffect(() => {
    if (!spinning && tickerRef.current) tickerRef.current.textContent = idleTickerText;
  }, [idleTickerText, spinning]);

  // ---------------------------------------------------------------------------------------
  // Sound
  // ---------------------------------------------------------------------------------------

  const playTone = useCallback((frequency: number, duration: number, volume: number, type: OscillatorType = 'square') => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) return;
      const context = audioContextRef.current || new AudioContextConstructor();
      audioContextRef.current = context;
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, context.currentTime);
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(volume, context.currentTime + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + duration + 0.02);
    } catch {
      // Audio is best-effort; browsers may block it.
    }
  }, []);

  const later = (callback: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(callback, ms));
  };

  const playWinSound = () => {
    playTone(740, 0.08, 0.06, 'triangle');
    later(() => playTone(930, 0.1, 0.055, 'triangle'), 90);
    later(() => playTone(1180, 0.18, 0.05, 'triangle'), 190);
  };

  // ---------------------------------------------------------------------------------------
  // Draws
  // ---------------------------------------------------------------------------------------

  const buildHistoryItem = (id: string, mode: 'normal' | 'wheel', winners: string[], backups: string[], entryCount: number, entriesSnapshot: string): CekilisHistoryItem => ({
    id,
    mode,
    createdAt: Date.now(),
    winners,
    backups,
    entryCount,
    duplicateMode,
    entriesSnapshot,
    saved: false,
  });

  /** Persists the result and its history entry at once (before any animation). */
  const commitDraw = (item: CekilisHistoryItem) => {
    setState((prev) => ({
      ...prev,
      drawMode: item.mode,
      winners: item.winners,
      backups: item.backups,
      wheelResult: item.winners.length ? `Kazanan: ${item.winners.join(', ')}` : null,
      lastDrawId: item.id,
      lastDrawMode: item.mode,
      lastDrawAt: item.createdAt,
      history: capHistory([item, ...(prev.history || [])]),
    }));
  };

  const runNormalDraw = (entriesText = state.entries) => {
    if (spinRunRef.current) return;
    const pool = buildCandidates(parseEntries(entriesText), duplicateMode);
    if (pool.length === 0) {
      showToast({ message: 'Önce katılımcı ekle.', tone: 'error' });
      return;
    }
    if (requestedTotal > pool.length) {
      showToast({ message: `${winnerCount} asıl + ${backupCount} yedek için en az ${requestedTotal} farklı isim gerekli (şu an ${pool.length}).`, tone: 'error' });
      return;
    }
    const chosen = pickWeightedUnique(pool, requestedTotal).map((item) => item.name);
    const item = buildHistoryItem(createDrawId(), 'normal', chosen.slice(0, winnerCount), chosen.slice(winnerCount), pool.length, entriesText);
    commitDraw(item);
    setRevealKey((value) => value + 1);
    setAnnouncement(`Kazanan: ${item.winners.join(', ')}${item.backups.length ? `. Yedek: ${item.backups.join(', ')}` : ''}`);
    playWinSound();
  };

  const finishSpin = (run: SpinRun) => {
    if (spinRunRef.current !== run) return;
    if (run.raf !== null) cancelAnimationFrame(run.raf);
    if (run.fallback !== null) window.clearTimeout(run.fallback);
    spinRunRef.current = null;
    rotationRef.current = run.to;
    if (faceRef.current) faceRef.current.style.transform = `rotate(${run.to}deg)`;
    setRotation(run.to);
    setSpin(null);
    setCelebrate((value) => value + 1);
    const winnerName = run.candidates[getSliceIndexAtRotation(run.to, run.slices)]?.name || '';
    setAnnouncement(`Çark durdu. Kazanan: ${winnerName}`);
    playWinSound();
    setCekilisSpinActive(false);
  };

  const spinFrame = (now: number) => {
    const run = spinRunRef.current;
    if (!run) return;
    const progress = Math.min(1, Math.max(0, (now - run.startedAt) / run.duration));
    const angle = run.from + ((run.to - run.from) * spinEasing(progress));
    if (faceRef.current) faceRef.current.style.transform = `rotate(${angle}deg)`;
    const index = getSliceIndexAtRotation(angle, run.slices);
    if (index !== run.lastIndex) {
      run.lastIndex = index;
      if (tickerRef.current) tickerRef.current.textContent = run.candidates[index]?.name || '';
      if (now - run.lastTickAt >= MIN_TICK_INTERVAL_MS) {
        run.lastTickAt = now;
        playTone(720 - (progress * 220) + ((index % 2) * 30), 0.022, Math.max(0.016, 0.04 - (progress * 0.02)));
      }
    }
    if (progress >= 1) finishSpin(run);
    else run.raf = requestAnimationFrame(spinFrame);
  };

  const spinWheel = (entriesText = state.entries) => {
    if (spinRunRef.current) return;
    const pool = buildCandidates(parseEntries(entriesText), duplicateMode);
    if (pool.length < 2) {
      showToast({ message: 'Çark için en az 2 farklı isim gerekli.', tone: 'error' });
      return;
    }
    const slices = computeWheelSlices(pool.map((item) => item.weight));
    // The winner is decided now and saved immediately; the animation only reveals it.
    const winnerIndex = pickWeightedIndex(pool.map((item) => item.weight));
    const reduced = prefersReducedMotion();
    const from = rotationRef.current;
    const { rotation: to } = computeSpinTarget(from, slices[winnerIndex], undefined, reduced ? 2 : CEKILIS_SPIN_EXTRA_TURNS);
    const item = buildHistoryItem(createDrawId(), 'wheel', [pool[winnerIndex].name], [], pool.length, entriesText);
    commitDraw(item);
    setCekilisSpinActive(true);
    setAnnouncement('Çark dönüyor…');
    const duration = reduced ? 1600 : CEKILIS_SPIN_DURATION_MS;
    const run: SpinRun = {
      drawId: item.id,
      candidates: pool,
      slices,
      from,
      to,
      startedAt: performance.now(),
      duration,
      lastIndex: -1,
      lastTickAt: 0,
      raf: null,
      fallback: null,
    };
    spinRunRef.current = run;
    setSpin({ drawId: item.id, candidates: pool });
    // Unlock audio inside the click gesture.
    if (soundEnabledRef.current) playTone(1, 0.001, 0.0001);
    run.raf = requestAnimationFrame(spinFrame);
    // Background tabs pause rAF; this guarantees the reveal.
    run.fallback = window.setTimeout(() => finishSpin(run), duration + 600);
  };

  const runPrimary = () => {
    if (state.drawMode === 'wheel') spinWheel();
    else runNormalDraw();
  };

  /** Removes every copy of the current winner(s) from the list, then draws again (undoable). */
  const removeWinnersAndRedraw = () => {
    if (spinRunRef.current || !state.winners.length) return;
    const keys = new Set(state.winners.map(normalizeNameKey));
    const before = state.entries;
    const removedLines = before.split('\n').filter((raw) => {
      const line = parseEntries(raw)[0];
      return line ? keys.has(line.key) : false;
    });
    const { text: after, removed } = removeNamesFromText(before, keys);
    if (!removed) {
      showToast({ message: 'Kazanan artık listede değil.', tone: 'info' });
      return;
    }
    setState((prev) => ({ ...prev, entries: after }));
    const label = state.winners.length === 1 ? `"${state.winners[0]}"` : `${state.winners.length} kazanan`;
    showToast({
      message: `${label} listeden çıkarıldı.`,
      action: {
        label: 'Geri al',
        onAction: () => updateCekilisState((prev) => {
          if (prev.entries === after) return { ...prev, entries: before };
          const restored = removedLines.filter((raw) => {
            const line = parseEntries(raw)[0];
            return line ? !parseEntries(prev.entries).some((existing) => existing.key === line.key) : false;
          });
          if (!restored.length) return prev;
          const base = prev.entries.replace(/\s+$/, '');
          return { ...prev, entries: base ? `${base}\n${restored.join('\n')}` : restored.join('\n') };
        }),
      },
    });
    const remaining = buildCandidates(parseEntries(after), duplicateMode);
    if (state.drawMode === 'wheel') {
      if (remaining.length >= 2) spinWheel(after);
      else showToast({ message: 'Tekrar çevirmek için en az 2 isim kalmalı.', tone: 'info' });
    } else if (remaining.length >= requestedTotal) {
      runNormalDraw(after);
    } else {
      setState((prev) => ({ ...prev, winners: [], backups: [], wheelResult: null }));
      showToast({ message: `Yeni çekiliş için ${requestedTotal} farklı isim gerekli; ${remaining.length} kaldı.`, tone: 'info' });
    }
  };

  const clearResult = () => {
    if (spinRunRef.current) return;
    setState((prev) => ({ ...prev, winners: [], backups: [], wheelResult: null, lastDrawId: undefined }));
  };

  const copyResult = async () => {
    try {
      await copyText(formatResultText(state));
      showToast({ message: 'Sonuç kopyalandı.', tone: 'success' });
    } catch {
      showToast({ message: 'Kopyalanamadı. Tarayıcı panoya erişime izin vermedi.', tone: 'error' });
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareResult = async () => {
    try {
      await navigator.share({ title: 'Çekiliş sonucu', text: formatResultText(state) });
    } catch {
      // Cancelled or unsupported; nothing to do.
    }
  };

  // ---------------------------------------------------------------------------------------
  // List editing
  // ---------------------------------------------------------------------------------------

  const exportEntries = async () => {
    const payload = state.entries.split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
    if (!payload) return;
    let copied = false;
    try {
      await copyText(payload);
      copied = true;
    } catch {
      copied = false;
    }
    try {
      downloadTextFile(`cekilis-listesi-${Date.now()}.txt`, payload);
      showToast({ message: copied ? 'Liste kopyalandı ve .txt olarak indirildi.' : 'Liste .txt olarak indirildi (kopyalanamadı).', tone: 'success' });
    } catch {
      showToast({ message: copied ? 'Liste kopyalandı (indirme başarısız).' : 'Liste dışa aktarılamadı.', tone: copied ? 'info' : 'error' });
    }
  };

  const clearList = () => {
    setClearMode(null);
    if (spinRunRef.current) return;
    const snapshot = { entries: state.entries, winners: state.winners, backups: state.backups, wheelResult: state.wheelResult, lastDrawId: state.lastDrawId };
    setState((prev) => ({ ...prev, entries: '', winners: [], backups: [], wheelResult: null, lastDrawId: undefined }));
    showToast({
      message: 'Katılımcı listesi temizlendi.',
      action: {
        label: 'Geri al',
        onAction: () => updateCekilisState((prev) => (prev.entries.trim() ? prev : { ...prev, ...snapshot })),
      },
    });
  };

  const setWeight = (key: string, weight: number) => {
    if (spinRunRef.current) return;
    const next = Math.min(CEKILIS_MAX_WEIGHT, Math.max(1, weight));
    setState((prev) => ({ ...prev, entries: setNameWeightInText(prev.entries, key, next) }));
  };

  const importCinema = (picks: CinemaImportPick[]) => {
    if (spinRunRef.current) return;
    const before = state.entries;
    const { text: after, added } = appendNamesToText(before, picks.map((pick) => pick.title));
    if (!added) {
      showToast({ message: 'Bu başlıkların hepsi zaten listede.', tone: 'info' });
      return;
    }
    const currentKeys = new Set(parseEntries(after).map((line) => line.key));
    setState((prev) => {
      const links: Record<string, string> = {};
      Object.entries(prev.cinemaLinks || {}).forEach(([key, id]) => { if (currentKeys.has(key)) links[key] = id; });
      picks.forEach((pick) => { links[normalizeNameKey(pick.title)] = pick.id; });
      return { ...prev, entries: after, cinemaLinks: links };
    });
    setShowCinemaImport(false);
    showToast({
      message: `${added} başlık listeye eklendi.`,
      tone: 'success',
      action: { label: 'Geri al', onAction: () => updateCekilisState((prev) => (prev.entries === after ? { ...prev, entries: before } : prev)) },
    });
  };

  /** Replaces the whole list with the filtered cinema titles (one tap for "pick tonight's film"); undoable. */
  const replaceWithCinema = (picks: CinemaImportPick[]) => {
    if (spinRunRef.current || picks.length === 0) return;
    const before = state.entries;
    const beforeLinks = state.cinemaLinks || {};
    const after = picks.map((pick) => pick.title).join('\n');
    const links: Record<string, string> = {};
    picks.forEach((pick) => { links[normalizeNameKey(pick.title)] = pick.id; });
    setState((prev) => ({ ...prev, entries: after, cinemaLinks: links }));
    setShowCinemaImport(false);
    showToast({
      message: `Liste ${picks.length} başlıkla değiştirildi.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => updateCekilisState((prev) => (prev.entries === after ? { ...prev, entries: before, cinemaLinks: beforeLinks } : prev)),
      },
    });
  };

  const simplifyLegacyLines = () => {
    if (spinRunRef.current) return;
    const before = state.entries;
    const after = simplifyLegacyCinemaLines(before);
    const titles = before.split('\n').map((line) => parseLegacyCinemaLine(line)?.title).filter((title): title is string => Boolean(title));
    setState((prev) => ({ ...prev, entries: after }));
    showToast({
      message: `${titles.length} sinema satırı sadeleştirildi.`,
      action: { label: 'Geri al', onAction: () => updateCekilisState((prev) => (prev.entries === after ? { ...prev, entries: before } : prev)) },
    });
  };

  // ---------------------------------------------------------------------------------------
  // History
  // ---------------------------------------------------------------------------------------

  const getHistoryEntries = (item: CekilisHistoryItem) => {
    const fallback = [...(item.winners || []), ...(item.backups || [])].filter(Boolean).join('\n');
    return item.entriesSnapshot?.trim() ? item.entriesSnapshot : fallback;
  };

  const restoreHistoryEntries = (item: CekilisHistoryItem) => {
    setPendingRestoreItem(null);
    if (spinRunRef.current) return;
    const entries = getHistoryEntries(item);
    if (!entries) return;
    const snapshot = { entries: state.entries, winners: state.winners, backups: state.backups, wheelResult: state.wheelResult, lastDrawId: state.lastDrawId, drawMode: state.drawMode };
    setState((prev) => ({ ...prev, drawMode: item.mode === 'wheel' ? 'wheel' : 'normal', entries, winners: [], backups: [], wheelResult: null, lastDrawId: undefined }));
    showToast({
      message: 'Çekilişin katılımcı listesi geri yüklendi.',
      action: { label: 'Geri al', onAction: () => updateCekilisState((prev) => (prev.entries === entries ? { ...prev, ...snapshot } : prev)) },
    });
  };

  const requestRestore = (item: CekilisHistoryItem) => {
    const entries = getHistoryEntries(item);
    if (!entries) return;
    if (state.entries.trim() && state.entries.trim() !== entries.trim()) {
      setPendingRestoreItem(item);
      return;
    }
    restoreHistoryEntries(item);
  };

  const toggleSaved = (id: string) => {
    setState((prev) => ({ ...prev, history: (prev.history || []).map((item) => (item.id === id ? { ...item, saved: !item.saved } : item)) }));
  };

  const renameHistoryItem = (id: string, label: string) => {
    const clean = label.replace(/\s+/g, ' ').trim().slice(0, 60);
    setState((prev) => ({
      ...prev,
      history: (prev.history || []).map((item) => {
        if (item.id !== id) return item;
        if (!clean) {
          const { label: _removed, ...rest } = item;
          void _removed;
          return rest;
        }
        // Naming a draw also saves it, so it is not pruned automatically.
        return { ...item, label: clean, saved: true };
      }),
    }));
  };

  const restoreHistoryItems = (items: CekilisHistoryItem[]) => updateCekilisState((prev) => {
    const current = prev.history || [];
    const ids = new Set(current.map((item) => item.id));
    const missing = items.filter((item) => !ids.has(item.id));
    if (!missing.length) return prev;
    return { ...prev, history: capHistory([...current, ...missing]) };
  });

  const deleteHistoryItem = (id: string) => {
    const removed = history.filter((item) => item.id === id);
    setState((prev) => ({ ...prev, history: (prev.history || []).filter((item) => item.id !== id) }));
    if (removed.length) showToast({ message: 'Çekiliş geçmişten silindi.', action: { label: 'Geri al', onAction: () => restoreHistoryItems(removed) } });
  };

  const clearUnsavedHistory = () => {
    const removed = history.filter((item) => !item.saved && item.id !== spin?.drawId);
    if (!removed.length) return;
    const removedIds = new Set(removed.map((item) => item.id));
    setState((prev) => ({ ...prev, history: (prev.history || []).filter((item) => !removedIds.has(item.id)) }));
    showToast({ message: `${removed.length} kayıtsız çekiliş temizlendi.`, action: { label: 'Geri al', onAction: () => restoreHistoryItems(removed) } });
  };

  // ---------------------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------------------

  const setCount = (field: 'winnerCount' | 'backupCount', value: number) => {
    const min = field === 'winnerCount' ? 1 : 0;
    const max = Math.max(min, 99);
    setState((prev) => ({ ...prev, [field]: String(Math.min(max, Math.max(min, value))) }));
  };

  const primaryLabel = state.drawMode === 'wheel' ? (spinning ? 'Çark dönüyor…' : 'Çarkı Çevir') : 'Çekilişi Yap';
  const primaryDisabled = spinning || (state.drawMode === 'wheel' ? candidates.length < 2 : candidates.length === 0 || normalShortage);
  const duplicateHelp = duplicateMode === 'weighted'
    ? 'Aynı isim birden çok satırdaysa her satır +1 şans sayılır. Kimse iki kez kazanamaz.'
    : 'Aynı isim kaç kez yazılırsa yazılsın tek kişi, tek şans sayılır.';

  return (
    <section className="ck-page">
      <div className="ck-sr-only" role="status" aria-live="polite">{announcement}</div>
      <div className="ck-layout">
        {/* ----------------------------------------------------------------- Katılımcılar */}
        <div className="card ck-card ck-participants" role="region" aria-labelledby="ck-participants-title">
          <div className="ck-card-head">
            <h2 className="ck-card-title" id="ck-participants-title">
              <span className="card-title-icon"><ToolIcon name="draw" className="tool-icon" /></span>
              <span>Katılımcılar</span>
              <span className="home-count-badge" aria-label={`${candidates.length} kişi`}>{candidates.length}</span>
            </h2>
            <div className="ck-card-actions">
              <button type="button" className="home-icon-btn" onClick={() => { void exportEntries(); }} disabled={!parsedLines.length} aria-label="Listeyi dışa aktar" title="Listeyi kopyala ve .txt indir">
                <ToolIcon name="archive" className="tool-icon" />
              </button>
              <button type="button" className="home-icon-btn subtle-danger" onClick={() => setClearMode('list')} disabled={!state.entries.trim() || spinning} aria-label="Listeyi temizle" title="Listeyi temizle">
                <ToolIcon name="trash" className="tool-icon" />
              </button>
            </div>
          </div>

          {/* The most used source: one big entry point instead of a small pill in the header. */}
          {showCinemaImport ? (
            <CekilisCinemaImport
              existingKeys={existingKeys}
              hasEntries={parsedLines.length > 0}
              disabled={spinning}
              onImport={importCinema}
              onReplace={replaceWithCinema}
              onClose={() => setShowCinemaImport(false)}
            />
          ) : (
            <button type="button" className="ck-import-cta" onClick={() => setShowCinemaImport(true)} disabled={spinning} aria-expanded={false}>
              <span className="ck-import-cta-icon" aria-hidden="true"><ToolIcon name="movie" className="tool-icon" /></span>
              <span className="ck-import-cta-copy">
                <strong>Sinemadan aktar</strong>
                <small>İzleyeceğim listenden film ya da dizi ekle; türe ve süreye göre süz.</small>
              </span>
              <span className="ck-import-cta-arrow" aria-hidden="true">›</span>
            </button>
          )}

          {legacyCinemaLineCount > 0 ? (
            <div className="ck-notice">
              <span>{legacyCinemaLineCount} satır eski sinema biçiminde (ör. "Başlık [Film] (2014) - Tür • IMDb"). Çarkta sadece başlık görünmesi için sadeleştir.</span>
              <button type="button" className="secondary-btn home-btn slim" onClick={simplifyLegacyLines} disabled={spinning}>Sadece başlık</button>
            </div>
          ) : null}

          <div className="ck-segmented small" role="radiogroup" aria-label="Liste görünümü">
            <button type="button" role="radio" aria-checked={entriesView === 'list'} className={entriesView === 'list' ? 'active' : ''} onClick={() => setEntriesView('list')}>Liste</button>
            <button type="button" role="radio" aria-checked={entriesView === 'weights'} className={entriesView === 'weights' ? 'active' : ''} onClick={() => setEntriesView('weights')}>
              Ağırlıklar ve şans
            </button>
          </div>

          {entriesView === 'list' ? (
            <>
              <textarea
                className="editor ck-entries"
                value={state.entries}
                readOnly={spinning}
                aria-readonly={spinning}
                aria-label="Katılımcı listesi, her satıra bir isim"
                onChange={(event) => { if (!spinRunRef.current) setState((prev) => ({ ...prev, entries: event.target.value })); }}
                placeholder={'Her satıra bir isim\nAli\nAyşe x2\nMehmet | 3'}
                spellCheck={false}
              />
              <div className="ck-list-meta">
                <span><strong>{parsedLines.length}</strong> satır</span>
                <span><strong>{candidates.length}</strong> kişi</span>
                {duplicateLineCount > 0 ? <span className="ck-meta-warn"><strong>{duplicateLineCount}</strong> tekrar</span> : null}
                {hasCustomWeights ? <span>özel ağırlık var</span> : null}
              </div>
              <div className="ck-setting-row">
                <span className="ck-count-label">Tekrarlanan isimler</span>
                <div className="ck-segmented small" role="radiogroup" aria-label="Tekrarlanan isimler">
                  <button type="button" role="radio" aria-checked={duplicateMode === 'weighted'} className={duplicateMode === 'weighted' ? 'active' : ''} disabled={spinning} onClick={() => setState((prev) => ({ ...prev, duplicateMode: 'weighted' }))}>Ekstra hak</button>
                  <button type="button" role="radio" aria-checked={duplicateMode === 'unique'} className={duplicateMode === 'unique' ? 'active' : ''} disabled={spinning} onClick={() => setState((prev) => ({ ...prev, duplicateMode: 'unique' }))}>Tek kişi say</button>
                </div>
              </div>
              <p className="ck-hint">
                {duplicateHelp} Ağırlık vermek için <code>Ali x3</code> veya <code>Ali | 3</code> yaz.
              </p>
            </>
          ) : (
            <div className="ck-weights">
              {candidates.length === 0 ? <p className="muted ck-empty-line">Listede isim yok.</p> : null}
              {candidates.length > 0 ? (
                <ul className="ck-weight-list">
                  {candidates.map((candidate) => {
                    const percent = totalWeight ? (candidate.weight / totalWeight) * 100 : 0;
                    return (
                      <li key={candidate.key} className="ck-weight-row">
                        <div className="ck-weight-name">
                          <span title={candidate.name}>{candidate.name}</span>
                          {candidate.lineCount > 1 ? <small>{candidate.lineCount} satır</small> : null}
                        </div>
                        <div className="ck-weight-bar" aria-hidden="true"><span style={{ width: `${Math.max(2, percent)}%` }} /></div>
                        <span className="ck-weight-percent">%{formatChancePercent(candidate.weight, totalWeight)}</span>
                        <div className="ck-stepper" role="group" aria-label={`${candidate.name} ağırlığı`}>
                          <button type="button" onClick={() => setWeight(candidate.key, candidate.weight - 1)} disabled={spinning || candidate.weight <= 1} aria-label={`${candidate.name} ağırlığını azalt`}>−</button>
                          <span aria-live="polite">{candidate.weight}</span>
                          <button type="button" onClick={() => setWeight(candidate.key, candidate.weight + 1)} disabled={spinning || candidate.weight >= CEKILIS_MAX_WEIGHT} aria-label={`${candidate.name} ağırlığını artır`}>+</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <p className="ck-hint">Yüzde, tek çekimde kazanma şansıdır. Ağırlığı değiştirmek o ismin tekrar satırlarını tek satırda birleştirir (ör. <code>Ali x3</code>).</p>
            </div>
          )}
        </div>

        {/* ----------------------------------------------------------------- Çekiliş */}
        <div className="card ck-card ck-draw" role="region" aria-labelledby="ck-draw-title">
          <div className="ck-card-head">
            <h2 className="ck-card-title" id="ck-draw-title">
              <span className="card-title-icon"><ToolIcon name="spark" className="tool-icon" /></span>
              <span>Çekiliş</span>
            </h2>
            <div className="ck-card-actions">
              <button
                type="button"
                className={soundEnabled ? 'home-pill active' : 'home-pill'}
                aria-pressed={soundEnabled}
                onClick={() => setSoundEnabled((value) => !value)}
                title="Çekiliş sesleri"
              >
                <ToolIcon name="volume" className="tool-icon" /> {soundEnabled ? 'Ses açık' : 'Ses kapalı'}
              </button>
            </div>
          </div>

          <div className="ck-segmented" role="radiogroup" aria-label="Çekiliş modu">
            {(['wheel', 'normal'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={state.drawMode === mode}
                className={state.drawMode === mode ? 'active' : ''}
                disabled={spinning}
                onClick={() => setState((prev) => ({ ...prev, drawMode: mode }))}
              >
                {mode === 'normal' ? 'Normal çekiliş' : 'Çark'}
              </button>
            ))}
          </div>

          {state.drawMode === 'normal' ? (
          <div className="ck-settings">
              <div className="ck-settings-counts">
                {([['winnerCount', 'Asıl', winnerCount, 1], ['backupCount', 'Yedek', backupCount, 0]] as const).map(([field, label, value, min]) => (
                  <div key={field} className="ck-count">
                    <span className="ck-count-label" id={`ck-${field}`}>{label}</span>
                    <div className="ck-stepper" role="group" aria-labelledby={`ck-${field}`}>
                      <button type="button" onClick={() => setCount(field, value - 1)} disabled={spinning || value <= min} aria-label={`${label} sayısını azalt`}>−</button>
                      <input
                        inputMode="numeric"
                        aria-label={`${label} sayısı`}
                        value={state[field]}
                        disabled={spinning}
                        onChange={(event) => setState((prev) => ({ ...prev, [field]: event.target.value.replace(/[^\d]/g, '').slice(0, 2) }))}
                        onBlur={() => setCount(field, parseCountInput(state[field], min))}
                      />
                      <button type="button" onClick={() => setCount(field, value + 1)} disabled={spinning || value >= 99} aria-label={`${label} sayısını artır`}>+</button>
                    </div>
                  </div>
                ))}
              </div>
            {normalShortage ? (
              <p className="ck-warning" role="alert">{requestedTotal} kişi seçmek için en az {requestedTotal} farklı isim gerekli; listede {candidates.length} var.</p>
            ) : null}
          </div>
          ) : null}

          {state.drawMode === 'wheel' ? (
            <div className="ck-stage">
              <div className={spinning ? 'ck-ticker is-live' : hasResult && state.lastDrawMode === 'wheel' ? 'ck-ticker is-winner' : 'ck-ticker'} aria-hidden="true">
                <span ref={tickerRef} className="ck-ticker-text" />
              </div>
              <div className="ck-wheel-wrap">
                {wheelCandidates.length > 0 ? (
                  <CekilisWheel
                    candidates={wheelCandidates}
                    rotation={rotation}
                    faceRef={faceRef}
                    highlightKey={spinning ? null : highlightKey}
                    spinning={spinning}
                    canSpin={wheelCandidates.length >= 2}
                    onSpin={() => spinWheel()}
                  />
                ) : (
                  <div className="ck-wheel-empty">Çark için listeye en az 2 isim ekle.</div>
                )}
                {celebrate > 0 && !spinning && hasResult ? (
                  <div key={celebrate} className="ck-confetti" aria-hidden="true">
                    {Array.from({ length: 28 }).map((_, index) => (
                      <span key={index} style={{ '--ck-x': `${(index * 37) % 100}%`, '--ck-d': `${(index % 7) * 0.06}s`, '--ck-r': `${(index * 47) % 360}deg` } as CSSProperties} />
                    ))}
                  </div>
                ) : null}
              </div>
              {wheelCandidates.length > CEKILIS_LABELED_SLICE_LIMIT ? (
                <p className="ck-hint ck-center">{wheelCandidates.length} isim var; dilimler etiketsiz, ibrenin üstündeki isim o an geçen dilimi gösterir.</p>
              ) : null}
            </div>
          ) : null}

          <button type="button" className="primary-btn ck-primary" onClick={runPrimary} disabled={primaryDisabled} aria-busy={spinning}>
            {primaryLabel}
          </button>

          <div className={hasResult ? 'ck-result has-result' : 'ck-result'} aria-live="off">
            {resultHidden ? (
              <p className="ck-result-empty">Çark dönüyor… Sonuç kaydedildi, durunca görünecek.</p>
            ) : hasResult ? (
              <div key={revealKey} className="ck-result-body">
                <div className="ck-result-head">
                  <span className="ck-result-kicker">{state.winners.length > 1 ? 'Kazananlar' : 'Kazanan'}</span>
                  <span className="ck-result-meta">
                    {state.lastDrawMode === 'wheel' ? 'Çark' : 'Normal çekiliş'}
                    {state.lastDrawAt ? ` · ${new Date(state.lastDrawAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </span>
                </div>
                <ol className={state.winners.length > 1 ? 'ck-result-list multi' : 'ck-result-list'}>
                  {state.winners.map((name, index) => <li key={`${name}-${index}`} style={{ animationDelay: `${index * 70}ms` }}>{name}</li>)}
                </ol>
                {state.backups.length ? (
                  <div className="ck-result-backups">
                    <span className="ck-result-kicker">Yedekler</span>
                    <ol>{state.backups.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}</ol>
                  </div>
                ) : null}
                <div className="ck-result-actions">
                  <button type="button" className="primary-btn home-btn" onClick={removeWinnersAndRedraw} disabled={spinning}>
                    {state.winners.length > 1 ? 'Kazananları çıkar, tekrar çek' : state.lastDrawMode === 'wheel' ? 'Çıkar ve tekrar çevir' : 'Kazananı çıkar, tekrar çek'}
                  </button>
                  <button type="button" className="secondary-btn home-btn" onClick={() => { void copyResult(); }}>Kopyala</button>
                  {canShare ? <button type="button" className="secondary-btn home-btn" onClick={() => { void shareResult(); }}>Paylaş</button> : null}
                  <button type="button" className="home-text-btn" onClick={clearResult} disabled={spinning}>Sonucu temizle</button>
                </div>
              </div>
            ) : (
              <p className="ck-result-empty">
                {candidates.length === 0
                  ? 'Başlamak için soldaki listeye isim ekle.'
                  : state.drawMode === 'wheel'
                    ? 'Çarkı çevir; ibre kazananın diliminde durur.'
                    : `${candidates.length} kişi arasından ${winnerCount} asıl${backupCount ? ` ve ${backupCount} yedek` : ''} seçilecek.`}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------- Geçmiş */}
      <div className="card ck-card ck-history" role="region" aria-labelledby="ck-history-title">
        <div className="ck-card-head">
          <h2 className="ck-card-title" id="ck-history-title">
            <span className="card-title-icon"><ToolIcon name="clock" className="tool-icon" /></span>
            <span>Geçmiş</span>
            {savedCount ? <span className="home-count-badge" title="Kayıtlı çekilişler">{savedCount} kayıtlı</span> : null}
          </h2>
          <div className="ck-card-actions">
            <button type="button" className="home-text-btn" onClick={clearUnsavedHistory} disabled={unsavedCount === 0 || spinning}>Kayıtsızları temizle</button>
          </div>
        </div>
        <CekilisHistoryList
          history={history}
          hiddenId={resultHidden ? spin?.drawId ?? null : null}
          locked={spinning}
          onRestore={requestRestore}
          onToggleSaved={toggleSaved}
          onRename={renameHistoryItem}
          onDelete={deleteHistoryItem}
        />
        <p className="ck-hint">Son 10 kayıtsız çekiliş tutulur; kaydettiğin veya adlandırdığın çekilişler silinene kadar kalır (toplam en fazla 50).</p>
      </div>

      <Modal
        open={clearMode === 'list'}
        title="Liste temizlensin mi?"
        onClose={() => setClearMode(null)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setClearMode(null)}>Vazgeç</button>
            <button type="button" className="danger-btn" onClick={clearList}>Temizle</button>
          </>
        }
      >
        <p className="muted">Katılımcı listesi ve ekrandaki sonuç temizlenir. Geçmiş ve ayarlar korunur; bildirimdeki “Geri al” ile geri getirebilirsin.</p>
      </Modal>

      <Modal
        open={pendingRestoreItem !== null}
        title="Katılımcı listesi değiştirilsin mi?"
        onClose={() => setPendingRestoreItem(null)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setPendingRestoreItem(null)}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={() => { if (pendingRestoreItem) restoreHistoryEntries(pendingRestoreItem); }}>Listeyi değiştir</button>
          </>
        }
      >
        <p className="muted">Mevcut {parsedLines.length} satırlık liste, seçilen çekilişin listesiyle değiştirilecek. “Geri al” ile dönebilirsin; geçmiş korunur.</p>
      </Modal>
    </section>
  );
}
