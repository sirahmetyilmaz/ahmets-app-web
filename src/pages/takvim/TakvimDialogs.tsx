import { ToolIcon, formatDateTurkish, formatHourMinuteInput } from '../../app/shared';
import {
  CUSTOM_RECURRENCE_WEEKDAY_OPTIONS,
  buildAllDayNotificationFromUnit,
  buildTimedNotificationFromUnit,
  getCalendarPickerYearOptions,
  getCalendarWeekdayLabel,
  getNotificationSummaryLabel,
  type MonthlyRecurrenceMode,
  type NotificationCustomAllDayUnit,
  type NotificationCustomTimedUnit,
  type RecurrenceEndMode,
  type RecurrenceUnit,
} from '../TakvimPageModel';
import type { useTakvimPageController } from '../useTakvimPageController';

type TakvimController = ReturnType<typeof useTakvimPageController>;

const MONTH_OPTIONS = [
  ['01', 'Ocak'],
  ['02', 'Şubat'],
  ['03', 'Mart'],
  ['04', 'Nisan'],
  ['05', 'Mayıs'],
  ['06', 'Haziran'],
  ['07', 'Temmuz'],
  ['08', 'Ağustos'],
  ['09', 'Eylül'],
  ['10', 'Ekim'],
  ['11', 'Kasım'],
  ['12', 'Aralık'],
] as const;

/** Date / time pickers, recurring-series scope dialog, custom recurrence and custom reminder dialogs. */
export function TakvimDialogs(props: TakvimController) {
  const {
    eventDatePickerOpen, setEventDatePickerOpen, eventPickerDay, setEventPickerDay, eventPickerMonth, setEventPickerMonth,
    eventPickerYear, setEventPickerYear, eventPickerDayOptions, applyEventDatePicker, eventKind, eventDatePickerTarget,
    eventTimePickerOpen, setEventTimePickerOpen, eventPickerHour, setEventPickerHour, eventPickerMinute, setEventPickerMinute, applyEventTimePicker,
    seriesActionState, seriesActionEvent, closeSeriesActionDialog, calendarMutationPending, handleRecurringSeriesScope,
    customRecurrenceOpen, setCustomRecurrenceOpen, customRecurrenceInterval, setCustomRecurrenceInterval, customRecurrenceUnit, setCustomRecurrenceUnit,
    customRecurrenceWeekdays, toggleCustomRecurrenceWeekday, customRecurrenceMonthMode, setCustomRecurrenceMonthMode, customMonthlyDayLabel,
    customMonthlyNthWeekdayLabel, customRecurrenceEndMode, setCustomRecurrenceEndMode, customRecurrenceUntilInput, setCustomRecurrenceUntilInput,
    openCustomRecurrenceUntilPicker, customRecurrenceCount, setCustomRecurrenceCount, customRecurrencePreview, applyCustomRecurrence,
    notificationCustomOpen, setNotificationCustomOpen, setNotificationCustomIndex, eventTimeMode, notificationCustomAllDayAmount,
    setNotificationCustomAllDayAmount, notificationCustomAllDayUnit, setNotificationCustomAllDayUnit, notificationCustomAllDayTime,
    setNotificationCustomAllDayTime, notificationCustomTimedAmount, setNotificationCustomTimedAmount, notificationCustomTimedUnit,
    setNotificationCustomTimedUnit, applyNotificationCustomModal,
    customRecurrenceUntilPickerOpen, setCustomRecurrenceUntilPickerOpen, customRecurrenceUntilDay, setCustomRecurrenceUntilDay,
    customRecurrenceUntilMonth, setCustomRecurrenceUntilMonth, customRecurrenceUntilYear, setCustomRecurrenceUntilYear,
    customRecurrenceUntilDayOptions, applyCustomRecurrenceUntilPicker,
  } = props;
  const isFixedPicker = eventKind === 'fixed' && eventDatePickerTarget === 'start';

  return (
    <>
      {eventDatePickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setEventDatePickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" role="dialog" aria-modal="true" aria-label="Tarih seç" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Tarih Seç</h3>
              <button className="secondary-btn" onClick={() => setEventDatePickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-time-help">
              {isFixedPicker ? 'Yıllık sabit tarihte yıl önemli değildir; 29 Şubat her yıl seçilebilir (artık olmayan yıllarda 28 Şubat\'ta görünür).' : 'Sıralama gün, ay ve yıl şeklindedir.'}
            </div>
            <div className="calendar-date-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Gün</span>
                <select className="text-input slim" value={eventPickerDay} onChange={(event) => setEventPickerDay(event.target.value)}>
                  {eventPickerDayOptions.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Ay</span>
                <select className="text-input slim" value={eventPickerMonth} onChange={(event) => setEventPickerMonth(event.target.value)}>
                  {MONTH_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Yıl</span>
                <select className="text-input slim" value={eventPickerYear} onChange={(event) => setEventPickerYear(event.target.value)}>
                  {getCalendarPickerYearOptions(eventPickerYear).map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">
              <div>{`${eventPickerDay}.${eventPickerMonth}.${eventPickerYear}`}</div>
              <small>{isFixedPicker ? 'Her yıl' : getCalendarWeekdayLabel(eventPickerYear, eventPickerMonth, eventPickerDay)}</small>
            </div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyEventDatePicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setEventDatePickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {eventTimePickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setEventTimePickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" role="dialog" aria-modal="true" aria-label="Saat seç" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Saat Seç</h3>
              <button className="secondary-btn" onClick={() => setEventTimePickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-time-help">24 saat biçiminde saat ve dakika seçebilirsin.</div>
            <div className="calendar-time-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Saat</span>
                <select className="text-input slim" value={eventPickerHour} onChange={(event) => setEventPickerHour(event.target.value)}>
                  {Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')).map((hour) => (
                    <option key={hour} value={hour}>{hour}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Dakika</span>
                <select className="text-input slim" value={eventPickerMinute} onChange={(event) => setEventPickerMinute(event.target.value)}>
                  {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((minute) => (
                    <option key={minute} value={minute}>{minute}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">{`${eventPickerHour}:${eventPickerMinute}`}</div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyEventTimePicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setEventTimePickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {seriesActionState && seriesActionEvent ? (
        <div className="inline-modal-overlay" onClick={closeSeriesActionDialog}>
          <div className="inline-modal-card calendar-recurrence-modal" role="dialog" aria-modal="true" aria-label="Yinelenen etkinlik" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>{seriesActionState.mode === 'edit' ? 'Yinelenen Etkinliği Düzenle' : 'Yinelenen Etkinliği Sil'}</h3>
              <button className="secondary-btn" onClick={closeSeriesActionDialog}>Kapat</button>
            </div>
            <div className="calendar-recurrence-preview">
              <strong>{seriesActionEvent.title}</strong>
              <small>{formatDateTurkish(seriesActionState.occurrenceDate)} için işlem seç</small>
            </div>
            <div className="calendar-series-actions">
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('single'); }}>
                <strong>Sadece bu etkinlik</strong>
                <small>{seriesActionState.mode === 'edit' ? 'Kaydettiğinde bu tarih seriden ayrılır; yalnız bu kopya değişir.' : 'Bu tarihi seriden kaldır.'}</small>
              </button>
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('following'); }}>
                <strong>Bu ve sonraki etkinlikler</strong>
                <small>{seriesActionState.mode === 'edit' ? 'Kaydettiğinde seri bu tarihten bölünür; devamı ayrı bir seri olur.' : 'Seriyi bu tarihten itibaren kaldır.'}</small>
              </button>
              <button className="calendar-series-action" type="button" disabled={calendarMutationPending} onClick={() => { void handleRecurringSeriesScope('all'); }}>
                <strong>Tüm etkinlikler</strong>
                <small>Serinin tamamına uygula.</small>
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {customRecurrenceOpen ? (
        <div className="inline-modal-overlay" onClick={() => setCustomRecurrenceOpen(false)}>
          <div className="inline-modal-card calendar-recurrence-modal" role="dialog" aria-modal="true" aria-label="Özel yineleme" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Özel Yineleme</h3>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-recurrence-grid">
              <label className="calendar-date-picker-field">
                <span>Sıklık</span>
                <input className="text-input slim" inputMode="numeric" value={customRecurrenceInterval} onChange={(event) => setCustomRecurrenceInterval(event.target.value.replace(/[^\d]/g, '').slice(0, 3) || '1')} />
              </label>
              <label className="calendar-date-picker-field">
                <span>Birim</span>
                <select className="text-input slim" value={customRecurrenceUnit} onChange={(event) => setCustomRecurrenceUnit(event.target.value as RecurrenceUnit)}>
                  <option value="day">gün</option>
                  <option value="week">hafta</option>
                  <option value="month">ay</option>
                  <option value="year">yıl</option>
                </select>
              </label>
            </div>
            {customRecurrenceUnit === 'week' ? (
              <div className="calendar-date-picker-field">
                <span>Şu Günlerde Yinele</span>
                <div className="calendar-recurrence-days">
                  {CUSTOM_RECURRENCE_WEEKDAY_OPTIONS.map((option) => (
                    <button
                      key={option.code}
                      type="button"
                      className={`calendar-recurrence-day-btn ${customRecurrenceWeekdays.includes(option.code) ? 'selected' : ''}`}
                      onClick={() => toggleCustomRecurrenceWeekday(option.code)}
                      title={option.fullLabel}
                      aria-label={option.fullLabel}
                      aria-pressed={customRecurrenceWeekdays.includes(option.code)}
                    >
                      {option.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {customRecurrenceUnit === 'month' ? (
              <label className="calendar-date-picker-field">
                <span>Aylık Yineleme Şekli</span>
                <select className="text-input slim" value={customRecurrenceMonthMode} onChange={(event) => setCustomRecurrenceMonthMode(event.target.value as MonthlyRecurrenceMode)}>
                  <option value="monthDay">{customMonthlyDayLabel}</option>
                  <option value="nthWeekday">{customMonthlyNthWeekdayLabel}</option>
                </select>
              </label>
            ) : null}
            <div className="calendar-recurrence-grid">
              <label className="calendar-date-picker-field">
                <span>Bitiş</span>
                <select className="text-input slim" value={customRecurrenceEndMode} onChange={(event) => setCustomRecurrenceEndMode(event.target.value as RecurrenceEndMode)}>
                  <option value="never">Hiçbir zaman</option>
                  <option value="until">Şu tarihte</option>
                  <option value="count">Şu kadar tekrardan sonra</option>
                </select>
              </label>
              {customRecurrenceEndMode === 'until' ? (
                <label className="calendar-date-picker-field">
                  <span>Bitiş Tarihi</span>
                  <div className="countdown-picker-group calendar-picker-group">
                    <input className="text-input slim countdown-picker-input" type="text" inputMode="numeric" maxLength={10} value={customRecurrenceUntilInput} onChange={(event) => setCustomRecurrenceUntilInput(event.target.value)} placeholder="gg.aa.yyyy" />
                    <button className="icon-btn countdown-picker-btn" type="button" onClick={openCustomRecurrenceUntilPicker} aria-label="Bitiş tarihi seç">
                      <ToolIcon name="calendar" className="tool-icon" />
                    </button>
                  </div>
                </label>
              ) : null}
              {customRecurrenceEndMode === 'count' ? (
                <label className="calendar-date-picker-field">
                  <span>Tekrar Sayısı</span>
                  <input className="text-input slim" inputMode="numeric" value={customRecurrenceCount} onChange={(event) => setCustomRecurrenceCount(event.target.value.replace(/[^\d]/g, '').slice(0, 4) || '1')} />
                </label>
              ) : null}
            </div>
            {customRecurrencePreview ? (
              <div className="calendar-recurrence-preview">
                <strong>Yineleme Özeti</strong>
                <small>{customRecurrencePreview.label}</small>
              </div>
            ) : null}
            <div className="row wrap">
              <button className="primary-btn" onClick={applyCustomRecurrence}>Uygula</button>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {notificationCustomOpen ? (
        <div className="inline-modal-overlay" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>
          <div className="inline-modal-card calendar-recurrence-modal" role="dialog" aria-modal="true" aria-label="Özel hatırlatma" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Özel Hatırlatma</h3>
              <button className="secondary-btn" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>Kapat</button>
            </div>
            {eventTimeMode === 'allDay' ? (
              <>
                <div className="calendar-recurrence-grid">
                  <label className="calendar-date-picker-field">
                    <span>Kaç Birim Önce</span>
                    <input className="text-input slim" inputMode="numeric" value={notificationCustomAllDayAmount} onChange={(event) => setNotificationCustomAllDayAmount(event.target.value.replace(/[^\d]/g, '').slice(0, 3) || '0')} />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Birim</span>
                    <select className="text-input slim" value={notificationCustomAllDayUnit} onChange={(event) => setNotificationCustomAllDayUnit(event.target.value as NotificationCustomAllDayUnit)}>
                      <option value="day">gün</option>
                      <option value="week">hafta</option>
                    </select>
                  </label>
                </div>
                <label className="calendar-date-picker-field">
                  <span>Saat</span>
                  <input className="text-input slim" type="text" inputMode="numeric" maxLength={5} value={notificationCustomAllDayTime} onChange={(event) => setNotificationCustomAllDayTime(formatHourMinuteInput(event.target.value))} placeholder="17:00" />
                </label>
                <div className="calendar-recurrence-preview">
                  <strong>Hatırlatma Özeti</strong>
                  <small>{getNotificationSummaryLabel(buildAllDayNotificationFromUnit(Number(notificationCustomAllDayAmount) || 0, notificationCustomAllDayUnit, notificationCustomAllDayTime))}</small>
                </div>
              </>
            ) : (
              <>
                <div className="calendar-recurrence-grid">
                  <label className="calendar-date-picker-field">
                    <span>Kaç Birim Önce</span>
                    <input className="text-input slim" inputMode="numeric" value={notificationCustomTimedAmount} onChange={(event) => setNotificationCustomTimedAmount(event.target.value.replace(/[^\d]/g, '').slice(0, 4) || '0')} />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Birim</span>
                    <select className="text-input slim" value={notificationCustomTimedUnit} onChange={(event) => setNotificationCustomTimedUnit(event.target.value as NotificationCustomTimedUnit)}>
                      <option value="minute">dakika</option>
                      <option value="hour">saat</option>
                      <option value="day">gün</option>
                      <option value="week">hafta</option>
                    </select>
                  </label>
                </div>
                <div className="calendar-recurrence-preview">
                  <strong>Hatırlatma Özeti</strong>
                  <small>{getNotificationSummaryLabel(buildTimedNotificationFromUnit(Number(notificationCustomTimedAmount) || 0, notificationCustomTimedUnit))}</small>
                </div>
              </>
            )}
            <div className="row wrap">
              <button className="primary-btn" onClick={applyNotificationCustomModal}>Uygula</button>
              <button className="secondary-btn" onClick={() => { setNotificationCustomOpen(false); setNotificationCustomIndex(null); }}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
      {customRecurrenceUntilPickerOpen ? (
        <div className="inline-modal-overlay" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>
          <div className="inline-modal-card calendar-date-picker-modal" role="dialog" aria-modal="true" aria-label="Bitiş tarihi seç" onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap">
              <h3>Bitiş Tarihi Seç</h3>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>Kapat</button>
            </div>
            <div className="calendar-date-picker-grid">
              <label className="calendar-date-picker-field">
                <span>Gün</span>
                <select className="text-input slim" value={customRecurrenceUntilDay} onChange={(event) => setCustomRecurrenceUntilDay(event.target.value)}>
                  {customRecurrenceUntilDayOptions.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Ay</span>
                <select className="text-input slim" value={customRecurrenceUntilMonth} onChange={(event) => setCustomRecurrenceUntilMonth(event.target.value)}>
                  {MONTH_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="calendar-date-picker-field">
                <span>Yıl</span>
                <select className="text-input slim" value={customRecurrenceUntilYear} onChange={(event) => setCustomRecurrenceUntilYear(event.target.value)}>
                  {getCalendarPickerYearOptions(customRecurrenceUntilYear).map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="calendar-date-picker-preview">
              <div>{`${customRecurrenceUntilDay}.${customRecurrenceUntilMonth}.${customRecurrenceUntilYear}`}</div>
              <small>{getCalendarWeekdayLabel(customRecurrenceUntilYear, customRecurrenceUntilMonth, customRecurrenceUntilDay)}</small>
            </div>
            <div className="row wrap">
              <button className="primary-btn" onClick={applyCustomRecurrenceUntilPicker}>Uygula</button>
              <button className="secondary-btn" onClick={() => setCustomRecurrenceUntilPickerOpen(false)}>Vazgeç</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
