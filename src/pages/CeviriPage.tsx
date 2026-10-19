import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ToolIcon, DEEPL_TRANSLATE_URL, LEARNED_WORDS_KEY, RECENT_SEARCHES_KEY, loadJson, saveJson, copyText, fetchWithWorkerAuth,
} from '../app/shared';
import { isStoredArrayUnreadable, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import {
  addRecentSearch, filterLearnedWords, getEnglishSide, guessDirection, detectDirectionFromText, isSameLearnedPair,
  normalizeLearnedWords, normalizeRecentSearches, sortLearnedWords, applyQuizAnswer,
  type LearnedSort, type LearnedWord, type RecentSearch, type TranslationDir,
} from './ceviri/learnedWords';
import { canSpeak, speakText } from './ceviri/speech';
import { CeviriQuiz } from './ceviri/CeviriQuiz';

/** Device-local hand-off from other pages (e.g. Metin Analizi): text to translate on open. */
const HANDOFF_KEY = '@Handoff:ceviriText';

const readHandoffText = (): string => {
  try {
    const raw = localStorage.getItem(HANDOFF_KEY);
    if (raw === null) return '';
    localStorage.removeItem(HANDOFF_KEY);
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'string') return parsed.trim();
      if (parsed && typeof parsed === 'object' && typeof (parsed as { text?: unknown }).text === 'string') {
        return String((parsed as { text: string }).text).trim();
      }
    } catch {
      // Plain (non-JSON) text.
    }
    return raw.trim();
  } catch {
    return '';
  }
};

const SORT_OPTIONS: { value: LearnedSort; label: string }[] = [
  { value: 'newest', label: 'Yeni' },
  { value: 'oldest', label: 'Eski' },
  { value: 'alpha', label: 'A–Z' },
  { value: 'hardest', label: 'Zorlar' },
];

const dirLabel = (direction: TranslationDir) => (direction === 'en2tr' ? 'EN → TR' : 'TR → EN');

export function CeviriPage() {
  const { showToast } = useToast();
  const [learnedQuery, setLearnedQuery] = useState('');
  const [learnedSort, setLearnedSort] = useState<LearnedSort>('newest');
  const [recentQuery, setRecentQuery] = useState('');
  // Text/direction of the result currently shown, so Enter can save it without a second request.
  const [resultSource, setResultSource] = useState<{ text: string; direction: TranslationDir } | null>(null);
  const resultSourceRef = useRef(resultSource);
  resultSourceRef.current = resultSource;
  // Request id whose result should also be saved to "Son Aramalar" (Enter pressed while it was in flight).
  const explicitSaveRequestIdRef = useRef<number | null>(null);
  const [input, setInput] = useState('');
  const [direction, setDirection] = useState<TranslationDir>('en2tr');
  const [autoDetect, setAutoDetect] = useState(true);
  // Set when the user picked the direction by hand; auto-detect then waits until the input is cleared.
  const manualDirectionRef = useRef(false);
  const [result, setResult] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  // Read once: lists, whether the normalizer repaired them, and whether the stored value is unreadable.
  const [initialLists] = useState(() => {
    const learned = normalizeLearnedWords(loadJson<unknown>(LEARNED_WORDS_KEY, []));
    const recent = normalizeRecentSearches(loadJson<unknown>(RECENT_SEARCHES_KEY, []));
    return {
      learned,
      recent,
      learnedUnreadable: isStoredArrayUnreadable(LEARNED_WORDS_KEY),
      recentUnreadable: isStoredArrayUnreadable(RECENT_SEARCHES_KEY),
    };
  });
  const [learnedWords, setLearnedWords] = useState<LearnedWord[]>(initialLists.learned.words);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(initialLists.recent.items);
  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const autoTranslateTimeoutRef = useRef<number | null>(null);
  const translateRequestIdRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Written after a real change (or once when the normalizer repaired the stored copy), never just
  // because the page opened, and never over a stored value that could not be read.
  const markLearnedSaved = usePersistOnChange(LEARNED_WORDS_KEY, learnedWords, initialLists.learnedUnreadable, initialLists.learned.changed);
  const markRecentSaved = usePersistOnChange(RECENT_SEARCHES_KEY, recentSearches, initialLists.recentUnreadable, initialLists.recent.changed);

  // An undo applied from storage after this page instance was replaced: reload the live lists.
  useStorageRestoreListener([LEARNED_WORDS_KEY, RECENT_SEARCHES_KEY], (keys) => {
    if (keys.includes(LEARNED_WORDS_KEY)) {
      const next = normalizeLearnedWords(loadJson<unknown>(LEARNED_WORDS_KEY, [])).words;
      markLearnedSaved(next);
      setLearnedWords(next);
    }
    if (keys.includes(RECENT_SEARCHES_KEY)) {
      const next = normalizeRecentSearches(loadJson<unknown>(RECENT_SEARCHES_KEY, [])).items;
      markRecentSaved(next);
      setRecentSearches(next);
    }
  });

  /** Undo target: live state while this page is mounted, otherwise storage (+ reload event). */
  const applyListUndo = <T,>(
    key: string,
    setter: (update: (prev: T[]) => T[]) => void,
    read: (raw: unknown) => T[],
    update: (prev: T[]) => T[],
  ) => {
    if (mountedRef.current) {
      setter(update);
      return;
    }
    if (isStoredArrayUnreadable(key)) {
      showToast({ message: 'Kayıtlı liste okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    saveJson(key, update(read(loadJson<unknown>(key, []))));
    notifyStorageRestored(key);
  };

  const resultIsCurrent = Boolean(result && resultSource && resultSource.text === input.trim() && resultSource.direction === direction);

  const learnedCurrent = resultSource && result
    ? learnedWords.some((item) => isSameLearnedPair(item, resultSource.text, result, resultSource.direction))
    : false;

  const saveRecent = (text: string, dir: TranslationDir, translated: string) => {
    setRecentSearches((prev) => addRecentSearch(prev, text, dir, { result: translated, explicit: true }));
  };

  const translateNow = async (query?: string, options?: { saveRecent?: boolean; requestId?: number; dir?: TranslationDir }) => {
    const text = (query ?? input).trim();
    const dir = options?.dir ?? direction;
    const shouldSaveRecent = options?.saveRecent ?? true;
    const requestId = options?.requestId;
    const isCurrentRequest = () => requestId === undefined || requestId === translateRequestIdRef.current;
    if (!text) {
      if (isCurrentRequest()) {
        setResult('');
        setResultSource(null);
        setError('');
        setIsLoading(false);
      }
      return;
    }
    if (!isCurrentRequest()) return;
    if (!DEEPL_TRANSLATE_URL) {
      setError('Çeviri şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.');
      setResult('');
      setResultSource(null);
      setIsLoading(false);
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.append('text', text);
      params.append('target_lang', dir === 'en2tr' ? 'TR' : 'EN');
      params.append('source_lang', dir === 'en2tr' ? 'EN' : 'TR');
      const response = await fetchWithWorkerAuth(DEEPL_TRANSLATE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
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
        setResultSource({ text, direction: dir });
        if (shouldSaveRecent || (requestId !== undefined && explicitSaveRequestIdRef.current === requestId)) {
          saveRecent(text, dir, translated);
          explicitSaveRequestIdRef.current = null;
        }
      }
    } catch (e: unknown) {
      if (isCurrentRequest()) {
        const message = (e as { message?: string }).message || 'Çeviri işlemi başarısız.';
        const normalized = message.toLocaleLowerCase('tr-TR').includes('failed to fetch')
          ? 'Çeviri servisine bağlanılamadı. İnternet bağlantınızı kontrol edin.'
          : message;
        setError(normalized);
        setResult('');
        setResultSource(null);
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
      setResultSource(null);
      setError('');
      setIsLoading(false);
      return;
    }
    const nextRequestId = translateRequestIdRef.current + 1;
    translateRequestIdRef.current = nextRequestId;
    const dir = direction;
    autoTranslateTimeoutRef.current = window.setTimeout(() => {
      autoTranslateTimeoutRef.current = null;
      // Auto-translate while typing does not save to "Son Aramalar"; only Enter / "Çevir" does.
      void translateNow(trimmed, { saveRecent: false, requestId: nextRequestId, dir });
    }, 350);
    return () => {
      if (autoTranslateTimeoutRef.current !== null) {
        window.clearTimeout(autoTranslateTimeoutRef.current);
        autoTranslateTimeoutRef.current = null;
      }
    };
  }, [input, direction]);

  // Hand-off from another page: prefill, translate and save it as an explicit search (once).
  useEffect(() => {
    const text = readHandoffText();
    if (!text) return;
    manualDirectionRef.current = true;
    // The next auto-translate request (input/direction change) is saved to "Son Aramalar".
    explicitSaveRequestIdRef.current = translateRequestIdRef.current + 1;
    setDirection(detectDirectionFromText(text));
    setInput(text);
    inputRef.current?.focus();
  }, []);

  // Enter / "Çevir": exactly one request at most, and the result is saved to "Son Aramalar".
  const translateExplicitly = () => {
    const text = input.trim();
    if (!text) return;
    if (autoTranslateTimeoutRef.current !== null) {
      // Debounce not fired yet: send that request now instead of waiting (same request id).
      window.clearTimeout(autoTranslateTimeoutRef.current);
      autoTranslateTimeoutRef.current = null;
      void translateNow(text, { saveRecent: true, requestId: translateRequestIdRef.current });
      return;
    }
    if (isLoading) {
      // The auto-translate request for this text is in flight: save it when it completes.
      explicitSaveRequestIdRef.current = translateRequestIdRef.current;
      return;
    }
    const last = resultSourceRef.current;
    if (result && last && last.text === text && last.direction === direction) {
      saveRecent(text, direction, result);
      return;
    }
    translateRequestIdRef.current += 1;
    void translateNow(text, { saveRecent: true, requestId: translateRequestIdRef.current });
  };

  const handleInputChange = (value: string) => {
    setInput(value);
    if (!value.trim()) {
      manualDirectionRef.current = false;
      return;
    }
    if (autoDetect && !manualDirectionRef.current) {
      const guessed = guessDirection(value);
      if (guessed && guessed !== direction) setDirection(guessed);
    }
  };

  const chooseDirection = (next: TranslationDir) => {
    manualDirectionRef.current = true;
    setDirection(next);
  };

  // Like the mobile app: the translation becomes the new input in the other direction.
  const swapDirection = () => {
    const next: TranslationDir = direction === 'en2tr' ? 'tr2en' : 'en2tr';
    manualDirectionRef.current = true;
    if (result && resultIsCurrent) {
      setInput(result);
    }
    setDirection(next);
    inputRef.current?.focus();
  };

  const deleteLearnedWord = (item: LearnedWord) => {
    const index = learnedWords.findIndex((x) => x.id === item.id);
    setLearnedWords((prev) => prev.filter((x) => x.id !== item.id));
    showToast({
      message: `"${item.originalWord}" silindi.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          applyListUndo<LearnedWord>(LEARNED_WORDS_KEY, setLearnedWords, (raw) => normalizeLearnedWords(raw).words, (prev) => {
            if (prev.some((x) => x.id === item.id)) return prev;
            const next = [...prev];
            next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
            return next;
          }),
      },
    });
  };

  const clearRecentSearches = () => {
    const snapshot = recentSearches;
    if (snapshot.length === 0) return;
    setRecentSearches([]);
    showToast({
      message: 'Son aramalar temizlendi.',
      action: {
        label: 'Geri al',
        onAction: () =>
          applyListUndo<RecentSearch>(RECENT_SEARCHES_KEY, setRecentSearches, (raw) => normalizeRecentSearches(raw).items, (prev) => [
            ...prev,
            ...snapshot.filter((item) => !prev.some((x) => x.query === item.query && x.direction === item.direction)),
          ].slice(0, 12)),
      },
    });
  };

  const toggleLearned = () => {
    const source = resultSourceRef.current;
    if (!source || !result) return;
    // Convention (same as mobile): originalWord = the text the user typed, translatedWord = the result.
    const original = source.text;
    const translated = result;
    const dir = source.direction;
    const exists = learnedWords.some((item) => isSameLearnedPair(item, original, translated, dir));
    if (exists) {
      setLearnedWords((prev) => prev.filter((item) => !isSameLearnedPair(item, original, translated, dir)));
      showToast({ message: `"${original}" öğrenilenlerden çıkarıldı.` });
      return;
    }
    const now = Date.now();
    setLearnedWords((prev) => [
      { id: `${now}-${original}`, originalWord: original, translatedWord: translated, direction: dir, createdAt: now },
      ...prev,
    ]);
    showToast({ message: `"${original}" öğrenilenlere eklendi.`, tone: 'success' });
  };

  const copyResult = () => {
    copyText(result).then(
      () => showToast({ message: 'Çeviri kopyalandı.', tone: 'success' }),
      () => showToast({ message: 'Kopyalanamadı.', tone: 'error' })
    );
  };

  const speak = (text: string, isEnglish: boolean) => {
    if (!speakText(text, isEnglish ? 'en-US' : 'tr-TR')) {
      showToast({ message: 'Bu tarayıcı seslendirmeyi desteklemiyor.', tone: 'error' });
    }
  };

  const answerQuiz = (id: string, known: boolean) => {
    setLearnedWords((prev) => prev.map((item) => (item.id === id ? applyQuizAnswer(item, known) : item)));
  };

  const visibleLearnedWords = useMemo(
    () => sortLearnedWords(filterLearnedWords(learnedWords, learnedQuery), learnedSort),
    [learnedWords, learnedQuery, learnedSort]
  );

  const recentFilter = recentQuery.trim().toLocaleLowerCase('tr-TR');
  const visibleRecentSearches = recentFilter
    ? recentSearches.filter((item) =>
        item.query.toLocaleLowerCase('tr-TR').includes(recentFilter) ||
        (typeof item.result === 'string' && item.result.toLocaleLowerCase('tr-TR').includes(recentFilter)))
    : recentSearches;

  const speechAvailable = canSpeak();
  const resultIsEnglish = (resultSource?.direction ?? direction) === 'tr2en';
  const missedCount = learnedWords.filter((item) => item.lastResult === 'unknown').length;

  return (
    <section className="cv-page">
      <div className="card cv-card cv-translate-card">
        <div className="cv-card-head">
          <div className="cv-direction-bar" role="group" aria-label="Çeviri yönü">
            <button type="button" className={direction === 'en2tr' ? 'cv-dir-btn active' : 'cv-dir-btn'} aria-pressed={direction === 'en2tr'} onClick={() => chooseDirection('en2tr')}>
              EN → TR
            </button>
            <button type="button" className="cv-swap-btn" onClick={swapDirection} aria-label="Yönü değiştir (çeviriyi girişe taşır)" title="Yönü değiştir">
              ⇄
            </button>
            <button type="button" className={direction === 'tr2en' ? 'cv-dir-btn active' : 'cv-dir-btn'} aria-pressed={direction === 'tr2en'} onClick={() => chooseDirection('tr2en')}>
              TR → EN
            </button>
          </div>
          <button
            type="button"
            className={autoDetect ? 'cv-pill active' : 'cv-pill'}
            aria-pressed={autoDetect}
            onClick={() => setAutoDetect((value) => !value)}
            title="Yazdığın dile göre yönü otomatik seç"
          >
            Otomatik yön
          </button>
        </div>
        <textarea
          ref={inputRef}
          className="editor cv-input"
          value={input}
          onChange={(event) => handleInputChange(event.target.value)}
          placeholder={direction === 'en2tr' ? 'İngilizce metin yaz…' : 'Türkçe metin yaz…'}
          aria-label="Çevrilecek metin"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              translateExplicitly();
            }
          }}
        />
        <div className="cv-input-meta">
          <span className="cv-help">Yazdıkça çevrilir. <kbd>Enter</kbd> aramayı geçmişe kaydeder, <kbd>Shift</kbd>+<kbd>Enter</kbd> yeni satır.</span>
          <div className="cv-input-actions">
            {input ? (
              <button type="button" className="cv-text-btn" onClick={() => { handleInputChange(''); inputRef.current?.focus(); }}>Temizle</button>
            ) : null}
            <button type="button" className="primary-btn cv-translate-btn" onClick={translateExplicitly} disabled={isLoading || !input.trim()}>
              {isLoading ? 'Çevriliyor…' : 'Çevir'}
            </button>
          </div>
        </div>
        {error ? <div className="error" role="alert">{error}</div> : null}
        {result ? (
          <div className={resultIsCurrent ? 'cv-result' : 'cv-result stale'} aria-live="polite">
            <div className="cv-result-text">{result}</div>
            <div className="cv-result-actions">
              {speechAvailable ? (
                <button type="button" className="cv-icon-btn" onClick={() => speak(result, resultIsEnglish)} aria-label="Çeviriyi seslendir" title="Seslendir">🔊</button>
              ) : null}
              <button type="button" className="cv-action-btn" onClick={copyResult}>Kopyala</button>
              <button type="button" className={learnedCurrent ? 'cv-action-btn starred' : 'cv-action-btn'} onClick={toggleLearned} aria-pressed={learnedCurrent}>
                {learnedCurrent ? '★ Öğrenildi' : '☆ Öğrenilenlere ekle'}
              </button>
            </div>
          </div>
        ) : isLoading ? (
          <div className="cv-result placeholder" aria-live="polite">Çevriliyor…</div>
        ) : null}
      </div>

      <div className="cv-grid">
        <div className="card cv-card">
          <div className="cv-card-head">
            <h3 className="cv-card-title"><span className="card-title-icon"><ToolIcon name="books" className="tool-icon" /></span><span>Öğrenilenler</span><span className="cv-count">{learnedWords.length}</span></h3>
            <button type="button" className="primary-btn cv-small-btn" onClick={() => setIsQuizOpen(true)} disabled={learnedWords.length === 0}>
              Kartlarla çalış{missedCount > 0 ? ` (${missedCount})` : ''}
            </button>
          </div>
          {learnedWords.length > 0 ? (
            <div className="cv-toolbar">
              <input
                className="text-input cv-search"
                type="search"
                value={learnedQuery}
                onChange={(event) => setLearnedQuery(event.target.value)}
                placeholder="Öğrenilenlerde ara…"
                aria-label="Öğrenilen kelimelerde ara"
              />
              <div className="cv-pill-row" role="group" aria-label="Sıralama">
                {SORT_OPTIONS.map((option) => (
                  <button key={option.value} type="button" className={learnedSort === option.value ? 'cv-pill active' : 'cv-pill'} aria-pressed={learnedSort === option.value} onClick={() => setLearnedSort(option.value)}>
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {learnedWords.length === 0 ? <p className="cv-empty">Henüz kelime yok. Bir çeviriyi “☆ Öğrenilenlere ekle” ile kaydet.</p> : null}
          {learnedWords.length > 0 && visibleLearnedWords.length === 0 ? <p className="cv-empty">Aramana uyan kelime bulunamadı.</p> : null}
          <div className="cv-list">
            {visibleLearnedWords.map((item) => {
              const reviews = item.reviewCount ?? 0;
              return (
                <div key={item.id} className="cv-row">
                  <span className="cv-badge">{dirLabel(item.direction)}</span>
                  <div className="cv-row-main">
                    <strong>{item.originalWord}</strong>
                    <span className="cv-row-sub">{item.translatedWord}</span>
                    {reviews > 0 ? (
                      <span className={item.lastResult === 'unknown' ? 'cv-row-meta warn' : 'cv-row-meta'}>
                        {item.correctCount ?? 0}/{reviews} doğru{item.lastResult === 'unknown' ? ' • tekrar et' : ''}
                      </span>
                    ) : null}
                  </div>
                  {speechAvailable ? (
                    <button type="button" className="cv-icon-btn" onClick={() => speak(getEnglishSide(item), true)} aria-label={`${getEnglishSide(item)} seslendir`} title="İngilizcesini seslendir">🔊</button>
                  ) : null}
                  <button type="button" className="cv-icon-btn danger" onClick={() => deleteLearnedWord(item)} aria-label={`${item.originalWord} sil`} title="Sil">×</button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card cv-card">
          <div className="cv-card-head">
            <h3 className="cv-card-title"><span className="card-title-icon"><ToolIcon name="clock" className="tool-icon" /></span><span>Son aramalar</span><span className="cv-count">{recentSearches.length}</span></h3>
            <button type="button" className="cv-text-btn" onClick={clearRecentSearches} disabled={recentSearches.length === 0}>Temizle</button>
          </div>
          {recentSearches.length > 0 ? (
            <input
              className="text-input cv-search"
              type="search"
              value={recentQuery}
              onChange={(event) => setRecentQuery(event.target.value)}
              placeholder="Geçmişte ara…"
              aria-label="Son aramalarda ara"
            />
          ) : null}
          {recentSearches.length === 0 ? <p className="cv-empty">Kayıt yok. Enter'a bastığın aramalar burada görünür.</p> : null}
          {recentSearches.length > 0 && visibleRecentSearches.length === 0 ? <p className="cv-empty">Aramana uyan kayıt yok.</p> : null}
          <div className="cv-list">
            {visibleRecentSearches.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cv-row cv-row-btn"
                onClick={() => {
                  manualDirectionRef.current = true;
                  setInput(item.query);
                  setDirection(item.direction);
                  inputRef.current?.focus();
                }}
              >
                <span className="cv-badge">{dirLabel(item.direction)}</span>
                <span className="cv-row-main">
                  <strong>{item.query}</strong>
                  {typeof item.result === 'string' && item.result ? <span className="cv-row-sub">{item.result}</span> : null}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <Modal open={isQuizOpen} title="Kartlarla çalış" onClose={() => setIsQuizOpen(false)} className="cv-quiz-modal">
        <CeviriQuiz words={learnedWords} onAnswer={answerQuiz} onClose={() => setIsQuizOpen(false)} />
      </Modal>
    </section>
  );
}
