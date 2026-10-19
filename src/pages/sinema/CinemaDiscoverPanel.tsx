import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CinemaServiceError,
  DEFAULT_DISCOVER_FILTERS,
  DISCOVER_GENRES,
  DISCOVER_SORT_LABELS,
  isDisplayableCover,
  loadDiscoverSuggestions,
  type CinemaSuggestion,
  type DiscoverFilters,
  type DiscoverSort,
} from './cinemaModel';

export function CinemaDiscoverPanel({ initial, isInList, onPick, onClose }: {
  initial: Partial<DiscoverFilters>;
  isInList: (suggestion: CinemaSuggestion) => boolean;
  onPick: (suggestion: CinemaSuggestion) => void;
  onClose: () => void;
}) {
  const [filters, setFilters] = useState<DiscoverFilters>(() => ({ ...DEFAULT_DISCOVER_FILTERS, ...initial }));
  const [rows, setRows] = useState<CinemaSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const requestRef = useRef(0);

  const load = useCallback(async (next: DiscoverFilters) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setMessage('');
    try {
      const result = await loadDiscoverSuggestions(next);
      if (requestId !== requestRef.current) return;
      setRows(result.rows);
      setMessage(result.note || (result.rows.length ? '' : 'Bu filtrelerle sonuç bulunamadı.'));
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setRows([]);
      setMessage(error instanceof CinemaServiceError ? error.message : 'Keşif sonuçları alınamadı.');
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
    return () => {
      requestRef.current += 1;
    };
    // Initial load only; later loads are triggered by the controls.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (patch: Partial<DiscoverFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    void load(next);
  };

  return (
    <div className="card sn-discover" aria-busy={loading}>
      <div className="sn-section-head">
        <strong className="sn-section-title">Keşfet</strong>
        <button type="button" className="sn-link-btn" onClick={onClose}>Kapat</button>
      </div>
      <div className="sn-discover-controls">
        <div className="sn-seg" role="group" aria-label="Format">
          {(['Tümü', 'Film', 'Dizi'] as const).map((value) => (
            <button key={value} type="button" className={filters.type === value ? 'sn-seg-btn active' : 'sn-seg-btn'} aria-pressed={filters.type === value} onClick={() => apply({ type: value })}>{value}</button>
          ))}
        </div>
        <select className="text-input sn-input sn-select" value={filters.genre} onChange={(event) => apply({ genre: event.target.value })} aria-label="Tür">
          {DISCOVER_GENRES.map((genre) => <option key={genre} value={genre}>{genre === 'Tümü' ? 'Tür: Tümü' : genre}</option>)}
        </select>
        <select className="text-input sn-input sn-select" value={filters.sort} onChange={(event) => apply({ sort: event.target.value as DiscoverSort })} aria-label="Sıralama">
          {(Object.keys(DISCOVER_SORT_LABELS) as DiscoverSort[]).map((sort) => <option key={sort} value={sort}>{DISCOVER_SORT_LABELS[sort]}</option>)}
        </select>
        <form
          className="sn-discover-numbers"
          onSubmit={(event) => {
            event.preventDefault();
            void load(filters);
          }}
        >
          <input className="text-input sn-input" value={filters.minScore} onChange={(event) => setFilters((current) => ({ ...current, minScore: event.target.value }))} placeholder="Min TMDb" inputMode="decimal" aria-label="En düşük TMDb puanı" />
          <input className="text-input sn-input" value={filters.yearFrom} onChange={(event) => setFilters((current) => ({ ...current, yearFrom: event.target.value }))} placeholder="Yıl min" inputMode="numeric" aria-label="En erken yıl" />
          <input className="text-input sn-input" value={filters.yearTo} onChange={(event) => setFilters((current) => ({ ...current, yearTo: event.target.value }))} placeholder="Yıl max" inputMode="numeric" aria-label="En geç yıl" />
          <button type="submit" className="secondary-btn sn-btn" disabled={loading}>{loading ? 'Yükleniyor…' : 'Uygula'}</button>
        </form>
        <button type="button" className="sn-link-btn" onClick={() => apply({ ...DEFAULT_DISCOVER_FILTERS })}>Sıfırla</button>
      </div>
      {message ? <div className={message.includes('etkin değil') || message.includes('bulunamadı') ? 'sn-info' : 'sn-muted'} role="status">{message}</div> : null}
      <div className="sn-discover-grid">
        {rows.map((row) => {
          const inList = isInList(row);
          return (
            <button key={row.key} type="button" className={`sn-discover-card${inList ? ' in-list' : ''}`} onClick={() => onPick(row)} title={inList ? 'Listende zaten var' : 'Listeye eklemek için seç'}>
              {isDisplayableCover(row.poster) ? <img src={row.poster} alt="" loading="lazy" decoding="async" /> : <span className="sn-discover-fallback" aria-hidden="true">?</span>}
              <strong>{row.title}</strong>
              <small>{[row.year, row.category, row.tmdbRating ? `TMDb ${row.tmdbRating}` : ''].filter(Boolean).join(' · ')}</small>
              {inList ? <span className="sn-badge">Listende</span> : null}
            </button>
          );
        })}
        {!rows.length && loading ? <div className="sn-muted">Öneriler yükleniyor…</div> : null}
      </div>
    </div>
  );
}
