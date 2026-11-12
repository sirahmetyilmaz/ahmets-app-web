import { memo } from 'react';
import { ToolIcon } from '../../app/shared';
import type { CinemaItem } from '../../app/shared';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu';
import { cinemaMetaLine, formatCinemaDate, formatCinemaProgress, formatCinemaRating, isDisplayableCover, readCinemaProgress, CINEMA_STATUSES } from './cinemaModel';

export type CinemaCardActions = {
  onOpenDetails: (item: CinemaItem) => void;
  /** "+1 bölüm" on a series card (starts at S1 · B1 when there is no progress yet). */
  onAdvanceEpisode: (item: CinemaItem) => void;
  onEdit: (item: CinemaItem) => void;
  onCycleStatus: (item: CinemaItem) => void;
  onSetStatus: (item: CinemaItem, status: CinemaItem['status']) => void;
  onToggleFavorite: (item: CinemaItem) => void;
  onToggleRevisit: (item: CinemaItem) => void;
  onPickDate: (item: CinemaItem, mode: 'start' | 'finish') => void;
  onClearDates: (item: CinemaItem) => void;
  onDelete: (item: CinemaItem) => void;
};

export const statusClassName = (status: CinemaItem['status']) =>
  (status === 'İzleyeceğim' ? 'is-waiting' : status === 'İzliyorum' ? 'is-watching' : 'is-done');

const buildMenuItems = (item: CinemaItem, actions: CinemaCardActions): OverflowMenuItem[] => [
  { label: 'Detaylar', onSelect: () => actions.onOpenDetails(item) },
  { label: 'Düzenle', onSelect: () => actions.onEdit(item) },
  ...CINEMA_STATUSES.filter((status) => status !== item.status).map((status, index) => ({
    label: `Durum: ${status}`,
    onSelect: () => actions.onSetStatus(item, status),
    separated: index === 0,
  })),
  { label: item.startedAt ? 'Başlama tarihini değiştir' : 'Başlama tarihi seç', onSelect: () => actions.onPickDate(item, 'start'), separated: true },
  { label: item.finishedAt ? 'Bitiş tarihini değiştir' : 'Bitiş tarihi seç', onSelect: () => actions.onPickDate(item, 'finish') },
  ...(item.startedAt || item.finishedAt ? [{ label: 'Tarihleri temizle', onSelect: () => actions.onClearDates(item) }] : []),
  { label: item.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle', onSelect: () => actions.onToggleFavorite(item), separated: true },
  { label: item.wouldRevisit ? '“Tekrar izlerim”i kaldır' : 'Tekrar izlerim', onSelect: () => actions.onToggleRevisit(item) },
  { label: 'Sil', onSelect: () => actions.onDelete(item), tone: 'danger', separated: true },
];

function Poster({ item, className }: { item: CinemaItem; className: string }) {
  return isDisplayableCover(item.coverUrl) ? (
    <img src={item.coverUrl} alt="" className={className} loading="lazy" decoding="async" />
  ) : (
    <div className={`${className} sn-poster-fallback`} aria-hidden="true">
      <ToolIcon name="movie" className="tool-icon" />
      <span>{item.category}</span>
    </div>
  );
}

function CinemaCardBase({ item, view, actions }: { item: CinemaItem; view: 'list' | 'grid'; actions: CinemaCardActions }) {
  const rating = formatCinemaRating(item.personalRating);
  const statusButton = (
    <button
      type="button"
      className={`sn-status-pill ${statusClassName(item.status)}`}
      title="Durumu değiştir (sıradaki duruma geçer)"
      aria-label={`Durum: ${item.status}. Değiştirmek için tıkla.`}
      onClick={(event) => {
        event.stopPropagation();
        actions.onCycleStatus(item);
      }}
    >
      {item.status}
    </button>
  );
  const menu = <OverflowMenu label={`${item.title} için işlemler`} items={buildMenuItems(item, actions)} />;
  const progress = item.category === 'Dizi' ? readCinemaProgress(item) : undefined;
  // Quick "+1": series being watched, or with progress that is not finished yet.
  const canAdvance = item.category === 'Dizi' && item.status !== 'İzledim' && (item.status === 'İzliyorum' || Boolean(progress));
  const progressLabel = progress ? formatCinemaProgress(progress) : '';
  const advanceButton = canAdvance ? (
    <button
      type="button"
      className="sn-episode-btn"
      title={progress ? 'Sonraki bölümü izledim' : 'İlk bölümü izledim (S1 · B1)'}
      aria-label={`${item.title}: bir sonraki bölümü izlendi işaretle`}
      onClick={(event) => {
        event.stopPropagation();
        actions.onAdvanceEpisode(item);
      }}
    >
      +1 bölüm
    </button>
  ) : null;

  if (view === 'grid') {
    return (
      <article className="sn-tile">
        <button type="button" className="sn-tile-open" onClick={() => actions.onOpenDetails(item)} aria-label={`${item.title} detaylarını aç`}>
          <Poster item={item} className="sn-tile-poster" />
          {rating ? <span className="sn-tile-rating" aria-label={`Puanım ${rating}`}>★ {rating}</span> : null}
          {item.isFavorite ? <span className="sn-tile-fav" aria-label="Favori">♥</span> : null}
        </button>
        <div className="sn-tile-body">
          <strong className="sn-tile-title" title={item.title}>{item.title}</strong>
          <span className="sn-muted sn-ellipsis">{cinemaMetaLine(item) || item.category}</span>
          {progressLabel || advanceButton ? (
            <div className="sn-tile-progress">
              {progressLabel ? <span className="sn-progress-badge" title="İzlediğin son bölüm">{progressLabel}</span> : null}
              {advanceButton}
            </div>
          ) : null}
          <div className="sn-tile-foot">
            {statusButton}
            {menu}
          </div>
        </div>
      </article>
    );
  }

  const dates = [
    item.startedAt ? `Başladı ${formatCinemaDate(item.startedAt)}` : '',
    item.finishedAt ? `Bitti ${formatCinemaDate(item.finishedAt)}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <article className="sn-card">
      <button type="button" className="sn-card-poster-btn" onClick={() => actions.onOpenDetails(item)} aria-label={`${item.title} detaylarını aç`}>
        <Poster item={item} className="sn-card-poster" />
      </button>
      <div className="sn-card-body">
        <div className="sn-card-title-row">
          <button type="button" className="sn-card-title" onClick={() => actions.onOpenDetails(item)}>{item.title}</button>
          {item.isFavorite ? <span className="sn-fav-mark" title="Favori" aria-label="Favori">♥</span> : null}
        </div>
        <div className="sn-muted sn-ellipsis">{cinemaMetaLine(item)}</div>
        {item.genre ? <div className="sn-dim sn-ellipsis">{item.genre}</div> : null}
        <div className="sn-card-badges">
          {statusButton}
          {progressLabel ? <span className="sn-badge sn-progress-badge" title="İzlediğin son bölüm">{progressLabel}</span> : null}
          {advanceButton}
          {rating ? <span className="sn-badge sn-badge-rating" title="Benim puanım">★ {rating}</span> : null}
          {item.imdbRating ? <span className="sn-badge" title="IMDb puanı">IMDb {item.imdbRating}</span> : null}
          {item.wouldRevisit ? <span className="sn-badge">Tekrar izlerim</span> : null}
        </div>
        {dates ? <div className="sn-dim">{dates}</div> : null}
        {item.note ? <div className="sn-note-preview">{item.note}</div> : null}
      </div>
      <div className="sn-card-aside">{menu}</div>
    </article>
  );
}

export const CinemaCard = memo(CinemaCardBase);
