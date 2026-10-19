import { formatDateRangeTurkish, formatDateTurkish, getSourceChipClassName } from '../../app/shared';
import { AGENDA_GROUP_COLLAPSED_LIMIT } from '../TakvimPageModel';
import type { useTakvimPageController } from '../useTakvimPageController';

type TakvimController = ReturnType<typeof useTakvimPageController>;

/** "Tarihlerim": special day manager + every saved date grouped by kind (next occurrence of each). */
export function TakvimDatesCard(props: TakvimController) {
  const {
    showDatesList, setShowDatesList, specialManagerOpen, setSpecialManagerOpen, startNewBuiltInSpecialEvent,
    builtInEditSource, setBuiltInEditSource, builtInEditTitle, setBuiltInEditTitle, builtInEditDateInput, setBuiltInEditDateInput,
    builtInEditEndDateInput, setBuiltInEditEndDateInput, saveBuiltInSpecialOverride, builtInEditingItem, removeCustomBuiltInSpecialEvent,
    expandedSpecialManager, setExpandedSpecialManager, specialManagerEvents, startEditingBuiltInSpecialEvent,
    agendaGroups, expandedAgendaGroups, setExpandedAgendaGroups, calendarMutationPending, openRecurringSeriesAction,
    customEvents, startEditingCustomEvent, fixedAnnualEvents, startEditingFixedEvent, handleRemoveCustomEvent, handleRemoveFixedAnnualEvent,
  } = props;

  return (
    <div className="card calendar-archive-card" id="takvim-dates-card">
      <h3 className="section-toggle-title">
        <button
          type="button"
          className="section-toggle-btn"
          aria-expanded={showDatesList}
          onClick={() => setShowDatesList((prev) => !prev)}
        >
          Tarihlerim <span aria-hidden="true">{showDatesList ? '▾' : '▸'}</span>
        </button>
      </h3>
      {showDatesList ? (
        <div className="list-wrap">
          <div className="calendar-special-manager">
            <div className="row between wrap">
              <div>
                <strong>Özel Gün ve Haftalar</strong>
                <div className="muted">Gömülü kayıtları düzenle veya kendi özel gününü ekle.</div>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  if (specialManagerOpen) {
                    setSpecialManagerOpen(false);
                    return;
                  }
                  startNewBuiltInSpecialEvent();
                }}
              >
                {specialManagerOpen ? 'Paneli kapat' : 'Yönet'}
              </button>
            </div>
            {specialManagerOpen ? (
              <div className="calendar-special-manager-body">
                <div className="calendar-recurrence-grid">
                  <label className="calendar-date-picker-field">
                    <span>Tür</span>
                    <select className="text-input slim" value={builtInEditSource} onChange={(event) => setBuiltInEditSource(event.target.value as 'Özel Gün' | 'Hafta')}>
                      <option value="Özel Gün">Özel Gün</option>
                      <option value="Hafta">Hafta</option>
                    </select>
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Başlık</span>
                    <input className="text-input slim" value={builtInEditTitle} onChange={(event) => setBuiltInEditTitle(event.target.value)} placeholder="Örn: Aile günü" />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Başlangıç</span>
                    <input className="text-input slim" inputMode="numeric" maxLength={5} value={builtInEditDateInput} onChange={(event) => setBuiltInEditDateInput(event.target.value)} placeholder="gg.aa" />
                  </label>
                  <label className="calendar-date-picker-field">
                    <span>Bitiş</span>
                    <input className="text-input slim" inputMode="numeric" maxLength={5} value={builtInEditEndDateInput} onChange={(event) => setBuiltInEditEndDateInput(event.target.value)} placeholder="Opsiyonel" />
                  </label>
                </div>
                <div className="row wrap">
                  <button className="primary-btn" type="button" onClick={() => { void saveBuiltInSpecialOverride(); }}>{builtInEditingItem ? 'Güncelle' : 'Yeni ekle'}</button>
                  <button className="secondary-btn" type="button" onClick={startNewBuiltInSpecialEvent}>Yeni kayıt</button>
                  {builtInEditingItem ? <button className="danger-btn" type="button" onClick={() => { void removeCustomBuiltInSpecialEvent(builtInEditingItem.sourceId); }}>Sil</button> : null}
                </div>
                <div className="calendar-special-list">
                  {(expandedSpecialManager ? specialManagerEvents : specialManagerEvents.slice(0, 8)).map((event) => (
                    <button
                      key={`manager-${event.sourceId}`}
                      type="button"
                      className={`calendar-special-row ${builtInEditingItem?.sourceId === event.sourceId ? 'active' : ''}`}
                      onClick={() => startEditingBuiltInSpecialEvent(event)}
                    >
                      <span>
                        <strong>{event.title}</strong>
                        <small>{event.endDate ? formatDateRangeTurkish(event.date, event.endDate) : formatDateTurkish(event.date)}</small>
                      </span>
                      <span className={getSourceChipClassName(event.source)}>{event.source}</span>
                    </button>
                  ))}
                  {specialManagerEvents.length > 8 ? (
                    <button type="button" className="secondary-btn calendar-agenda-more-btn" onClick={() => setExpandedSpecialManager((prev) => !prev)}>
                      {expandedSpecialManager ? 'Listeyi kısalt' : `${specialManagerEvents.length - 8} kayıt daha göster`}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
          {agendaGroups.map((group) => (
            <div key={group.key} className="calendar-agenda-group">
              <div className="calendar-agenda-group-title">
                <span>{group.title}</span>
                <span>{group.items.length}</span>
              </div>
              <div className="list-wrap">
                {(expandedAgendaGroups.includes(group.key) ? group.items : group.items.slice(0, AGENDA_GROUP_COLLAPSED_LIMIT)).map((item) => (
                  <div key={item.id} className="list-item">
                    <div>
                      <strong>{item.title}</strong>
                      <div className="muted">{item.dateLabel}</div>
                      {item.description ? <div className="muted">{item.description}</div> : null}
                      {item.secondaryLabel ? <div className="muted">{item.secondaryLabel}</div> : null}
                      {item.kind === 'custom' && item.recurrenceLabel ? <div className="muted">{item.recurrenceLabel}</div> : null}
                      {item.kind === 'builtIn' ? <div className="muted">Özel gün yönetiminden geliyor</div> : null}
                    </div>
                    <div className="row wrap">
                      <span className={item.chipClassName}>{item.chipLabel}</span>
                      {item.kind === 'custom' && item.recurring ? <span className="calendar-recurring-badge">Yinelenen</span> : null}
                      {item.kind !== 'builtIn' ? (
                        <button
                          className="secondary-btn"
                          disabled={calendarMutationPending}
                          onClick={() => {
                            if (item.kind === 'custom') {
                              if (item.recurring) {
                                openRecurringSeriesAction('edit', item.eventId, item.occurrenceDate);
                                return;
                              }
                              const target = customEvents.find((event) => event.id === item.eventId);
                              if (target) startEditingCustomEvent(target);
                              return;
                            }
                            if (item.kind === 'fixed') {
                              const target = fixedAnnualEvents.find((event) => event.id === item.eventId);
                              if (target) startEditingFixedEvent(target);
                            }
                          }}
                        >
                          Düzenle
                        </button>
                      ) : null}
                      {item.kind !== 'builtIn' ? (
                        <button
                          className="danger-btn"
                          disabled={calendarMutationPending}
                          onClick={() => {
                            if (item.kind === 'custom') {
                              if (item.recurring) {
                                openRecurringSeriesAction('delete', item.eventId, item.occurrenceDate);
                                return;
                              }
                              void handleRemoveCustomEvent(item.eventId);
                              return;
                            }
                            if (item.kind === 'fixed') {
                              void handleRemoveFixedAnnualEvent(item.eventId);
                            }
                          }}
                        >
                          Sil
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
                {group.items.length > AGENDA_GROUP_COLLAPSED_LIMIT ? (
                  <button
                    type="button"
                    className="secondary-btn calendar-agenda-more-btn"
                    onClick={() => setExpandedAgendaGroups((prev) => (
                      prev.includes(group.key)
                        ? prev.filter((key) => key !== group.key)
                        : [...prev, group.key]
                    ))}
                  >
                    {expandedAgendaGroups.includes(group.key) ? 'Daha az göster' : `${group.items.length - AGENDA_GROUP_COLLAPSED_LIMIT} kayıt daha göster`}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
          {agendaGroups.length === 0 ? <p className="muted">Henüz tarih yok.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
