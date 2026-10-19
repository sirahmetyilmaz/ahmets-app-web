import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CinemaItem } from '../../app/shared';
import { Modal } from '../../components/Modal';
import { CekilisWheel } from '../cekilis/CekilisWheel';
import {
  computeSpinTarget,
  computeWheelSlices,
  getSliceIndexAtRotation,
  pickWeightedIndex,
  spinEasing,
  type CekilisCandidate,
} from '../cekilis/cekilisCore';
import {
  DEFAULT_TONIGHT_FILTERS,
  TONIGHT_MOOD_LABELS,
  TONIGHT_SOURCE_LABELS,
  TONIGHT_TIME_LABELS,
  TONIGHT_TYPE_LABELS,
  TONIGHT_WHEEL_MAX,
  filterTonightCandidates,
  normalizeTonightFilters,
  sampleForWheel,
  type TonightFilters,
  type TonightSource,
} from './tonightPicker';

/** Device-local preference (not synced). */
const FILTERS_KEY = 'ahmetWeb:tonightFilters';
const SPIN_MS = 4200;
const REDUCED_SPIN_MS = 1400;

const loadFilters = (): TonightFilters => {
  try {
    const raw = localStorage.getItem(FILTERS_KEY);
    return raw ? normalizeTonightFilters(JSON.parse(raw)) : { ...DEFAULT_TONIGHT_FILTERS };
  } catch {
    return { ...DEFAULT_TONIGHT_FILTERS };
  }
};

const prefersReducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = {
  open: boolean;
  items: CinemaItem[];
  onClose: () => void;
  /** Sets the item to "İzliyorum" through the page's normal status change. */
  onStart: (item: CinemaItem) => void;
  onOpenDetails: (item: CinemaItem) => void;
};

type SpinRun = { from: number; to: number; startedAt: number; raf: number | null; fallback: number | null; lastIndex: number };

export function TonightPicker({ open, items, onClose, onStart, onOpenDetails }: Props) {
  const [filters, setFilters] = useState<TonightFilters>(loadFilters);
  const [step, setStep] = useState<'filters' | 'wheel'>('filters');
  const [wheelItems, setWheelItems] = useState<CinemaItem[]>([]);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const faceRef = useRef<HTMLDivElement | null>(null);
  const tickerRef = useRef<HTMLSpanElement | null>(null);
  const rotationRef = useRef(0);
  const runRef = useRef<SpinRun | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
    } catch {
      // Not critical: the defaults are used next time.
    }
  }, [filters]);

  const stopRun = () => {
    const run = runRef.current;
    if (!run) return;
    if (run.raf !== null) cancelAnimationFrame(run.raf);
    if (run.fallback !== null) window.clearTimeout(run.fallback);
    runRef.current = null;
  };

  // Closing resets to the filter step; an unfinished spin is dropped (nothing was saved).
  useEffect(() => {
    if (open) return;
    stopRun();
    setSpinning(false);
    setStep('filters');
    setWinnerId(null);
  }, [open]);

  useEffect(() => () => stopRun(), []);

  const result = useMemo(() => filterTonightCandidates(items, filters), [items, filters]);
  const candidates: CekilisCandidate[] = useMemo(
    () => wheelItems.map((item) => ({ key: item.id, name: item.title, weight: 1, lineCount: 1 })),
    [wheelItems],
  );
  const winner = winnerId ? wheelItems.find((item) => item.id === winnerId) || null : null;

  const toggleSource = (source: TonightSource) =>
    setFilters((current) => {
      const has = current.sources.includes(source);
      if (has && current.sources.length === 1) return current;
      return { ...current, sources: has ? current.sources.filter((value) => value !== source) : [...current.sources, source] };
    });

  const prepareWheel = () => {
    if (!result.candidates.length) return;
    setWheelItems(sampleForWheel(result.candidates));
    setWinnerId(null);
    setStep('wheel');
  };

  const finish = (run: SpinRun, winner: CinemaItem) => {
    if (runRef.current !== run) return;
    stopRun();
    rotationRef.current = run.to;
    if (faceRef.current) faceRef.current.style.transform = `rotate(${run.to}deg)`;
    setRotation(run.to);
    setSpinning(false);
    setWinnerId(winner.id);
    if (tickerRef.current) tickerRef.current.textContent = winner.title;
  };

  const spin = (pool = wheelItems) => {
    if (runRef.current || pool.length === 0) return;
    if (pool.length === 1) {
      setWinnerId(pool[0].id);
      return;
    }
    const poolSlices = computeWheelSlices(pool.map(() => 1));
    const index = pickWeightedIndex(pool.map(() => 1));
    const reduced = prefersReducedMotion();
    const from = rotationRef.current;
    const { rotation: to } = computeSpinTarget(from, poolSlices[index], undefined, reduced ? 2 : 5);
    const duration = reduced ? REDUCED_SPIN_MS : SPIN_MS;
    const run: SpinRun = { from, to, startedAt: performance.now(), raf: null, fallback: null, lastIndex: -1 };
    runRef.current = run;
    setWinnerId(null);
    setSpinning(true);
    const frame = (now: number) => {
      if (runRef.current !== run) return;
      const progress = Math.min(1, Math.max(0, (now - run.startedAt) / duration));
      const angle = run.from + (run.to - run.from) * spinEasing(progress);
      if (faceRef.current) faceRef.current.style.transform = `rotate(${angle}deg)`;
      const current = getSliceIndexAtRotation(angle, poolSlices);
      if (current !== run.lastIndex) {
        run.lastIndex = current;
        if (tickerRef.current) tickerRef.current.textContent = pool[current]?.title || '';
      }
      if (progress >= 1) finish(run, pool[index]);
      else run.raf = requestAnimationFrame(frame);
    };
    run.raf = requestAnimationFrame(frame);
    // Background tabs pause rAF; this guarantees the reveal.
    run.fallback = window.setTimeout(() => finish(run, pool[index]), duration + 600);
  };

  /** "Bu olmasın": drop the winner from the wheel and spin again right away. */
  const rejectAndRespin = () => {
    if (!winner || runRef.current) return;
    const next = wheelItems.filter((item) => item.id !== winner.id);
    setWheelItems(next);
    setWinnerId(null);
    if (next.length) window.setTimeout(() => spin(next), 80);
  };

  const pill = (active: boolean) => `sn-seg-btn${active ? ' active' : ''}`;
  const meta = (item: CinemaItem) => [item.category, item.year, item.duration, item.imdbRating ? `IMDb ${item.imdbRating}` : ''].filter(Boolean).join(' · ');

  return (
    <Modal open={open} title="Bu akşam ne izlesem?" onClose={onClose} className="sn-modal sn-tonight-modal">
      {step === 'filters' ? (
        <div className="sn-tonight">
          <TonightGroup label="Ne izleyelim?">
            {(Object.keys(TONIGHT_TYPE_LABELS) as Array<keyof typeof TONIGHT_TYPE_LABELS>).map((type) => (
              <button key={type} type="button" className={pill(filters.type === type)} aria-pressed={filters.type === type} onClick={() => setFilters((current) => ({ ...current, type }))}>{TONIGHT_TYPE_LABELS[type]}</button>
            ))}
          </TonightGroup>
          {filters.type !== 'Dizi' ? (
            <TonightGroup label="Ne kadar vaktin var? (film süresi)">
              {(Object.keys(TONIGHT_TIME_LABELS) as Array<keyof typeof TONIGHT_TIME_LABELS>).map((time) => (
                <button key={time} type="button" className={pill(filters.time === time)} aria-pressed={filters.time === time} onClick={() => setFilters((current) => ({ ...current, time }))}>{TONIGHT_TIME_LABELS[time]}</button>
              ))}
            </TonightGroup>
          ) : null}
          <TonightGroup label="Modun nasıl?">
            {(Object.keys(TONIGHT_MOOD_LABELS) as Array<keyof typeof TONIGHT_MOOD_LABELS>).map((mood) => (
              <button key={mood} type="button" className={pill(filters.mood === mood)} aria-pressed={filters.mood === mood} onClick={() => setFilters((current) => ({ ...current, mood }))}>{TONIGHT_MOOD_LABELS[mood]}</button>
            ))}
          </TonightGroup>
          <TonightGroup label="Nereden seçelim? (birden çok seçebilirsin)">
            {(Object.keys(TONIGHT_SOURCE_LABELS) as TonightSource[]).map((source) => (
              <button key={source} type="button" className={pill(filters.sources.includes(source))} aria-pressed={filters.sources.includes(source)} onClick={() => toggleSource(source)}>{TONIGHT_SOURCE_LABELS[source]}</button>
            ))}
          </TonightGroup>

          <div className={`sn-tonight-count${result.candidates.length ? '' : ' empty'}`} aria-live="polite">
            <strong>{result.candidates.length ? `${result.candidates.length} aday` : 'Hiç aday yok'}</strong>
            <span className="sn-muted">
              {result.candidates.length > TONIGHT_WHEEL_MAX
                ? `Çarka rastgele ${TONIGHT_WHEEL_MAX} tanesi konacak.`
                : result.candidates.length ? 'Hepsi çarka konacak.' : 'Filtreleri biraz gevşet.'}
              {result.noDuration ? ` Süresi bilinmeyen ${result.noDuration} film elendi.` : ''}
              {result.noGenre ? ` Türü girilmemiş ${result.noGenre} kayıt elendi.` : ''}
            </span>
          </div>
          <div className="sn-tonight-actions">
            <button type="button" className="sn-link-btn" onClick={() => setFilters({ ...DEFAULT_TONIGHT_FILTERS })}>Sıfırla</button>
            <button type="button" className="primary-btn sn-btn" onClick={prepareWheel} disabled={!result.candidates.length}>Çarkı hazırla</button>
          </div>
        </div>
      ) : (
        <div className="sn-tonight">
          {wheelItems.length ? (
            <>
              <div className="sn-tonight-stage">
              <div className="ck-wheel-wrap sn-tonight-wheel">
                <CekilisWheel
                  candidates={candidates}
                  rotation={rotation}
                  faceRef={faceRef}
                  highlightKey={spinning ? null : winnerId}
                  spinning={spinning}
                  canSpin={candidates.length > 0}
                  onSpin={() => spin()}
                />
              </div>
              </div>
              <div className="sn-tonight-ticker" aria-hidden={spinning ? undefined : true}>
                <span ref={tickerRef}>{winner ? winner.title : `${wheelItems.length} aday · ÇEVİR’e bas`}</span>
              </div>
              <span className="sr-only" aria-live="polite">{winner ? `Çıkan: ${winner.title}` : ''}</span>
            </>
          ) : (
            <div className="sn-empty"><span className="sn-muted">Çarkta aday kalmadı.</span></div>
          )}

          {winner && !spinning ? (
            <div className="sn-tonight-result">
              {winner.coverUrl ? <img src={winner.coverUrl} alt="" className="sn-tonight-cover" loading="lazy" referrerPolicy="no-referrer" /> : null}
              <div className="sn-tonight-result-text">
                <span className="sn-muted">Bu akşamın seçimi</span>
                <strong>{winner.title}</strong>
                <span className="sn-muted">{meta(winner)}</span>
                {winner.genre ? <span className="sn-muted">{winner.genre}</span> : null}
                <div className="sn-tonight-result-actions">
                  {winner.status !== 'İzliyorum' ? (
                    <button type="button" className="primary-btn sn-btn" onClick={() => { onStart(winner); onClose(); }}>İzlemeye başla</button>
                  ) : null}
                  <button type="button" className="secondary-btn sn-btn" onClick={() => { onOpenDetails(winner); onClose(); }}>Detay</button>
                  <button type="button" className="secondary-btn sn-btn" onClick={rejectAndRespin} disabled={wheelItems.length < 2}>Bu olmasın, tekrar çevir</button>
                </div>
              </div>
            </div>
          ) : null}

          <div className="sn-tonight-actions">
            <button type="button" className="sn-link-btn" onClick={() => { stopRun(); setSpinning(false); setStep('filters'); setWinnerId(null); }}>← Filtrelere dön</button>
            <button type="button" className="secondary-btn sn-btn" onClick={() => spin()} disabled={spinning || wheelItems.length === 0}>{winner ? 'Tekrar çevir' : 'Çevir'}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function TonightGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sn-tonight-group" role="group" aria-label={label}>
      <span className="sn-tonight-label">{label}</span>
      <div className="sn-seg sn-tonight-pills">{children}</div>
    </div>
  );
}
