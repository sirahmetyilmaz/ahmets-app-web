import { useEffect, useMemo, useState } from 'react';
import type { CinemaItem } from '../../app/shared';
import { statusClassName } from './CinemaCard';
import {
  CinemaServiceError,
  fetchTmdbPerson,
  formatCinemaRating,
  matchPersonCredits,
  type CinemaPersonCredit,
  type CinemaPersonCredits,
  type CinemaPersonRole,
} from './cinemaModel';

/** How many "other works" are shown (actors can have hundreds of credits). */
const OTHER_WORKS_LIMIT = 30;

export type CinemaPersonTarget = { id: number; name: string; role: CinemaPersonRole };

type Props = {
  target: CinemaPersonTarget;
  items: CinemaItem[];
  onOpenItem: (item: CinemaItem) => void;
  onQuickAdd: (credit: CinemaPersonCredit) => void;
};

type LoadState =
  | { phase: 'loading' }
  | { phase: 'ready'; data: CinemaPersonCredits }
  | { phase: 'error'; message: string };

const creditMeta = (credit: CinemaPersonCredit) => [credit.year, credit.tmdbType === 'tv' ? 'Dizi' : 'Film'].filter(Boolean).join(' · ');

/**
 * A director's / actor's works: the ones in the user's list first (with their status and rating),
 * then — collapsed — the other known works with a one-tap "+ İzleyeceğim". Read-only until a tap.
 */
export function CinemaPersonView({ target, items, onOpenItem, onQuickAdd }: Props) {
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [othersOpen, setOthersOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setState({ phase: 'loading' });
    setOthersOpen(false);
    fetchTmdbPerson(target.id, target.role)
      .then((data) => { if (alive) setState({ phase: 'ready', data }); })
      .catch((error: unknown) => {
        if (alive) setState({ phase: 'error', message: error instanceof CinemaServiceError ? error.message : 'Filmografi alınamadı.' });
      });
    return () => {
      alive = false;
    };
  }, [target.id, target.role]);

  const matched = useMemo(
    () => (state.phase === 'ready' ? matchPersonCredits(state.data.credits, items) : { inList: [], others: [] }),
    [items, state],
  );

  if (state.phase === 'loading') return <div className="sn-muted" role="status">{target.name} için filmografi yükleniyor…</div>;
  if (state.phase === 'error') return <div className="sn-error" role="alert">{state.message}</div>;

  const { person } = state.data;
  const roleLabel = target.role === 'director' ? 'Yönetmen / yaratıcı' : 'Oyuncu';
  const others = matched.others.slice(0, OTHER_WORKS_LIMIT);

  return (
    <div className="sn-person">
      <div className="sn-person-head">
        {person.profileUrl ? <img src={person.profileUrl} alt="" /> : <span className="sn-cast-fallback" aria-hidden="true">{person.name.slice(0, 1)}</span>}
        <div>
          <strong>{person.name || target.name}</strong>
          <div className="sn-dim">{roleLabel} · {state.data.credits.length} iş</div>
        </div>
      </div>

      <section className="sn-details-section" aria-label="Listendekiler">
        <div className="sn-section-head">
          <strong>Listende</strong>
          <span className="sn-badge">{matched.inList.length}</span>
        </div>
        {matched.inList.length === 0 ? (
          <p className="sn-muted">Listende bu kişinin bir işi yok.</p>
        ) : (
          <ul className="sn-person-list">
            {matched.inList.map(({ credit, item }) => (
              <li key={item.id}>
                <button type="button" className="sn-person-row" onClick={() => onOpenItem(item)} title="Ayrıntıları aç">
                  {credit.posterUrl || item.coverUrl
                    ? <img src={item.coverUrl || credit.posterUrl} alt="" loading="lazy" />
                    : <span className="sn-result-fallback" aria-hidden="true">?</span>}
                  <span className="sn-person-row-text">
                    <strong>{item.title}</strong>
                    <small>{[creditMeta(credit), credit.roles[0]].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="sn-person-row-side">
                    {typeof item.personalRating === 'number' ? <span className="sn-badge sn-badge-rating">★ {formatCinemaRating(item.personalRating)}</span> : null}
                    <span className={`sn-status-pill static ${statusClassName(item.status)}`}>{item.status}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {others.length > 0 ? (
        <section className="sn-details-section" aria-label="Diğer işleri">
          <button type="button" className="sn-person-toggle" onClick={() => setOthersOpen((open) => !open)} aria-expanded={othersOpen}>
            <strong>Diğer işleri</strong>
            <span className="sn-badge">{matched.others.length > OTHER_WORKS_LIMIT ? `${OTHER_WORKS_LIMIT}+` : matched.others.length}</span>
            <span className="sn-person-chevron" aria-hidden="true">{othersOpen ? '▾' : '▸'}</span>
          </button>
          {othersOpen ? (
            <ul className="sn-person-list">
              {others.map((credit) => (
                <li key={`${credit.tmdbType}-${credit.tmdbId}`}>
                  <div className="sn-person-row static">
                    {credit.posterUrl ? <img src={credit.posterUrl} alt="" loading="lazy" /> : <span className="sn-result-fallback" aria-hidden="true">?</span>}
                    <span className="sn-person-row-text">
                      <strong>{credit.title}</strong>
                      <small>{[creditMeta(credit), credit.roles[0], typeof credit.voteAverage === 'number' && credit.voteAverage > 0 ? `TMDb ${credit.voteAverage.toFixed(1)}` : ''].filter(Boolean).join(' · ')}</small>
                    </span>
                    <button type="button" className="secondary-btn sn-btn sn-btn-sm" onClick={() => onQuickAdd(credit)}>+ İzleyeceğim</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
