import { useEffect, useState } from 'react';
import { buildQuizDeck, getEnglishSide, getTurkishSide, type LearnedWord, type TranslationDir } from './learnedWords';
import { canSpeak, speakText } from './speech';

type QuizProps = {
  words: LearnedWord[];
  onAnswer: (id: string, known: boolean) => void;
  onClose: () => void;
};

type Phase = 'setup' | 'card' | 'done';

const DECK_SIZES = [10, 20, 0] as const;

/** Flashcards from the learned words: reveal, then "Biliyorum" / "Bilmiyorum". Missed words come first. */
export function CeviriQuiz({ words, onAnswer, onClose }: QuizProps) {
  const [phase, setPhase] = useState<Phase>('setup');
  const [mode, setMode] = useState<TranslationDir>('en2tr');
  const [deckSize, setDeckSize] = useState<(typeof DECK_SIZES)[number]>(10);
  const [deck, setDeck] = useState<LearnedWord[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [knownCount, setKnownCount] = useState(0);
  const [missed, setMissed] = useState<LearnedWord[]>([]);

  const start = (source: LearnedWord[]) => {
    const next = buildQuizDeck(source, deckSize === 0 ? source.length : deckSize);
    if (next.length === 0) return;
    setDeck(next);
    setIndex(0);
    setRevealed(false);
    setKnownCount(0);
    setMissed([]);
    setPhase('card');
  };

  const current = phase === 'card' ? deck[index] : undefined;
  const prompt = current ? (mode === 'en2tr' ? getEnglishSide(current) : getTurkishSide(current)) : '';
  const answer = current ? (mode === 'en2tr' ? getTurkishSide(current) : getEnglishSide(current)) : '';

  const answerCard = (known: boolean) => {
    if (!current || !revealed) return;
    onAnswer(current.id, known);
    if (known) setKnownCount((value) => value + 1);
    else setMissed((prev) => [...prev, current]);
    if (index + 1 >= deck.length) {
      setPhase('done');
    } else {
      setIndex(index + 1);
      setRevealed(false);
    }
  };

  // Keyboard: Space/Enter reveals, 1 = Bilmiyorum, 2 = Biliyorum.
  useEffect(() => {
    if (phase !== 'card') return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!revealed && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
        setRevealed(true);
      } else if (revealed && event.key === '1') {
        answerCard(false);
      } else if (revealed && event.key === '2') {
        answerCard(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  if (words.length === 0) {
    return <p className="muted">Kart çalışması için önce birkaç kelimeyi öğrenilenlere ekle.</p>;
  }

  if (phase === 'setup') {
    const reviewed = words.filter((item) => (item.reviewCount ?? 0) > 0).length;
    const missedCount = words.filter((item) => item.lastResult === 'unknown').length;
    return (
      <div className="cv-quiz">
        <p className="cv-quiz-intro">
          {words.length} kelime • {reviewed} çalışıldı{missedCount > 0 ? ` • ${missedCount} tekrar bekliyor (önce bunlar gelir)` : ''}
        </p>
        <div className="cv-quiz-option-row" role="group" aria-label="Soru yönü">
          <span className="cv-quiz-option-label">Yön</span>
          {(['en2tr', 'tr2en'] as const).map((value) => (
            <button key={value} type="button" className={mode === value ? 'cv-pill active' : 'cv-pill'} aria-pressed={mode === value} onClick={() => setMode(value)}>
              {value === 'en2tr' ? 'EN → TR' : 'TR → EN'}
            </button>
          ))}
        </div>
        <div className="cv-quiz-option-row" role="group" aria-label="Kart sayısı">
          <span className="cv-quiz-option-label">Kart</span>
          {DECK_SIZES.map((value) => (
            <button key={value} type="button" className={deckSize === value ? 'cv-pill active' : 'cv-pill'} aria-pressed={deckSize === value} onClick={() => setDeckSize(value)}>
              {value === 0 ? 'Tümü' : value}
            </button>
          ))}
        </div>
        <div className="cv-quiz-actions">
          <button type="button" className="primary-btn" onClick={() => start(words)}>Başla</button>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    const total = deck.length;
    return (
      <div className="cv-quiz">
        <div className="cv-quiz-score" aria-live="polite">
          <strong>{knownCount} / {total}</strong>
          <span>{knownCount === total ? 'Hepsini bildin, harika!' : `${total - knownCount} kelime tekrar listesine eklendi.`}</span>
        </div>
        <div className="cv-quiz-actions">
          {missed.length > 0 ? (
            <button type="button" className="primary-btn" onClick={() => start(missed)}>Bilmediklerimi tekrar et</button>
          ) : null}
          <button type="button" className="secondary-btn" onClick={() => setPhase('setup')}>Yeni tur</button>
          <button type="button" className="secondary-btn" onClick={onClose}>Kapat</button>
        </div>
      </div>
    );
  }

  const promptIsEnglish = mode === 'en2tr';
  return (
    <div className="cv-quiz">
      <div className="cv-quiz-progress">
        <span>Kart {index + 1} / {deck.length}</span>
        <span>Bilinen: {knownCount}</span>
      </div>
      <div className="cv-quiz-progress-bar" aria-hidden="true">
        <span style={{ width: `${Math.round((index / Math.max(1, deck.length)) * 100)}%` }} />
      </div>
      <div className="cv-flashcard">
        <span className="cv-badge">{promptIsEnglish ? 'EN' : 'TR'}</span>
        <div className="cv-flashcard-word">{prompt}</div>
        {canSpeak() ? (
          <button type="button" className="cv-icon-btn" onClick={() => speakText(prompt, promptIsEnglish ? 'en-US' : 'tr-TR')} aria-label="Kelimeyi seslendir" title="Seslendir">🔊</button>
        ) : null}
        {revealed ? (
          <div className="cv-flashcard-answer" aria-live="polite">
            <span className="cv-badge subtle">{promptIsEnglish ? 'TR' : 'EN'}</span>
            <span>{answer}</span>
          </div>
        ) : null}
      </div>
      <div className="cv-quiz-actions">
        {revealed ? (
          <>
            <button type="button" className="secondary-btn cv-quiz-unknown" onClick={() => answerCard(false)}>Bilmiyorum <kbd>1</kbd></button>
            <button type="button" className="primary-btn" onClick={() => answerCard(true)}>Biliyorum <kbd>2</kbd></button>
          </>
        ) : (
          <button type="button" className="primary-btn" onClick={() => setRevealed(true)}>Cevabı göster <kbd>Boşluk</kbd></button>
        )}
      </div>
    </div>
  );
}
