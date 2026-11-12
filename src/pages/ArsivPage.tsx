import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  ARCHIVE_AUTO_CLEANUP_OPTIONS,
  ARCHIVE_SOURCE_ROUTES,
  buildDynamicArchiveItems,
  getArchiveReasonLabel,
  getArchiveSourceLabel,
  isArchiveAutoCleanupDue,
  loadArchiveItems,
  markArchiveAutoCleanupRan,
  pruneStoredArchiveItems,
  readArchiveAutoCleanupDays,
  reinsertStoredArchiveItems,
  saveArchiveItems,
  writeArchiveAutoCleanupDays,
  type ArchiveAutoCleanupDays,
} from '../archive';
import {
  COUNTDOWNS_ARRAY_KEY,
  CUSTOM_EVENTS_KEY,
  FIXED_ANNUAL_EVENTS_KEY,
  GOAL_KEY,
  KITAPLIK_BOOKS_KEY,
  NOTES_ARRAY_KEY,
  NOTES_TRASH_KEY,
  SINEMA_LIST_KEY,
  WEEKLY_CHECKLIST_KEY,
  loadJson,
  normalizeNote,
  saveJson,
  type ArchiveItem,
  type ArchiveReason,
  type ArchiveSource,
  type DeletedNoteItem,
  type NoteItem,
} from '../app/shared';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';

const SOURCE_FILTERS: Array<'all' | ArchiveSource> = ['all', 'goal', 'checklist', 'countdown', 'calendar', 'note', 'book', 'cinema'];
const REASON_FILTERS: Array<'all' | ArchiveReason> = ['all', 'deleted', 'completed', 'expired', 'past', 'trash'];
const DESCRIPTION_CLAMP_CHARS = 220;

const formatArchiveDate = (timestamp: number) => new Date(timestamp).toLocaleString('tr-TR');
const formatMonthLabel = (timestamp: number) => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Tarihsiz';
  const label = date.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toLocaleUpperCase('tr-TR') + label.slice(1);
};
const monthKey = (timestamp: number) => {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? 'none' : `${date.getFullYear()}-${date.getMonth()}`;
};

/**
 * Turkish-insensitive search key: tr lowercase (İ→i, I→ı), then ı/ş/ğ/ü/ö/ç and other accents folded,
 * so "isik" finds "Işık" and "İSTANBUL" finds "istanbul".
 */
const TR_FOLD: Record<string, string> = { ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };
const foldSearchText = (value: string) =>
  value
    .toLocaleLowerCase('tr-TR')
    .replace(/[ışğüöçâîû]/g, (char) => TR_FOLD[char] || char)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');

const getArchiveSignature =(item: Pick<ArchiveItem, 'source' | 'originalId'>) => `${item.source}:${item.originalId}`;

/** True when the stored value is an array, or nothing is stored yet (unreadable data must never be overwritten). */
const isArrayOrMissing = (key: string, parsed: unknown) => {
  if (Array.isArray(parsed)) return true;
  try {
    return !localStorage.getItem(key);
  } catch {
    return false;
  }
};

const asArchiveList = (value: unknown): ArchiveItem[] =>
  Array.isArray(value) ? value.filter((entry): entry is ArchiveItem => Boolean(entry) && typeof entry === 'object') : [];

const isRecordWithId = (value: unknown): value is { id?: string } =>
  typeof value === 'object' && value !== null;

const isFixedAnnualPayload = (value: unknown): value is { id?: string; month: string; day: string } =>
  typeof value === 'object' &&
  value !== null &&
  'month' in value &&
  'day' in value &&
  !('date' in value);

const isDeletedNotePayload = (value: unknown): value is DeletedNoteItem =>
  typeof value === 'object' && value !== null && 'note' in value && typeof (value as DeletedNoteItem).note === 'object' && (value as DeletedNoteItem).note !== null;

const isNotePayload = (value: unknown): value is NoteItem =>
  typeof value === 'object' && value !== null && 'content' in value && typeof (value as NoteItem).content === 'string';

/** Can this entry be put back into its tool from here? */
const canRestore = (item: ArchiveItem, isStored: boolean) => {
  if (!item.payload) return false;
  if (item.source === 'note') return isDeletedNotePayload(item.payload) || (isStored && isNotePayload(item.payload));
  return isStored;
};

type ConfirmState =
  | { kind: 'one'; item: ArchiveItem }
  | { kind: 'many'; items: ArchiveItem[]; scope: 'selected' | 'filter' }
  | null;

/** Mounted archive pages; storage-level undo refreshes them. */
const mountedArchivePages = new Set<() => void>();
const refreshMountedArchivePages = () => mountedArchivePages.forEach((reload) => reload());

export function ArsivPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [sourceFilter, setSourceFilter] = useState<'all' | ArchiveSource>('all');
  const [reasonFilter, setReasonFilter] = useState<'all' | ArchiveReason>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [storedArchiveItems, setStoredArchiveItems] = useState<ArchiveItem[]>(() => asArchiveList(loadArchiveItems()));
  const [dynamicArchiveItems, setDynamicArchiveItems] = useState<ArchiveItem[]>(() => buildDynamicArchiveItems());
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [autoCleanupDays, setAutoCleanupDays] = useState<ArchiveAutoCleanupDays>(readArchiveAutoCleanupDays);
  const cleanupRanRef = useRef(false);

  const reloadAll = () => {
    setStoredArchiveItems(asArchiveList(loadArchiveItems()));
    setDynamicArchiveItems(buildDynamicArchiveItems());
  };

  useEffect(() => {
    mountedArchivePages.add(reloadAll);
    return () => {
      mountedArchivePages.delete(reloadAll);
    };
  }, []);

  const undoRemoval = (items: ArchiveItem[]) => {
    reinsertStoredArchiveItems(items);
    refreshMountedArchivePages();
    showToast({ message: items.length === 1 ? 'Kayıt geri getirildi.' : `${items.length} kayıt geri getirildi.`, tone: 'success' });
  };

  // Auto-cleanup (device setting) for stored entries; dynamic entries mirror live data and are never touched.
  // The archive is synced, so removed entries disappear on all devices: on page visits it runs at most
  // once a day; choosing a new setting runs it right away.
  useEffect(() => {
    const firstRun = !cleanupRanRef.current;
    cleanupRanRef.current = true;
    if (!autoCleanupDays) return;
    if (firstRun && !isArchiveAutoCleanupDue()) return;
    markArchiveAutoCleanupRan();
    const removed = pruneStoredArchiveItems(autoCleanupDays);
    if (!removed.length) return;
    reloadAll();
    showToast({
      message: `${autoCleanupDays} günden eski ${removed.length} arşiv kaydı otomatik temizlendi (tüm cihazlarda).`,
      action: { label: 'Geri al', onAction: () => undoRemoval(removed) },
    });
  }, [autoCleanupDays]);

  const storedArchiveItemIds = useMemo(() => new Set(storedArchiveItems.map((item) => item.id)), [storedArchiveItems]);
  const storedArchiveSignatures = useMemo(
    () => new Set(storedArchiveItems.map((item) => getArchiveSignature(item))),
    [storedArchiveItems],
  );

  /** Removes stored entries by id, re-reading storage first so concurrent changes are kept. */
  const removeStoredItems = (ids: Set<string>) => {
    const current = loadArchiveItems();
    const list = Array.isArray(current) ? current : [];
    const removed = list.filter((item) => ids.has(item.id));
    saveArchiveItems(list.filter((item) => !ids.has(item.id)));
    reloadAll();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
    return removed;
  };

  const restoreNoteEntry = (item: ArchiveItem) => {
    const payload = item.payload;
    const notesRaw = loadJson<unknown>(NOTES_ARRAY_KEY, []);
    if (!isArrayOrMissing(NOTES_ARRAY_KEY, notesRaw)) {
      // Never overwrite a notes list we could not read.
      showToast({ message: 'Notlar okunamadı; geri yükleme yapılmadı.', tone: 'error' });
      return;
    }
    const notes = Array.isArray(notesRaw) ? notesRaw.filter((note): note is NoteItem => Boolean(note) && typeof note === 'object') : [];
    let note: NoteItem | null = null;
    let trash: DeletedNoteItem[] = [];
    let trashItem: DeletedNoteItem | undefined;
    if (isDeletedNotePayload(payload)) {
      const trashRaw = loadJson<unknown>(NOTES_TRASH_KEY, []);
      trash = Array.isArray(trashRaw) ? (trashRaw as DeletedNoteItem[]) : [];
      trashItem = trash.find((entry) => entry && entry.id === payload.id);
      if (!trashItem && !storedArchiveItemIds.has(item.id)) {
        showToast({ message: 'Bu not artık çöp kutusunda değil (geri yüklenmiş ya da silinmiş olabilir).', tone: 'error' });
        reloadAll();
        return;
      }
      note = normalizeNote((trashItem || payload).note);
    } else if (isNotePayload(payload)) {
      note = normalizeNote(payload);
    }
    if (!note) return;
    const existing = notes.find((entry) => entry.id === note.id);
    const identicalExists =
      Boolean(existing) &&
      (existing?.content || '').trim() === (note.content || '').trim() &&
      (existing?.title || '').trim() === (note.title || '').trim();
    if (identicalExists) {
      showToast({ message: `“${item.title}” zaten notlarda var.` });
    } else {
      // Same rule as Not Defteri: original id and pin state are kept; a taken id gets a new one.
      const restored = existing ? normalizeNote({ ...note, id: `${Date.now()}` }) : note;
      try {
        saveJson(NOTES_ARRAY_KEY, [restored, ...notes]);
      } catch {
        showToast({ message: 'Not geri yüklenemedi (depolama hatası). Arşiv ve çöp kutusu değiştirilmedi.', tone: 'error' });
        return;
      }
      showToast({
        message: `“${item.title}” notlara geri yüklendi.`,
        tone: 'success',
        action: { label: 'Not Defteri', onAction: () => navigate(ARCHIVE_SOURCE_ROUTES.note) },
      });
    }
    // Only now (the note is safely in the list) drop the trash entry.
    if (trashItem) {
      try {
        saveJson(NOTES_TRASH_KEY, trash.filter((entry) => entry !== trashItem));
      } catch {
        // The note is restored; a leftover trash entry is harmless.
      }
    }
    if (storedArchiveItemIds.has(item.id)) removeStoredItems(new Set([item.id]));
    else reloadAll();
  };

  const restoreArchiveItem = (item: ArchiveItem) => {
    const payload = item.payload;
    if (!payload) return;
    if (item.source === 'note') {
      restoreNoteEntry(item);
      return;
    }

    let alreadyExisted = false;
    let reopened = false;
    let failed = false;
    const restoreIntoKey = (key: string, value: unknown) => {
      const existingRaw = loadJson<unknown>(key, []);
      if (!isArrayOrMissing(key, existingRaw)) {
        failed = true;
        return;
      }
      const existingItems = Array.isArray(existingRaw) ? existingRaw : [];
      const alreadyExists = existingItems.some((entry) => isRecordWithId(entry) && entry.id === item.originalId);
      if (alreadyExists) {
        alreadyExisted = true;
        return;
      }
      try {
        saveJson(key, [value, ...existingItems]);
      } catch {
        failed = true;
      }
    };

    if (item.source === 'goal') restoreIntoKey(GOAL_KEY, payload);
    if (item.source === 'checklist') {
      // A completed task comes back as an open task (otherwise it would land in the list already ticked).
      if (isRecordWithId(payload) && (payload as { done?: boolean }).done) {
        const reopenedPayload: Record<string, unknown> = { ...(payload as Record<string, unknown>), done: false };
        delete reopenedPayload.completedAt;
        reopened = true;
        restoreIntoKey(WEEKLY_CHECKLIST_KEY, reopenedPayload);
      } else {
        restoreIntoKey(WEEKLY_CHECKLIST_KEY, payload);
      }
    }
    if (item.source === 'countdown') restoreIntoKey(COUNTDOWNS_ARRAY_KEY, payload);
    if (item.source === 'calendar') {
      restoreIntoKey(isFixedAnnualPayload(payload) ? FIXED_ANNUAL_EVENTS_KEY : CUSTOM_EVENTS_KEY, payload);
    }
    if (item.source === 'book') restoreIntoKey(KITAPLIK_BOOKS_KEY, payload);
    if (item.source === 'cinema') restoreIntoKey(SINEMA_LIST_KEY, payload);

    if (failed) {
      // Keep the archive entry: nothing was restored.
      showToast({ message: `“${item.title}” geri yüklenemedi (kaynak veri okunamadı ya da kaydedilemedi). Arşiv kaydı korundu.`, tone: 'error' });
      return;
    }
    removeStoredItems(new Set([item.id]));
    showToast({
      message: alreadyExisted
        ? `“${item.title}” zaten listede vardı; arşivden kaldırıldı.`
        : reopened
          ? `“${item.title}” açık görev olarak geri yüklendi (Checklist).`
          : `“${item.title}” geri yüklendi (${getArchiveSourceLabel(item.source)}).`,
      tone: 'success',
      action: alreadyExisted ? undefined : { label: 'Kaynağa git', onAction: () => navigate(ARCHIVE_SOURCE_ROUTES[item.source]) },
    });
  };

  const confirmPermanentDelete = () => {
    if (!confirmState) return;
    const items = confirmState.kind === 'one' ? [confirmState.item] : confirmState.items;
    const removed = removeStoredItems(new Set(items.map((item) => item.id)));
    setConfirmState(null);
    if (confirmState.kind === 'many') setSelectMode(false);
    if (!removed.length) return;
    showToast({
      message: removed.length === 1 ? `“${removed[0].title}” kalıcı olarak silindi.` : `${removed.length} arşiv kaydı silindi.`,
      action: { label: 'Geri al', onAction: () => undoRemoval(removed) },
    });
  };

  const allItems = useMemo(() => {
    const combined = [
      ...storedArchiveItems,
      ...dynamicArchiveItems.filter((item) => !storedArchiveSignatures.has(getArchiveSignature(item))),
    ];
    return Array.from(new Map(combined.map((item) => [item.id, item])).values());
  }, [dynamicArchiveItems, storedArchiveItems, storedArchiveSignatures]);

  const query = foldSearchText(searchQuery.trim());
  // Every word must appear in the title or description (in any order).
  const queryWords = query ? query.split(' ') : [];
  const matchesQuery = (item: ArchiveItem) => {
    if (!queryWords.length) return true;
    const haystack = foldSearchText(`${typeof item.title === 'string' ? item.title : ''} ${typeof item.description === 'string' ? item.description : ''}`);
    return queryWords.every((word) => haystack.includes(word));
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSourceFilter('all');
    setReasonFilter('all');
  };

  const sourceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    allItems.forEach((item) => {
      if (reasonFilter !== 'all' && item.reason !== reasonFilter) return;
      if (!matchesQuery(item)) return;
      counts.set(item.source, (counts.get(item.source) || 0) + 1);
      counts.set('all', (counts.get('all') || 0) + 1);
    });
    return counts;
  }, [allItems, reasonFilter, query]);

  const reasonCounts = useMemo(() => {
    const counts = new Map<string, number>();
    allItems.forEach((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return;
      if (!matchesQuery(item)) return;
      counts.set(item.reason, (counts.get(item.reason) || 0) + 1);
      counts.set('all', (counts.get('all') || 0) + 1);
    });
    return counts;
  }, [allItems, sourceFilter, query]);

  const merged = useMemo(() => allItems
    .filter((item) => (sourceFilter === 'all' ? true : item.source === sourceFilter))
    .filter((item) => (reasonFilter === 'all' ? true : item.reason === reasonFilter))
    .filter(matchesQuery)
    .sort((a, b) => b.archivedAt - a.archivedAt),
  [allItems, reasonFilter, query, sourceFilter]);

  const groups = useMemo(() => {
    const result: { key: string; label: string; items: ArchiveItem[] }[] = [];
    merged.forEach((item) => {
      const key = monthKey(item.archivedAt);
      const last = result[result.length - 1];
      if (last && last.key === key) last.items.push(item);
      else result.push({ key, label: formatMonthLabel(item.archivedAt), items: [item] });
    });
    return result;
  }, [merged]);

  const visibleStoredItems = merged.filter((item) => storedArchiveItemIds.has(item.id));
  const selectedItems = visibleStoredItems.filter((item) => selectedIds.has(item.id));
  const filtersActive = sourceFilter !== 'all' || reasonFilter !== 'all' || Boolean(query);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const changeAutoCleanup = (days: ArchiveAutoCleanupDays) => {
    writeArchiveAutoCleanupDays(days);
    setAutoCleanupDays(days);
  };

  const renderItem = (item: ArchiveItem) => {
    const isStoredItem = storedArchiveItemIds.has(item.id);
    const description = typeof item.description === 'string' ? item.description : '';
    const longDescription = description.length > DESCRIPTION_CLAMP_CHARS || description.split('\n').length > 3;
    const expanded = expandedIds.has(item.id);
    const selected = selectedIds.has(item.id);
    const restorable = canRestore(item, isStoredItem);

    return (
      <div key={item.id} className={selected ? 'list-item vertical archive-item selected' : 'list-item vertical archive-item'}>
        <div className="archive-item-head">
          {selectMode && isStoredItem ? (
            <input
              type="checkbox"
              className="archive-item-check"
              checked={selected}
              onChange={() => toggleSelected(item.id)}
              aria-label={`Seç: ${item.title}`}
            />
          ) : null}
          <strong className="archive-item-title">{item.title}</strong>
          <div className="archive-item-badges">
            <span className="archive-badge archive-badge-source">{getArchiveSourceLabel(item.source)}</span>
            <span className="archive-badge">{getArchiveReasonLabel(item.reason)}</span>
            {!isStoredItem ? <span className="archive-badge archive-badge-live" title="Canlı veriden gelir; kaynağında değişince burada da değişir.">Canlı</span> : null}
          </div>
        </div>
        {description ? (
          <>
            <div className={longDescription && !expanded ? 'archive-item-description clamped' : 'archive-item-description'}>{description}</div>
            {longDescription ? (
              <button type="button" className="link-btn archive-expand-btn" onClick={() => toggleExpanded(item.id)} aria-expanded={expanded}>
                {expanded ? 'Daha az göster' : 'Devamını göster'}
              </button>
            ) : null}
          </>
        ) : null}
        <div className="muted archive-item-meta">
          Arşivlenme: {formatArchiveDate(item.archivedAt)}
          {item.date ? ` • Tarih: ${item.date}${item.endDate && item.endDate !== item.date ? ` - ${item.endDate}` : ''}` : ''}
          {item.time ? ` • Saat: ${item.time}${item.endTime ? ` - ${item.endTime}` : ''}` : ''}
        </div>
        <div className="archive-item-actions">
          {restorable ? (
            <button className="secondary-btn archive-small-btn" onClick={() => restoreArchiveItem(item)}>
              Geri Yükle
            </button>
          ) : null}
          <button className="secondary-btn archive-small-btn" onClick={() => navigate(ARCHIVE_SOURCE_ROUTES[item.source])}>
            Kaynağa git
          </button>
          {isStoredItem ? (
            <button className="danger-btn archive-small-btn" onClick={() => setConfirmState({ kind: 'one', item })}>
              Kalıcı Sil
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  const confirmItems = confirmState ? (confirmState.kind === 'one' ? [confirmState.item] : confirmState.items) : [];

  return (
    <section className="archive-page">
      <div className="utility-summary-grid archive-summary-grid">
        <div className="utility-summary-card accent">
          <span>Gösterilen / Toplam</span>
          <strong>{merged.length} <small className="archive-summary-total">/ {allItems.length}</small></strong>
          <small>{filtersActive ? 'Filtreye uyan kayıtlar' : 'Silinenler, tamamlananlar ve geçmiş öğeler'}</small>
        </div>
        <div className="utility-summary-card">
          <span>Saklanan</span>
          <strong>{storedArchiveItems.length}</strong>
          <small>Arşive kaydedilmiş, silinebilir kayıtlar</small>
        </div>
        <div className="utility-summary-card">
          <span>Canlı</span>
          <strong>{allItems.length - storedArchiveItems.length}</strong>
          <small>Tamamlanan / geçmiş öğeler (kaynağından)</small>
        </div>
      </div>
      <div className="card archive-filter-card">
        <div className="archive-search-row">
          <input
            className="text-input archive-search-input"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Başlık veya açıklamada ara..."
            aria-label="Arşivde ara"
          />
          {filtersActive ? (
            <button type="button" className="secondary-btn archive-small-btn" onClick={clearFilters}>Filtreleri temizle</button>
          ) : null}
        </div>
        <div className="muted archive-result-count" aria-live="polite">
          {filtersActive ? `${merged.length} sonuç (toplam ${allItems.length})` : `${allItems.length} kayıt`}
        </div>
        <div className="panel-title">Kaynak</div>
        <div className="chips-row filter-chip-row archive-chip-row">
          {SOURCE_FILTERS.map((filter) => (
            <button key={filter} className={sourceFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setSourceFilter(filter)} aria-pressed={sourceFilter === filter}>
              {filter === 'all' ? 'Tümü' : getArchiveSourceLabel(filter)}
              <span className="archive-chip-count">{sourceCounts.get(filter) || 0}</span>
            </button>
          ))}
        </div>
        <div className="panel-title">Durum</div>
        <div className="chips-row filter-chip-row archive-chip-row">
          {REASON_FILTERS.map((filter) => (
            <button key={filter} className={reasonFilter === filter ? 'filter-chip active' : 'filter-chip'} onClick={() => setReasonFilter(filter)} aria-pressed={reasonFilter === filter}>
              {filter === 'all' ? 'Tümü' : getArchiveReasonLabel(filter)}
              <span className="archive-chip-count">{reasonCounts.get(filter) || 0}</span>
            </button>
          ))}
        </div>
        <div className="archive-tools-row">
          <label className="archive-cleanup-setting">
            <span>Otomatik temizlik</span>
            <select
              className="text-input"
              value={autoCleanupDays}
              onChange={(event) => changeAutoCleanup(Number(event.target.value) as ArchiveAutoCleanupDays)}
              aria-describedby="archive-cleanup-hint"
            >
              {ARCHIVE_AUTO_CLEANUP_OPTIONS.map((days) => (
                <option key={days} value={days}>{days ? `${days} günden eskileri sil` : 'Kapalı'}</option>
              ))}
            </select>
          </label>
          <small id="archive-cleanup-hint" className="muted">Ayar bu cihazda tutulur, ama arşiv senkronlandığı için silinen kayıtlar tüm cihazlardan silinir. Yalnızca saklanan kayıtları etkiler; günde en fazla bir kez çalışır.</small>
        </div>
      </div>
      <div className="card archive-list-card">
        <div className="archive-list-toolbar">
          <span className="muted">{merged.length} kayıt gösteriliyor · {visibleStoredItems.length} silinebilir</span>
          <div className="archive-list-actions">
            {selectMode ? (
              <>
                <button
                  type="button"
                  className="secondary-btn archive-small-btn"
                  onClick={() => setSelectedIds(selectedItems.length === visibleStoredItems.length ? new Set() : new Set(visibleStoredItems.map((item) => item.id)))}
                  disabled={!visibleStoredItems.length}
                >
                  {selectedItems.length === visibleStoredItems.length && visibleStoredItems.length ? 'Seçimi kaldır' : 'Tümünü seç'}
                </button>
                <button
                  type="button"
                  className="danger-btn archive-small-btn"
                  disabled={!selectedItems.length}
                  onClick={() => setConfirmState({ kind: 'many', items: selectedItems, scope: 'selected' })}
                >
                  Seçilenleri sil ({selectedItems.length})
                </button>
                <button type="button" className="secondary-btn archive-small-btn" onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }}>Bitti</button>
              </>
            ) : (
              <>
                <button type="button" className="secondary-btn archive-small-btn" onClick={() => setSelectMode(true)} disabled={!visibleStoredItems.length}>Seç</button>
                {filtersActive ? (
                  <button
                    type="button"
                    className="danger-btn archive-small-btn"
                    disabled={!visibleStoredItems.length}
                    onClick={() => setConfirmState({ kind: 'many', items: visibleStoredItems, scope: 'filter' })}
                  >
                    Bu filtredekileri sil ({visibleStoredItems.length})
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
        {merged.length === 0 ? (
          <div className="empty-state compact archive-empty">
            {filtersActive ? (
              <>
                <span>{query ? `“${searchQuery.trim()}” için eşleşen kayıt yok.` : 'Filtrelerle eşleşen kayıt yok.'}</span>
                <button type="button" className="secondary-btn archive-small-btn" onClick={clearFilters}>Filtreleri temizle</button>
              </>
            ) : 'Arşivde gösterilecek kayıt yok. Silinen, tamamlanan ve geçmiş öğeler burada görünür.'}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="archive-group">
              <div className="archive-group-head">
                <span>{group.label}</span>
                <span className="archive-group-count">{group.items.length}</span>
              </div>
              <div className="list-wrap">{group.items.map(renderItem)}</div>
            </div>
          ))
        )}
      </div>
      <Modal
        open={confirmState !== null}
        title={confirmItems.length > 1 ? `${confirmItems.length} kayıt silinsin mi?` : 'Kalıcı olarak silinsin mi?'}
        onClose={() => setConfirmState(null)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setConfirmState(null)}>Vazgeç</button>
            <button type="button" className="danger-btn" onClick={confirmPermanentDelete}>Sil</button>
          </>
        }
      >
        <p>
          {confirmState?.kind === 'one'
            ? `“${confirmState.item.title}” arşivden silinecek.`
            : confirmState?.scope === 'filter'
              ? `Bu filtredeki ${confirmItems.length} saklanan arşiv kaydı silinecek. Canlı kayıtlar (kaynağından gelenler) etkilenmez.`
              : `Seçilen ${confirmItems.length} arşiv kaydı silinecek.`}
        </p>
        <p className="muted">Hemen ardından çıkan bildirimdeki “Geri al” ile geri getirebilirsin.</p>
      </Modal>
    </section>
  );
}
