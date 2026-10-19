import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { normalizeCinemaRating, normalizeDurationByCategory } from '../../app/shared';
import type { CinemaItem } from '../../app/shared';
import { InlineNoteEditor } from './InlineNoteEditor';
import { statusClassName } from './CinemaCard';
import {
  CinemaServiceError,
  cinemaMetaLine,
  fetchTmdbDetails,
  formatCinemaDate,
  formatCinemaRating,
  formatTmdbLength,
  isDisplayableCover,
  searchTmdb,
  type CinemaProvider,
  type CinemaTmdbDetails,
  type TmdbSearchResult,
} from './cinemaModel';

export type CinemaDetailsModalProps = {
  item: CinemaItem | null;
  onClose: () => void;
  /** Applies a patch to the stored item (note, rating, TMDb match, filled fields). */
  onPatch: (id: string, patch: Partial<CinemaItem>, message?: string) => void;
  onNoteUnmountCommit: (id: string, note: string) => void;
  onEdit: (item: CinemaItem) => void;
  onCycleStatus: (item: CinemaItem) => void;
};

type DetailsState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'ready'; details: CinemaTmdbDetails }
  | { phase: 'error'; message: string; kind?: CinemaServiceError['kind'] };

function ProviderRow({ label, providers }: { label: string; providers: CinemaProvider[] }) {
  if (!providers.length) return null;
  return (
    <div className="sn-provider-row">
      <span className="sn-label">{label}</span>
      <div className="sn-provider-list">
        {providers.map((provider) => (
          <span key={provider.name} className="sn-provider" title={provider.name}>
            {provider.logoUrl ? <img src={provider.logoUrl} alt="" loading="lazy" /> : null}
            <span>{provider.name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function CinemaDetailsModal({ item, onClose, onPatch, onNoteUnmountCommit, onEdit, onCycleStatus }: CinemaDetailsModalProps) {
  const [state, setState] = useState<DetailsState>({ phase: 'idle' });
  const [ratingDraft, setRatingDraft] = useState('');
  const [ratingError, setRatingError] = useState('');
  const [matchOpen, setMatchOpen] = useState(false);
  const [matchQuery, setMatchQuery] = useState('');
  const [matchState, setMatchState] = useState<{ loading: boolean; message: string; results: TmdbSearchResult[] }>({ loading: false, message: '', results: [] });
  const requestRef = useRef(0);
  const itemId = item?.id;
  const tmdbKey = item ? `${item.tmdbId || ''}|${item.tmdbType || ''}|${item.imdbId || ''}` : '';
  const itemRef = useRef(item);
  itemRef.current = item;
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  useEffect(() => {
    if (!itemId) return;
    setRatingDraft(typeof itemRef.current?.personalRating === 'number' ? String(itemRef.current.personalRating) : '');
    setRatingError('');
    setMatchOpen(false);
    setMatchQuery(itemRef.current?.title || '');
    setMatchState({ loading: false, message: '', results: [] });
  }, [itemId]);

  const loadedRef = useRef<CinemaTmdbDetails | null>(null);
  useEffect(() => {
    const current = itemRef.current;
    if (!current) return;
    const loaded = loadedRef.current;
    // The auto-saved match changes tmdbKey; the details on screen already belong to it.
    if (loaded && loaded.tmdbId === current.tmdbId && loaded.tmdbType === current.tmdbType) return;
    loadedRef.current = null;
    const requestId = ++requestRef.current;
    const canLoad = Boolean((current.tmdbId && current.tmdbType) || (current.imdbId && /^tt\d{5,12}$/.test(current.imdbId)));
    if (!canLoad) {
      setState({ phase: 'idle' });
      return;
    }
    setState({ phase: 'loading' });
    fetchTmdbDetails({ tmdbId: current.tmdbId, tmdbType: current.tmdbType, imdbId: current.imdbId })
      .then((details) => {
        if (requestId !== requestRef.current) return;
        loadedRef.current = details;
        setState({ phase: 'ready', details });
        const latest = itemRef.current;
        // Remember the match (optional fields only) so the next open is a direct lookup.
        if (latest && (latest.tmdbId !== details.tmdbId || latest.tmdbType !== details.tmdbType || (!latest.imdbId && details.imdbId))) {
          onPatchRef.current(latest.id, { tmdbId: details.tmdbId, tmdbType: details.tmdbType, ...(latest.imdbId ? {} : details.imdbId ? { imdbId: details.imdbId } : {}) });
        }
      })
      .catch((error: unknown) => {
        if (requestId !== requestRef.current) return;
        setState({
          phase: 'error',
          message: error instanceof CinemaServiceError ? error.message : 'Ayrıntılar alınamadı.',
          kind: error instanceof CinemaServiceError ? error.kind : undefined,
        });
      });
  }, [itemId, tmdbKey]);

  if (!item) return null;

  const commitRating = () => {
    const text = ratingDraft.trim();
    const current = typeof item.personalRating === 'number' ? String(item.personalRating) : '';
    if (text === current) {
      setRatingError('');
      return;
    }
    const value = text ? normalizeCinemaRating(text) : undefined;
    if (text && value === undefined) {
      setRatingError('Puan 0 ile 10 arasında olmalı.');
      return;
    }
    setRatingError('');
    onPatch(item.id, { personalRating: value }, value === undefined ? 'Puan kaldırıldı.' : 'Puan kaydedildi.');
  };

  const runMatchSearch = async () => {
    const query = matchQuery.trim();
    if (query.length < 2) {
      setMatchState({ loading: false, message: 'En az 2 karakter yaz.', results: [] });
      return;
    }
    setMatchState({ loading: true, message: '', results: [] });
    try {
      const results = await searchTmdb(query, item.category);
      setMatchState({ loading: false, message: results.length ? '' : 'TMDb’de sonuç bulunamadı.', results });
    } catch (error) {
      setMatchState({ loading: false, message: error instanceof CinemaServiceError ? error.message : 'Arama yapılamadı.', results: [] });
    }
  };

  const details = state.phase === 'ready' ? state.details : null;
  const poster = isDisplayableCover(item.coverUrl) ? item.coverUrl : details?.posterUrl;
  const missingFill: Partial<CinemaItem> = {};
  if (details) {
    if (!isDisplayableCover(item.coverUrl) && details.posterUrl) missingFill.coverUrl = details.posterUrl;
    if (!item.year && details.year) missingFill.year = details.year;
    if (!item.duration) {
      const length = details.tmdbType === 'movie'
        ? (details.runtime ? normalizeDurationByCategory(String(details.runtime), 'Film') : undefined)
        : (details.seasons ? `${details.seasons} sezon` : undefined);
      if (length) missingFill.duration = length;
    }
  }
  const missingCount = Object.keys(missingFill).length;
  const dates = [
    item.startedAt ? `Başladı: ${formatCinemaDate(item.startedAt)}` : '',
    item.finishedAt ? `Bitti: ${formatCinemaDate(item.finishedAt)}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <Modal
      open
      title={item.title}
      onClose={onClose}
      className="sn-modal sn-details-modal"
      actions={(
        <>
          <button type="button" className="secondary-btn sn-btn" onClick={onClose}>Kapat</button>
          <button type="button" className="primary-btn sn-btn" onClick={() => onEdit(item)}>Düzenle</button>
        </>
      )}
    >
      <div className="sn-details">
        <div className="sn-details-head">
          {poster ? <img className="sn-details-poster" src={poster} alt="" /> : <div className="sn-details-poster sn-poster-fallback" aria-hidden="true">{item.category}</div>}
          <div className="sn-details-head-text">
            {details?.originalTitle && details.originalTitle !== item.title ? <div className="sn-dim">{details.originalTitle}</div> : null}
            <div className="sn-muted">{cinemaMetaLine(item) || item.category}</div>
            {item.genre ? <div className="sn-dim">{item.genre}</div> : null}
            <div className="sn-card-badges">
              <button type="button" className={`sn-status-pill ${statusClassName(item.status)}`} onClick={() => onCycleStatus(item)} title="Durumu değiştir">{item.status}</button>
              {item.imdbRating ? <span className="sn-badge">IMDb {item.imdbRating}</span> : null}
              {typeof details?.voteAverage === 'number' && details.voteAverage > 0 ? <span className="sn-badge">TMDb {details.voteAverage.toFixed(1)}</span> : null}
              {item.isFavorite ? <span className="sn-badge">♥ Favori</span> : null}
              {item.wouldRevisit ? <span className="sn-badge">Tekrar izlerim</span> : null}
            </div>
            {dates ? <div className="sn-dim">{dates}</div> : null}
          </div>
        </div>

        <section className="sn-details-section" aria-label="Benim bilgilerim">
          <div className="sn-rating-row">
            <label className="sn-field">
              <span className="sn-label">Puanım (0–10)</span>
              <input
                className="text-input sn-input sn-input-narrow"
                value={ratingDraft}
                inputMode="decimal"
                placeholder="–"
                onChange={(event) => setRatingDraft(event.target.value)}
                onBlur={commitRating}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitRating();
                  }
                }}
              />
            </label>
            {typeof item.personalRating === 'number' ? <span className="sn-muted">Kayıtlı: ★ {formatCinemaRating(item.personalRating)}</span> : null}
          </div>
          {ratingError ? <div className="sn-error" role="alert">{ratingError}</div> : null}
          <label className="sn-field">
            <span className="sn-label">Not</span>
            <InlineNoteEditor
              key={item.id}
              value={item.note || ''}
              placeholder="Bu kayıtla ilgili not…"
              onCommit={(next) => onPatch(item.id, { note: next })}
              onUnmountCommit={(next) => onNoteUnmountCommit(item.id, next)}
            />
          </label>
        </section>

        <section className="sn-details-section" aria-label="TMDb bilgileri" aria-busy={state.phase === 'loading'}>
          <div className="sn-section-head">
            <strong>Hakkında</strong>
            {details || item.tmdbId || (state.phase === 'error' && state.kind !== 'not-deployed') ? (
              <button type="button" className="sn-link-btn" onClick={() => setMatchOpen((current) => !current)}>{matchOpen ? 'Vazgeç' : 'Eşleşmeyi değiştir'}</button>
            ) : null}
          </div>
          {state.phase === 'loading' ? <div className="sn-muted" role="status">TMDb bilgileri yükleniyor…</div> : null}
          {state.phase === 'error' ? <div className={state.kind === 'not-deployed' ? 'sn-info' : 'sn-error'} role="status">{state.message}</div> : null}
          {state.phase === 'idle' && !matchOpen ? (
            <div className="sn-info">
              Bu kayıt henüz TMDb ile eşleştirilmedi. Özet, oyuncular ve Türkiye’de nerede izlenebileceği için eşleştir.
              <div><button type="button" className="secondary-btn sn-btn sn-btn-sm" onClick={() => { setMatchOpen(true); void runMatchSearch(); }}>TMDb’de eşleştir</button></div>
            </div>
          ) : null}
          {matchOpen ? (
            <div className="sn-match">
              <div className="sn-search-row">
                <input
                  className="text-input sn-input"
                  value={matchQuery}
                  onChange={(event) => setMatchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void runMatchSearch();
                    }
                  }}
                  aria-label="TMDb'de ara"
                />
                <button type="button" className="secondary-btn sn-btn" onClick={() => void runMatchSearch()} disabled={matchState.loading}>{matchState.loading ? 'Aranıyor…' : 'Ara'}</button>
              </div>
              {matchState.message ? <div className="sn-hint" role="status">{matchState.message}</div> : null}
              {matchState.results.length ? (
                <ul className="sn-results">
                  {matchState.results.map((result) => (
                    <li key={`${result.tmdbType}-${result.tmdbId}`}>
                      <button
                        type="button"
                        className={`sn-result${item.tmdbId === result.tmdbId && item.tmdbType === result.tmdbType ? ' active' : ''}`}
                        onClick={() => {
                          setMatchOpen(false);
                          onPatch(item.id, { tmdbId: result.tmdbId, tmdbType: result.tmdbType }, 'TMDb ile eşleştirildi.');
                        }}
                      >
                        {result.posterUrl ? <img src={result.posterUrl} alt="" loading="lazy" /> : <span className="sn-result-fallback" aria-hidden="true">?</span>}
                        <span className="sn-result-text">
                          <strong>{result.title}</strong>
                          <small>{[result.year, result.tmdbType === 'tv' ? 'Dizi' : 'Film', result.originalTitle && result.originalTitle !== result.title ? result.originalTitle : ''].filter(Boolean).join(' · ')}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {details ? (
            <>
              {details.tagline ? <em className="sn-muted">“{details.tagline}”</em> : null}
              {details.overview ? <p className="sn-overview">{details.overview}{details.overviewLanguage === 'en' ? <span className="sn-dim"> (Türkçe özet yok; İngilizce)</span> : null}</p> : <p className="sn-muted">Özet bulunamadı.</p>}
              <div className="sn-detail-facts">
                {formatTmdbLength(details) ? <span><span className="sn-label">Süre</span> {formatTmdbLength(details)}</span> : null}
                {details.genres.length ? <span><span className="sn-label">Tür</span> {details.genres.join(', ')}</span> : null}
              </div>
              {details.cast.length ? (
                <div className="sn-cast">
                  <span className="sn-label">Oyuncular</span>
                  <ul>
                    {details.cast.map((person) => (
                      <li key={`${person.name}-${person.character || ''}`}>
                        {person.profileUrl ? <img src={person.profileUrl} alt="" loading="lazy" /> : <span className="sn-cast-fallback" aria-hidden="true">{person.name.slice(0, 1)}</span>}
                        <span><strong>{person.name}</strong>{person.character ? <small>{person.character}</small> : null}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="sn-providers">
                <span className="sn-label">Türkiye’de nerede izlenir?</span>
                {details.providers.flatrate.length || details.providers.rent.length || details.providers.buy.length ? (
                  <>
                    <ProviderRow label="Abonelik" providers={details.providers.flatrate} />
                    <ProviderRow label="Kirala" providers={details.providers.rent} />
                    <ProviderRow label="Satın al" providers={details.providers.buy} />
                  </>
                ) : <span className="sn-muted">Türkiye için yayın bilgisi yok.</span>}
                {details.providers.link ? <a className="sn-link-btn" href={details.providers.link} target="_blank" rel="noreferrer noopener">TMDb izleme sayfası ↗</a> : null}
                <span className="sn-dim">Yayın bilgisi: TMDb / JustWatch.</span>
              </div>
              {missingCount > 0 ? (
                <button type="button" className="secondary-btn sn-btn sn-btn-sm" onClick={() => onPatch(item.id, missingFill, 'Eksik bilgiler TMDb’den dolduruldu.')}>
                  Eksik bilgileri doldur ({Object.keys(missingFill).map((key) => (key === 'coverUrl' ? 'kapak' : key === 'year' ? 'yıl' : 'süre')).join(', ')})
                </button>
              ) : null}
            </>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}
