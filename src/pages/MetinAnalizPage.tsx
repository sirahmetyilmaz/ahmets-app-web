import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { METIN_ANALIZ_TEXT_KEY, copyText } from '../app/shared';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import {
  ATESMAN_LEVELS, analyzeText, buildFrequencyCsv, countMatches, getCharTargets, getReadabilityLevel, getWordFrequencies,
  removeLineBreaks, replaceAllText, toLowerTr, toSentenceCaseTr, toTitleCaseTr, toUpperTr, trimExtraSpaces,
} from './analysis/analysisCore';
import { CEVIRI_HANDOFF_KEY, TTS_HANDOFF_KEY } from './tts/ttsCore';

const MAX_UNDO_STEPS = 20;
const FREQUENCY_PREVIEW_ROWS = 20;

const formatNumber = (value: number) => value.toLocaleString('tr-TR');
const formatDecimal = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: 1 });

const downloadCsv = (fileName: string, content: string) => {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

type Transform = { label: string; apply: (value: string) => string; selectionAware: boolean };
type UndoStep = { before: string; after: string };

const TRANSFORMS: Record<string, Transform> = {
  upper: { label: 'BÜYÜK HARF', apply: toUpperTr, selectionAware: true },
  lower: { label: 'küçük harf', apply: toLowerTr, selectionAware: true },
  sentence: { label: 'Cümle düzeni', apply: toSentenceCaseTr, selectionAware: true },
  title: { label: 'Başlık Düzeni', apply: toTitleCaseTr, selectionAware: true },
  trim: { label: 'Fazla boşlukları temizle', apply: trimExtraSpaces, selectionAware: true },
  joinLines: { label: 'Satır sonlarını kaldır', apply: removeLineBreaks, selectionAware: true },
};

export function MetinAnalizPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [text, setTextState] = useState(() => localStorage.getItem(METIN_ANALIZ_TEXT_KEY) || '');
  // Each step remembers the text before AND after the change; it can only be undone while the
  // text is still exactly `after` (typing afterwards would otherwise be thrown away).
  const [undoStack, setUndoStack] = useState<UndoStep[]>([]);
  const [findValue, setFindValue] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [hideStopwords, setHideStopwords] = useState(true);
  const [frequencySearch, setFrequencySearch] = useState('');
  const [showAllFrequencies, setShowAllFrequencies] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textRef = useRef(text);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setText = (next: string) => {
    textRef.current = next;
    setTextState(next);
    try {
      localStorage.setItem(METIN_ANALIZ_TEXT_KEY, next);
    } catch {
      showToast({ message: 'Metin kaydedilemedi: tarayıcı depolaması dolu.', tone: 'error' });
    }
  };

  const deferredText = useDeferredValue(text);
  const stats = useMemo(() => analyzeText(deferredText), [deferredText]);
  const frequencies = useMemo(
    () => getWordFrequencies(deferredText, { hideStopwords, minLength: hideStopwords ? 2 : 1 }),
    [deferredText, hideStopwords],
  );
  const filteredFrequencies = useMemo(() => {
    const query = toLowerTr(frequencySearch.trim());
    return query ? frequencies.filter((row) => row.word.includes(query)) : frequencies;
  }, [frequencies, frequencySearch]);
  const visibleFrequencies = showAllFrequencies ? filteredFrequencies : filteredFrequencies.slice(0, FREQUENCY_PREVIEW_ROWS);
  const maxCount = filteredFrequencies[0]?.count || 1;
  const matchCount = useMemo(() => countMatches(deferredText, findValue, matchCase), [deferredText, findValue, matchCase]);
  const targets = useMemo(() => getCharTargets(deferredText), [deferredText]);
  const readabilityLevel = stats.readability !== null ? getReadabilityLevel(stats.readability) : null;

  const pushUndo = (before: string, after: string) => setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), { before, after }]);
  const dropUndoStep = (before: string, after: string) => setUndoStack((stack) => {
    const top = stack[stack.length - 1];
    return top && top.before === before && top.after === after ? stack.slice(0, -1) : stack;
  });

  // Typing: once the text no longer matches the last step's result, the stack can't be applied.
  const handleTyping = (value: string) => {
    setText(value);
    setUndoStack((stack) => (stack.length && stack[stack.length - 1].after !== value ? [] : stack));
  };

  // A late toast undo wrote storage after this page instance was replaced: show that text.
  useStorageRestoreListener([METIN_ANALIZ_TEXT_KEY], () => {
    let stored = '';
    try {
      stored = localStorage.getItem(METIN_ANALIZ_TEXT_KEY) || '';
    } catch {
      return;
    }
    textRef.current = stored;
    setTextState(stored);
    setUndoStack([]);
  });

  /** Storage-only undo for a toast that outlived the page (only when nothing changed since). */
  const undoInStorage = (expected: string, previous: string) => {
    try {
      if ((localStorage.getItem(METIN_ANALIZ_TEXT_KEY) || '') !== expected) return;
      localStorage.setItem(METIN_ANALIZ_TEXT_KEY, previous);
      notifyStorageRestored(METIN_ANALIZ_TEXT_KEY);
    } catch {
      showToast({ message: 'Geri alınamadı: tarayıcı depolaması kullanılamıyor.', tone: 'error' });
    }
  };

  /** Replaces the text with undo support (stack + toast). */
  const commitChange = (next: string, label: string) => {
    const previous = textRef.current;
    if (next === previous) {
      showToast({ message: 'Değişecek bir şey bulunamadı.', tone: 'info' });
      return;
    }
    pushUndo(previous, next);
    setText(next);
    showToast({
      message: `${label} uygulandı.`,
      tone: 'success',
      action: {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current) {
            if (textRef.current !== next) return;
            dropUndoStep(previous, next);
            setText(previous);
            return;
          }
          undoInStorage(next, previous);
        },
      },
    });
  };

  const getSelection = () => {
    const textarea = textareaRef.current;
    if (!textarea) return null;
    const { selectionStart, selectionEnd } = textarea;
    return selectionEnd > selectionStart ? { start: selectionStart, end: selectionEnd } : null;
  };

  const runTransform = (key: keyof typeof TRANSFORMS) => {
    const transform = TRANSFORMS[key];
    const current = textRef.current;
    if (!current) return;
    const selection = transform.selectionAware ? getSelection() : null;
    if (selection) {
      const next = current.slice(0, selection.start) + transform.apply(current.slice(selection.start, selection.end)) + current.slice(selection.end);
      commitChange(next, `${transform.label} (seçim)`);
      return;
    }
    commitChange(transform.apply(current), transform.label);
  };

  const topUndo = undoStack[undoStack.length - 1];
  const canUndo = Boolean(topUndo) && topUndo.after === text;

  const handleUndo = () => {
    const step = undoStack[undoStack.length - 1];
    if (!step) return;
    if (textRef.current !== step.after) {
      // The text changed after that step: undoing would discard the newer typing.
      setUndoStack([]);
      showToast({ message: 'Metin bu işlemden sonra değişti; geri alınamaz.', tone: 'info' });
      return;
    }
    setUndoStack((stack) => stack.slice(0, -1));
    setText(step.before);
  };

  const handleReplaceAll = () => {
    if (!findValue || !matchCount) return;
    commitChange(replaceAllText(textRef.current, findValue, replaceValue, matchCase), `${matchCount} eşleşme değiştirme`);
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
    const previous = textRef.current;
    if (!previous) return;
    pushUndo(previous, '');
    setText('');
    showToast({
      message: 'Metin silindi.',
      action: {
        label: 'Geri al',
        onAction: () => {
          if (mountedRef.current) {
            if (textRef.current) return;
            dropUndoStep(previous, '');
            setText(previous);
            return;
          }
          // The toast can outlive the page.
          undoInStorage('', previous);
        },
      },
    });
  };

  /** Selected part (if any) or the whole text, for "Sesli oku" / "Çevir". */
  const getHandoffText = () => {
    const selection = getSelection();
    return selection ? textRef.current.slice(selection.start, selection.end) : textRef.current;
  };

  const handleSpeak = () => {
    const value = getHandoffText();
    if (!value.trim()) return;
    localStorage.setItem(TTS_HANDOFF_KEY, value);
    navigate('/tts');
  };

  const handleTranslate = () => {
    const value = getHandoffText();
    if (!value.trim()) return;
    localStorage.setItem(CEVIRI_HANDOFF_KEY, value);
    navigate('/ceviri');
  };

  const highlightLongestSentence = () => {
    const sentence = stats.longestSentence;
    const textarea = textareaRef.current;
    if (!sentence || !textarea) return;
    if (textRef.current.slice(sentence.start, sentence.end) !== sentence.text) return;
    textarea.focus();
    textarea.setSelectionRange(sentence.start, sentence.end);
    // Scroll the selection into view (browsers do not always do it for textareas).
    const ratio = sentence.start / Math.max(1, textRef.current.length);
    textarea.scrollTop = Math.max(0, ratio * textarea.scrollHeight - textarea.clientHeight / 3);
  };

  const handleExportCsv = () => {
    if (!frequencies.length) return;
    downloadCsv(`sozcuk-frekansi-${new Date().toISOString().slice(0, 10)}.csv`, buildFrequencyCsv(filteredFrequencies));
    showToast({ message: 'CSV indirildi.', tone: 'success' });
  };

  const statTiles: Array<{ label: string; value: string; hint?: string }> = [
    { label: 'Sözcük', value: formatNumber(stats.words) },
    { label: 'Karakter', value: formatNumber(stats.chars), hint: `${formatNumber(stats.charsNoSpaces)} boşluksuz` },
    { label: 'Cümle', value: formatNumber(stats.sentences) },
    { label: 'Paragraf', value: formatNumber(stats.paragraphs), hint: 'Boş satırla ayrılır' },
    { label: 'Satır', value: formatNumber(stats.lines) },
    { label: 'Okuma süresi', value: stats.words ? `${stats.readingMinutes} dk` : '0 dk', hint: '~200 sözcük/dk' },
    { label: 'Benzersiz sözcük', value: formatNumber(stats.uniqueWords), hint: `%${stats.lexicalDiversity} çeşitlilik` },
    { label: 'Ort. cümle', value: formatDecimal(stats.avgSentenceWords), hint: 'sözcük' },
    { label: 'Ort. sözcük', value: formatDecimal(stats.avgWordLetters), hint: 'harf' },
  ];

  return (
    <section className="analysis-page">
      <header className="analysis-header">
        <div className="analysis-header-title">
          <h1>Metin Analizi</h1>
          <p className="home-help-text">
            {text.trim()
              ? `${formatNumber(stats.words)} sözcük · ${formatNumber(stats.chars)} karakter · ~${stats.readingMinutes} dk okuma`
              : 'Metni yaz veya yapıştır; istatistikler anında güncellenir.'}
          </p>
        </div>
      </header>

      <div className="analysis-layout">
        <div className="analysis-col analysis-col-main">
          <div className="card analysis-editor-card">
            <textarea
              ref={textareaRef}
              className="editor analysis-editor"
              value={text}
              onChange={(event) => handleTyping(event.target.value)}
              placeholder="Metninizi buraya yazınız..."
              aria-label="Analiz edilecek metin"
            />
            <div className="analysis-actions">
              <button type="button" className="secondary-btn home-btn slim" onClick={() => void handleCopy()} disabled={!text}>Kopyala</button>
              <button type="button" className="secondary-btn home-btn slim" onClick={handleSpeak} disabled={!text.trim()} title="Seçim varsa yalnızca seçili kısım">Sesli oku</button>
              <button type="button" className="secondary-btn home-btn slim" onClick={handleTranslate} disabled={!text.trim()} title="Seçim varsa yalnızca seçili kısım">Çevir</button>
              <button type="button" className="secondary-btn home-btn slim" onClick={handleUndo} disabled={!canUndo}>
                Geri al{canUndo ? ` (${undoStack.length})` : ''}
              </button>
              <button type="button" className="secondary-btn home-btn slim analysis-danger-soft" onClick={handleClear} disabled={!text}>Temizle</button>
            </div>
          </div>
        </div>

        <div className="analysis-col analysis-col-side">
          <div className="analysis-stats-grid" role="list" aria-label="İstatistikler">
            {statTiles.map((tile) => (
              <div key={tile.label} className="analysis-stat" role="listitem">
                <span>{tile.label}</span>
                <strong>{tile.value}</strong>
                {tile.hint ? <small>{tile.hint}</small> : null}
              </div>
            ))}
          </div>

          <section className="card home-card analysis-readability-card" aria-labelledby="analysis-readability-title">
            <div className="home-card-head">
              <h2 className="home-card-title" id="analysis-readability-title">Okunabilirlik</h2>
              {readabilityLevel ? <span className={`analysis-level-chip tone-${readabilityLevel.tone}`}>{readabilityLevel.label}</span> : null}
            </div>
            {stats.readability !== null && readabilityLevel ? (
              <>
                <div className="analysis-score-row">
                  <strong className="analysis-score">{stats.readability}</strong>
                  <span className="home-help-text">/ 100 · Ateşman (Türkçe) formülü</span>
                </div>
                <div className="analysis-scale" aria-hidden="true">
                  {[...ATESMAN_LEVELS].reverse().map((level) => (
                    <span key={level.label} className={`analysis-scale-seg tone-${level.tone}`} title={level.label} />
                  ))}
                  <span className="analysis-scale-marker" style={{ left: `${stats.readability}%` }} />
                </div>
                <div className="analysis-scale-labels" aria-hidden="true">
                  <span>Çok zor</span>
                  <span>Orta</span>
                  <span>Çok kolay</span>
                </div>
              </>
            ) : (
              <p className="home-help-text">Okunabilirlik puanı için en az 10 sözcüklük bir metin gerekir.</p>
            )}
            {stats.longestSentence && stats.sentences > 1 ? (
              <div className="analysis-longest">
                <div className="analysis-longest-head">
                  <span>En uzun cümle · {stats.longestSentence.words} sözcük</span>
                  <button type="button" className="home-text-btn" onClick={highlightLongestSentence}>Metinde seç</button>
                </div>
                <blockquote>{stats.longestSentence.text.length > 320 ? `${stats.longestSentence.text.slice(0, 317)}…` : stats.longestSentence.text}</blockquote>
              </div>
            ) : null}
          </section>

          <section className="card home-card" aria-labelledby="analysis-limits-title">
            <div className="home-card-head">
              <h2 className="home-card-title" id="analysis-limits-title">Karakter sınırları</h2>
            </div>
            <div className="analysis-limits">
              {targets.map((target) => {
                const ratio = target.limit ? target.used / target.limit : 0;
                const tone = ratio > 1 ? 'over' : ratio >= 0.9 ? 'warn' : 'ok';
                return (
                  <div key={target.id} className={`analysis-limit tone-${tone}`}>
                    <div className="analysis-limit-head">
                      <span>{target.label}</span>
                      <strong>{formatNumber(target.used)} / {formatNumber(target.limit)}</strong>
                    </div>
                    <div className="analysis-limit-bar" role="progressbar" aria-label={target.label} aria-valuemin={0} aria-valuemax={target.limit} aria-valuenow={target.used}>
                      <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                    </div>
                    {ratio > 1 ? <small>{formatNumber(target.used - target.limit)} karakter fazla</small> : null}
                    {target.note ? <small>{target.note}</small> : null}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="analysis-col analysis-col-bottom">
          <section className="card home-card" aria-labelledby="analysis-tools-title">
            <div className="home-card-head">
              <h2 className="home-card-title" id="analysis-tools-title">Metin araçları</h2>
              <span className="home-help-text">Seçim varsa yalnızca seçili kısma uygulanır.</span>
            </div>
            <div className="analysis-tool-row">
              {(['upper', 'lower', 'sentence', 'title'] as const).map((key) => (
                <button key={key} type="button" className="home-pill" onClick={() => runTransform(key)} disabled={!text}>{TRANSFORMS[key].label}</button>
              ))}
            </div>
            <div className="analysis-tool-row">
              {(['trim', 'joinLines'] as const).map((key) => (
                <button key={key} type="button" className="home-pill" onClick={() => runTransform(key)} disabled={!text}>{TRANSFORMS[key].label}</button>
              ))}
            </div>
            <div className="analysis-replace">
              <input className="text-input home-input" value={findValue} onChange={(event) => setFindValue(event.target.value)} placeholder="Bul" aria-label="Bulunacak metin" />
              <input className="text-input home-input" value={replaceValue} onChange={(event) => setReplaceValue(event.target.value)} placeholder="Yerine" aria-label="Yerine yazılacak metin" />
              <button type="button" className="primary-btn home-btn" onClick={handleReplaceAll} disabled={!findValue || !matchCount}>Tümünü değiştir</button>
            </div>
            <div className="analysis-replace-meta">
              <label className="analysis-check">
                <input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} />
                Büyük/küçük harfe duyarlı
              </label>
              {findValue ? <span className="home-help-text">{matchCount ? `${formatNumber(matchCount)} eşleşme` : 'Eşleşme yok'}</span> : null}
            </div>
          </section>

          <section className="card home-card" aria-labelledby="analysis-frequency-title">
            <div className="home-card-head">
              <h2 className="home-card-title" id="analysis-frequency-title">Sözcük sıklığı</h2>
              <div className="home-card-head-actions">
                <button type="button" className="secondary-btn home-btn slim" onClick={handleExportCsv} disabled={!filteredFrequencies.length}>CSV indir</button>
              </div>
            </div>
            <div className="analysis-frequency-tools">
              <input
                className="text-input home-input"
                type="search"
                value={frequencySearch}
                onChange={(event) => setFrequencySearch(event.target.value)}
                placeholder="Sözcük ara"
                aria-label="Sözcük ara"
              />
              <label className="analysis-check">
                <input type="checkbox" checked={hideStopwords} onChange={(event) => setHideStopwords(event.target.checked)} />
                Bağlaçları gizle (ve, bir, bu…)
              </label>
            </div>
            <p className="home-help-text">
              {formatNumber(stats.uniqueWords)} benzersiz sözcük · sözcük çeşitliliği %{stats.lexicalDiversity}
              {frequencySearch.trim() ? ` · ${formatNumber(filteredFrequencies.length)} sonuç` : ''}
            </p>
            {visibleFrequencies.length ? (
              <div className="analysis-table-wrap">
                <table className="analysis-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Sözcük</th>
                      <th scope="col">Adet</th>
                      <th scope="col">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleFrequencies.map((row, index) => (
                      <tr key={row.word}>
                        <td>{index + 1}</td>
                        <td>
                          <span className="analysis-word">{row.word}</span>
                          <span className="analysis-word-bar" aria-hidden="true"><span style={{ width: `${(row.count / maxCount) * 100}%` }} /></span>
                        </td>
                        <td>{formatNumber(row.count)}</td>
                        <td>{formatDecimal(row.percent)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="home-empty-line">{text.trim() ? 'Eşleşen sözcük yok.' : 'Sözcük listesi için metin yazın.'}</p>
            )}
            {filteredFrequencies.length > FREQUENCY_PREVIEW_ROWS ? (
              <button type="button" className="home-text-btn" onClick={() => setShowAllFrequencies((value) => !value)}>
                {showAllFrequencies ? 'Daha az göster' : `Tümünü göster (${formatNumber(filteredFrequencies.length)})`}
              </button>
            ) : null}
          </section>
        </div>
      </div>
    </section>
  );
}
