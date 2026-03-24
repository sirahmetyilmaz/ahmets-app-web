import { useMemo, useState } from 'react';

import {
  buildDynamicArchiveItems,
  getArchiveReasonLabel,
  getArchiveSourceLabel,
  loadArchiveItems,
  saveArchiveItems,
} from '../archive';
import {
  COUNTDOWNS_ARRAY_KEY,
  CUSTOM_EVENTS_KEY,
  FIXED_ANNUAL_EVENTS_KEY,
  GOAL_KEY,
  KITAPLIK_BOOKS_KEY,
  SINEMA_LIST_KEY,
  WEEKLY_CHECKLIST_KEY,
  loadJson,
  saveJson,
  type ArchiveItem,
  type ArchiveReason,
  type ArchiveSource,
} from '../app/shared';

const SOURCE_FILTERS: Array<'all' | ArchiveSource> = ['all', 'goal', 'checklist', 'countdown', 'calendar', 'note', 'book', 'cinema'];
const REASON_FILTERS: Array<'all' | ArchiveReason> = ['all', 'deleted', 'completed', 'expired', 'past', 'trash'];

const formatArchiveDate = (timestamp: number) => new Date(timestamp).toLocaleString('tr-TR');

const getArchiveSignature = (item: Pick<ArchiveItem, 'source' | 'originalId'>) => `${item.source}:${item.originalId}`;

const isRecordWithId = (value: unknown): value is { id?: string } =>
  typeof value === 'object' && value !== null;

const isFixedAnnualPayload = (value: unknown): value is { id?: string; month: string; day: string } =>
  typeof value === 'object' &&
  value !== null &&
  'month' in value &&
  'day' in value &&
  !('date' in value);

export function ArsivPage() {
  const [sourceFilter, setSourceFilter] = useState<'all' | ArchiveSource>('all');
  const [reasonFilter, setReasonFilter] = useState<'all' | ArchiveReason>('all');
  const [storedArchiveItems, setStoredArchiveItems] = useState<ArchiveItem[]>(() => loadArchiveItems());
  const [dynamicArchiveItems, setDynamicArchiveItems] = useState<ArchiveItem[]>(() => buildDynamicArchiveItems());

  const refreshDynamicArchiveItems = () => {
    setDynamicArchiveItems(buildDynamicArchiveItems());
  };

  const storedArchiveItemIds = useMemo(() => new Set(storedArchiveItems.map((item) => item.id)), [storedArchiveItems]);
  const storedArchiveSignatures = useMemo(
    () => new Set(storedArchiveItems.map((item) => getArchiveSignature(item))),
    [storedArchiveItems],
  );

  const removeStoredArchiveItem = (archiveItemId: string) => {
    const nextItems = storedArchiveItems.filter((item) => item.id !== archiveItemId);
    setStoredArchiveItems(nextItems);
    saveArchiveItems(nextItems);
    refreshDynamicArchiveItems();
  };

  const restoreArchiveItem = (item: ArchiveItem) => {
    const payload = item.payload;
    if (!payload) return;

    if (item.source === 'note') return;

    const restoreIntoKey = (key: string) => {
      const existingItems = loadJson<unknown[]>(key, []);
      const alreadyExists = existingItems.some((entry) => isRecordWithId(entry) && entry.id === item.originalId);
      if (alreadyExists) return;
      saveJson(key, [payload, ...existingItems]);
    };

    if (item.source === 'goal') restoreIntoKey(GOAL_KEY);
    if (item.source === 'checklist') restoreIntoKey(WEEKLY_CHECKLIST_KEY);
    if (item.source === 'countdown') restoreIntoKey(COUNTDOWNS_ARRAY_KEY);
    if (item.source === 'calendar') {
      restoreIntoKey(isFixedAnnualPayload(payload) ? FIXED_ANNUAL_EVENTS_KEY : CUSTOM_EVENTS_KEY);
    }
    if (item.source === 'book') restoreIntoKey(KITAPLIK_BOOKS_KEY);
    if (item.source === 'cinema') restoreIntoKey(SINEMA_LIST_KEY);

    removeStoredArchiveItem(item.id);
  };

  const merged = useMemo(() => {
    const combined = [
      ...storedArchiveItems,
      ...dynamicArchiveItems.filter((item) => !storedArchiveSignatures.has(getArchiveSignature(item))),
    ];
    const unique = Array.from(new Map(combined.map((item) => [item.id, item])).values());
    return unique
      .filter((item) => (sourceFilter === 'all' ? true : item.source === sourceFilter))
      .filter((item) => (reasonFilter === 'all' ? true : item.reason === reasonFilter))
      .sort((a, b) => b.archivedAt - a.archivedAt);
  }, [dynamicArchiveItems, reasonFilter, sourceFilter, storedArchiveItems, storedArchiveSignatures]);

  const renderItem = (item: ArchiveItem) => {
    const isStoredItem = storedArchiveItemIds.has(item.id);

    return (
      <div key={item.id} className="list-item vertical archive-item">
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
          <strong>{item.title}</strong>
          <div className="chips-row" style={{ gap: 6 }}>
            <span className="filter-chip active">{getArchiveSourceLabel(item.source)}</span>
            <span className="filter-chip">{getArchiveReasonLabel(item.reason)}</span>
          </div>
        </div>
        {item.description ? <div className="muted">{item.description}</div> : null}
        <div className="muted">
          Arşivlenme: {formatArchiveDate(item.archivedAt)}
          {item.date ? ` • Tarih: ${item.date}${item.endDate && item.endDate !== item.date ? ` - ${item.endDate}` : ''}` : ''}
          {item.time ? ` • Saat: ${item.time}${item.endTime ? ` - ${item.endTime}` : ''}` : ''}
        </div>
        {isStoredItem ? (
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            {item.source !== 'note' ? (
              <button className="secondary-btn" onClick={() => restoreArchiveItem(item)}>
                Geri Yükle
              </button>
            ) : null}
            <button className="danger-btn" onClick={() => removeStoredArchiveItem(item.id)}>
              Kalıcı Sil
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section>
      <div className="utility-summary-grid">
        <div className="utility-summary-card accent">
          <span>Toplam kayıt</span>
          <strong>{merged.length}</strong>
          <small>Silinenler, tamamlananlar ve geçmiş öğeler</small>
        </div>
      </div>
      <div className="card">
        <div className="panel-title">Kaynak</div>
        <div className="chips-row filter-chip-row">
          {SOURCE_FILTERS.map((filter) => (
            <button key={filter} className={sourceFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setSourceFilter(filter)}>
              {filter === 'all' ? 'Tümü' : getArchiveSourceLabel(filter)}
            </button>
          ))}
        </div>
        <div className="panel-title">Durum</div>
        <div className="chips-row filter-chip-row">
          {REASON_FILTERS.map((filter) => (
            <button key={filter} className={reasonFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setReasonFilter(filter)}>
              {filter === 'all' ? 'Tümü' : getArchiveReasonLabel(filter)}
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="list-wrap">
          {merged.length === 0 ? <div className="empty-state compact">Arşivde gösterilecek kayıt yok.</div> : merged.map(renderItem)}
        </div>
      </div>
    </section>
  );
}
