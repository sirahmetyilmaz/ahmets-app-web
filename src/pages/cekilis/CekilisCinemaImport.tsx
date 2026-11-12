import { useMemo, useState } from 'react';
import { HorizontalScroller } from '../../components/HorizontalScroller';
import {
  ToolIcon,
  SINEMA_LIST_KEY,
  loadJson,
  normalizeCinemaItem,
  parseDurationToMinutes,
  type CinemaDrawType,
  type CinemaItem,
  type FilmLengthFilter,
} from '../../app/shared';
import { normalizeNameKey } from './cekilisCore';

export type CinemaImportPick = { title: string; id: string };

type Props = {
  existingKeys: Set<string>;
  /** The participant list already has lines (then "replace" is offered next to "add"). */
  hasEntries: boolean;
  disabled: boolean;
  onImport: (items: CinemaImportPick[]) => void;
  /** Replace the whole list with these titles (undoable by the page). */
  onReplace: (items: CinemaImportPick[]) => void;
  onClose: () => void;
};

/** Read-only view of @Sinema:list ("İzleyeceğim" items); never writes the cinema list. */
const loadWaitingCinemaItems = () => {
  const list = loadJson<Partial<CinemaItem>[]>(SINEMA_LIST_KEY, []);
  if (!Array.isArray(list)) return [] as CinemaItem[];
  return list
    .map((item, index) => {
      try {
        return normalizeCinemaItem(item, index);
      } catch {
        return null;
      }
    })
    .filter((item): item is CinemaItem => item !== null && item.status === 'İzleyeceğim' && Boolean(item.title?.trim()));
};

/**
 * Import titles only; when two picked items share a title (remakes), the year is added so both
 * stay distinct names.
 */
export const buildCinemaImportPicks = (items: CinemaItem[]): CinemaImportPick[] => {
  const titleCounts = new Map<string, number>();
  items.forEach((item) => {
    const key = normalizeNameKey(item.title);
    titleCounts.set(key, (titleCounts.get(key) || 0) + 1);
  });
  return items.map((item) => {
    const title = item.title.replace(/\s+/g, ' ').trim();
    const needsYear = (titleCounts.get(normalizeNameKey(title)) || 0) > 1 && item.year;
    return { title: needsYear ? `${title} (${item.year})` : title, id: item.id };
  });
};

export function CekilisCinemaImport({ existingKeys, hasEntries, disabled, onImport, onReplace, onClose }: Props) {
  const [items] = useState(loadWaitingCinemaItems);
  const [typeFilter, setTypeFilter] = useState<CinemaDrawType>('Film');
  const [genreFilter, setGenreFilter] = useState('Tümü');
  const [lengthFilter, setLengthFilter] = useState<FilmLengthFilter>('Tümü');

  const typeCounts = useMemo(() => ({
    Film: items.filter((item) => item.category === 'Film').length,
    Dizi: items.filter((item) => item.category === 'Dizi').length,
  }), [items]);

  const genreCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: 0 };
    items.filter((item) => item.category === typeFilter).forEach((item) => {
      counts.Tümü += 1;
      (item.genre || '').split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => {
        counts[token] = (counts[token] || 0) + 1;
      });
    });
    return counts;
  }, [items, typeFilter]);

  const lengthCounts = useMemo(() => {
    const counts: Record<FilmLengthFilter, number> = { Tümü: 0, 'Kısa Film': 0, 'Uzun Film': 0 };
    items.filter((item) => item.category === 'Film').forEach((item) => {
      counts.Tümü += 1;
      const minutes = parseDurationToMinutes(item.duration);
      if (!minutes) return;
      if (minutes < 105) counts['Kısa Film'] += 1;
      if (minutes > 105) counts['Uzun Film'] += 1;
    });
    return counts;
  }, [items]);

  const pool = useMemo(() => items.filter((item) => {
    if (item.category !== typeFilter) return false;
    if (genreFilter !== 'Tümü') {
      const haystack = (item.genre || '').toLocaleLowerCase('tr-TR');
      if (!haystack.includes(genreFilter.toLocaleLowerCase('tr-TR'))) return false;
    }
    if (typeFilter === 'Film' && lengthFilter !== 'Tümü') {
      const minutes = parseDurationToMinutes(item.duration);
      if (!minutes) return false;
      if (lengthFilter === 'Kısa Film' && minutes >= 105) return false;
      if (lengthFilter === 'Uzun Film' && minutes <= 105) return false;
    }
    return true;
  }), [genreFilter, items, lengthFilter, typeFilter]);

  const picks = useMemo(() => buildCinemaImportPicks(pool), [pool]);
  const newCount = picks.filter((pick) => !existingKeys.has(normalizeNameKey(pick.title))).length;

  return (
    <div className="ck-import" role="region" aria-label="Sinema listesinden aktar">
      <div className="ck-import-head">
        <strong><ToolIcon name="movie" className="tool-icon" /> Sinemadan aktar</strong>
        <span className="muted">"İzleyeceğim" listenden, yalnızca başlıklarıyla eklenir. Sinema listen değişmez.</span>
      </div>
      {items.length === 0 ? (
        <p className="muted ck-import-empty">Sinema listende "İzleyeceğim" durumunda kayıt yok.</p>
      ) : (
        <>
          <div className="ck-chip-row" role="group" aria-label="Tür">
            {(['Film', 'Dizi'] as const).map((type) => (
              <button
                key={type}
                type="button"
                className={typeFilter === type ? 'home-filter-chip active' : 'home-filter-chip'}
                aria-pressed={typeFilter === type}
                onClick={() => { setTypeFilter(type); setGenreFilter('Tümü'); setLengthFilter('Tümü'); }}
              >
                {type} <span className="home-filter-count">{typeCounts[type]}</span>
              </button>
            ))}
            {typeFilter === 'Film' ? (['Tümü', 'Kısa Film', 'Uzun Film'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                className={lengthFilter === filter ? 'home-filter-chip active' : 'home-filter-chip'}
                aria-pressed={lengthFilter === filter}
                onClick={() => setLengthFilter(filter)}
              >
                {filter === 'Tümü' ? 'Her süre' : filter} <span className="home-filter-count">{lengthCounts[filter]}</span>
              </button>
            )) : null}
          </div>
          <HorizontalScroller className="ck-chip-row ck-chip-scroll" role="group" aria-label="Tür filtresi">
            {Object.keys(genreCounts).map((genre) => (
              <button
                key={genre}
                type="button"
                className={genreFilter === genre ? 'home-filter-chip active' : 'home-filter-chip'}
                aria-pressed={genreFilter === genre}
                onClick={() => setGenreFilter(genre)}
              >
                {genre} <span className="home-filter-count">{genreCounts[genre] || 0}</span>
              </button>
            ))}
          </HorizontalScroller>
          <p className="muted ck-import-preview">
            {pool.length === 0
              ? 'Bu filtrede kayıt yok.'
              : `${pool.length} kayıt: ${picks.slice(0, 4).map((pick) => pick.title).join(', ')}${pool.length > 4 ? ` +${pool.length - 4}` : ''}`}
          </p>
        </>
      )}
      <div className="ck-import-actions">
        <button type="button" className="home-text-btn" onClick={onClose}>Kapat</button>
        {hasEntries && picks.length > 0 ? (
          <button
            type="button"
            className="secondary-btn home-btn"
            disabled={disabled}
            onClick={() => onReplace(picks)}
            title="Mevcut listeyi silip yalnızca bu başlıkları koyar (Geri al ile dönülebilir)"
          >
            Listeyi bunlarla değiştir
          </button>
        ) : null}
        <button
          type="button"
          className="primary-btn home-btn"
          disabled={disabled || newCount === 0}
          onClick={() => onImport(picks)}
        >
          {newCount > 0 ? `${newCount} başlığı ekle` : 'Eklenecek yeni başlık yok'}
        </button>
      </div>
    </div>
  );
}
