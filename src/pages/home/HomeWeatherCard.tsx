import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ToolIcon, formatHourMinuteInput, getOutfitSuggestion, toMinuteValue } from '../../app/shared';
import type { HomeHourlyForecastItem, HomeWeather } from '../../app/shared';
import { HomeCard } from './HomeCard';

const HOURLY_STRIP_HOURS = 12;

const formatClockTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

const getLocalDateKey = (timestamp: number) => {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

type WeatherKind = 'sun' | 'moon' | 'partly' | 'cloud' | 'rain' | 'storm' | 'snow' | 'fog';

/** Kind for an OpenWeather-style icon code ("01d", "10n", ...); clear skies show a moon at night. */
const getWeatherKind = (icon: string, hour?: number): WeatherKind => {
  const code = (icon || '').slice(0, 2);
  const isNight = (icon || '').endsWith('n') || (typeof hour === 'number' && (hour < 6 || hour >= 20));
  if (code === '01') return isNight ? 'moon' : 'sun';
  if (code === '02') return isNight ? 'cloud' : 'partly';
  if (code === '03') return 'partly';
  if (code === '09' || code === '10') return 'rain';
  if (code === '11') return 'storm';
  if (code === '13') return 'snow';
  if (code === '50') return 'fog';
  return 'cloud';
};

const CLOUD_PATH = 'M7 18h10.5a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.2 9.6 4.2 4.2 0 0 0 7 18z';

/**
 * Themed SVG weather glyph. OS emoji (🌫️, ☁️) render as flat white blobs on Windows, so the
 * card draws its own icons from the palette instead.
 */
function WeatherGlyph({ icon, hour, className }: { icon: string; hour?: number; className?: string }) {
  const kind = getWeatherKind(icon, hour);
  const sun = 'var(--accent)';
  const cloud = 'var(--text-soft)';
  const wet = 'var(--g-dil)';
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'sun' ? (
        <g stroke={sun} strokeWidth="1.8">
          <circle cx="12" cy="12" r="4.2" fill={sun} />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </g>
      ) : null}
      {kind === 'moon' ? <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" fill={sun} /> : null}
      {kind === 'partly' ? (
        <>
          <g stroke={sun} strokeWidth="1.6">
            <circle cx="9" cy="8.5" r="3.2" fill={sun} />
            <path d="M9 2.6v1.3M3.1 8.5h1.3M4.8 4.3l.9.9M13.2 4.3l-.9.9" />
          </g>
          <path d={CLOUD_PATH} fill={cloud} transform="translate(1.5 1.5)" />
        </>
      ) : null}
      {kind === 'cloud' || kind === 'fog' ? <path d={CLOUD_PATH} fill={cloud} transform={kind === 'fog' ? 'translate(0 -3)' : undefined} /> : null}
      {kind === 'fog' ? <path d="M4 18.5h16M6.5 21.5h11" stroke={cloud} strokeWidth="1.8" /> : null}
      {kind === 'rain' || kind === 'storm' || kind === 'snow' ? <path d={CLOUD_PATH} fill={cloud} transform="translate(0 -4)" /> : null}
      {kind === 'rain' ? <path d="M8.5 17l-1 3M12.5 17l-1 3M16.5 17l-1 3" stroke={wet} strokeWidth="1.8" /> : null}
      {kind === 'storm' ? <path d="M12.5 15.5l-2 3.5h3l-2 3.5" stroke={sun} strokeWidth="1.8" /> : null}
      {kind === 'snow' ? (
        <g fill={wet}>
          <circle cx="8" cy="18" r="1.1" /><circle cx="12" cy="20" r="1.1" /><circle cx="16" cy="18" r="1.1" />
        </g>
      ) : null}
    </svg>
  );
}

/** The next occurrence of a daily HH:MM-HH:MM window that has not fully passed yet. */
const getNextOutingWindow = (startMinutes: number, endMinutes: number, now: number) => {
  const overnight = endMinutes < startMinutes;
  const at = (dayOffset: number, minutes: number) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + dayOffset);
    date.setMinutes(minutes);
    return date.getTime();
  };
  for (const offset of [-1, 0, 1]) {
    const start = at(offset, startMinutes);
    const end = at(offset + (overnight ? 1 : 0), endMinutes);
    if (end >= now) return { start, end };
  }
  return { start: at(1, startMinutes), end: at(1 + (overnight ? 1 : 0), endMinutes) };
};

const buildOutingSuggestion = (hourly: HomeHourlyForecastItem[], startTime: string, endTime: string, now: number) => {
  const start = toMinuteValue(startTime);
  const end = toMinuteValue(endTime);
  if (start === null || end === null) return 'Saatleri SS:DD biçiminde gir (örn. 16:00 - 21:00).';
  if (hourly.length === 0) return 'Saatlik tahmin yükleniyor.';
  const range = getNextOutingWindow(start, end, now);
  const todayKey = getLocalDateKey(now);
  const startsTomorrow = getLocalDateKey(range.start) !== todayKey && range.start > now;
  const endsTomorrow = getLocalDateKey(range.end) !== todayKey;
  const rangeLabel = startsTomorrow
    ? `Yarın ${startTime}-${endTime}`
    : endsTomorrow
      ? `Bugün ${startTime} - yarın ${endTime}`
      : range.start <= now
        ? `Şu an - ${endTime}`
        : `Bugün ${startTime}-${endTime}`;
  const currentHourStart = new Date(now);
  currentHourStart.setMinutes(0, 0, 0);
  const selected = hourly.filter((item) => item.dt >= Math.max(range.start, currentHourStart.getTime()) && item.dt <= range.end);
  if (selected.length === 0) return `${rangeLabel}: bu aralık için saatlik tahmin yok. Aralığı yakın saatlere çekebilirsin.`;
  const maxRain = Math.max(...selected.map((item) => item.rainProbability));
  const maxWind = Math.max(...selected.map((item) => item.windSpeed));
  const maxFeels = Math.max(...selected.map((item) => item.feelsLike));
  const minFeels = Math.min(...selected.map((item) => item.feelsLike));
  const worst = selected.find((item) => item.rainProbability === maxRain) || selected[0];
  const lastCovered = selected[selected.length - 1];
  const coverageNote = lastCovered.dt + 60 * 60 * 1000 <= range.end ? ` (Tahmin ${lastCovered.time} saatine kadar mevcut.)` : '';
  if (maxRain >= 0.45) {
    return `${rangeLabel}: yağış olasılığı yüksek (%${Math.round(maxRain * 100)}). Şemsiye al, planı kısa tut.${coverageNote}`;
  }
  if (maxWind >= 10) {
    return `${rangeLabel}: rüzgar kuvvetli (${maxWind.toFixed(1)} m/s). Dış katman ekle.${coverageNote}`;
  }
  return `${rangeLabel}: uygun görünüyor. Hissedilen ${Math.round(minFeels)}°C - ${Math.round(maxFeels)}°C. ${worst.outfitSuggestion}${coverageNote}`;
};

type HomeWeatherCardProps = {
  weather: HomeWeather | null;
  hourlyForecast: HomeHourlyForecastItem[];
  loading: boolean;
  error: string;
  canRetry: boolean;
  updatedAt: number | null;
  locationLabel: string;
  clockTick: number;
  showSettings: boolean;
  onToggleSettings: () => void;
  cityInput: string;
  districtInput: string;
  neighborhoodInput: string;
  onCityInputChange: (value: string) => void;
  onDistrictInputChange: (value: string) => void;
  onNeighborhoodInputChange: (value: string) => void;
  onSubmitLocation: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  outingOpen: boolean;
  onToggleOuting: () => void;
  outingStart: string;
  outingEnd: string;
  onOutingStartChange: (value: string) => void;
  onOutingEndChange: (value: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

export function HomeWeatherCard(props: HomeWeatherCardProps) {
  const {
    weather, hourlyForecast, loading, error, canRetry, updatedAt, locationLabel, clockTick, showSettings, onToggleSettings,
    cityInput, districtInput, neighborhoodInput, onCityInputChange, onDistrictInputChange, onNeighborhoodInputChange,
    onSubmitLocation, onRefresh, onRetry, outingOpen, onToggleOuting, outingStart, outingEnd, onOutingStartChange, onOutingEndChange,
    collapsed, onToggleCollapsed,
  } = props;
  const hourlyScrollRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef(0);
  const dragStartScrollRef = useRef(0);
  const draggingRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hourlyStrip = hourlyForecast.slice(0, HOURLY_STRIP_HOURS);

  const updateScrollState = () => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    setCanScrollLeft(node.scrollLeft > 8);
    setCanScrollRight(node.scrollLeft + node.clientWidth < node.scrollWidth - 8);
  };

  useEffect(() => {
    updateScrollState();
  }, [hourlyForecast, collapsed]);

  useEffect(() => {
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, []);

  const scrollHourly = (direction: 'left' | 'right') => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    node.scrollBy({ left: direction === 'right' ? 240 : -240, behavior: 'smooth' });
    window.setTimeout(updateScrollState, 220);
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    const node = hourlyScrollRef.current;
    if (!node) return;
    draggingRef.current = true;
    dragStartXRef.current = event.clientX;
    dragStartScrollRef.current = node.scrollLeft;
    node.classList.add('grabbing');
  };

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    const node = hourlyScrollRef.current;
    if (!node || !draggingRef.current) return;
    node.scrollLeft = dragStartScrollRef.current - (event.clientX - dragStartXRef.current);
  };

  const stopDragging = () => {
    const node = hourlyScrollRef.current;
    draggingRef.current = false;
    if (node) node.classList.remove('grabbing');
    updateScrollState();
  };

  const outingSuggestion = useMemo(
    () => buildOutingSuggestion(hourlyForecast, outingStart, outingEnd, Date.now()),
    // clockTick: re-evaluate "bugün/yarın" as time passes.
    [hourlyForecast, outingStart, outingEnd, clockTick]
  );

  const outfitSuggestion = weather
    ? getOutfitSuggestion(`${Math.round(weather.temp)}°C`, weather.description, weather.feelsLike, weather.windSpeed, weather.humidity, weather.rainProbability)
    : '';

  const submitLocation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loading) onSubmitLocation();
  };

  return (
    <HomeCard
      title="Hava Durumu"
      icon="weather"
      className="home-weather-card"
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      actions={(
        <>
          <button
            type="button"
            className={`home-icon-btn weather-refresh-btn${loading ? ' loading' : ''}`}
            onClick={onRefresh}
            disabled={loading}
            aria-label={loading ? 'Hava durumu yenileniyor' : 'Hava durumunu yenile'}
            aria-busy={loading}
            title="Hava durumunu yenile"
          >
            <ToolIcon name="refresh" className="tool-icon" />
          </button>
          <button
            type="button"
            className={`home-icon-btn${showSettings ? ' active' : ''}`}
            onClick={onToggleSettings}
            aria-label="Konum ayarları"
            aria-expanded={showSettings}
            title="Konumu değiştir"
          >
            <ToolIcon name="pin" className="tool-icon" />
          </button>
        </>
      )}
    >
      {showSettings ? (
        <form className="home-weather-settings" onSubmit={submitLocation}>
          <input className="text-input home-input" value={cityInput} onChange={(event) => onCityInputChange(event.target.value)} placeholder="İl" aria-label="İl" autoComplete="address-level1" />
          <input className="text-input home-input" value={districtInput} onChange={(event) => onDistrictInputChange(event.target.value)} placeholder="İlçe (isteğe bağlı)" aria-label="İlçe (isteğe bağlı)" autoComplete="address-level2" />
          <input className="text-input home-input" value={neighborhoodInput} onChange={(event) => onNeighborhoodInputChange(event.target.value)} placeholder="Mahalle (isteğe bağlı)" aria-label="Mahalle (isteğe bağlı)" />
          <div className="home-weather-settings-actions">
            <button type="submit" className="primary-btn home-btn" disabled={loading || !cityInput.trim()}>{loading ? 'Yükleniyor...' : 'Kaydet ve güncelle'}</button>
            <button type="button" className="secondary-btn home-btn" onClick={onToggleSettings}>Vazgeç</button>
          </div>
        </form>
      ) : null}

      {error ? (
        <div className="home-weather-error" role="alert">
          <span>{error}</span>
          {canRetry ? <button type="button" className="secondary-btn home-btn slim" onClick={onRetry} disabled={loading}>Tekrar dene</button> : null}
        </div>
      ) : null}

      {!weather && loading ? (
        <div className="home-weather-skeleton" aria-hidden="true">
          <div className="weather-skeleton-item home-weather-skeleton-hero" />
          <div className="home-weather-tiles">
            <div className="weather-skeleton-item" />
            <div className="weather-skeleton-item" />
            <div className="weather-skeleton-item" />
            <div className="weather-skeleton-item" />
          </div>
        </div>
      ) : null}
      {!weather && loading ? <p className="muted weather-loading-text" role="status">Hava durumu yükleniyor...</p> : null}

      {weather ? (
        <>
          <div className="home-weather-now">
            <WeatherGlyph icon={weather.icon} hour={new Date().getHours()} className="home-weather-emoji" />
            <div className="home-weather-now-main">
              <strong className="home-weather-temp">{Math.round(weather.temp)}°C</strong>
              <span className="home-weather-desc">{weather.description}</span>
            </div>
            <div className="home-weather-now-meta">
              <span className="home-weather-city" title={locationLabel}>{locationLabel}</span>
              {updatedAt ? (
                <span className="home-weather-updated" title={new Date(updatedAt).toLocaleString('tr-TR')}>
                  {`Son güncelleme: ${formatClockTime(updatedAt)}`}
                </span>
              ) : null}
            </div>
          </div>
          <div className="home-weather-tiles">
            <div className="home-weather-tile"><span className="home-weather-tile-label"><ToolIcon name="thermo" className="tool-icon" /> Hissedilen</span><strong>{Math.round(weather.feelsLike)}°C</strong></div>
            <div className="home-weather-tile"><span className="home-weather-tile-label"><ToolIcon name="drop" className="tool-icon" /> Nem</span><strong>%{Math.round(weather.humidity)}</strong></div>
            <div className="home-weather-tile"><span className="home-weather-tile-label"><ToolIcon name="wind" className="tool-icon" /> Rüzgar</span><strong>{weather.windSpeed.toFixed(1)} m/s</strong></div>
            <div className="home-weather-tile"><span className="home-weather-tile-label"><ToolIcon name="rain" className="tool-icon" /> Yağış</span><strong>%{Math.round(weather.rainProbability * 100)}</strong></div>
          </div>
          <p className="home-weather-outfit"><ToolIcon name="outfit" className="tool-icon" /><span>{outfitSuggestion}</span></p>
        </>
      ) : null}

      {hourlyStrip.length > 0 ? (
        <div className="home-hourly-shell">
          {canScrollLeft ? <button type="button" className="home-hourly-nav prev" onClick={() => scrollHourly('left')} aria-label="Önceki saatleri göster">‹</button> : null}
          <div
            className="home-hourly-scroll"
            ref={hourlyScrollRef}
            onScroll={updateScrollState}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={stopDragging}
            onMouseLeave={stopDragging}
          >
            <ol className="home-hourly-list" aria-label={`Önümüzdeki ${hourlyStrip.length} saat`}>
              {hourlyStrip.map((item) => (
                <li key={item.dt} className="home-hourly-item" title={item.description}>
                  <span className="home-hourly-time">{item.time}</span>
                  <span className="home-hourly-icon" role="img" aria-label={item.description}><WeatherGlyph icon={item.icon} hour={new Date(item.dt).getHours()} /></span>
                  <strong className="home-hourly-temp">{item.temp}</strong>
                  <span className="home-hourly-rain" aria-label={`Yağış olasılığı yüzde ${Math.round(item.rainProbability * 100)}`}>
                    <ToolIcon name="drop" className="tool-icon" />%{Math.round(item.rainProbability * 100)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
          {canScrollRight ? <button type="button" className="home-hourly-nav next" onClick={() => scrollHourly('right')} aria-label="Sonraki saatleri göster">›</button> : null}
        </div>
      ) : null}

      {weather || hourlyForecast.length > 0 ? (
        <div className="home-disclosure">
          <button type="button" className="home-disclosure-toggle" onClick={onToggleOuting} aria-expanded={outingOpen}>
            <ToolIcon name="route" className="tool-icon" />
            <span>Dışarı çıkış planı</span>
            <span className="home-disclosure-chevron" aria-hidden="true">{outingOpen ? '▴' : '▾'}</span>
          </button>
          {outingOpen ? (
            <div className="home-outing-panel">
              <div className="home-outing-inputs">
                <label className="home-outing-field">
                  <span>Başlangıç</span>
                  <input className="text-input home-input tiny" value={outingStart} onChange={(event) => onOutingStartChange(formatHourMinuteInput(event.target.value))} placeholder="16:00" aria-label="Çıkış başlangıç saati (SS:DD)" inputMode="numeric" maxLength={5} />
                </label>
                <label className="home-outing-field">
                  <span>Bitiş</span>
                  <input className="text-input home-input tiny" value={outingEnd} onChange={(event) => onOutingEndChange(formatHourMinuteInput(event.target.value))} placeholder="21:00" aria-label="Çıkış bitiş saati (SS:DD)" inputMode="numeric" maxLength={5} />
                </label>
              </div>
              <p className="home-outing-result" aria-live="polite">{outingSuggestion}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </HomeCard>
  );
}
