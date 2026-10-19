import { useCallback, useEffect, useRef, useState } from 'react';
import { buildSpeechChunks, getWordRangeAt, type SpeechChunk } from './ttsCore';

export type WebSpeechStatus = 'idle' | 'starting' | 'speaking' | 'paused';

export type WebSpeechConfig = {
  getText: () => string;
  getRate: () => number;
  /** Ordered voice candidates; `undefined` means "browser default". */
  getVoiceCandidates: () => Array<SpeechSynthesisVoice | undefined>;
  getFallbackLang: () => string;
  /** Word-level progress (offset into the original text). The caller throttles persistence. */
  onProgress: (position: number) => void;
  /** Reading reached the end of the text. */
  onFinished: () => void;
  onFailed: (message: string) => void;
};

const START_DELAY_MS = 150;
const START_GUARD_MS = 1300;
const BOUNDARY_GUARD_MS = 1800;
const KEEP_ALIVE_MS = 800;

/** Chrome cuts long utterances (~15 s) with network voices: keep chunks short and sentence aligned. */
const getChunkLength = (rate: number) => Math.max(120, Math.min(400, Math.round(200 * rate)));

export const isWebSpeechSupported = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/**
 * Web Speech player. Pause is implemented as cancel + remembered word position (resume restarts from that
 * word): `speechSynthesis.pause()` is broken on Chrome/Android and drops utterances elsewhere.
 * Every session has an id so late callbacks fired by cancel() are ignored.
 */
export function useWebSpeech(config: WebSpeechConfig) {
  const supported = isWebSpeechSupported();
  const configRef = useRef(config);
  configRef.current = config;

  const [status, setStatus] = useState<WebSpeechStatus>('idle');
  const [currentRange, setCurrentRange] = useState<{ start: number; end: number } | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [chunkInfo, setChunkInfo] = useState({ index: 0, total: 0 });

  const statusRef = useRef<WebSpeechStatus>('idle');
  const sessionRef = useRef(0);
  const chunksRef = useRef<SpeechChunk[]>([]);
  const positionRef = useRef(0);
  const timersRef = useRef<Set<number>>(new Set());
  const keepAliveRef = useRef<number | null>(null);
  const backgroundPendingRef = useRef(false);
  const mountedRef = useRef(true);

  const updateStatus = useCallback((next: WebSpeechStatus) => {
    statusRef.current = next;
    if (mountedRef.current) setStatus(next);
  }, []);

  const later = (callback: () => void, delay: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      callback();
    }, delay);
    timersRef.current.add(id);
    return id;
  };

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current.clear();
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
  };

  // Voices load asynchronously (and sometimes never fire voiceschanged).
  useEffect(() => {
    if (!supported) return undefined;
    let attempts = 0;
    const loadVoices = () => {
      const next = window.speechSynthesis.getVoices();
      if (next.length > 0 && mountedRef.current) setVoices(next);
    };
    loadVoices();
    const poll = window.setInterval(() => {
      attempts += 1;
      loadVoices();
      if (window.speechSynthesis.getVoices().length > 0 || attempts >= 12) window.clearInterval(poll);
    }, 250);
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.clearInterval(poll);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [supported]);

  const cancelSynth = () => {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  };

  /** End of text for this session: back to idle and report "finished" (once per session). */
  const finishSession = useCallback((session: number) => {
    if (session !== sessionRef.current) return;
    sessionRef.current += 1;
    clearTimers();
    positionRef.current = 0;
    if (mountedRef.current) setCurrentRange(null);
    updateStatus('idle');
    configRef.current.onFinished();
    // clearTimers only touches refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateStatus]);

  const speakChunk = useCallback((session: number, index: number, candidateIndex: number) => {
    if (session !== sessionRef.current) return;
    const chunk = chunksRef.current[index];
    if (!chunk) {
      // Nothing left to read (e.g. the last chunk failed): never stay in "speaking".
      finishSession(session);
      return;
    }
    const candidates = configRef.current.getVoiceCandidates();
    const voice = candidates[Math.min(candidateIndex, Math.max(candidates.length - 1, 0))];
    const hasMoreCandidates = candidateIndex < candidates.length - 1;
    const utterance = new SpeechSynthesisUtterance(chunk.text);
    utterance.rate = configRef.current.getRate();
    utterance.pitch = 1;
    utterance.volume = 1;
    utterance.lang = voice?.lang || configRef.current.getFallbackLang();
    if (voice) utterance.voice = voice;
    let started = false;
    let gotBoundary = false;
    // Set before we cancel this utterance ourselves, so its own error/end callbacks are ignored.
    let abandoned = false;
    const isStale = () => abandoned || session !== sessionRef.current;
    if (mountedRef.current) setChunkInfo({ index, total: chunksRef.current.length });

    const tryNextCandidate = () => {
      if (isStale()) return false;
      if (!hasMoreCandidates) return false;
      abandoned = true;
      cancelSynth();
      later(() => speakChunk(session, index, candidateIndex + 1), START_DELAY_MS);
      return true;
    };

    const fail = () => {
      if (isStale()) return;
      sessionRef.current += 1;
      clearTimers();
      cancelSynth();
      updateStatus('paused');
      configRef.current.onFailed('Metin okuma başlatılamadı. Tarayıcının ses ayarını veya seçili sesi kontrol edin.');
    };

    utterance.onstart = () => {
      if (isStale()) return;
      started = true;
      updateStatus('speaking');
      if (keepAliveRef.current === null) {
        keepAliveRef.current = window.setInterval(() => {
          if (statusRef.current !== 'speaking') return;
          try {
            window.speechSynthesis.resume();
          } catch {
            // ignore
          }
        }, KEEP_ALIVE_MS);
      }
      later(() => {
        if (isStale() || gotBoundary) return;
        const synth = window.speechSynthesis;
        if (!synth.speaking && !synth.pending) {
          if (!tryNextCandidate()) fail();
        }
      }, BOUNDARY_GUARD_MS);
    };

    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (isStale()) return;
      if (event.name && event.name !== 'word') return;
      gotBoundary = true;
      const text = configRef.current.getText();
      const position = Math.min(chunk.end, chunk.start + Math.max(0, event.charIndex || 0));
      const range = getWordRangeAt(text, position);
      positionRef.current = range ? range.start : position;
      if (mountedRef.current) setCurrentRange(range);
      configRef.current.onProgress(positionRef.current);
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (isStale()) return;
      const code = String(event.error || '').toLowerCase();
      if (code === 'interrupted' || code === 'canceled') {
        // Interrupted from outside (another tab/app, or a mobile browser in the background): keep the position.
        if (typeof document !== 'undefined' && document.hidden) backgroundPendingRef.current = true;
        sessionRef.current += 1;
        clearTimers();
        updateStatus('paused');
        return;
      }
      if (!started && tryNextCandidate()) return;
      if (started) {
        // Mid-text failure: keep the position and continue with the next chunk once. This utterance
        // is abandoned first, so a late onend for it can never start a second reading chain.
        abandoned = true;
        const next = chunksRef.current[index + 1];
        if (!next) {
          finishSession(session);
          return;
        }
        positionRef.current = next.start;
        configRef.current.onProgress(next.start);
        later(() => speakChunk(session, index + 1, candidateIndex), 60);
        return;
      }
      fail();
    };

    utterance.onend = () => {
      if (isStale()) return;
      if (!started) {
        // Some engines end silently when the voice is unusable.
        if (tryNextCandidate()) return;
      }
      abandoned = true;
      const next = chunksRef.current[index + 1];
      if (next) {
        positionRef.current = next.start;
        configRef.current.onProgress(next.start);
        later(() => speakChunk(session, index + 1, candidateIndex), 30);
        return;
      }
      finishSession(session);
    };

    const synth = window.speechSynthesis;
    try {
      synth.resume();
      synth.speak(utterance);
    } catch {
      if (!tryNextCandidate()) fail();
      return;
    }
    later(() => {
      if (isStale() || started) return;
      if (synth.speaking || synth.pending) return;
      if (!tryNextCandidate()) fail();
    }, START_GUARD_MS);
  }, [finishSession, updateStatus]);

  /** Starts (or restarts) reading at `position` (offset into the original text). */
  const start = useCallback((position: number) => {
    if (!supported) return false;
    const text = configRef.current.getText();
    if (!text.trim()) return false;
    sessionRef.current += 1;
    const session = sessionRef.current;
    clearTimers();
    cancelSynth();
    backgroundPendingRef.current = false;
    const safePosition = position >= 0 && position < text.length ? position : 0;
    const chunks = buildSpeechChunks(text, safePosition, getChunkLength(configRef.current.getRate()));
    if (!chunks.length) {
      updateStatus('idle');
      return false;
    }
    chunksRef.current = chunks;
    positionRef.current = chunks[0].start;
    const range = getWordRangeAt(text, chunks[0].start);
    if (mountedRef.current) setCurrentRange(range);
    updateStatus('starting');
    later(() => speakChunk(session, 0, 0), START_DELAY_MS);
    return true;
  }, [speakChunk, supported, updateStatus]);

  /** Stops speech but keeps the position; status becomes 'paused' (or 'idle' when `toIdle`). */
  const halt = useCallback((toIdle: boolean) => {
    sessionRef.current += 1;
    clearTimers();
    backgroundPendingRef.current = false;
    if (supported) cancelSynth();
    updateStatus(toIdle ? 'idle' : 'paused');
    if (toIdle && mountedRef.current) setCurrentRange(null);
    return positionRef.current;
  }, [supported, updateStatus]);

  const pause = useCallback(() => halt(false), [halt]);
  const stop = useCallback(() => halt(true), [halt]);

  /** Re-applies rate/voice immediately by restarting from the current word. */
  const restartIfActive = useCallback(() => {
    if (statusRef.current === 'speaking' || statusRef.current === 'starting') {
      start(positionRef.current);
    }
  }, [start]);

  const setPosition = useCallback((position: number) => {
    positionRef.current = position;
  }, []);

  /** Short sample with a specific voice; only when nothing is being read. */
  const preview = useCallback((voice: SpeechSynthesisVoice, sample: string, rate: number) => {
    if (!supported) return;
    if (statusRef.current === 'speaking' || statusRef.current === 'starting') return;
    cancelSynth();
    const utterance = new SpeechSynthesisUtterance(sample);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = rate;
    window.setTimeout(() => {
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        // ignore
      }
    }, 80);
  }, [supported]);

  // Resume after a background interruption once the tab is visible again.
  useEffect(() => {
    if (!supported) return undefined;
    const handleVisible = () => {
      if (document.hidden) return;
      if (backgroundPendingRef.current) {
        backgroundPendingRef.current = false;
        start(positionRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);
    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
    };
  }, [start, supported]);

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      sessionRef.current += 1;
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      if (keepAliveRef.current !== null) window.clearInterval(keepAliveRef.current);
      if (isWebSpeechSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    supported,
    voices,
    status,
    currentRange,
    chunkInfo,
    positionRef,
    start,
    pause,
    stop,
    restartIfActive,
    setPosition,
    preview,
  };
}
