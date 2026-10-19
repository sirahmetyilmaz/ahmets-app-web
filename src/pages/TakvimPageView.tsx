import { useEffect, useRef, useState } from 'react';
import { ToolIcon, formatDateTurkish, formatHourMinuteInput } from '../app/shared';
import { Modal } from '../components/Modal';
import {
  CALENDAR_COLLECTIONS,
  RECURRENCE_PRESET_OPTIONS,
  getAllDayNotificationPresetValue,
  getCalendarDateObject,
  getIsoWeekNumber,
  getNotificationSummaryLabel,
  getTimedNotificationPresetValue,
  parseCalendarDateInput,
  parseFixedCalendarDateInput,
  type RecurrencePreset,
  type TakvimAgendaItem,
  type TakvimDayItem,
} from './TakvimPageModel';
import { TakvimDatesCard } from './takvim/TakvimDatesCard';
import { TakvimDialogs } from './takvim/TakvimDialogs';
import { TAKVIM_LAYER_OPTIONS, type TakvimViewMode } from './takvim/uiPrefs';
import type { useTakvimPageController } from './useTakvimPageController';

type TakvimPageViewProps = ReturnType<typeof useTakvimPageController>;

const WEEKDAY_SHORT_LABELS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const VIEW_OPTIONS: Array<{ value: TakvimViewMode; label: string }> = [
  { value: 'month', label: 'Ay' },
  { value: 'week', label: 'Hafta' },
  { value: 'day', label: 'Gün' },
  { value: 'agenda', label: 'Yaklaşanlar' },
];
const MAX_CELL_LINES = 2;

const isTypingTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  if (element.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName);
};
const isAnyDialogOpen = () => Boolean(document.querySelector('.ui-modal-backdrop, .inline-modal-overlay'));

export function TakvimPageView(props: TakvimPageViewProps) {
  const {
    selectedDate, displayMonth, todayDateKey, monthDays, weekDays, dayItemsByDate, selectedDayItems, selectedDayHiddenCount,
    viewMode, setViewMode, uiPrefs, toggleLayer, toggleWeekNumbers, hiddenLayerCount, layersPanelOpen, setLayersPanelOpen,
    goToPreviousPeriod, goToNextPeriod, periodTitle, jumpToToday, syncSelectedDate, handleCalendarCellClick, openEventPanelForDate,
    agendaSearch, setAgendaSearch, filteredAgendaItems, agendaDayGroups, showMoreAgendaItems, agendaVisibleLimit,
    exportIcs, handleIcsFileSelected, importPreview, setImportPreview, importPending, confirmIcsImport,
    calendarAction, closeCalendarPanel, discardCalendarPanel, panelEditingId, panelEditingKind, pendingSeriesEdit,
    eventKind, setEventKind, fixedType, setFixedType, hasMyBirthdayEvent, eventTitle, setEventTitle, eventDescription, setEventDescription,
    eventDateInput, setEventDateInput, eventEndDateInput, setEventEndDateInput, parsedEventDate, openEventDatePicker,
    eventTimeMode, changeEventTimeMode, eventStartTime, setEventStartTime, eventEndTime, setEventEndTime, openEventTimePicker,
    eventCollectionId, setEventCollectionId, eventRecurrencePreset, selectRecurrencePreset, setCustomRecurrenceOpen, activeRecurrence,
    recurrenceBlocksEndDate, eventNotifications, addNotificationRow, updateNotificationPreset, removeNotificationRow,
    browserNotificationPermission, requestBrowserNotificationPermission, calendarMutationPending, runCalendarMutation,
    savePanelEdits, addFixedEvent, addCustomEvent, customEvents, startEditingCustomEvent, startEditingFixedEvent,
    openRecurringSeriesAction, handleRemoveCustomEvent, handleRemoveFixedAnnualEvent, setShowDatesList, startEditingBuiltInSpecialEvent,
    customRecurrenceUntilPickerOpen, setCustomRecurrenceUntilPickerOpen, notificationCustomOpen, setNotificationCustomOpen,
    setNotificationCustomIndex, customRecurrenceOpen, eventTimePickerOpen, setEventTimePickerOpen, eventDatePickerOpen,
    setEventDatePickerOpen, seriesActionState, seriesActionEvent, closeSeriesActionDialog,
  } = props;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [recurrenceSectionOpen, setRecurrenceSectionOpen] = useState(false);
  const [remindersSectionOpen, setRemindersSectionOpen] = useState(false);
  const formOpen = calendarAction === 'event';
  const formKey = formOpen ? `${panelEditingId || 'new'}:${pendingSeriesEdit?.scope || ''}` : '';

  // Each time the form opens: collapsible sections reflect the event, focus goes to the title.
  useEffect(() => {
    if (!formKey) return;
    setRecurrenceSectionOpen(eventRecurrencePreset !== 'none');
    setRemindersSectionOpen(Boolean(panelEditingId) && eventNotifications.length > 0);
    const timer = window.setTimeout(() => titleInputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey]);

  // Escape closes the topmost open Takvim dialog (same close actions as their "Kapat" buttons).
  const closeTopmostDialogRef = useRef<() => boolean>(() => false);
  closeTopmostDialogRef.current = () => {
    if (customRecurrenceUntilPickerOpen) { setCustomRecurrenceUntilPickerOpen(false); return true; }
    if (notificationCustomOpen) { setNotificationCustomOpen(false); setNotificationCustomIndex(null); return true; }
    if (customRecurrenceOpen) { setCustomRecurrenceOpen(false); return true; }
    if (eventTimePickerOpen) { setEventTimePickerOpen(false); return true; }
    if (eventDatePickerOpen) { setEventDatePickerOpen(false); return true; }
    if (seriesActionState && seriesActionEvent) { closeSeriesActionDialog(); return true; }
    if (calendarAction === 'event') {
      // Same as the panel's "Kapat" button (keeps the add-form draft).
      closeCalendarPanel();
      return true;
    }
    return false;
  };
  const anyDialogOpen = Boolean(
    customRecurrenceUntilPickerOpen || notificationCustomOpen || customRecurrenceOpen || eventTimePickerOpen
    || eventDatePickerOpen || (seriesActionState && seriesActionEvent) || calendarAction === 'event'
  );
  useEffect(() => {
    if (!anyDialogOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A shared Modal (e.g. the command palette) above the Takvim dialog handles its own Escape.
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.ui-modal-backdrop')) return;
      if (closeTopmostDialogRef.current()) event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [anyDialogOpen]);

  // Page shortcuts: ←/→ previous/next period, T today, N new event, Esc closes the layer panel.
  const shortcutHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  shortcutHandlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTypingTarget(event.target)) return;
    if (event.key === 'Escape') {
      if (layersPanelOpen && !isAnyDialogOpen()) {
        setLayersPanelOpen(false);
        event.preventDefault();
      }
      return;
    }
    if (isAnyDialogOpen()) return;
    const key = event.key.toLocaleLowerCase('tr-TR');
    if (event.key === 'ArrowLeft' && viewMode !== 'agenda') {
      event.preventDefault();
      goToPreviousPeriod();
    } else if (event.key === 'ArrowRight' && viewMode !== 'agenda') {
      event.preventDefault();
      goToNextPeriod();
    } else if (key === 't') {
      event.preventDefault();
      jumpToToday();
    } else if (key === 'n') {
      event.preventDefault();
      openEventPanelForDate(selectedDate);
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => shortcutHandlerRef.current(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const editDayItem = (item: TakvimDayItem) => {
    if (item.kind === 'custom' && item.event) {
      const sourceId = item.event.sourceEventId;
      if (item.event.recurrence?.json) {
        openRecurringSeriesAction('edit', sourceId, item.event.occurrenceDate);
        return;
      }
      const target = customEvents.find((event) => event.id === sourceId);
      if (target) startEditingCustomEvent(target);
      return;
    }
    if (item.kind === 'fixed' && item.fixed) {
      startEditingFixedEvent(item.fixed);
      return;
    }
    if (item.kind === 'builtIn' && item.builtIn) {
      setShowDatesList(true);
      startEditingBuiltInSpecialEvent(item.builtIn);
      window.setTimeout(() => document.getElementById('takvim-dates-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  };

  const deleteDayItem = (item: TakvimDayItem) => {
    if (item.kind === 'custom' && item.event) {
      if (item.event.recurrence?.json) {
        openRecurringSeriesAction('delete', item.event.sourceEventId, item.event.occurrenceDate);
        return;
      }
      void handleRemoveCustomEvent(item.event.sourceEventId);
      return;
    }
    if (item.kind === 'fixed' && item.fixed) void handleRemoveFixedAnnualEvent(item.fixed.id);
  };

  const editAgendaItem = (item: TakvimAgendaItem) => {
    if (item.kind === 'custom' && item.eventId) {
      if (item.recurring && item.occurrenceDate) {
        openRecurringSeriesAction('edit', item.eventId, item.occurrenceDate);
        return;
      }
      const target = customEvents.find((event) => event.id === item.eventId);
      if (target) startEditingCustomEvent(target);
      return;
    }
    if (item.kind === 'fixed' && item.fixed) startEditingFixedEvent(item.fixed);
  };

  const deleteAgendaItem = (item: TakvimAgendaItem) => {
    if (item.kind === 'custom' && item.eventId) {
      if (item.recurring && item.occurrenceDate) {
        openRecurringSeriesAction('delete', item.eventId, item.occurrenceDate);
        return;
      }
      void handleRemoveCustomEvent(item.eventId);
      return;
    }
    if (item.kind === 'fixed' && item.fixed) void handleRemoveFixedAnnualEvent(item.fixed.id);
  };

  const submitEventForm = async () => {
    const isSaved = await runCalendarMutation(
      () => (panelEditingId ? savePanelEdits() : eventKind === 'fixed' ? addFixedEvent() : addCustomEvent()),
      {
        successMessage: panelEditingId
          ? (panelEditingKind === 'fixed' ? 'Sabit tarih güncellendi.' : 'Etkinlik güncellendi.')
          : (eventKind === 'fixed' ? 'Sabit tarih eklendi.' : 'Etkinlik eklendi.'),
        validationMessage: eventKind === 'fixed'
          ? 'Tarihi ve başlığı kontrol et (doğum günü ve "Diğer" için başlık gerekir).'
          : 'Tarih ve saat bilgisini kontrol et.',
        errorMessage: panelEditingId
          ? 'Kayıt güncellenirken bir sorun oluştu.'
          : 'Kayıt eklenirken bir sorun oluştu.',
      }
    );
    if (isSaved) closeCalendarPanel();
  };

  const renderDayItemRow = (item: TakvimDayItem, options: { large?: boolean } = {}) => {
    const canEdit = item.kind === 'custom' || item.kind === 'fixed' || item.kind === 'builtIn';
    const canDelete = item.kind === 'custom' || item.kind === 'fixed';
    return (
      <li key={item.key} className={options.large ? 'takvim-item-row large' : 'takvim-item-row'}>
        <span className={`calendar-event-dot ${item.dotClassName}`} aria-hidden="true" />
        <div className="takvim-item-copy">
          <strong className="takvim-item-title">{item.title}</strong>
          <span className="takvim-item-meta">
            {item.timeLabel}
            {item.recurring && item.recurrenceLabel ? ` • ${item.recurrenceLabel}` : ''}
          </span>
          {item.description ? <span className="takvim-item-description">{item.description}</span> : null}
        </div>
        <div className="takvim-item-side">
          <span className={item.chipClassName}>{item.sourceLabel}</span>
          {item.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
          {canEdit ? (
            <button type="button" className="takvim-link-btn" disabled={calendarMutationPending} onClick={() => editDayItem(item)} aria-label={`"${item.title}" düzenle`}>
              Düzenle
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" className="takvim-link-btn danger" disabled={calendarMutationPending} onClick={() => deleteDayItem(item)} aria-label={`"${item.title}" sil`}>
              Sil
            </button>
          ) : null}
        </div>
      </li>
    );
  };

  const selectedDateObject = getCalendarDateObject(selectedDate);
  const selectedWeekday = selectedDateObject.toLocaleDateString('tr-TR', { weekday: 'long' });
  const showWeekNumbers = uiPrefs.showWeekNumbers;
  const notificationSummary = eventNotifications.length
    ? eventNotifications.map(getNotificationSummaryLabel).join(', ')
    : 'Hatırlatma yok';
  const formTitle = pendingSeriesEdit?.scope === 'single'
    ? 'Bu Tarihi Düzenle'
    : pendingSeriesEdit?.scope === 'following'
      ? 'Bu ve Sonraki Tarihleri Düzenle'
      : panelEditingId
        ? (panelEditingKind === 'fixed' ? 'Sabit Tarihi Düzenle' : 'Etkinliği Düzenle')
        : 'Etkinlik Ekle';
  const dateIsValid = Boolean(eventKind === 'fixed' ? parseFixedCalendarDateInput(eventDateInput) : parseCalendarDateInput(eventDateInput));

  const renderMonthGrid = () => (
    <>
      <div className={showWeekNumbers ? 'calendar-grid week with-week-numbers' : 'calendar-grid week'}>
        {showWeekNumbers ? <div className="calendar-weekday takvim-week-number-head" title="ISO hafta numarası">Hf</div> : null}
        {WEEKDAY_SHORT_LABELS.map((label) => (
          <div key={label} className="calendar-weekday">{label}</div>
        ))}
      </div>
      <div className={showWeekNumbers ? 'calendar-grid with-week-numbers' : 'calendar-grid'}>
        {monthDays.map((cell, index) => {
          const isActive = cell.date === selectedDate;
          const isToday = cell.date === todayDateKey;
          const items = dayItemsByDate.get(cell.date) || [];
          const className = ['calendar-cell', isActive ? 'active' : '', isToday ? 'today' : '', cell.isCurrentMonth ? '' : 'outside']
            .filter(Boolean)
            .join(' ');
          return [
            showWeekNumbers && index % 7 === 0 ? (
              <div key={`week-${cell.date}`} className="takvim-week-number" aria-hidden="true">{getIsoWeekNumber(cell.date)}</div>
            ) : null,
            <div key={cell.date} className="takvim-cell-wrap">
              <button
                type="button"
                className={className}
                onClick={() => handleCalendarCellClick(cell.date)}
                aria-label={`${formatDateTurkish(cell.date)}${items.length ? `, ${items.length} kayıt` : ''}`}
                aria-pressed={isActive}
              >
                <span className="takvim-cell-day">{cell.day}</span>
                {items.slice(0, MAX_CELL_LINES).map((item) => (
                  <small key={item.key} className="calendar-event-line">
                    <span className={`${item.dotClassName} calendar-event-dot`} />
                    <span className="calendar-event-title">{item.title}</span>
                    <span className="calendar-event-source">{item.sourceLabel}</span>
                  </small>
                ))}
                {items.length > MAX_CELL_LINES ? <small className="calendar-event-more">+{items.length - MAX_CELL_LINES} kayıt</small> : null}
                {items.length > 0 ? (
                  <span className="calendar-cell-dots" aria-hidden="true">
                    {items.slice(0, 3).map((item) => (
                      <span key={`dot-${item.key}`} className={`${item.dotClassName} calendar-event-dot`} />
                    ))}
                    {items.length > 1 ? <span className="calendar-cell-count">{items.length}</span> : null}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className="takvim-cell-add"
                onClick={(event) => {
                  event.stopPropagation();
                  openEventPanelForDate(cell.date);
                }}
                aria-label={`${formatDateTurkish(cell.date)} için etkinlik ekle`}
                title="Bu güne etkinlik ekle"
              >
                +
              </button>
            </div>,
          ];
        })}
      </div>
    </>
  );

  const renderWeekView = () => (
    <div className="takvim-week" role="list">
      {weekDays.map((date, index) => {
        const items = dayItemsByDate.get(date) || [];
        const dateObject = getCalendarDateObject(date);
        const className = ['takvim-week-day', date === selectedDate ? 'active' : '', date === todayDateKey ? 'today' : ''].filter(Boolean).join(' ');
        return (
          <div key={date} className={className} role="listitem">
            <button type="button" className="takvim-week-day-head" onClick={() => syncSelectedDate(date)} aria-pressed={date === selectedDate} aria-label={formatDateTurkish(date)}>
              <span>{WEEKDAY_SHORT_LABELS[index]}</span>
              <strong>{dateObject.getDate()}</strong>
              {showWeekNumbers && index === 0 ? <small>Hf {getIsoWeekNumber(date)}</small> : null}
            </button>
            <div className="takvim-week-day-items">
              {items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={item.allDay ? 'takvim-week-item all-day' : 'takvim-week-item'}
                  onClick={() => (item.kind === 'google' ? syncSelectedDate(date) : editDayItem(item))}
                  title={`${item.title} • ${item.timeLabel}`}
                >
                  <span className={`calendar-event-dot ${item.dotClassName}`} aria-hidden="true" />
                  <span className="takvim-week-item-copy">
                    {!item.allDay ? <small>{item.timeLabel}</small> : null}
                    <span>{item.title}</span>
                  </span>
                </button>
              ))}
              <button type="button" className="takvim-week-add" onClick={() => openEventPanelForDate(date)} aria-label={`${formatDateTurkish(date)} için etkinlik ekle`}>
                + Ekle
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderDayView = () => {
    const allDayItems = selectedDayItems.filter((item) => item.allDay);
    const timedItems = selectedDayItems.filter((item) => !item.allDay);
    return (
      <div className="takvim-day-view">
        {selectedDayItems.length === 0 ? (
          <div className="takvim-empty">
            <p className="muted">Bu gün için kayıt yok.</p>
            <button type="button" className="primary-btn" onClick={() => openEventPanelForDate(selectedDate)}>+ Etkinlik ekle</button>
          </div>
        ) : null}
        {allDayItems.length ? (
          <section className="takvim-day-section" aria-label="Tüm gün">
            <h3 className="takvim-section-label">Tüm gün</h3>
            <ul className="takvim-item-list">{allDayItems.map((item) => renderDayItemRow(item, { large: true }))}</ul>
          </section>
        ) : null}
        {timedItems.length ? (
          <section className="takvim-day-section" aria-label="Saatli">
            <h3 className="takvim-section-label">Saatli</h3>
            <ul className="takvim-item-list">{timedItems.map((item) => renderDayItemRow(item, { large: true }))}</ul>
          </section>
        ) : null}
        {selectedDayHiddenCount > 0 ? <p className="muted takvim-hidden-note">{selectedDayHiddenCount} kayıt kapalı katmanlarda gizli.</p> : null}
      </div>
    );
  };

  const renderAgendaView = () => (
    <div className="takvim-agenda">
      <label className="takvim-search">
        <ToolIcon name="search" className="tool-icon" />
        <input
          type="search"
          className="text-input slim"
          value={agendaSearch}
          onChange={(event) => setAgendaSearch(event.target.value)}
          placeholder="Başlık veya açıklamada ara"
          aria-label="Yaklaşan etkinliklerde ara"
        />
      </label>
      {agendaDayGroups.length === 0 ? (
        <p className="muted">{agendaSearch.trim() ? 'Aramaya uyan yaklaşan kayıt yok.' : 'Yaklaşan kayıt yok.'}</p>
      ) : null}
      {agendaDayGroups.map((group) => (
        <section key={group.date} className="takvim-agenda-group" aria-label={group.label}>
          <h3 className="takvim-section-label">{group.label}</h3>
          <ul className="takvim-item-list">
            {group.items.map((item) => (
              <li key={item.key} className="takvim-item-row">
                <span className={`calendar-event-dot ${item.chipClassName.replace('chip ', '')}`} aria-hidden="true" />
                <div className="takvim-item-copy">
                  <button type="button" className="takvim-item-title takvim-title-btn" onClick={() => syncSelectedDate(item.start < todayDateKey ? todayDateKey : item.start)}>
                    {item.title}
                  </button>
                  <span className="takvim-item-meta">
                    {item.start < todayDateKey ? <span className="takvim-ongoing-badge">Devam ediyor</span> : null}
                    {item.timeLabel}
                    {item.recurring && item.recurrenceLabel ? ` • ${item.recurrenceLabel}` : ''}
                  </span>
                  {item.description ? <span className="takvim-item-description">{item.description}</span> : null}
                </div>
                <div className="takvim-item-side">
                  <span className={item.chipClassName}>{item.chipLabel}</span>
                  {item.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                  {item.kind === 'custom' || item.kind === 'fixed' ? (
                    <>
                      <button type="button" className="takvim-link-btn" disabled={calendarMutationPending} onClick={() => editAgendaItem(item)}>Düzenle</button>
                      <button type="button" className="takvim-link-btn danger" disabled={calendarMutationPending} onClick={() => deleteAgendaItem(item)}>Sil</button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {filteredAgendaItems.length > agendaVisibleLimit ? (
        <button type="button" className="secondary-btn calendar-agenda-more-btn" onClick={showMoreAgendaItems}>
          Daha fazla göster ({filteredAgendaItems.length - agendaVisibleLimit})
        </button>
      ) : null}
    </div>
  );

  return (
    <section className="calendar-page takvim-page">
      <div className={viewMode === 'day' ? 'takvim-layout single' : 'takvim-layout'}>
        <div className="card calendar-main-card takvim-main">
          <div className="takvim-toolbar">
            <div className="takvim-toolbar-nav">
              {viewMode !== 'agenda' ? (
                <button type="button" className="calendar-nav-btn" onClick={goToPreviousPeriod} aria-label="Önceki dönem" title="Önceki (←)">‹</button>
              ) : null}
              <h2 className="takvim-period-title" aria-live="polite">{periodTitle}</h2>
              {viewMode !== 'agenda' ? (
                <button type="button" className="calendar-nav-btn" onClick={goToNextPeriod} aria-label="Sonraki dönem" title="Sonraki (→)">›</button>
              ) : null}
              <button type="button" className="takvim-chip-btn" onClick={jumpToToday} title="Bugüne git (T)">Bugün</button>
            </div>
            <div className="takvim-toolbar-actions">
              <div className="takvim-segmented" role="group" aria-label="Görünüm">
                {VIEW_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={viewMode === option.value ? 'active' : ''}
                    aria-pressed={viewMode === option.value}
                    onClick={() => setViewMode(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={layersPanelOpen || hiddenLayerCount ? 'takvim-chip-btn active' : 'takvim-chip-btn'}
                aria-expanded={layersPanelOpen}
                aria-controls="takvim-layers-panel"
                onClick={() => setLayersPanelOpen((open) => !open)}
              >
                Katmanlar{hiddenLayerCount ? ` • ${hiddenLayerCount} gizli` : ''}
              </button>
              <button type="button" className="primary-btn takvim-add-btn" onClick={() => openEventPanelForDate(selectedDate)} title="Yeni etkinlik (N)">
                + Etkinlik
              </button>
            </div>
          </div>
          {layersPanelOpen ? (
            <div id="takvim-layers-panel" className="takvim-layers-panel" role="group" aria-label="Takvim katmanları">
              <div className="takvim-layer-chips">
                {TAKVIM_LAYER_OPTIONS.map((layer) => {
                  const visible = uiPrefs.layers[layer.key] !== false;
                  return (
                    <button
                      key={layer.key}
                      type="button"
                      className={visible ? 'takvim-layer-chip active' : 'takvim-layer-chip'}
                      aria-pressed={visible}
                      onClick={() => toggleLayer(layer.key)}
                    >
                      <span className={`calendar-event-dot ${layer.dotClassName}`} aria-hidden="true" />
                      {layer.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={showWeekNumbers ? 'takvim-layer-chip active' : 'takvim-layer-chip'}
                  aria-pressed={showWeekNumbers}
                  onClick={toggleWeekNumbers}
                >
                  Hafta numaraları
                </button>
              </div>
              <div className="takvim-layers-footer">
                <span className="muted">Bu ayarlar yalnız bu cihazda saklanır.</span>
                <div className="row wrap">
                  <button type="button" className="takvim-link-btn" onClick={exportIcs}>.ics dışa aktar</button>
                  <button type="button" className="takvim-link-btn" onClick={() => fileInputRef.current?.click()}>.ics içe aktar</button>
                </div>
              </div>
            </div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,text/calendar"
            className="takvim-file-input"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void handleIcsFileSelected(file);
            }}
          />
          {viewMode === 'month' ? renderMonthGrid() : null}
          {viewMode === 'week' ? renderWeekView() : null}
          {viewMode === 'day' ? renderDayView() : null}
          {viewMode === 'agenda' ? renderAgendaView() : null}
          <p className="takvim-shortcut-hint">Kısayollar: ← / → önceki-sonraki • T bugün • N yeni etkinlik • Esc kapat</p>
        </div>

        {viewMode !== 'day' ? (
          <aside className="card takvim-day-panel" aria-label="Seçili gün">
            <div className="takvim-day-panel-head">
              <div>
                <span className="takvim-day-panel-weekday">{selectedDate === todayDateKey ? `Bugün • ${selectedWeekday}` : selectedWeekday}</span>
                <h3 className="takvim-day-panel-date">{formatDateTurkish(selectedDate)}</h3>
              </div>
              <button type="button" className="takvim-chip-btn" onClick={() => openEventPanelForDate(selectedDate)} aria-label={`${formatDateTurkish(selectedDate)} için etkinlik ekle`}>+ Ekle</button>
            </div>
            {selectedDayItems.length ? (
              <ul className="takvim-item-list">{selectedDayItems.map((item) => renderDayItemRow(item))}</ul>
            ) : (
              <p className="muted takvim-empty-line">Bu gün için kayıt yok.</p>
            )}
            {selectedDayHiddenCount > 0 ? <p className="muted takvim-hidden-note">{selectedDayHiddenCount} kayıt kapalı katmanlarda gizli.</p> : null}
          </aside>
        ) : null}
      </div>

      <TakvimDatesCard {...props} />

      <button
        type="button"
        className={`calendar-fab ${formOpen ? 'open' : ''}`}
        onClick={() => {
          if (formOpen) {
            closeCalendarPanel();
            return;
          }
          openEventPanelForDate(selectedDate);
        }}
        aria-label={formOpen ? 'Etkinlik panelini kapat' : 'Etkinlik ekle'}
        title={formOpen ? 'Etkinlik panelini kapat' : 'Etkinlik ekle (N)'}
      >
        +
      </button>

      {formOpen ? (
        // Backdrop clicks intentionally do not close the form (typed input would be lost); use Kapat/Vazgeç/Escape.
        <div className="inline-modal-overlay">
          <div className="inline-modal-card calendar-event-panel-modal takvim-form" role="dialog" aria-modal="true" aria-label={formTitle} onClick={(event) => event.stopPropagation()}>
            <div className="row between wrap calendar-event-panel-header">
              <div>
                <h3>{formTitle}</h3>
                {pendingSeriesEdit ? (
                  <small className="muted">
                    {pendingSeriesEdit.scope === 'single'
                      ? `${formatDateTurkish(pendingSeriesEdit.occurrenceDate)} seriden ayrılacak; Kaydet'e basana kadar seri değişmez.`
                      : `Seri ${formatDateTurkish(pendingSeriesEdit.occurrenceDate)} tarihinden bölünecek; Kaydet'e basana kadar değişmez.`}
                  </small>
                ) : null}
              </div>
              <button className="secondary-btn" type="button" onClick={closeCalendarPanel}>Kapat</button>
            </div>
            <form
              className="calendar-event-panel-body takvim-form-body"
              onSubmit={(event) => {
                event.preventDefault();
                void submitEventForm();
              }}
            >
              {!panelEditingId ? (
                <div className="takvim-segmented small" role="group" aria-label="Kayıt türü">
                  <button type="button" className={eventKind === 'normal' ? 'active' : ''} aria-pressed={eventKind === 'normal'} onClick={() => setEventKind('normal')}>Etkinlik</button>
                  <button type="button" className={eventKind === 'fixed' ? 'active' : ''} aria-pressed={eventKind === 'fixed'} onClick={() => setEventKind('fixed')}>Yıllık sabit tarih</button>
                </div>
              ) : null}

              <label className="takvim-field">
                <span>Başlık</span>
                <input
                  ref={titleInputRef}
                  className="text-input slim"
                  value={eventTitle}
                  onChange={(event) => setEventTitle(event.target.value)}
                  placeholder={eventKind === 'fixed' && fixedType === 'birthday' ? 'Kimin doğum günü?' : eventKind === 'fixed' && fixedType === 'myBirthday' ? 'Başlık (isteğe bağlı)' : 'Etkinlik başlığı'}
                />
              </label>

              {eventKind === 'fixed' ? (
                <label className="takvim-field">
                  <span>Tür</span>
                  <select className="text-input slim" value={fixedType} onChange={(event) => setFixedType(event.target.value as 'birthday' | 'myBirthday' | 'other')}>
                    <option value="other">Diğer</option>
                    <option value="birthday">Doğum Günü</option>
                    <option value="myBirthday" disabled={hasMyBirthdayEvent && !(panelEditingKind === 'fixed' && fixedType === 'myBirthday')}>Kendi Doğum Günüm</option>
                  </select>
                </label>
              ) : null}

              <div className="takvim-form-row">
                <label className="takvim-field">
                  <span>{eventKind === 'fixed' ? 'Tarih (her yıl)' : 'Başlangıç'}</span>
                  <div className="countdown-picker-group calendar-picker-group">
                    <input
                      className="text-input slim countdown-picker-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      value={eventDateInput}
                      aria-invalid={!dateIsValid || undefined}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setEventDateInput(nextValue);
                        const parsedDate = eventKind === 'fixed' ? parseFixedCalendarDateInput(nextValue) : parseCalendarDateInput(nextValue);
                        if (parsedDate) syncSelectedDate(parsedDate);
                      }}
                      placeholder="gg.aa.yyyy"
                    />
                    <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventDatePicker('start')} aria-label="Tarih seç">
                      <ToolIcon name="calendar" className="tool-icon" />
                    </button>
                  </div>
                </label>
                {eventKind === 'normal' && eventTimeMode === 'allDay' ? (
                  <label className="takvim-field">
                    <span>Bitiş (isteğe bağlı)</span>
                    <div className="countdown-picker-group calendar-picker-group">
                      <input
                        className="text-input slim countdown-picker-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        value={eventEndDateInput}
                        disabled={recurrenceBlocksEndDate}
                        onChange={(event) => setEventEndDateInput(event.target.value)}
                        placeholder={recurrenceBlocksEndDate ? 'Yinelenen etkinlikte yok' : 'gg.aa.yyyy'}
                      />
                      <button className="icon-btn countdown-picker-btn" type="button" disabled={recurrenceBlocksEndDate} onClick={() => openEventDatePicker('end')} aria-label="Bitiş tarihi seç">
                        <ToolIcon name="calendar" className="tool-icon" />
                      </button>
                    </div>
                  </label>
                ) : null}
              </div>
              {!dateIsValid ? <div className="calendar-time-help takvim-error-text">Geçerli bir tarih gir: gg.aa.yyyy</div> : null}
              {eventKind === 'fixed' && eventDateInput.startsWith('29.02') ? (
                <div className="calendar-time-help">29 Şubat artık olmayan yıllarda 28 Şubat'ta gösterilir.</div>
              ) : null}
              {eventKind === 'normal' && eventTimeMode === 'allDay' && recurrenceBlocksEndDate ? (
                <div className="calendar-time-help">
                  {eventEndDateInput
                    ? 'Yinelenen bu kayıtta bitiş tarihi her tekrarın süresi olarak korunur. Seri bitişi tekrar ayarından gelir.'
                    : 'Yinelenen etkinliklerde bitiş tarihi kullanılmaz; seri bitişini "Özel..." tekrar ayarından (tarih / tekrar sayısı) seçebilirsin.'}
                  {eventEndDateInput ? (
                    <button type="button" className="takvim-link-btn" onClick={() => setEventEndDateInput('')}>Bitiş tarihini kaldır</button>
                  ) : null}
                </div>
              ) : null}

              {eventKind === 'normal' ? (
                <div className="takvim-form-row">
                  <div className="takvim-segmented small" role="group" aria-label="Zaman">
                    <button type="button" className={eventTimeMode === 'allDay' ? 'active' : ''} aria-pressed={eventTimeMode === 'allDay'} onClick={() => changeEventTimeMode('allDay')}>Tüm gün</button>
                    <button type="button" className={eventTimeMode === 'range' ? 'active' : ''} aria-pressed={eventTimeMode === 'range'} onClick={() => changeEventTimeMode('range')}>Saatli</button>
                  </div>
                  {eventTimeMode === 'range' ? (
                    <div className="takvim-time-pair">
                      <div className="countdown-picker-group calendar-picker-group takvim-time-input">
                        <input
                          className="text-input slim countdown-picker-input"
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          value={eventStartTime}
                          onChange={(event) => setEventStartTime(formatHourMinuteInput(event.target.value))}
                          placeholder="Başlangıç"
                          aria-label="Başlangıç saati"
                        />
                        <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventTimePicker('start')} aria-label="Başlangıç saati seç">
                          <ToolIcon name="clock" className="tool-icon" />
                        </button>
                      </div>
                      <span aria-hidden="true">–</span>
                      <div className="countdown-picker-group calendar-picker-group takvim-time-input">
                        <input
                          className="text-input slim countdown-picker-input"
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          value={eventEndTime}
                          onChange={(event) => setEventEndTime(formatHourMinuteInput(event.target.value))}
                          placeholder="Bitiş"
                          aria-label="Bitiş saati"
                        />
                        <button className="icon-btn countdown-picker-btn" type="button" onClick={() => openEventTimePicker('end')} aria-label="Bitiş saati seç">
                          <ToolIcon name="clock" className="tool-icon" />
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {eventKind === 'normal' ? (
                <div className="calendar-collection-row" role="group" aria-label="Koleksiyon">
                  {CALENDAR_COLLECTIONS.map((collection) => (
                    <button
                      key={collection.id}
                      className={`calendar-collection-chip ${collection.id} ${eventCollectionId === collection.id ? 'active' : ''}`}
                      type="button"
                      aria-pressed={eventCollectionId === collection.id}
                      onClick={() => setEventCollectionId(collection.id)}
                    >
                      <span className={`calendar-collection-chip-dot ${collection.id}`} />
                      <span>{collection.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <label className="takvim-field">
                <span>Açıklama</span>
                <textarea
                  className="editor short-editor takvim-description"
                  value={eventDescription}
                  onChange={(event) => setEventDescription(event.target.value)}
                  placeholder="İsteğe bağlı"
                  rows={2}
                />
              </label>

              {eventKind === 'normal' ? (
                <div className="takvim-collapsible">
                  <button
                    type="button"
                    className="takvim-collapsible-head"
                    aria-expanded={recurrenceSectionOpen}
                    onClick={() => setRecurrenceSectionOpen((open) => !open)}
                  >
                    <span>Tekrar</span>
                    <small>{activeRecurrence ? activeRecurrence.label : 'Tekrarlanmaz'}</small>
                    <span aria-hidden="true">{recurrenceSectionOpen ? '▾' : '▸'}</span>
                  </button>
                  {recurrenceSectionOpen ? (
                    <div className="takvim-collapsible-body">
                      <select
                        className="text-input slim"
                        value={eventRecurrencePreset}
                        aria-label="Tekrar"
                        onChange={(event) => selectRecurrencePreset(event.target.value as RecurrencePreset)}
                      >
                        {RECURRENCE_PRESET_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                      {eventRecurrencePreset === 'custom' ? (
                        <button className="secondary-btn" type="button" onClick={() => setCustomRecurrenceOpen(true)}>Özel ayarı düzenle</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {eventKind === 'normal' ? (
                <div className="takvim-collapsible">
                  <button
                    type="button"
                    className="takvim-collapsible-head"
                    aria-expanded={remindersSectionOpen}
                    onClick={() => setRemindersSectionOpen((open) => !open)}
                  >
                    <span>Hatırlatmalar</span>
                    <small>{notificationSummary}</small>
                    <span aria-hidden="true">{remindersSectionOpen ? '▾' : '▸'}</span>
                  </button>
                  {remindersSectionOpen ? (
                    <div className="takvim-collapsible-body">
                      <div className="calendar-time-help">
                        {browserNotificationPermission === 'granted'
                          ? 'Tarayıcı bildirimleri açık. Uygulama hangi sayfada açık olursa olsun hatırlatmalar gelir.'
                          : browserNotificationPermission === 'unsupported'
                            ? 'Bu tarayıcı bildirim API desteği sunmuyor.'
                            : browserNotificationPermission === 'denied'
                              ? 'Tarayıcı bildirim izni kapalı. Hatırlatmalar için izni tarayıcı ayarlarından açman gerekir.'
                              : 'Hatırlatmaların görünmesi için tarayıcı bildirim iznini aç.'}
                      </div>
                      {browserNotificationPermission === 'default' ? (
                        <div className="row wrap">
                          <button className="secondary-btn" type="button" onClick={() => { void requestBrowserNotificationPermission(); }}>
                            Bildirim izni ver
                          </button>
                        </div>
                      ) : null}
                      {eventNotifications.length === 0 ? <div className="calendar-time-help">Henüz hatırlatma eklenmedi.</div> : null}
                      {eventNotifications.map((notification, index) => (
                        <div key={`notification-${index}`} className="calendar-notification-row">
                          <select
                            className="text-input slim"
                            aria-label={`Hatırlatma ${index + 1}`}
                            value={eventTimeMode === 'allDay' ? getAllDayNotificationPresetValue(notification) : getTimedNotificationPresetValue(notification)}
                            onChange={(event) => updateNotificationPreset(index, event.target.value)}
                          >
                            {eventTimeMode === 'allDay' ? (
                              <>
                                <option value="same-day-09">Aynı gün saat 09:00</option>
                                <option value="1-day-17">1 gün önce saat 17:00</option>
                                <option value="1-day-09">1 gün önce saat 09:00</option>
                                <option value="1-week-09">1 hafta önce saat 09:00</option>
                                <option value="custom">Özel...</option>
                              </>
                            ) : (
                              <>
                                <option value="at-start">Etkinlik başladığında</option>
                                <option value="5m">5 dakika önce</option>
                                <option value="10m">10 dakika önce</option>
                                <option value="15m">15 dakika önce</option>
                                <option value="30m">30 dakika önce</option>
                                <option value="1h">1 saat önce</option>
                                <option value="1d">1 gün önce</option>
                                <option value="custom">Özel...</option>
                              </>
                            )}
                          </select>
                          <div className="calendar-notification-summary">{getNotificationSummaryLabel(notification)}</div>
                          <button className="danger-btn" type="button" onClick={() => removeNotificationRow(index)} aria-label="Hatırlatmayı kaldır" title="Hatırlatmayı kaldır">X</button>
                        </div>
                      ))}
                      <div className="row wrap">
                        <button className="secondary-btn" type="button" onClick={addNotificationRow}>+ Hatırlatma ekle</button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
            </form>
            <div className="row wrap calendar-event-panel-footer">
              <button className="primary-btn" type="button" disabled={calendarMutationPending} onClick={() => { void submitEventForm(); }}>
                {calendarMutationPending ? 'İşleniyor...' : panelEditingId ? 'Kaydet' : 'Ekle'}
              </button>
              <button className="secondary-btn" type="button" onClick={discardCalendarPanel} disabled={calendarMutationPending} title={panelEditingId ? 'Değişiklikleri kaydetmeden kapat' : 'Taslağı silip kapat'}>
                Vazgeç
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <TakvimDialogs {...props} />

      <Modal
        open={Boolean(importPreview)}
        title=".ics içe aktar"
        onClose={() => {
          if (!importPending) setImportPreview(null);
        }}
        disableBackdropClose={importPending}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setImportPreview(null)} disabled={importPending}>Vazgeç</button>
            <button
              type="button"
              className="primary-btn"
              onClick={() => { void confirmIcsImport(); }}
              disabled={importPending || !importPreview || (!importPreview.plan.customEvents.length && !importPreview.plan.fixedEvents.length)}
            >
              {importPending ? 'Aktarılıyor...' : 'İçe aktar'}
            </button>
          </>
        }
      >
        {importPreview ? (
          <div className="takvim-import-preview">
            <p className="muted">{importPreview.fileName}</p>
            <ul className="takvim-import-stats">
              <li><strong>{importPreview.plan.customEvents.length}</strong><span>yeni etkinlik</span></li>
              <li><strong>{importPreview.plan.fixedEvents.length}</strong><span>yeni sabit tarih</span></li>
              <li><strong>{importPreview.plan.duplicateCount + importPreview.plan.fixedDuplicateCount}</strong><span>zaten var, atlanacak</span></li>
              {importPreview.plan.skippedCount ? <li><strong>{importPreview.plan.skippedCount}</strong><span>okunamadı / atlanacak</span></li> : null}
            </ul>
            {importPreview.plan.customEvents.length || importPreview.plan.fixedEvents.length ? (
              <ul className="takvim-import-sample">
                {[...importPreview.plan.customEvents.map((event) => `${formatDateTurkish(event.date)} • ${event.title}`),
                  ...importPreview.plan.fixedEvents.map((event) => `Her yıl ${event.day}.${event.month} • ${event.title || 'Kendi Doğum Günüm'}`)]
                  .slice(0, 8)
                  .map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
              </ul>
            ) : (
              <p className="muted">Dosyadaki tüm kayıtlar zaten takviminde var.</p>
            )}
            <p className="muted">Mevcut kayıtların değişmez; yalnızca yeni kayıtlar eklenir. İçe aktardıktan sonra "Geri al" ile kaldırabilirsin.</p>
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
