import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ToolIcon } from '../../app/shared';
import type { CountdownItem } from '../../app/shared';
import { Modal } from '../../components/Modal';
import { formatCountdownDateTime, getWeekdayLabelFromParts, parseCountdownDateTimeInput } from '../HomePageModel';
import { HomeCard } from './HomeCard';

const MONTH_OPTIONS: Array<[string, string]> = [
  ['01', 'Ocak'], ['02', 'Şubat'], ['03', 'Mart'], ['04', 'Nisan'], ['05', 'Mayıs'], ['06', 'Haziran'],
  ['07', 'Temmuz'], ['08', 'Ağustos'], ['09', 'Eylül'], ['10', 'Ekim'], ['11', 'Kasım'], ['12', 'Aralık'],
];

/** "3 gün 4 saat", "5 saat 12 dk", "8 dk" — the same units everywhere on Anasayfa. */
export const formatCountdownRemaining = (targetDate: string, now = Date.now()) => {
  const diff = new Date(targetDate).getTime() - now;
  if (!Number.isFinite(diff)) return '';
  if (diff <= 0) return 'Süre doldu';
  const totalMinutes = Math.max(1, Math.floor(diff / (60 * 1000)));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${days} gün ${hours} saat` : `${days} gün`;
  if (hours > 0) return minutes > 0 ? `${hours} saat ${minutes} dk` : `${hours} saat`;
  return `${minutes} dk`;
};

export const formatCountdownTarget = (targetDate: string) => {
  const parsed = new Date(targetDate);
  if (Number.isNaN(parsed.getTime())) return targetDate;
  return parsed.toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getTimeValue = (targetDate: string) => {
  const value = new Date(targetDate).getTime();
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
};

type CountdownPreset = { id: string; label: string; build: (now: Date) => Date | null };

const COUNTDOWN_PRESETS: CountdownPreset[] = [
  { id: 'hour', label: '+1 saat', build: (now) => new Date(now.getTime() + 60 * 60 * 1000) },
  {
    id: 'tonight',
    label: 'Bu akşam 21:00',
    build: (now) => {
      const date = new Date(now);
      date.setHours(21, 0, 0, 0);
      return date.getTime() > now.getTime() ? date : null;
    },
  },
  {
    id: 'tomorrow',
    label: 'Yarın 09:00',
    build: (now) => {
      const date = new Date(now);
      date.setDate(date.getDate() + 1);
      date.setHours(9, 0, 0, 0);
      return date;
    },
  },
  {
    id: 'week',
    label: '+1 hafta',
    build: (now) => {
      const date = new Date(now);
      date.setDate(date.getDate() + 7);
      return date;
    },
  },
];

type HomeCountdownsCardProps = {
  countdowns: CountdownItem[];
  title: string;
  onTitleChange: (value: string) => void;
  dateTime: string;
  onDateTimeChange: (value: string) => void;
  onCreate: (countdown: CountdownItem) => void;
  onDelete: (countdown: CountdownItem) => void;
  onArchive: (countdown: CountdownItem) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

export function HomeCountdownsCard({
  countdowns, title, onTitleChange, dateTime, onDateTimeChange, onCreate, onDelete, onArchive, collapsed, onToggleCollapsed,
}: HomeCountdownsCardProps) {
  const [formOpen, setFormOpen] = useState(() => Boolean(title.trim() || dateTime.trim()));
  const [error, setError] = useState('');
  const [showExpired, setShowExpired] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDay, setPickerDay] = useState('01');
  const [pickerMonth, setPickerMonth] = useState('01');
  const [pickerYear, setPickerYear] = useState(String(new Date().getFullYear()));
  const [pickerHour, setPickerHour] = useState('12');
  const [pickerMinute, setPickerMinute] = useState('00');

  const now = Date.now();
  // Render-only ordering: the stored array keeps its own order.
  const sorted = [...countdowns].sort((left, right) => getTimeValue(left.targetDate) - getTimeValue(right.targetDate));
  const active = sorted.filter((countdown) => getTimeValue(countdown.targetDate) > now);
  const expired = sorted.filter((countdown) => getTimeValue(countdown.targetDate) <= now).reverse();

  const pickerYearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: 12 }, (_, index) => String(currentYear - 1 + index));
  }, []);

  const pickerDayOptions = useMemo(() => {
    const year = Number(pickerYear);
    const month = Number(pickerMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return ['01'];
    const dayCount = new Date(year, month, 0).getDate();
    return Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, '0'));
  }, [pickerMonth, pickerYear]);

  useEffect(() => {
    if (!pickerDayOptions.includes(pickerDay)) {
      setPickerDay(pickerDayOptions[pickerDayOptions.length - 1] || '01');
    }
  }, [pickerDay, pickerDayOptions]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dateTime.trim()) {
      setError('Geri sayım için tarih ve saat gir (gg.aa.yyyy ss:dd).');
      return;
    }
    const parsed = parseCountdownDateTimeInput(dateTime);
    if (!parsed || Number.isNaN(parsed.getTime())) {
      setError('Tarih geçersiz. Biçim: gg.aa.yyyy ss:dd (örn. 31.12.2026 18:30).');
      return;
    }
    if (parsed.getTime() <= Date.now()) {
      setError('Geçmiş bir tarih seçilemez. İleri bir tarih ve saat gir.');
      return;
    }
    setError('');
    onCreate({ id: `${Date.now()}`, title: title.trim() || 'Yeni Geri Sayım', targetDate: parsed.toISOString() });
    onTitleChange('');
    onDateTimeChange('');
    setFormOpen(false);
  };

  const applyPreset = (preset: CountdownPreset) => {
    const date = preset.build(new Date());
    if (!date) return;
    date.setSeconds(0, 0);
    onDateTimeChange(formatCountdownDateTime(date.toISOString()));
    setError('');
  };

  const openPicker = () => {
    const parsed = parseCountdownDateTimeInput(dateTime);
    const source = parsed || new Date(Date.now() + 60 * 60 * 1000);
    setPickerDay(String(source.getDate()).padStart(2, '0'));
    setPickerMonth(String(source.getMonth() + 1).padStart(2, '0'));
    setPickerYear(String(source.getFullYear()));
    setPickerHour(String(source.getHours()).padStart(2, '0'));
    setPickerMinute(String(source.getMinutes()).padStart(2, '0'));
    setPickerOpen(true);
  };

  const applyPicker = () => {
    const parsed = new Date(`${pickerYear}-${pickerMonth}-${pickerDay}T${pickerHour}:${pickerMinute}:00`);
    if (Number.isNaN(parsed.getTime())) return;
    const isSame =
      parsed.getFullYear() === Number(pickerYear) &&
      parsed.getMonth() + 1 === Number(pickerMonth) &&
      parsed.getDate() === Number(pickerDay) &&
      parsed.getHours() === Number(pickerHour) &&
      parsed.getMinutes() === Number(pickerMinute);
    if (!isSame) return;
    onDateTimeChange(formatCountdownDateTime(parsed.toISOString()));
    setError('');
    setPickerOpen(false);
  };

  const openForm = () => {
    setFormOpen(true);
    if (collapsed) onToggleCollapsed();
  };

  const presetNow = new Date();
  const dateInvalid = Boolean(dateTime.trim()) && !parseCountdownDateTimeInput(dateTime);

  return (
    <>
    <HomeCard
      title="Geri Sayımlar"
      icon="clock"
      className="home-countdowns-card"
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      actions={!formOpen && active.length > 0 ? (
        <button type="button" className="secondary-btn home-btn slim" onClick={openForm} aria-expanded={false}>
          + Geri sayım ekle
        </button>
      ) : null}
    >
      {formOpen ? (
        <form className="home-countdown-form" onSubmit={submit}>
          <input
            className="text-input home-input"
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            placeholder="Başlık (örn. Tatil)"
            aria-label="Geri sayım başlığı"
          />
          <div className="home-countdown-date-row">
            <div className="countdown-picker-group home-countdown-picker">
              <input
                className="text-input home-input countdown-picker-input"
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={dateTime}
                onChange={(event) => {
                  onDateTimeChange(event.target.value);
                  if (error) setError('');
                }}
                aria-label="Geri sayım tarih ve saati"
                aria-invalid={error || dateInvalid ? true : undefined}
                aria-describedby="home-countdown-help"
                placeholder="gg.aa.yyyy ss:dd"
              />
              <button className="home-icon-btn countdown-picker-btn" type="button" onClick={openPicker} aria-label="Takvimden tarih ve saat seç">
                <ToolIcon name="calendar" className="tool-icon" />
              </button>
            </div>
          </div>
          <div className="home-countdown-presets" role="group" aria-label="Hazır süreler">
            {COUNTDOWN_PRESETS.map((preset) => {
              const disabled = preset.build(presetNow) === null;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="home-pill"
                  onClick={() => applyPreset(preset)}
                  disabled={disabled}
                  title={disabled ? 'Bu saat bugün için geçti' : undefined}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="home-help-text" id="home-countdown-help">
            {dateInvalid ? 'Geçerli biçim: gg.aa.yyyy ss:dd' : 'Biçim: gg.aa.yyyy ss:dd (24 saat)'}
          </div>
          {error ? <div className="error" role="alert">{error}</div> : null}
          <div className="home-form-actions">
            <button type="submit" className="primary-btn home-btn">Ekle</button>
            <button
              type="button"
              className="secondary-btn home-btn"
              onClick={() => {
                setFormOpen(false);
                setError('');
              }}
            >
              Kapat
            </button>
          </div>
        </form>
      ) : null}

      {active.length > 0 ? (
        <ul className="home-countdown-list">
          {active.map((countdown) => (
            <li key={countdown.id} className="home-countdown-row">
              <div className="home-countdown-copy">
                <strong>{countdown.title}</strong>
                <span className="home-muted-line">{formatCountdownTarget(countdown.targetDate)}</span>
              </div>
              <span className="chip home-countdown-remaining">{formatCountdownRemaining(countdown.targetDate, now)}</span>
              <button
                type="button"
                className="home-icon-btn subtle-danger"
                onClick={() => onDelete(countdown)}
                aria-label={`"${countdown.title}" geri sayımını sil`}
                title="Sil"
              >
                <ToolIcon name="trash" className="tool-icon" />
              </button>
            </li>
          ))}
        </ul>
      ) : !formOpen ? (
        <div className="home-empty-line">
          <span>{expired.length > 0 ? 'Aktif geri sayım yok.' : 'Henüz geri sayım yok.'}</span>
          <button type="button" className="secondary-btn home-btn slim" onClick={openForm}>+ Geri sayım ekle</button>
        </div>
      ) : null}

      {expired.length > 0 ? (
        <div className="home-disclosure">
          <button type="button" className="home-disclosure-toggle" onClick={() => setShowExpired((current) => !current)} aria-expanded={showExpired}>
            <span>Süresi dolanlar</span>
            <span className="home-count-badge">{expired.length}</span>
            <span className="home-disclosure-chevron" aria-hidden="true">{showExpired ? '▴' : '▾'}</span>
          </button>
          {showExpired ? (
            <ul className="home-countdown-list">
              {expired.map((countdown) => (
                <li key={countdown.id} className="home-countdown-row expired">
                  <div className="home-countdown-copy">
                    <strong>{countdown.title}</strong>
                    <span className="home-muted-line">{formatCountdownTarget(countdown.targetDate)}</span>
                  </div>
                  <div className="home-row-actions">
                    <button type="button" className="secondary-btn home-btn slim" onClick={() => onArchive(countdown)}>Arşivle</button>
                    <button type="button" className="secondary-btn home-btn slim danger-text" onClick={() => onDelete(countdown)} aria-label={`"${countdown.title}" geri sayımını sil`}>Sil</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </HomeCard>

      {/* Rendered outside the card: .card uses paint containment, which would clip a fixed overlay. */}
      <Modal
        open={pickerOpen}
        title="Geri Sayım Tarihi Seç"
        onClose={() => setPickerOpen(false)}
        className="countdown-custom-modal"
        actions={(
          <>
            <button type="button" className="secondary-btn" onClick={() => setPickerOpen(false)}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={applyPicker}>Uygula</button>
          </>
        )}
      >
        <div className="countdown-custom-picker-grid">
          <label className="countdown-custom-field">
            <span>Gün</span>
            <select className="text-input slim" value={pickerDay} onChange={(event) => setPickerDay(event.target.value)}>
              {pickerDayOptions.map((day) => <option key={day} value={day}>{day}</option>)}
            </select>
          </label>
          <label className="countdown-custom-field">
            <span>Ay</span>
            <select className="text-input slim" value={pickerMonth} onChange={(event) => setPickerMonth(event.target.value)}>
              {MONTH_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="countdown-custom-field">
            <span>Yıl</span>
            <select className="text-input slim" value={pickerYear} onChange={(event) => setPickerYear(event.target.value)}>
              {(pickerYearOptions.includes(pickerYear) ? pickerYearOptions : [pickerYear, ...pickerYearOptions]).map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
          <label className="countdown-custom-field">
            <span>Saat</span>
            <select className="text-input slim" value={pickerHour} onChange={(event) => setPickerHour(event.target.value)}>
              {Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')).map((hour) => <option key={hour} value={hour}>{hour}</option>)}
            </select>
          </label>
          <label className="countdown-custom-field">
            <span>Dakika</span>
            <select className="text-input slim" value={pickerMinute} onChange={(event) => setPickerMinute(event.target.value)}>
              {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((minute) => <option key={minute} value={minute}>{minute}</option>)}
            </select>
          </label>
        </div>
        <div className="countdown-custom-preview">
          <div>{`${pickerDay}.${pickerMonth}.${pickerYear} ${pickerHour}:${pickerMinute}`}</div>
          <small>{getWeekdayLabelFromParts(pickerYear, pickerMonth, pickerDay)}</small>
        </div>
      </Modal>
    </>
  );
}
