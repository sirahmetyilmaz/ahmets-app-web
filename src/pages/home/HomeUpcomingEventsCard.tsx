import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDateRangeTurkish, getSourceChipClassName, getSourceChipLabel } from '../../app/shared';
import type { UpcomingMonthlyEvent } from '../../app/shared';
import { HomeCard } from './HomeCard';

// The card sits near the top of the side column, so it starts short; "Tümünü göster" opens the rest.
const INITIAL_VISIBLE_EVENTS = 4;

const toUtcDay = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year || 1970, (month || 1) - 1, day || 1);
};

/** Whole days from `fromIso` to `toIso` (calendar days, DST-safe). */
export const getDayDifference = (fromIso: string, toIso: string) => Math.round((toUtcDay(toIso) - toUtcDay(fromIso)) / (24 * 60 * 60 * 1000));

export const getRelativeDayLabel = (startDate: string, endDate: string | undefined, todayKey: string) => {
  if (startDate < todayKey && (endDate || startDate) >= todayKey) return 'Devam ediyor';
  const diff = getDayDifference(todayKey, startDate);
  if (diff <= 0) return 'Bugün';
  if (diff === 1) return 'Yarın';
  return `${diff} gün sonra`;
};

type HomeUpcomingEventsCardProps = {
  events: UpcomingMonthlyEvent[];
  todayKey: string;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

export function HomeUpcomingEventsCard({ events, todayKey, collapsed, onToggleCollapsed }: HomeUpcomingEventsCardProps) {
  const [showAll, setShowAll] = useState(false);
  const visibleEvents = showAll ? events : events.slice(0, INITIAL_VISIBLE_EVENTS);

  return (
    <HomeCard
      title="Yaklaşan Etkinlikler"
      icon="calendar"
      className="home-events-card"
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      actions={events.length > 0 ? <span className="home-count-badge" title="Önümüzdeki 30 gün">{events.length}</span> : null}
    >
      {events.length === 0 ? (
        <div className="home-empty-line">
          <span>Önümüzdeki 30 günde etkinlik yok.</span>
          <Link to="/takvim" className="secondary-btn home-btn slim">Takvim'e git</Link>
        </div>
      ) : (
        <>
          <ul className="home-event-list">
            {visibleEvents.map((event) => {
              const linkDate = event.date < todayKey ? todayKey : event.date;
              const relativeLabel = getRelativeDayLabel(event.date, event.endDate, todayKey);
              const isSoon = relativeLabel === 'Bugün' || relativeLabel === 'Devam ediyor' || relativeLabel === 'Yarın';
              return (
                <li key={`${event.source}-${event.id}-${event.date}`} className="home-event-row">
                  <div className="home-event-copy">
                    <strong className="home-event-title">{event.title}</strong>
                    <span className="home-muted-line">
                      <span className={isSoon ? 'home-event-relative soon' : 'home-event-relative'}>{relativeLabel}</span>
                      {' • '}
                      {formatDateRangeTurkish(event.date, event.endDate)}
                    </span>
                  </div>
                  <div className="home-event-side">
                    {event.chipLabel && event.chipClassName
                      ? <span className={event.chipClassName}>{event.chipLabel}</span>
                      : <span className={getSourceChipClassName(event.source)}>{getSourceChipLabel(event.source)}</span>}
                    {event.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                    <Link
                      to={`/takvim?date=${linkDate}`}
                      className="home-link-btn"
                      aria-label={`"${event.title}" etkinliğini Takvim'de aç`}
                    >
                      Takvim'de aç
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {events.length > INITIAL_VISIBLE_EVENTS ? (
            <button type="button" className="home-text-btn" onClick={() => setShowAll((current) => !current)} aria-expanded={showAll}>
              {showAll ? 'Daha az göster' : `Tümünü göster (${events.length})`}
            </button>
          ) : null}
        </>
      )}
    </HomeCard>
  );
}
